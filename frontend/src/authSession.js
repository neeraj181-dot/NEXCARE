import {clearUserDrafts} from './formDrafts.js';
import { signOut } from 'firebase/auth';
import { doc, getDocFromServer } from 'firebase/firestore';
import { auth, cloudBlocked, cloudMode, cloudProvisioned, cloudStage, db, staffRef } from './firebase-local.js';
import { clearPharmacySession } from './pharmacySession.js';

export const ACTIVE_PORTAL_IDS = ['reception', 'head-nurse', 'nurse', 'doctor', 'pharmacy', 'patient'];
export const ROSTER_ROLES = ['nurse', 'doctor', 'pharmacy', 'patient'];

export function defaultRouteForRole(roleId) {
  return roleId === 'reception' ? '#/reception/patient-registration' : `#/${roleId}/overview`;
}

export function clearRoleSessionState(roleId, uid) {
  if (roleId === 'pharmacy') clearPharmacySession(uid);
  if (roleId === 'reception') {
    try { sessionStorage.removeItem('nexcare.reception.selected.' + uid); } catch {}
  }
}

export class RoleAccessError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export async function resolveVerifiedAccount(user) {
  if (!user) throw new RoleAccessError('unauthenticated', 'Sign in to continue.');
  if (cloudMode && !(await cloudProvisioned())) {
    throw new RoleAccessError('cloud-blocked', cloudBlocked);
  }
  const profile = await getDocFromServer(staffRef(user.uid));
  const staffData = profile.data();
  const roleId = staffData?.role;
  if (cloudStage === 'staff-verification' && roleId === 'patient') {
    throw new RoleAccessError('cloud-blocked', cloudBlocked);
  }
  if (!profile.exists() || !ACTIVE_PORTAL_IDS.includes(roleId)) {
    throw new RoleAccessError(
      profile.exists() ? 'invalid-role' : 'missing-role',
      profile.exists()
        ? 'This account is not assigned to an active NexCare portal.'
        : 'No portal role is assigned to this account. Contact an administrator.'
    );
  }
  const profileMatches = cloudMode
    ? staffData.pilot === true && staffData.uid === user.uid && staffData.email === user.email
    : (!staffData.uid || staffData.uid === user.uid) && (!staffData.email || staffData.email === user.email);
  if (!profileMatches) {
    throw new RoleAccessError(
      'roster-mismatch',
      cloudMode ? 'Account does not match the cloud profile.' : 'Account does not match the local profile.'
    );
  }
  if (cloudMode && roleId === 'patient' && !user.emailVerified) {
    throw new RoleAccessError('unverified-email', 'Verify your email address before signing in.');
  }
  if (ROSTER_ROLES.includes(roleId)) {
    const identity = (await getDocFromServer(doc(db, roleId + 'Roster', user.uid))).data();
    const validPatientId = !cloudMode || roleId !== 'patient' || /^P-[0-9]{1,15}$/.test(identity?.patient ?? '');
    if (identity?.uid !== user.uid || identity?.email !== user.email || !validPatientId) {
      throw new RoleAccessError(
        'roster-mismatch',
        cloudMode ? 'Account does not match the cloud roster.' : 'Account does not match the local roster.'
      );
    }
    return { roleId, identity };
  }
  return { roleId, identity: null };
}

export async function safeSignOut() {
  const uid = auth.currentUser?.uid;
  if (uid) {
    clearPharmacySession(uid); clearUserDrafts(uid);
    try { sessionStorage.removeItem('nexcare.reception.selected.' + uid); } catch {}
  }
  await signOut(auth).catch(() => {});
}

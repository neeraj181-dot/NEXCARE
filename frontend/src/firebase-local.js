import {initializeApp} from 'firebase/app';
import {getAuth,initializeAuth,browserSessionPersistence,connectAuthEmulator} from 'firebase/auth';
import {getFirestore,connectFirestoreEmulator,doc,getDocFromServer} from 'firebase/firestore';
if (!['localhost','127.0.0.1','[::1]'].includes(location.hostname)) {
  throw new Error('NexCare local demo is restricted to localhost.');
}
const isolated = import.meta.env.MODE === 'patient-test' || (typeof __NEXCARE_TEST__ !== 'undefined' && __NEXCARE_TEST__);
const projectId = isolated ? 'demo-nexcare3-test' : 'demo-nexcare3';
const cloud = typeof __NEXCARE_CLOUD__ !== 'undefined' ? __NEXCARE_CLOUD__ : null;
export const cloudMode = cloud !== null;
export const cloudStage = cloud?.stage ?? '';
export const cloudRegisteredPatients = cloud?.registeredPatients === true;
export const cloudReviewRecorded = Boolean(cloudStage);
if (cloudMode && (isolated || location.origin !== 'http://localhost:5175')) {
  throw new Error('Open the separate NexCare cloud pilot at http://localhost:5175.');
}
const app = cloudMode ? initializeApp(cloud.config,'nexcare-cloud-pilot')
  : initializeApp({projectId,apiKey:'demo-local-only',authDomain:projectId+'.firebaseapp.com'});
export const auth = cloudMode ? initializeAuth(app,{persistence:browserSessionPersistence}) : getAuth(app);
if (!cloudMode) {
  connectAuthEmulator(auth,isolated?'http://127.0.0.1:19099':'http://127.0.0.1:9099',{disableWarnings:true});
}
export const db = getFirestore(app);
if (!cloudMode) connectFirestoreEmulator(db,'127.0.0.1',isolated?18080:8080);
export const receptionRef = doc(db,'receptionData','demo');
export const staffRef = uid => doc(db,'staff',uid);

export async function cloudProvisioned() {
  if (!cloudReviewRecorded) return false;
  try {
    const state = (await getDocFromServer(doc(db,'nexcareMeta','readiness'))).data();
    return state?.projectId === cloud.config.projectId && state.schemaVersion === 2
      && state.environment === 'fictional-pilot' && state.status === cloudStage;
  } catch {
    return false;
  }
}

export const cloudBlocked = 'Cloud sign-in is locked until the Firebase pilot is provisioned and verified.';

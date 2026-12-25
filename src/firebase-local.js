import {initializeApp} from 'firebase/app';
import {getAuth,connectAuthEmulator} from 'firebase/auth';
import {getFirestore,connectFirestoreEmulator,doc} from 'firebase/firestore';
if (!['localhost','127.0.0.1','[::1]'].includes(location.hostname)) {
  throw new Error('NexCare local demo is restricted to localhost.');
}
const isolated = import.meta.env.MODE === 'patient-test';
const projectId = isolated ? 'demo-nexcare3-test' : 'demo-nexcare3';
const app = initializeApp({projectId,apiKey:'demo-local-only',authDomain:projectId+'.firebaseapp.com'});
export const auth = getAuth(app);
connectAuthEmulator(auth,isolated?'http://127.0.0.1:19099':'http://127.0.0.1:9099',{disableWarnings:true});
export const db = getFirestore(app);
connectFirestoreEmulator(db,'127.0.0.1',isolated?18080:8080);
export const receptionRef = doc(db,'receptionData','demo');
export const staffRef = uid => doc(db,'staff',uid);

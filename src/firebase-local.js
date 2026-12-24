import {initializeApp} from 'firebase/app';
import {getAuth,connectAuthEmulator} from 'firebase/auth';
import {getFirestore,connectFirestoreEmulator,doc} from 'firebase/firestore';
if (!['localhost','127.0.0.1','[::1]'].includes(location.hostname)) {
  throw new Error('NexCare local demo is restricted to localhost.');
}
const app = initializeApp({projectId:'demo-nexcare3',apiKey:'demo-local-only',authDomain:'demo-nexcare3.firebaseapp.com'});
export const auth = getAuth(app);
connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
export const db = getFirestore(app);
connectFirestoreEmulator(db,'127.0.0.1',8080);
export const receptionRef = doc(db,'receptionData','demo');
export const staffRef = uid => doc(db,'staff',uid);

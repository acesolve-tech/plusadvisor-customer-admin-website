import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";
import { getStorage, type FirebaseStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

const PROVISIONING_APP_NAME = "user-provisioning";

function getFirebaseApp(): FirebaseApp {
  return (
    getApps().find((a) => a.name === "[DEFAULT]") ?? initializeApp(firebaseConfig)
  );
}

export function getFirebaseAuth(): Auth {
  return getAuth(getFirebaseApp());
}

export function getFirebaseDb(): Firestore {
  return getFirestore(getFirebaseApp());
}

export function getFirebaseStorageInstance(): FirebaseStorage {
  return getStorage(getFirebaseApp());
}

// A second, separate Firebase app used only to create new user accounts.
// createUserWithEmailAndPassword() signs the new user in on whichever app it
// runs on; running it here keeps the Super Admin's own session untouched.
export function getProvisioningAuth(): Auth {
  const app =
    getApps().find((a) => a.name === PROVISIONING_APP_NAME) ??
    initializeApp(firebaseConfig, PROVISIONING_APP_NAME);
  return getAuth(app);
}

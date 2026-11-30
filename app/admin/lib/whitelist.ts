import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
  type Unsubscribe,
} from "firebase/firestore";
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
} from "firebase/auth";
import { getFirebaseAuth, getFirebaseDb, getProvisioningAuth } from "./firebase";
import { LEGACY_DEFAULT_ROLE, isRole, type Role } from "./roles";

// Admin accounts. Each document (id = lowercase email) grants that email
// access to the admin with the stored role. Deleting the document revokes
// access immediately, even though the Firebase Auth account still exists.
export const WHITELIST_COLLECTION = "whitelist";
export const PROTECTED_WHITELIST_EMAIL = "kelsonsusilo@gmail.com";

export type WhitelistEntry = {
  id: string;
  email: string;
  role: Role;
  addedAt: Timestamp | null;
};

export function whitelistDocId(email: string): string {
  return email.trim().toLowerCase();
}

export function isProtectedWhitelistEmail(email: string): boolean {
  return whitelistDocId(email) === PROTECTED_WHITELIST_EMAIL;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email.trim());
}

function roleFrom(data: { role?: unknown }): Role {
  return isRole(data.role) ? data.role : LEGACY_DEFAULT_ROLE;
}

/** The role for this email, or null if it has no admin access. */
export async function getRoleForEmail(email: string): Promise<Role | null> {
  const id = whitelistDocId(email);
  if (!id) return null;
  const snap = await getDoc(doc(getFirebaseDb(), WHITELIST_COLLECTION, id));
  return snap.exists() ? roleFrom(snap.data()) : null;
}

function randomPassword(): string {
  const chars =
    "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_";
  const bytes = crypto.getRandomValues(new Uint32Array(32));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

export type CreateAccountResult = {
  /** False when the email already had a Firebase account (e.g. Google login). */
  accountCreated: boolean;
};

/**
 * Super Admin: give a new email access with a role.
 * 1. Creates the Firebase Auth account with a random password (on a separate
 *    app so the Super Admin stays signed in). If the account already exists,
 *    it's reused.
 * 2. Grants access by writing the whitelist document.
 * 3. Emails the user a link to set their own password.
 */
export async function createAccount(
  email: string,
  role: Role,
): Promise<CreateAccountResult> {
  const id = whitelistDocId(email);
  if (!isValidEmail(id)) throw new Error("Invalid email address.");

  const existing = await getDoc(doc(getFirebaseDb(), WHITELIST_COLLECTION, id));
  if (existing.exists()) {
    throw new Error(`${id} already has access. Change their role in the list below.`);
  }

  let accountCreated = true;
  const provisioningAuth = getProvisioningAuth();
  try {
    await createUserWithEmailAndPassword(provisioningAuth, id, randomPassword());
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "auth/email-already-in-use") {
      accountCreated = false;
    } else {
      throw new Error(authErrorMessage(err, "Could not create the account."));
    }
  } finally {
    await signOut(provisioningAuth).catch(() => {});
  }

  await setDoc(doc(getFirebaseDb(), WHITELIST_COLLECTION, id), {
    email: id,
    role,
    addedAt: serverTimestamp(),
  });

  await sendPasswordSetupEmail(id);
  return { accountCreated };
}

/** Sends Firebase's "reset your password" email to this address. */
export async function sendPasswordSetupEmail(email: string): Promise<void> {
  try {
    await sendPasswordResetEmail(getFirebaseAuth(), whitelistDocId(email));
  } catch (err) {
    throw new Error(authErrorMessage(err, "Could not send the password email."));
  }
}

export async function updateRole(email: string, role: Role): Promise<void> {
  const id = whitelistDocId(email);
  if (isProtectedWhitelistEmail(id) && role !== "super_admin") {
    throw new Error(`${id} is the owner account and must stay Super Admin.`);
  }
  await updateDoc(doc(getFirebaseDb(), WHITELIST_COLLECTION, id), { role });
}

export async function removeFromWhitelist(email: string): Promise<void> {
  const id = whitelistDocId(email);
  if (isProtectedWhitelistEmail(id)) {
    throw new Error(`${id} is protected and cannot be removed.`);
  }
  await deleteDoc(doc(getFirebaseDb(), WHITELIST_COLLECTION, id));
}

export function subscribeToWhitelist(
  onChange: (entries: WhitelistEntry[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const q = query(
    collection(getFirebaseDb(), WHITELIST_COLLECTION),
    orderBy("addedAt", "desc"),
  );
  return onSnapshot(
    q,
    (snap) => {
      const entries = snap.docs.map((d) => {
        const data = d.data() as { email?: string; addedAt?: Timestamp; role?: unknown };
        return {
          id: d.id,
          email: data.email ?? d.id,
          role: roleFrom(data),
          addedAt: data.addedAt ?? null,
        };
      });
      onChange(entries);
    },
    onError,
  );
}

/** Human-readable message for Firebase Auth errors. */
export function authErrorMessage(err: unknown, fallback: string): string {
  const code = (err as { code?: string }).code ?? "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
    case "auth/invalid-login-credentials":
      return "Incorrect email or password.";
    case "auth/invalid-email":
      return "That email address isn't valid.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a few minutes and try again.";
    case "auth/user-disabled":
      return "This account has been disabled.";
    case "auth/operation-not-allowed":
      return "Email/password sign-in isn't enabled in Firebase yet.";
    case "auth/network-request-failed":
      return "Network error. Check your connection and try again.";
    default:
      return err instanceof Error && err.message ? err.message : fallback;
  }
}

// Admin accounts (Users & Roles). Stored in this site's PostgreSQL database;
// every call goes through a server action that checks the caller's role.
import {
  createAccount as createAccountAction,
  listAccounts,
  removeAccount,
  sendPasswordLink,
  updateRole as updateRoleAction,
  type SetupLinkResult,
} from "../server/user-actions";
import { unwrap } from "./result";
import type { Role } from "./roles";
import { Timestamp } from "./timestamp";

export {
  PROTECTED_WHITELIST_EMAIL,
  isProtectedWhitelistEmail,
  isValidEmail,
  whitelistDocId,
} from "./accounts";
export type { SetupLinkResult };

export type WhitelistEntry = {
  id: string;
  email: string;
  role: Role;
  addedAt: Timestamp | null;
  hasPassword: boolean;
  lastLoginAt: Timestamp | null;
};

export async function getAccounts(): Promise<WhitelistEntry[]> {
  return unwrap(await listAccounts()).map((r) => ({
    id: r.email,
    email: r.email,
    role: r.role,
    addedAt: Timestamp.fromIso(r.addedAt),
    hasPassword: r.hasPassword,
    lastLoginAt: Timestamp.fromIso(r.lastLoginAt),
  }));
}

/** Super Admin: give a new email access. Returns the password setup link (also emailed when possible). */
export async function createAccount(email: string, role: Role): Promise<SetupLinkResult> {
  return unwrap(await createAccountAction(email, role));
}

/** A fresh one-time link to set or reset this account's password (also emailed when possible). */
export async function sendPasswordSetupEmail(email: string): Promise<SetupLinkResult> {
  return unwrap(await sendPasswordLink(email));
}

export async function updateRole(email: string, role: Role): Promise<void> {
  unwrap(await updateRoleAction(email, role));
}

export async function removeFromWhitelist(email: string): Promise<void> {
  unwrap(await removeAccount(email));
}

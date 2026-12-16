"use server";

import { getPool } from "../../lib/db";
import { PROTECTED_WHITELIST_EMAIL, isProtectedWhitelistEmail, isValidEmail, whitelistDocId } from "../lib/accounts";
import type { ActionResult } from "../lib/result";
import { ROLE_LABELS, isRole, type Role } from "../lib/roles";
import { act } from "./act";
import { logActivity } from "./activity";
import { sendSetupLink } from "./reset-links";
import { requireSection } from "./session";

export type AccountRow = {
  email: string;
  role: Role;
  addedAt: string | null;
  hasPassword: boolean;
  lastLoginAt: string | null;
};

export type SetupLinkResult = { link: string; emailed: boolean };

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export async function listAccounts(): Promise<ActionResult<AccountRow[]>> {
  return act("Loading accounts", async () => {
    await requireSection("users");
    const { rows } = await getPool().query(
      `SELECT email, role, created_at, last_login_at, password_hash IS NOT NULL AS has_password
       FROM admin_users WHERE lower(email) <> $1 ORDER BY created_at DESC NULLS LAST, email`,
      // The owner account is hidden from the admin (still protected below).
      [PROTECTED_WHITELIST_EMAIL],
    );
    return rows.map((r) => ({
      email: r.email,
      role: isRole(r.role) ? r.role : "super_admin",
      addedAt: iso(r.created_at),
      hasPassword: r.has_password,
      lastLoginAt: iso(r.last_login_at),
    }));
  });
}

export async function createAccount(email: string, role: Role): Promise<ActionResult<SetupLinkResult>> {
  return act("Creating the account", async () => {
    const me = await requireSection("users");
    const id = whitelistDocId(String(email));
    if (!isValidEmail(id)) throw new Error("Invalid email address.");
    if (!isRole(role)) throw new Error("Unknown role.");
    const { rowCount } = await getPool().query(
      "INSERT INTO admin_users (email, role) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING",
      [id, role],
    );
    if (!rowCount) throw new Error(`${id} already has access. Change their role in the list below.`);
    const result = await sendSetupLink(id, "setup");
    await logActivity(me, "users.create", `Created account ${id} as ${ROLE_LABELS[role]}`, { email: id, role });
    return result;
  });
}

export async function sendPasswordLink(email: string): Promise<ActionResult<SetupLinkResult>> {
  return act("Creating the password link", async () => {
    const me = await requireSection("users");
    const id = whitelistDocId(String(email));
    const { rows } = await getPool().query("SELECT password_hash FROM admin_users WHERE email = $1", [id]);
    if (!rows.length) throw new Error(`${id} has no account.`);
    const kind = rows[0].password_hash ? "reset" : "setup";
    const result = await sendSetupLink(id, kind);
    await logActivity(me, "users.password-link", `Created a password ${kind} link for ${id}${result.emailed ? " (emailed)" : ""}`, { email: id });
    return result;
  });
}

export async function updateRole(email: string, role: Role): Promise<ActionResult<null>> {
  return act("Changing the role", async () => {
    const me = await requireSection("users");
    const id = whitelistDocId(String(email));
    if (!isRole(role)) throw new Error("Unknown role.");
    if (isProtectedWhitelistEmail(id) && role !== "super_admin") {
      throw new Error(`${id} is the owner account and must stay Super Admin.`);
    }
    const { rows } = await getPool().query(
      `UPDATE admin_users u SET role = $2, updated_at = now() FROM admin_users old
       WHERE u.email = $1 AND old.email = u.email RETURNING old.role AS before`,
      [id, role],
    );
    if (rows.length) {
      const before = isRole(rows[0].before) ? ROLE_LABELS[rows[0].before as Role] : rows[0].before;
      await logActivity(me, "users.role", `Changed ${id}'s role: ${before} → ${ROLE_LABELS[role]}`, { email: id, role });
    }
    return null;
  });
}

export async function removeAccount(email: string): Promise<ActionResult<null>> {
  return act("Removing access", async () => {
    const me = await requireSection("users");
    const id = whitelistDocId(String(email));
    if (isProtectedWhitelistEmail(id)) throw new Error(`${id} is protected and cannot be removed.`);
    if (id === me.email) throw new Error("You can't remove your own account.");
    // Sessions and reset links go with it (ON DELETE CASCADE).
    const { rowCount } = await getPool().query("DELETE FROM admin_users WHERE email = $1", [id]);
    if (rowCount) await logActivity(me, "users.remove", `Removed ${id}'s admin access`, { email: id });
    return null;
  });
}

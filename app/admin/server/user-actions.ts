"use server";

import { getPool } from "../../lib/db";
import { isProtectedWhitelistEmail, isValidEmail, whitelistDocId } from "../lib/accounts";
import type { ActionResult } from "../lib/result";
import { isRole, type Role } from "../lib/roles";
import { act } from "./act";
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
       FROM admin_users ORDER BY created_at DESC NULLS LAST, email`,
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
    await requireSection("users");
    const id = whitelistDocId(String(email));
    if (!isValidEmail(id)) throw new Error("Invalid email address.");
    if (!isRole(role)) throw new Error("Unknown role.");
    const { rowCount } = await getPool().query(
      "INSERT INTO admin_users (email, role) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING",
      [id, role],
    );
    if (!rowCount) throw new Error(`${id} already has access. Change their role in the list below.`);
    return sendSetupLink(id, "setup");
  });
}

export async function sendPasswordLink(email: string): Promise<ActionResult<SetupLinkResult>> {
  return act("Creating the password link", async () => {
    await requireSection("users");
    const id = whitelistDocId(String(email));
    const { rows } = await getPool().query("SELECT password_hash FROM admin_users WHERE email = $1", [id]);
    if (!rows.length) throw new Error(`${id} has no account.`);
    return sendSetupLink(id, rows[0].password_hash ? "reset" : "setup");
  });
}

export async function updateRole(email: string, role: Role): Promise<ActionResult<null>> {
  return act("Changing the role", async () => {
    await requireSection("users");
    const id = whitelistDocId(String(email));
    if (!isRole(role)) throw new Error("Unknown role.");
    if (isProtectedWhitelistEmail(id) && role !== "super_admin") {
      throw new Error(`${id} is the owner account and must stay Super Admin.`);
    }
    await getPool().query("UPDATE admin_users SET role = $2, updated_at = now() WHERE email = $1", [id, role]);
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
    await getPool().query("DELETE FROM admin_users WHERE email = $1", [id]);
    return null;
  });
}

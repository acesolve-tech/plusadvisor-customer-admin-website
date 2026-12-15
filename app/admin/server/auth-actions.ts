"use server";

import { getPool } from "../../lib/db";
import { whitelistDocId } from "../lib/accounts";
import type { ActionResult } from "../lib/result";
import { isRole, type Role } from "../lib/roles";
import { act } from "./act";
import { logActivity } from "./activity";
import { hashPassword, passwordProblem, sha256, verifyPassword } from "./password";
import { clientIp, createSession, destroySession, getSession, rateLimited } from "./session";
import { sendSetupLink } from "./reset-links";

export type Me = { email: string; role: Role };

export async function getMe(): Promise<ActionResult<Me | null>> {
  return act("Checking your session", () => getSession());
}

export async function signIn(email: string, password: string): Promise<ActionResult<Me>> {
  return act("Sign-in", async () => {
    const id = whitelistDocId(String(email));
    if (rateLimited(`signin:${await clientIp()}`, 20) || rateLimited(`signin:${id}`, 10)) {
      throw new Error("Too many attempts. Please wait 15 minutes and try again.");
    }
    const { rows } = await getPool().query(
      "SELECT email, role, password_hash FROM admin_users WHERE email = $1",
      [id],
    );
    const row = rows[0];
    const ok = await verifyPassword(String(password), row?.password_hash ?? null);
    if (!row || !ok || !isRole(row.role)) {
      await logActivity({ email: id }, "auth.signin-failed", `Failed sign-in attempt for ${id}`);
      throw new Error("Incorrect email or password.");
    }
    await createSession(row.email);
    await logActivity({ email: row.email, role: row.role }, "auth.signin", "Signed in");
    return { email: row.email, role: row.role };
  });
}

export async function signOut(): Promise<ActionResult<null>> {
  return act("Sign-out", async () => {
    const me = await getSession().catch(() => null);
    await destroySession();
    if (me) await logActivity(me, "auth.signout", "Signed out");
    return null;
  });
}

/** "Forgot password": emails a reset link. Same answer whether or not the account exists. */
export async function requestPasswordReset(email: string): Promise<ActionResult<null>> {
  return act("Sending the reset email", async () => {
    const id = whitelistDocId(String(email));
    if (rateLimited(`reset:${await clientIp()}`, 5) || rateLimited(`reset:${id}`, 3)) {
      throw new Error("Too many requests. Please wait 15 minutes and try again.");
    }
    const { rows } = await getPool().query("SELECT 1 FROM admin_users WHERE email = $1", [id]);
    if (rows.length) {
      await sendSetupLink(id, "reset");
      await logActivity({ email: id }, "auth.forgot-password", "Asked for a password reset email");
    }
    return null;
  });
}

/** Sets a new password from an emailed (or Super Admin-shared) link, then signs in. */
export async function setPasswordWithToken(token: string, password: string): Promise<ActionResult<Me>> {
  return act("Setting the password", async () => {
    const problem = passwordProblem(String(password));
    if (problem) throw new Error(problem);
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT r.email, u.role FROM admin_password_resets r JOIN admin_users u ON u.email = r.email
       WHERE r.token_hash = $1 AND r.expires_at > now()`,
      [sha256(String(token))],
    );
    const row = rows[0];
    if (!row || !isRole(row.role)) throw new Error("This link has expired or was already used. Ask for a new one.");
    const hash = await hashPassword(String(password));
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "UPDATE admin_users SET password_hash = $2, must_change_password = false, updated_at = now() WHERE email = $1",
        [row.email, hash],
      );
      // One use only; also ends every other session for this account.
      await client.query("DELETE FROM admin_password_resets WHERE email = $1", [row.email]);
      await client.query("DELETE FROM admin_sessions WHERE email = $1", [row.email]);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
    await createSession(row.email);
    await logActivity({ email: row.email, role: row.role }, "auth.password-set", "Set a new password from a link and signed in");
    return { email: row.email, role: row.role };
  });
}

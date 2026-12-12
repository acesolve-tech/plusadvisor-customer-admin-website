import "server-only";
import { cookies, headers } from "next/headers";
import { getPool } from "../../lib/db";
import { canAccessSection, isRole, type AdminSection, type Role } from "../lib/roles";
import { newToken, sha256 } from "./password";

const COOKIE = "pa_admin";
const SESSION_DAYS = 7;

export type AdminSession = { email: string; role: Role };

export async function createSession(email: string): Promise<void> {
  const { token, hash } = newToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  const pool = getPool();
  await pool.query("DELETE FROM admin_sessions WHERE expires_at < now()");
  await pool.query(
    "INSERT INTO admin_sessions (token_hash, email, expires_at) VALUES ($1, $2, $3)",
    [hash, email, expires],
  );
  await pool.query("UPDATE admin_users SET last_login_at = now() WHERE email = $1", [email]);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires,
  });
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (token) await getPool().query("DELETE FROM admin_sessions WHERE token_hash = $1", [sha256(token)]);
  store.delete(COOKIE);
}

/** The signed-in admin, or null. Reads the role fresh, so changes apply at once. */
export async function getSession(): Promise<AdminSession | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const { rows } = await getPool().query(
    `SELECT u.email, u.role FROM admin_sessions s JOIN admin_users u ON u.email = s.email
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [sha256(token)],
  );
  const row = rows[0];
  if (!row || !isRole(row.role)) return null;
  return { email: row.email, role: row.role };
}

export class AuthError extends Error {}

/** Throws unless the signed-in admin's role may use one of these sections. */
export async function requireSection(...sections: AdminSection[]): Promise<AdminSession> {
  const session = await getSession();
  if (!session) throw new AuthError("Your session has ended. Please sign in again.");
  if (!sections.some((s) => canAccessSection(session.role, s))) {
    throw new AuthError("Your role isn't allowed to do this.");
  }
  return session;
}

/** Absolute site address for links in emails (ADMIN_BASE_URL, else this request's host). */
export async function siteOrigin(): Promise<string> {
  if (process.env.ADMIN_BASE_URL) return process.env.ADMIN_BASE_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

// Simple in-memory limit for sign-in and reset requests (one server process).
const attempts = new Map<string, { count: number; until: number }>();
export function rateLimited(key: string, max = 10, windowMs = 15 * 60_000): boolean {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.until < now) {
    attempts.set(key, { count: 1, until: now + windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > max;
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
}

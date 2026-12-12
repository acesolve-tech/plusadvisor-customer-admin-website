import "server-only";
import { getPool } from "../../lib/db";
import { mailConfigured, sendMail } from "./mail";
import { newToken } from "./password";
import { siteOrigin } from "./session";

const HOURS = { setup: 7 * 24, reset: 2 } as const;

/**
 * Creates a one-time "set your password" link for this admin and emails it
 * when email is set up. Returns the link so a Super Admin can also share it.
 */
export async function sendSetupLink(
  email: string,
  kind: keyof typeof HOURS,
): Promise<{ link: string; emailed: boolean }> {
  const { token, hash } = newToken();
  const expires = new Date(Date.now() + HOURS[kind] * 3_600_000);
  const pool = getPool();
  await pool.query("DELETE FROM admin_password_resets WHERE expires_at < now()");
  await pool.query(
    "INSERT INTO admin_password_resets (token_hash, email, expires_at) VALUES ($1, $2, $3)",
    [hash, email, expires],
  );
  const link = `${await siteOrigin()}/admin/reset?token=${token}`;
  if (!mailConfigured()) return { link, emailed: false };

  const valid = kind === "setup" ? "7 days" : "2 hours";
  const intro =
    kind === "setup"
      ? "An account was created for you on the Plus Advisor admin."
      : "Someone asked to reset the password for your Plus Advisor admin account.";
  try {
    await sendMail({
      to: email,
      subject: kind === "setup" ? "Set your Plus Advisor admin password" : "Reset your Plus Advisor admin password",
      text: `${intro}\n\nSet your password here (valid for ${valid}, one use):\n${link}\n\nIf you didn't expect this, ignore this email.`,
      html: `<div style="font-family:Arial,sans-serif;color:#0b1f3a;line-height:1.5"><p>${intro}</p><p><a href="${link}">Set your password</a> (valid for ${valid}, one use).</p><p style="color:#666">If you didn't expect this, ignore this email.</p></div>`,
    });
    return { link, emailed: true };
  } catch (err) {
    console.error("[admin] password email failed", err);
    return { link, emailed: false };
  }
}

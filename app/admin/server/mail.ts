import "server-only";
import nodemailer from "nodemailer";

export const mailConfigured = (): boolean =>
  !!process.env.GMAIL_USER && !!process.env.GMAIL_APP_PASSWORD;

export async function sendMail(msg: {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
}): Promise<void> {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) throw new Error("Email isn't set up on this server (GMAIL_USER / GMAIL_APP_PASSWORD).");
  const transporter = nodemailer.createTransport({ service: "gmail", auth: { user, pass } });
  await transporter.sendMail({ from: `"Plus Advisor" <${user}>`, ...msg });
}

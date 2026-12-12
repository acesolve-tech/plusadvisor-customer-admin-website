// Account helpers shared by the browser and the server.
export const PROTECTED_WHITELIST_EMAIL = "kelsonsusilo@gmail.com";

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

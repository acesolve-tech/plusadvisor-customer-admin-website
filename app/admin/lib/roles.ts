// Admin roles and what each one may access. The server checks the same rules
// in every admin action (app/admin/server/session.ts requireSection).

export const ROLES = [
  "super_admin",
  "admin",
  "article_manager",
  "market_manager",
] as const;

export type Role = (typeof ROLES)[number];

// Whitelist entries created before roles existed have no `role` field. They
// were all trusted admins, so they're treated as Super Admin.
export const LEGACY_DEFAULT_ROLE: Role = "super_admin";

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: "Super Admin",
  admin: "Admin",
  article_manager: "Article Manager",
  market_manager: "Market Update Manager",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  super_admin: "Everything, including managing user accounts and roles.",
  admin: "Everything except managing user accounts.",
  article_manager: "Only the Journal (articles) pages.",
  market_manager: "Only the Market Update pages.",
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export type AdminSection =
  | "dashboard"
  | "content"
  | "journal"
  | "market-update"
  | "contact"
  | "users"
  | "sync"
  | "activity";

// Path prefix for each section (dashboard is the exact "/admin" path).
export const SECTION_PATHS: Record<AdminSection, string> = {
  dashboard: "/admin",
  content: "/admin/content",
  journal: "/admin/journal",
  "market-update": "/admin/market-update",
  contact: "/admin/contact",
  users: "/admin/users",
  sync: "/admin/sync",
  activity: "/admin/activity",
};

const ROLE_SECTIONS: Record<Role, readonly AdminSection[]> = {
  super_admin: ["dashboard", "content", "journal", "market-update", "contact", "users", "sync", "activity"],
  admin: ["dashboard", "content", "journal", "market-update", "contact"],
  article_manager: ["journal"],
  market_manager: ["market-update"],
};

export function canAccessSection(role: Role, section: AdminSection): boolean {
  return ROLE_SECTIONS[role].includes(section);
}

export function sectionForPath(pathname: string): AdminSection | null {
  if (pathname === "/admin" || pathname === "/admin/") return "dashboard";
  // Old URL for the account list; still belongs to account management.
  if (pathname.startsWith("/admin/whitelist")) return "users";
  for (const [section, base] of Object.entries(SECTION_PATHS) as [AdminSection, string][]) {
    if (section === "dashboard") continue;
    if (pathname === base || pathname.startsWith(`${base}/`)) return section;
  }
  return null;
}

export function canAccessPath(role: Role, pathname: string): boolean {
  const section = sectionForPath(pathname);
  // Unknown admin paths are only open to roles that see the whole admin.
  if (!section) return canAccessSection(role, "dashboard");
  return canAccessSection(role, section);
}

// Where a role lands after logging in, or when it opens a page it can't see.
export function homePathForRole(role: Role): string {
  return SECTION_PATHS[ROLE_SECTIONS[role][0]];
}

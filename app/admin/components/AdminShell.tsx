"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { syncAvailable } from "../server/sync-actions";
import { PUBLIC_ADMIN_PATHS, useAuth } from "./AuthProvider";
import {
  ROLE_LABELS,
  SECTION_PATHS,
  canAccessPath,
  canAccessSection,
  type AdminSection,
} from "../lib/roles";

const NAV_ITEMS: { section: AdminSection; label: string; exact?: boolean }[] = [
  { section: "dashboard", label: "Dashboard", exact: true },
  { section: "content", label: "Site Content" },
  { section: "journal", label: "Journal" },
  { section: "market-update", label: "Market Update" },
  { section: "contact", label: "Contact Us" },
  { section: "users", label: "Users & Roles" },
  { section: "sync", label: "Sync from Production" },
  { section: "activity", label: "Activity Log" },
];

export default function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, role, loading, signOut } = useAuth();
  const pathname = usePathname();
  // "Sync from Production" only exists on staging (the server decides).
  const [canSync, setCanSync] = useState(false);
  useEffect(() => {
    if (role !== "super_admin") return;
    let cancelled = false;
    syncAvailable()
      .then((ok) => !cancelled && setCanSync(ok))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [role]);

  if (PUBLIC_ADMIN_PATHS.includes(pathname)) {
    return <>{children}</>;
  }

  // Also wait while the route guard redirects away from a page this role
  // can't see, so its content never flashes.
  if (loading || !user || !role || !canAccessPath(role, pathname)) {
    return (
      <div className="flex h-screen items-center justify-center text-neutral-500">
        Loading…
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-neutral-50">
      <aside className="w-56 shrink-0 border-r border-neutral-200 bg-white">
        <Link
          href="/admin"
          className="flex h-14 items-center gap-2 border-b border-neutral-200 px-5"
        >
          <Image
            src="/logo.svg"
            alt=""
            width={140}
            height={120}
            className="h-7 w-auto"
          />
          <Image
            src="/logo_name.svg"
            alt="PLUS Advisor"
            width={126}
            height={14}
            className="h-2.5 w-auto"
          />
        </Link>
        <nav className="flex flex-col gap-1 p-3">
          {NAV_ITEMS.filter(
            (item) => canAccessSection(role, item.section) && (item.section !== "sync" || canSync),
          ).map((item) => {
            const href = SECTION_PATHS[item.section];
            const active = item.exact
              ? pathname === href
              : pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={item.section}
                href={href}
                className={`rounded-md px-3 py-2 text-sm transition-colors ${
                  active
                    ? "bg-navy text-white"
                    : "text-navy/80 hover:bg-gold/10 hover:text-navy"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </aside>
      <div className="flex flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-neutral-200 bg-white px-6">
          <div className="text-sm text-gold">Admin</div>
          <div className="flex items-center gap-3 text-sm">
            <span className="text-navy">
              {user.displayName ?? user.email}
            </span>
            <span className="rounded-full bg-gold/10 px-2 py-0.5 text-xs font-medium text-gold">
              {ROLE_LABELS[role]}
            </span>
            <button
              type="button"
              onClick={() => void signOut()}
              className="rounded-md border border-neutral-200 px-3 py-1.5 text-navy hover:bg-gold/10"
            >
              Sign out
            </button>
          </div>
        </header>
        <main className="flex-1 px-8 py-6">{children}</main>
      </div>
    </div>
  );
}

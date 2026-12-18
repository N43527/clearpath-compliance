import type { Metadata } from "next";
import Link from "next/link";
import { auth, signOut } from "@/auth";
import { prisma } from "@/lib/prisma";
import "./globals.css";

export const metadata: Metadata = {
  title: "ClearPath Compliance",
  description: "Marketing compliance review for ClearPath Financial",
};

const NAV = [
  { href: "/queue", label: "Queue", roles: ["REVIEWER", "MANAGER", "ADMIN"] },
  { href: "/submissions", label: "Submissions", roles: ["PARTNER", "REVIEWER", "MANAGER", "ADMIN"] },
  { href: "/partners", label: "Partners", roles: ["MANAGER", "ADMIN"] },
  { href: "/analytics", label: "Analytics", roles: ["MANAGER", "ADMIN"] },
  { href: "/precheck", label: "Pre-check", roles: ["PARTNER", "REVIEWER", "MANAGER", "ADMIN"] },
  { href: "/rules", label: "Rule library", roles: ["PARTNER", "REVIEWER", "MANAGER", "ADMIN"] },
];

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  const role = session?.user?.role;
  const unread =
    session?.user && role !== "PARTNER"
      ? await prisma.notification.count({
          where: { toUserId: session.user.id, channel: "IN_APP", readAt: null },
        })
      : 0;
  const nav = NAV.filter((n) => (role ? n.roles.includes(role) : false));

  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        {session?.user ? (
          <header className="border-b border-slate-200 bg-white">
            <div className="mx-auto flex h-14 max-w-7xl items-center gap-6 px-6">
              <Link href="/" className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded bg-slate-900 text-[11px] font-bold text-white">
                  CP
                </span>
                <span className="text-sm font-semibold text-slate-900">Compliance</span>
              </Link>

              <nav className="flex items-center gap-1">
                {nav.map((n) => (
                  <Link
                    key={n.href}
                    href={n.href}
                    className="rounded-md px-2.5 py-1.5 text-sm text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                  >
                    {n.label}
                  </Link>
                ))}
              </nav>

              <div className="ml-auto flex items-center gap-3">
                {role !== "PARTNER" ? (
                  <Link
                    href="/notifications"
                    aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
                    className="relative rounded-md px-2 py-1.5 text-sm text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                  >
                    <span aria-hidden>🔔</span>
                    {unread > 0 ? (
                      <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-semibold text-white">
                        {unread > 9 ? "9+" : unread}
                      </span>
                    ) : null}
                  </Link>
                ) : null}
                <div className="text-right">
                  <div className="text-xs font-medium text-slate-900">{session.user.name ?? session.user.email}</div>
                  <div className="text-[11px] text-slate-500">{role?.toLowerCase()}</div>
                </div>
                <form
                  action={async () => {
                    "use server";
                    await signOut({ redirectTo: "/signin" });
                  }}
                >
                  <button className="rounded-md px-2 py-1 text-xs text-slate-500 transition hover:bg-slate-100 hover:text-slate-900">
                    Sign out
                  </button>
                </form>
              </div>
            </div>
          </header>
        ) : null}
        <main className="mx-auto max-w-7xl px-6 py-7">{children}</main>
      </body>
    </html>
  );
}

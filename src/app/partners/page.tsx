import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { IntakeLinkPanel } from "@/components/IntakeLinkPanel";
import { relativeTime } from "@/lib/format";

export const dynamic = "force-dynamic";

/**
 * Partners, and how they get work to us.
 *
 * The page exists mostly for one control: the intake link. Onboarding an
 * affiliate is the moment a relationship starts, and until they have a link
 * their only route in is emailing a person — which is the process being
 * replaced. Putting it beside their quality numbers also makes the obvious
 * conversation obvious: a partner shipping four findings an ad is a
 * relationship problem, not a queue to work harder at.
 */
export default async function Partners({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/signin");
  if (!["MANAGER", "ADMIN"].includes(session.user.role)) redirect("/queue");

  // Four partners fit on a screen; two hundred affiliates do not, and finding
  // one to issue a link to is the most common reason to open this page at all.
  const { q } = await searchParams;
  const query = q?.trim() ?? "";

  const [partners, totalPartners] = await Promise.all([
    prisma.partner.findMany({
    where: query ? { name: { contains: query, mode: "insensitive" } } : {},
    orderBy: { trustScore: "asc" },
    include: {
      intakeLinks: { where: { revokedAt: null }, orderBy: { createdAt: "desc" }, take: 1 },
      submissions: {
        select: {
          id: true,
          status: true,
          createdAt: true,
          versions: { select: { id: true } },
        },
      },
    },
    }),
    prisma.partner.count(),
  ]);

  const findings = await prisma.finding.findMany({
    where: { source: { in: ["RULE", "AI"] } },
    select: { versionId: true },
  });
  const findingsByVersion = new Map<string, number>();
  for (const f of findings) findingsByVersion.set(f.versionId, (findingsByVersion.get(f.versionId) ?? 0) + 1);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Partners</h1>
          <p className="text-xs text-slate-500">
            {query
              ? `${partners.length} of ${totalPartners} matching “${query}”`
              : "Everyone who can send us an ad. A partner without an intake link has no way in except email."}
          </p>
        </div>
        <form method="GET" className="flex items-center gap-1.5">
          <input
            name="q"
            defaultValue={query}
            placeholder="Search partners…"
            className="w-56 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-slate-400"
          />
          {query ? (
            <Link
              href="/partners"
              className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-600 transition hover:border-slate-400 hover:text-slate-900"
            >
              Clear
            </Link>
          ) : null}
        </form>
      </div>

      {partners.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-white px-5 py-10 text-center text-sm text-slate-500">
          No partner matches “{query}”.
        </p>
      ) : null}

      <ul className="space-y-3">
        {partners.map((p) => {
          const total = p.submissions.length;
          const findingCount = p.submissions.reduce(
            (n, s) => n + s.versions.reduce((m, v) => m + (findingsByVersion.get(v.id) ?? 0), 0),
            0,
          );
          const perAd = total ? findingCount / total : 0;
          const decided = p.submissions.filter((s) => ["APPROVED", "REJECTED"].includes(s.status));
          const approved = decided.filter((s) => s.status === "APPROVED").length;
          const avgVersions = total
            ? p.submissions.reduce((n, s) => n + s.versions.length, 0) / total
            : 0;
          const last = p.submissions.reduce<Date | null>(
            (acc, s) => (!acc || s.createdAt > acc ? s.createdAt : acc),
            null,
          );
          const tone =
            p.trustScore >= 70 ? "bg-emerald-500" : p.trustScore >= 40 ? "bg-amber-400" : "bg-rose-500";
          // Below about five pieces of evidence the score is shrunk hard
          // toward neutral, so say so rather than presenting a confident
          // number built on one decision.
          const thin = total < 5;

          return (
            <li key={p.id} className="rounded-lg border border-slate-200 bg-white px-5 py-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-slate-900">{p.name}</h2>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {total} ad{total === 1 ? "" : "s"} submitted
                    {last ? ` · last one ${relativeTime(last)}` : " · nothing yet"}
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
                      <div className={`h-full rounded-full ${tone}`} style={{ width: `${p.trustScore}%` }} />
                    </div>
                    <span className="tnum text-[11px] text-slate-500">trust {p.trustScore}/100</span>
                    {thin ? (
                      <span
                        className="text-[10px] text-slate-400"
                        title="Scores are pulled toward 50 until there is enough history to justify a confident number."
                      >
                        thin history
                      </span>
                    ) : null}
                    <Link
                      href={`/queue?stage=all&partner=${p.id}`}
                      className="text-[11px] text-slate-400 underline underline-offset-2 hover:text-slate-800"
                    >
                      see their ads
                    </Link>
                  </div>

                  {/* The inputs, not just the output. A trust number a manager
                      cannot interrogate is a number they will not act on. */}
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                    <span>
                      <span className={perAd >= 5 ? "font-medium text-rose-600" : "font-medium text-slate-700"}>
                        {perAd.toFixed(1)}
                      </span>{" "}
                      findings per ad
                    </span>
                    <span>
                      <span
                        className={avgVersions >= 2 ? "font-medium text-amber-700" : "font-medium text-slate-700"}
                      >
                        {avgVersions.toFixed(1)}
                      </span>{" "}
                      versions per ad
                    </span>
                    <span>
                      <span className="font-medium text-slate-700">
                        {decided.length ? `${approved}/${decided.length}` : "—"}
                      </span>{" "}
                      approved
                    </span>
                  </div>
                </div>

                <div className="w-full max-w-sm">
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    Intake link
                  </p>
                  <IntakeLinkPanel
                    partnerId={p.id}
                    existing={
                      p.intakeLinks[0]
                        ? {
                            token: p.intakeLinks[0].token,
                            expiresAt: p.intakeLinks[0].expiresAt.toISOString(),
                            useCount: p.intakeLinks[0].useCount,
                          }
                        : null
                    }
                  />
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

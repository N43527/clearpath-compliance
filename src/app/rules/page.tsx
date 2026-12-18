import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Badge, Card, CardHeader, Metric } from "@/components/ui";
import { Explainer } from "@/components/Explainer";
import { CHANNEL_LABEL, PRODUCT_LABEL, SEVERITY_CLASS } from "@/lib/format";
import { SEVERITY_ORDER } from "@/lib/rules";

export const dynamic = "force-dynamic";

/**
 * The published rule library.
 *
 * Partners can see this, which is the point. Most rejected affiliate creative is
 * not malicious — the partner did not know an advertised rate has to be an APR.
 * Publishing the rules with their citations moves work left: the partner fixes
 * it before submitting, and the reviewer never sees it. That is a throughput
 * gain that does not consume any reviewer time at all.
 */
export default async function Rules({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/signin");
  // Analytics links here by code, so a finding count can be traced to the rule
  // that produced it without hunting through twenty-one entries.
  const { code } = await searchParams;

  const [rules, findingStats] = await Promise.all([
    prisma.rule.findMany({ orderBy: { code: "asc" } }),
    prisma.finding.groupBy({ by: ["ruleId", "status"], _count: true }),
  ]);

  // How often each rule fires, and how often a reviewer disagreed with it. A
  // rule with a high dismissal rate is a rule that needs rewriting — this table
  // is how you find it.
  const stats = new Map<string, { fired: number; dismissed: number }>();
  for (const f of findingStats) {
    if (!f.ruleId) continue;
    const cur = stats.get(f.ruleId) ?? { fired: 0, dismissed: 0 };
    cur.fired += f._count;
    if (f.status === "DISMISSED") cur.dismissed += f._count;
    stats.set(f.ruleId, cur);
  }

  const sorted = [...rules].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.code.localeCompare(b.code),
  );
  const deterministic = rules.filter((r) => r.deterministic).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Rule library</h1>
        <p className="mt-0.5 max-w-3xl text-sm text-slate-500">
          Every check the pre-screen runs, with its citation. Partners can read this before submitting — a creative
          that satisfies these rarely needs a second round.
        </p>
      </div>

      <Explainer title="Why this page is public to partners">
        Most rejected affiliate creative is not malicious &mdash; the partner did not know that an advertised rate
        has to be stated as an APR. Publishing the rules with their citations lets them fix it before submitting,
        so the reviewer never sees it at all. <span className="font-medium">Deterministic</span> rules are
        objective and run free; <span className="font-medium">judgment</span> rules are assessed by the AI screen.
        The <span className="font-medium">% dismissed</span> figure is how a bad rule gets caught: a check
        reviewers keep overriding needs rewriting, not enforcing.
      </Explainer>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Metric label="Rules" value={rules.length} />
        <Metric label="Deterministic" value={deterministic} hint="Objective, run free" />
        <Metric label="Judgment" value={rules.length - deterministic} hint="Assessed by the AI screen" />
        <Metric label="Blockers" value={rules.filter((r) => r.severity === "BLOCKER").length} tone="bad" />
      </div>

      <Card>
        <CardHeader title="Checks" subtitle="Ordered by severity" />
        <ul className="divide-y divide-slate-100">
          {sorted.map((r) => {
            const st = stats.get(r.id);
            const dismissRate = st && st.fired > 0 ? Math.round((st.dismissed / st.fired) * 100) : null;
            return (
              <li
                key={r.id}
                id={r.code}
                className={`scroll-mt-20 px-5 py-4 ${
                  code === r.code ? "bg-amber-50 ring-1 ring-inset ring-amber-200" : ""
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge className={`${SEVERITY_CLASS[r.severity]} ring-transparent`}>{r.severity}</Badge>
                  <span className="text-sm font-medium text-slate-900">{r.title}</span>
                  <Badge className={r.deterministic ? "bg-sky-50 text-sky-700 ring-sky-200" : "bg-violet-50 text-violet-700 ring-violet-200"}>
                    {r.deterministic ? "Deterministic" : "Judgment"}
                  </Badge>
                  {st ? (
                    <span className="text-[11px] text-slate-500">
                      fired {st.fired}×
                      {dismissRate !== null && st.fired >= 2 ? (
                        <span className={dismissRate > 30 ? " text-amber-600" : ""}>
                          {" "}· {dismissRate}% dismissed
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 font-mono text-[11px] text-slate-500">
                  {r.code} · {r.citation}
                </p>
                <p className="mt-2 max-w-3xl text-sm text-slate-700">{r.guidance}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {r.productTypes.map((p) => (
                    <Badge key={p} className="bg-slate-50 text-slate-600 ring-slate-200">{PRODUCT_LABEL[p]}</Badge>
                  ))}
                  {r.channels.length === 6 ? (
                    <Badge className="bg-slate-50 text-slate-500 ring-slate-200">All channels</Badge>
                  ) : (
                    r.channels.map((c) => (
                      <Badge key={c} className="bg-slate-50 text-slate-500 ring-slate-200">{CHANNEL_LABEL[c]}</Badge>
                    ))
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}

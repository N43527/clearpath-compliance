import { redirect } from "next/navigation";
import { auth } from "@/auth";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { Badge, Card, CardHeader, Metric } from "@/components/ui";
import { Explainer } from "@/components/Explainer";
import {
  ChartFrame,
  PartnerQualityChart,
  RoundsChart,
  SourceSplitChart,
  ThroughputChart,
  TimeSplitChart,
} from "@/components/charts";
import { SEVERITY_CLASS, relativeTime } from "@/lib/format";

export const dynamic = "force-dynamic";

/**
 * Throughput analytics.
 *
 * The brief said the review process bottlenecks growth. A product that claims
 * to fix a bottleneck has to be able to show whether it did — so these are the
 * numbers that would actually settle that argument, not vanity counts.
 *
 * Queue latency is separated from review time on purpose. They have different
 * fixes: latency is a staffing and routing problem, review time is a tooling
 * problem. Reporting one combined cycle time hides which one you have.
 */
export default async function Analytics() {
  const session = await auth();
  if (!session?.user) redirect("/signin");
  if (!["MANAGER", "ADMIN"].includes(session.user.role)) redirect("/queue");

  const [submissions, findings, partners, reviewers, recentAudit] = await Promise.all([
    prisma.submission.findMany({
      include: { versions: { select: { id: true, versionNo: true } }, partner: { select: { name: true } } },
    }),
    prisma.finding.findMany({ include: { rule: true } }),
    prisma.partner.findMany({ include: { _count: { select: { submissions: true } } }, orderBy: { trustScore: "asc" } }),
    prisma.user.findMany({
      where: { role: { in: ["REVIEWER", "MANAGER"] } },
      include: { _count: { select: { assigned: true, reviews: true } } },
    }),
    prisma.auditEvent.findMany({
      orderBy: { createdAt: "desc" },
      take: 12,
      include: { actor: true, submission: { select: { reference: true } } },
    }),
  ]);

  const decided = submissions.filter((s) => s.decidedAt);
  // Durations are clamped at zero. A negative latency means a timestamp is
  // wrong, not that a reviewer answered before the submission arrived, and
  // averaging the negative silently flatters every other number in the row.
  const nonNegative = (ms: number) => Math.max(0, ms) / 3_600_000;
  const latencies = submissions
    .filter((s) => s.firstTouchAt)
    .map((s) => nonNegative(s.firstTouchAt!.getTime() - s.createdAt.getTime()));
  const cycles = decided.map((s) => nonNegative(s.decidedAt!.getTime() - s.createdAt.getTime()));

  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const fmtH = (h: number | null) => (h === null ? "—" : h < 1 ? `${Math.round(h * 60)}m` : `${h.toFixed(1)}h`);

  const autoFlagged = submissions.filter((s) => {
    const ids = s.versions.map((v) => v.id);
    return findings.some((f) => ids.includes(f.versionId));
  }).length;

  const dismissed = findings.filter((f) => f.status === "DISMISSED").length;
  const machineFindings = findings.filter((f) => f.source !== "REVIEWER");
  const precision =
    machineFindings.length > 0
      ? Math.round(((machineFindings.length - dismissed) / machineFindings.length) * 100)
      : null;

  // Which rules fire most. This is the list a marketing lead should fix at the
  // source — every repeat finding is a round-trip that did not have to happen.
  const byRule = new Map<string, { title: string; severity: string; count: number }>();
  for (const f of findings) {
    const key = f.rule?.code ?? "AD_HOC";
    const cur = byRule.get(key) ?? {
      title: f.rule?.title ?? f.title,
      severity: f.severity,
      count: 0,
    };
    cur.count += 1;
    byRule.set(key, cur);
  }
  const topRules = [...byRule.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, 8);

  const firstPass = decided.filter((s) => s.versions.length === 1 && s.status === "APPROVED").length;
  const firstPassRate = decided.length ? Math.round((firstPass / decided.length) * 100) : null;

  // ---------------------------------------------------------------- charts

  // Intake against output, last 7 days. The question it answers is whether
  // the team is keeping up: bars that diverge mean the backlog is growing
  // regardless of how good the individual numbers look.
  const dayKey = (d: Date) => d.toISOString().slice(0, 10);
  const today = new Date();
  const lastDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today);
    d.setDate(d.getDate() - (6 - i));
    return d;
  });
  const throughput = lastDays.map((d) => ({
    label: d.toLocaleDateString(undefined, { weekday: "narrow" }),
    submitted: submissions.filter((s) => dayKey(s.createdAt) === dayKey(d)).length,
    decided: submissions.filter((s) => s.decidedAt && dayKey(s.decidedAt) === dayKey(d)).length,
  }));

  // Waiting versus working. Different problems, different fixes, and a single
  // cycle-time figure hides which one you have.
  const avgWait = avg(latencies) ?? 0;
  const avgWork = Math.max(0, (avg(cycles) ?? 0) - avgWait);

  // Rework. First-pass approvals are the cheap ones; anything past three
  // versions means the feedback loop is not landing.
  const rounds = [
    {
      label: "First pass",
      count: decided.filter((s) => s.versions.length === 1).length,
      hint: "Approved or rejected without a revision",
    },
    {
      label: "One revision",
      count: decided.filter((s) => s.versions.length === 2).length,
      hint: "One round trip with the partner",
    },
    {
      label: "Two or more",
      count: decided.filter((s) => s.versions.length >= 3).length,
      hint: "Repeated round trips — worth asking why",
    },
  ];

  // Findings per submission by partner. One bad affiliate costs more reviewer
  // time than a dozen clean ones, and that is a relationship problem rather
  // than a queue problem.
  const versionOwner = new Map<string, string>();
  for (const s of submissions) for (const v of s.versions) versionOwner.set(v.id, s.partner.name);
  const perPartner = new Map<string, { findings: number; subs: number }>();
  for (const s of submissions) {
    const e = perPartner.get(s.partner.name) ?? { findings: 0, subs: 0 };
    e.subs += 1;
    perPartner.set(s.partner.name, e);
  }
  for (const f of findings) {
    const name = versionOwner.get(f.versionId);
    if (!name) continue;
    const e = perPartner.get(name);
    if (e) e.findings += 1;
  }
  const partnerQuality = [...perPartner.entries()]
    .map(([name, e]) => ({
      name,
      submissions: e.subs,
      perSubmission: e.subs ? e.findings / e.subs : 0,
      trust: partners.find((p) => p.name === name)?.trustScore ?? 0,
    }))
    .sort((a, b) => b.perSubmission - a.perSubmission);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Throughput</h1>
        <p className="mt-0.5 max-w-3xl text-sm text-slate-500">
          Queue latency and review time are tracked separately: latency is a routing problem, review time is a tooling
          problem, and a single cycle-time number hides which one you have.
        </p>
      </div>

      <Explainer title="What to read here">
        The brief was that review bottlenecks growth, so these are the numbers that would settle whether it still
        does. <span className="font-medium">Queue latency</span> is how long work waits for a human &mdash; a
        staffing and routing problem. <span className="font-medium">Cycle time</span> is the whole journey to a
        decision. <span className="font-medium">Precision</span> is the share of automated findings a reviewer did
        not throw out: if it drops, reviewers stop trusting the screen and the throughput gain goes with it.{" "}
        <span className="font-medium">First-pass approval</span> is the one to actually optimise &mdash; every
        revision is a round trip that did not have to happen.
      </Explainer>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Metric label="Submissions" value={submissions.length} hint={`${decided.length} decided`} />
        <Metric label="Avg queue latency" value={fmtH(avg(latencies))} hint="Submitted → first human" tone="warn" />
        <Metric label="Avg cycle time" value={fmtH(avg(cycles))} hint="Submitted → decision" />
        <Metric
          label="First-pass approval"
          value={firstPassRate === null ? "—" : `${firstPassRate}%`}
          hint="Approved without a revision"
          tone={firstPassRate !== null && firstPassRate >= 50 ? "good" : "warn"}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <ChartFrame
          title="Intake vs output"
          insight="If the blue bars outrun the green ones the backlog is growing, whatever the averages say. This is the hiring question."
        >
          <ThroughputChart days={throughput} />
        </ChartFrame>

        <ChartFrame
          title="Where the time goes"
          insight="Waiting for a human is a routing and staffing problem. Time under review is a tooling problem. One cycle-time number hides which you have."
        >
          <TimeSplitChart waitingH={avgWait} workingH={avgWork} />
        </ChartFrame>

        <ChartFrame
          title="Rounds to a decision"
          insight="Every revision is a round trip that did not have to happen. Moving work into the first bar is what the pre-screen and the partner tools are for."
        >
          <RoundsChart buckets={rounds} />
        </ChartFrame>

        <ChartFrame
          title="Findings per ad, by partner"
          insight="One partner shipping bad copy costs more reviewer time than a dozen clean ones. That is a conversation to have, not a queue to work harder."
        >
          <PartnerQualityChart partners={partnerQuality} />
        </ChartFrame>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <ChartFrame
          title="Where findings come from"
          insight="The system marking its own homework. Anything a reviewer had to raise by hand is something both screens missed — if that slice grows, the rule library has a gap."
        >
          <SourceSplitChart
            rule={findings.filter((f) => f.source === "RULE").length}
            ai={findings.filter((f) => f.source === "AI").length}
            reviewer={findings.filter((f) => f.source === "REVIEWER").length}
          />
        </ChartFrame>

        <Card>
          <CardHeader
            title="Pre-screen effectiveness"
            subtitle="Does the machine screen earn the reviewer's trust?"
          />
          <dl className="divide-y divide-slate-100 text-sm">
            <Row label="Submissions auto-flagged" value={`${autoFlagged} of ${submissions.length}`} />
            <Row label="Machine findings raised" value={machineFindings.length} />
            <Row
              label="Precision"
              value={precision === null ? "—" : `${precision}%`}
              hint="Share of machine findings a reviewer did not dismiss"
              tone={precision !== null && precision < 70 ? "bad" : "good"}
            />
            <Row label="Dismissed as false positive" value={dismissed} />
            <Row label="Findings raised by reviewers" value={findings.filter((f) => f.source === "REVIEWER").length} hint="What the screens missed" />
          </dl>
        </Card>

        <Card>
          <CardHeader title="Most frequent findings" subtitle="Fix these at the source" />
          <ul className="divide-y divide-slate-100">
            {topRules.map(([code, r]) => {
              // AD_HOC is not a rule — it is the bucket for findings a reviewer
              // wrote by hand, which is why it has no citation to link to.
              const adHoc = code === "AD_HOC";
              const body = (
                <>
                  <Badge className={`${SEVERITY_CLASS[r.severity as "BLOCKER"]} ring-transparent shrink-0`}>
                    {r.severity}
                  </Badge>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-slate-800">{r.title}</p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {adHoc ? "raised by a reviewer — no rule" : code}
                    </p>
                  </div>
                  {/* Both slots are fixed width and always present. The
                      ad-hoc row has nowhere to link, and without a reserved
                      slot its count slid right and broke the column. */}
                  <span className="tnum w-6 shrink-0 text-right text-sm font-semibold text-slate-900">
                    {r.count}
                  </span>
                  <span
                    aria-hidden
                    className={`w-3 shrink-0 text-center text-base leading-none ${
                      adHoc ? "text-transparent" : "text-slate-400"
                    }`}
                  >
                    ›
                  </span>
                </>
              );
              return (
                <li key={code}>
                  {adHoc ? (
                    <div className="flex items-center gap-3 px-5 py-2.5">{body}</div>
                  ) : (
                    <Link
                      href={`/rules?code=${code}#${code}`}
                      className="flex items-center gap-3 px-5 py-2.5 transition hover:bg-slate-50"
                      title="Open this rule in the library"
                    >
                      {body}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>

        <Card>
          <CardHeader title="Partners" subtitle="Trust score drives how much scrutiny a submission gets" />
          <ul className="divide-y divide-slate-100">
            {partners.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-5 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-slate-800">{p.name}</p>
                  <p className="text-[11px] text-slate-500">{p._count.submissions} submission(s)</p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full rounded-full ${p.trustScore >= 70 ? "bg-emerald-500" : p.trustScore >= 40 ? "bg-amber-400" : "bg-rose-500"}`}
                      style={{ width: `${p.trustScore}%` }}
                    />
                  </div>
                  <span className="tnum w-8 text-right text-xs text-slate-600">{p.trustScore}</span>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader
            title="Reviewer load"
            subtitle="Open is what they hold right now; reviews is every call they have made"
          />
          <ul className="divide-y divide-slate-100">
            {reviewers.map((r) => {
              // "Assigned" was ambiguous: five assigned beside four decided
              // reads as though one is a subset of the other. These count
              // different things, so they are labelled as different things.
              //
              // Not "resolved" either: the count includes request-changes,
              // which is precisely the case where nothing was resolved. It
              // counts reviews written, so it says reviews.
              //
              // No load bar either — scaled against the busiest reviewer, two
              // open items rendered as a full-width bar, which reads as an
              // emergency rather than a quiet morning. At this volume the
              // numbers alone are both clearer and more honest.
              const open = submissions.filter(
                (s) => s.assignedToId === r.id && !["APPROVED", "REJECTED", "WITHDRAWN"].includes(s.status),
              ).length;
              return (
                <li key={r.id} className="flex items-center gap-3 px-5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-slate-800">{r.name ?? r.email}</p>
                    <p className="text-[11px] text-slate-400">{r.role.toLowerCase()}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="tnum text-sm font-semibold text-slate-900">{open}</p>
                    <p className="text-[10px] text-slate-400">open now</p>
                  </div>
                  <div className="w-px self-stretch bg-slate-100" />
                  <div className="shrink-0 text-right">
                    <p className="tnum text-sm font-semibold text-slate-700">{r._count.reviews}</p>
                    <p className="text-[10px] text-slate-400">reviews</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>

      <Card>
        <CardHeader title="Recent activity" subtitle="Append-only audit events across every submission" />
        <ul className="divide-y divide-slate-100">
          {recentAudit.map((e) => (
            <li key={e.id} className="flex items-start gap-3 px-5 py-2.5 text-xs">
              <span className="w-28 shrink-0 font-medium text-slate-700">
                {e.action.replace(/_/g, " ").toLowerCase()}
              </span>
              <span className="w-16 shrink-0 text-slate-500">{e.submission?.reference ?? "—"}</span>
              <span className="min-w-0 flex-1 text-slate-600">{e.summary}</span>
              <span className="shrink-0 text-slate-400">{relativeTime(e.createdAt)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function Row({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: "default" | "good" | "bad";
}) {
  const toneClass = { default: "text-slate-900", good: "text-emerald-600", bad: "text-rose-600" }[tone];
  return (
    <div className="flex items-start justify-between gap-4 px-5 py-2.5">
      <div>
        <dt className="text-sm text-slate-700">{label}</dt>
        {hint ? <p className="mt-0.5 text-[11px] text-slate-500">{hint}</p> : null}
      </div>
      <dd className={`tnum shrink-0 text-sm font-medium ${toneClass}`}>{value}</dd>
    </div>
  );
}

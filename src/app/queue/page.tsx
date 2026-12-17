import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Badge, Card, CardHeader, EmptyState, LinkButton, Metric, RiskBar } from "@/components/ui";
import {
  CHANNEL_LABEL,
  PRODUCT_LABEL,
  STATUS_CLASS,
  STATUS_LABEL,
  isOverdue,
  relativeTime,
} from "@/lib/format";

export const dynamic = "force-dynamic";

/**
 * The queue.
 *
 * Ordering is the product decision here. The Excel process ordered by whatever
 * row the email landed on. This orders by what a reviewer should look at next:
 * anything overdue first, then expedited work, then highest machine-assessed
 * risk, then oldest. Risk before age is deliberate — a clean submission waiting
 * two days costs less than a blocker shipping today.
 */
export default async function Queue({
  searchParams,
}: {
  searchParams: Promise<{ mine?: string; status?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/signin");
  if (session.user.role === "PARTNER") redirect("/submissions");

  const { mine, status } = await searchParams;
  const onlyMine = mine === "1";

  const where = {
    status: status
      ? { equals: status as never }
      : { in: ["SUBMITTED", "SCREENING", "IN_REVIEW", "CHANGES_REQUESTED"] as never },
    ...(onlyMine ? { assignedToId: session.user.id } : {}),
  };

  const [submissions, counts] = await Promise.all([
    prisma.submission.findMany({
      where,
      include: {
        partner: true,
        assignedTo: true,
        versions: {
          orderBy: { versionNo: "desc" },
          take: 1,
          include: { findings: { where: { status: { in: ["OPEN", "ACCEPTED"] } } } },
        },
      },
      take: 100,
    }),
    prisma.submission.groupBy({ by: ["status"], _count: true }),
  ]);

  const rows = submissions
    .map((s) => {
      const v = s.versions[0];
      const findings = v?.findings ?? [];
      return {
        s,
        v,
        risk: v?.aiRiskScore ?? null,
        blockers: findings.filter((f) => f.severity === "BLOCKER").length,
        findingCount: findings.length,
        overdue: isOverdue(s.dueAt, s.status),
      };
    })
    .sort((a, b) => {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
      if (a.s.priority !== b.s.priority) return a.s.priority - b.s.priority;
      if ((b.risk ?? -1) !== (a.risk ?? -1)) return (b.risk ?? -1) - (a.risk ?? -1);
      return a.s.createdAt.getTime() - b.s.createdAt.getTime();
    });

  const byStatus = Object.fromEntries(counts.map((c) => [c.status, c._count]));
  const open = rows.length;
  const overdueCount = rows.filter((r) => r.overdue).length;
  const blockerCount = rows.reduce((n, r) => n + r.blockers, 0);
  const unassigned = rows.filter((r) => !r.s.assignedToId).length;

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Review queue</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Ordered by what to look at next: overdue, then expedited, then risk.
          </p>
        </div>
        <LinkButton href="/submissions/new">New submission</LinkButton>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Metric label="Open" value={open} hint={`${unassigned} unassigned`} />
        <Metric
          label="Overdue"
          value={overdueCount}
          tone={overdueCount > 0 ? "bad" : "good"}
          hint="Past SLA"
        />
        <Metric
          label="Open blockers"
          value={blockerCount}
          tone={blockerCount > 0 ? "warn" : "good"}
          hint="Cannot ship"
        />
        <Metric label="Approved" value={byStatus["APPROVED"] ?? 0} tone="good" hint="All time" />
      </div>

      <Card>
        <CardHeader
          title="Submissions"
          subtitle={onlyMine ? "Assigned to you" : "All open work"}
          action={
            <div className="flex gap-1">
              <Link
                href="/queue"
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${!onlyMine ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
              >
                All
              </Link>
              <Link
                href="/queue?mine=1"
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${onlyMine ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
              >
                Mine
              </Link>
            </div>
          }
        />
        {rows.length === 0 ? (
          <EmptyState title="Nothing in the queue" body="Every open submission has been dealt with." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-2 font-medium">Ref</th>
                  <th className="px-3 py-2 font-medium">Title</th>
                  <th className="px-3 py-2 font-medium">Partner</th>
                  <th className="px-3 py-2 font-medium">Product / channel</th>
                  <th className="px-3 py-2 font-medium">Risk</th>
                  <th className="px-3 py-2 font-medium">Findings</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Owner</th>
                  <th className="px-5 py-2 font-medium">Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map(({ s, risk, blockers, findingCount, overdue }) => (
                  <tr key={s.id} className="transition hover:bg-slate-50">
                    <td className="whitespace-nowrap px-5 py-2.5">
                      <Link href={`/submissions/${s.id}`} className="font-medium text-slate-900 hover:underline">
                        {s.reference}
                      </Link>
                      {s.priority === 1 ? (
                        <Badge className="ml-1.5 bg-rose-50 text-rose-700 ring-rose-200">Expedite</Badge>
                      ) : null}
                    </td>
                    <td className="max-w-xs px-3 py-2.5">
                      <Link href={`/submissions/${s.id}`} className="block truncate text-slate-700 hover:underline">
                        {s.title}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">{s.partner.name}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs text-slate-600">
                      {PRODUCT_LABEL[s.productType]}
                      <span className="text-slate-400"> · </span>
                      {CHANNEL_LABEL[s.channel]}
                    </td>
                    <td className="px-3 py-2.5"><RiskBar score={risk} /></td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {findingCount === 0 ? (
                        <span className="text-xs text-emerald-600">Clean</span>
                      ) : (
                        <span className="text-xs text-slate-600">
                          {findingCount}
                          {blockers > 0 ? (
                            <Badge className="ml-1.5 bg-rose-600 text-white ring-rose-600">
                              {blockers} blocker{blockers > 1 ? "s" : ""}
                            </Badge>
                          ) : null}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <Badge className={STATUS_CLASS[s.status]}>{STATUS_LABEL[s.status]}</Badge>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs text-slate-600">
                      {s.assignedTo?.name ?? <span className="text-slate-400">Unassigned</span>}
                    </td>
                    <td className="whitespace-nowrap px-5 py-2.5 text-xs">
                      <span className={overdue ? "font-medium text-rose-600" : "text-slate-500"}>
                        {relativeTime(s.dueAt)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

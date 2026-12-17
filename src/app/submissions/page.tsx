import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Badge, Card, CardHeader, EmptyState, LinkButton, Metric, RiskBar } from "@/components/ui";
import { CHANNEL_LABEL, PRODUCT_LABEL, STATUS_CLASS, STATUS_LABEL, relativeTime } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Submissions() {
  const session = await auth();
  if (!session?.user) redirect("/signin");
  const me = session.user;
  const isStaff = me.role !== "PARTNER";

  const submissions = await prisma.submission.findMany({
    where: isStaff ? {} : { partnerId: me.partnerId ?? "__none__" },
    orderBy: { createdAt: "desc" },
    include: {
      partner: true,
      versions: {
        orderBy: { versionNo: "desc" },
        take: 1,
        include: { findings: { where: { status: { in: ["OPEN", "ACCEPTED"] } } } },
      },
    },
    take: 200,
  });

  const counts = {
    total: submissions.length,
    approved: submissions.filter((s) => s.status === "APPROVED").length,
    changes: submissions.filter((s) => s.status === "CHANGES_REQUESTED").length,
    pending: submissions.filter((s) => ["SUBMITTED", "SCREENING", "IN_REVIEW"].includes(s.status)).length,
  };

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            {isStaff ? "All submissions" : "Your submissions"}
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            {isStaff ? "Every creative submitted for review." : "Creatives you have submitted to ClearPath."}
          </p>
        </div>
        <LinkButton href="/submissions/new">New submission</LinkButton>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Metric label="Total" value={counts.total} />
        <Metric label="In review" value={counts.pending} tone="warn" />
        <Metric label="Changes requested" value={counts.changes} />
        <Metric label="Approved" value={counts.approved} tone="good" />
      </div>

      <Card>
        <CardHeader title="Submissions" />
        {submissions.length === 0 ? (
          <EmptyState
            title="No submissions yet"
            body="Submit a creative and the automated pre-screen will run immediately."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-2 font-medium">Ref</th>
                  <th className="px-3 py-2 font-medium">Title</th>
                  {isStaff ? <th className="px-3 py-2 font-medium">Partner</th> : null}
                  <th className="px-3 py-2 font-medium">Product / channel</th>
                  <th className="px-3 py-2 font-medium">Risk</th>
                  <th className="px-3 py-2 font-medium">Open findings</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-5 py-2 font-medium">Submitted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {submissions.map((s) => {
                  const v = s.versions[0];
                  const open = v?.findings.length ?? 0;
                  const blockers = v?.findings.filter((f) => f.severity === "BLOCKER").length ?? 0;
                  return (
                    <tr key={s.id} className="transition hover:bg-slate-50">
                      <td className="whitespace-nowrap px-5 py-2.5">
                        <Link href={`/submissions/${s.id}`} className="font-medium text-slate-900 hover:underline">
                          {s.reference}
                        </Link>
                      </td>
                      <td className="max-w-xs px-3 py-2.5">
                        <Link href={`/submissions/${s.id}`} className="block truncate text-slate-700 hover:underline">
                          {s.title}
                        </Link>
                      </td>
                      {isStaff ? (
                        <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">{s.partner.name}</td>
                      ) : null}
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs text-slate-600">
                        {PRODUCT_LABEL[s.productType]}
                        <span className="text-slate-400"> · </span>
                        {CHANNEL_LABEL[s.channel]}
                      </td>
                      <td className="px-3 py-2.5"><RiskBar score={v?.aiRiskScore ?? null} /></td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs">
                        {open === 0 ? (
                          <span className="text-emerald-600">Clean</span>
                        ) : (
                          <span className="text-slate-600">
                            {open}
                            {blockers > 0 ? (
                              <Badge className="ml-1.5 bg-rose-600 text-white ring-rose-600">{blockers}</Badge>
                            ) : null}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <Badge className={STATUS_CLASS[s.status]}>{STATUS_LABEL[s.status]}</Badge>
                      </td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-xs text-slate-500">
                        {relativeTime(s.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

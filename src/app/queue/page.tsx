import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Badge, Card, CardHeader, EmptyState, LinkButton, Metric, RiskBar } from "@/components/ui";
import { Explainer } from "@/components/Explainer";
import { Tooltip } from "@/components/Tooltip";
import { OwnerSelect } from "@/components/OwnerSelect";
import {
  CHANNEL_LABEL,
  PRODUCT_LABEL,
  SEVERITY_CLASS,
  SOURCE_LABEL,
  STATUS_CLASS,
  STATUS_LABEL,
  isOverdue,
  relativeTime,
} from "@/lib/format";

export const dynamic = "force-dynamic";

type Sort = "due" | "risk" | "findings" | "created" | "ref";
type Dir = "asc" | "desc";

/**
 * The review queue.
 *
 * Default order is by SLA deadline. That is the honest default: the deadline is
 * a commitment the business made, and a queue that silently reorders around a
 * machine's risk opinion makes it hard for a reviewer to answer "why is this
 * one first?".
 *
 * Severity is exposed as a FILTER rather than folded into the sort. A reviewer
 * who wants to clear blockers first says so explicitly, and can see exactly
 * what they are looking at. Burying that in a sort weight would make the
 * ordering unexplainable, which is the problem the Excel process already had.
 */
export default async function Queue({
  searchParams,
}: {
  searchParams: Promise<{
    mine?: string;
    status?: string;
    blockers?: string;
    partner?: string;
    product?: string;
    channel?: string;
    sort?: string;
    dir?: string;
  }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/signin");
  if (session.user.role === "PARTNER") redirect("/submissions");

  const sp = await searchParams;
  const onlyMine = sp.mine === "1";
  const onlyBlockers = sp.blockers === "1";
  const sort = (["due", "risk", "findings", "created", "ref"].includes(sp.sort ?? "") ? sp.sort : "due") as Sort;
  const dir = (sp.dir === "desc" ? "desc" : "asc") as Dir;

  const OPEN_STATUSES = ["SUBMITTED", "SCREENING", "IN_REVIEW", "CHANGES_REQUESTED"];

  const [submissions, partners, approved, reviewers] = await Promise.all([
    prisma.submission.findMany({
      where: {
        status: sp.status ? ({ equals: sp.status } as never) : ({ in: OPEN_STATUSES } as never),
        ...(onlyMine ? { assignedToId: session.user.id } : {}),
        ...(sp.partner ? { partnerId: sp.partner } : {}),
        ...(sp.product ? ({ productType: sp.product } as never) : {}),
        ...(sp.channel ? ({ channel: sp.channel } as never) : {}),
      },
      include: {
        partner: true,
        assignedTo: true,
        versions: {
          orderBy: { versionNo: "desc" },
          take: 1,
          include: {
            findings: {
              where: { status: { in: ["OPEN", "ACCEPTED"] } },
              include: { rule: { select: { code: true, citation: true } } },
            },
          },
        },
      },
      take: 200,
    }),
    prisma.partner.findMany({ orderBy: { name: "asc" } }),
    prisma.submission.count({ where: { status: "APPROVED" } }),
    prisma.user.findMany({
      where: { role: { in: ["REVIEWER", "MANAGER"] } },
      select: { id: true, name: true, email: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const reviewerOptions = reviewers.map((r) => ({ id: r.id, label: r.name ?? r.email }));

  let rows = submissions.map((s) => {
    const v = s.versions[0];
    const findings = v?.findings ?? [];
    return {
      s,
      risk: v?.aiRiskScore ?? null,
      blockers: findings.filter((f) => f.severity === "BLOCKER").length,
      findingCount: findings.length,
      findings,
      aiSummary: v?.aiSummary ?? null,
      overdue: isOverdue(s.dueAt, s.status),
    };
  });

  if (onlyBlockers) rows = rows.filter((r) => r.blockers > 0);

  const mult = dir === "asc" ? 1 : -1;
  rows.sort((a, b) => {
    switch (sort) {
      case "risk":
        return ((a.risk ?? -1) - (b.risk ?? -1)) * mult;
      case "findings":
        return (a.findingCount - b.findingCount) * mult || (b.blockers - a.blockers);
      case "created":
        return (a.s.createdAt.getTime() - b.s.createdAt.getTime()) * mult;
      case "ref":
        return a.s.reference.localeCompare(b.s.reference) * mult;
      case "due":
      default: {
        // Anything without a deadline sorts last regardless of direction —
        // a missing due date is not "very soon".
        const av = a.s.dueAt?.getTime() ?? Number.POSITIVE_INFINITY;
        const bv = b.s.dueAt?.getTime() ?? Number.POSITIVE_INFINITY;
        if (av === bv) return a.s.reference.localeCompare(b.s.reference);
        if (!Number.isFinite(av)) return 1;
        if (!Number.isFinite(bv)) return -1;
        return (av - bv) * mult;
      }
    }
  });

  const open = rows.length;
  const overdueCount = rows.filter((r) => r.overdue).length;
  const blockerCount = rows.reduce((n, r) => n + r.blockers, 0);
  const unassigned = rows.filter((r) => !r.s.assignedToId).length;

  const qs = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { mine: sp.mine, status: sp.status, blockers: sp.blockers, partner: sp.partner, product: sp.product, channel: sp.channel, sort, dir, ...over };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    return `/queue?${p.toString()}`;
  };

  // Clicking the active column flips direction; a new column starts ascending.
  const sortHref = (col: Sort) => qs({ sort: col, dir: sort === col && dir === "asc" ? "desc" : "asc" });
  const caret = (col: Sort) => (sort === col ? (dir === "asc" ? " ↑" : " ↓") : "");

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Review queue</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Sorted by SLA deadline. Click any column to re-sort, or filter to a severity.
          </p>
        </div>
        <LinkButton href="/submissions/new">New submission</LinkButton>
      </div>

      <Explainer
        title="What this page is"
        steps={[
          {
            label: "Pick something to review",
            body: "Rows are sorted by SLA deadline. Click any column to re-sort, or use Blockers only to see what cannot ship.",
          },
          {
            label: "Open it and read the findings",
            body: "The automated screen has already run. Each finding cites the regulation it comes from and suggests a fix.",
          },
          {
            label: "Decide",
            body: "Approve, request changes, or reject. Approval is blocked while any BLOCKER finding is still open.",
          },
        ]}
      >
        You are a compliance reviewer at a consumer lender. Marketing and affiliate partners submit ad copy, and
        nothing runs until someone here clears it against advertising regulation. Every submission below has
        already been screened automatically, so your job is to judge the findings rather than hunt for them.{" "}
        <span className="font-medium text-sky-900">Risk</span> is a 0&ndash;100 estimate: above 70 means something
        objectively blocks shipping, 40&ndash;70 means a judgment call needs a human, below 40 is probably clean.
      </Explainer>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Metric label="Open" value={open} hint={`${unassigned} unassigned`} />
        <Metric label="Overdue" value={overdueCount} tone={overdueCount > 0 ? "bad" : "good"} hint="Past SLA" />
        <Metric label="Open blockers" value={blockerCount} tone={blockerCount > 0 ? "warn" : "good"} hint="Cannot ship" />
        <Metric label="Approved" value={approved} tone="good" hint="All time" />
      </div>

      <Card>
        <CardHeader
          title="Submissions"
          subtitle={
            [onlyMine && "assigned to you", onlyBlockers && "with blockers", sp.partner && "one partner"]
              .filter(Boolean)
              .join(" · ") || "All open work"
          }
          action={
            <div className="flex flex-wrap items-center gap-1">
              <Link href={qs({ mine: undefined })} className={pill(!onlyMine)}>All</Link>
              <Link href={qs({ mine: "1" })} className={pill(onlyMine)}>Mine</Link>
              <span className="mx-1 h-4 w-px bg-slate-200" />
              <Link href={qs({ blockers: onlyBlockers ? undefined : "1" })} className={pill(onlyBlockers)}>
                Blockers only
              </Link>
            </div>
          }
        />

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50/60 px-5 py-2.5">
          <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Filter</span>
          <Link href={qs({ status: undefined })} className={pill(!sp.status)}>Any status</Link>
          {["SUBMITTED", "IN_REVIEW", "CHANGES_REQUESTED", "APPROVED", "REJECTED"].map((st) => (
            <Link key={st} href={qs({ status: st })} className={pill(sp.status === st)}>
              {STATUS_LABEL[st as "APPROVED"]}
            </Link>
          ))}
          <span className="mx-1 h-4 w-px bg-slate-200" />
          <Link href={qs({ partner: undefined })} className={pill(!sp.partner)}>All partners</Link>
          {partners.map((p) => (
            <Link key={p.id} href={qs({ partner: p.id })} className={pill(sp.partner === p.id)}>
              {p.name.replace(/ (Media|Partners|Affiliates|In-House Marketing)$/, "")}
            </Link>
          ))}
        </div>

        {/* Active filters, with one-click removal. Clicking a facet in a row adds
            a filter, so there must be an equally obvious way to take it off. */}
        {(sp.product || sp.channel || sp.partner || sp.status || onlyBlockers || onlyMine) ? (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-white px-5 py-2">
            <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Active</span>
            {onlyMine ? <Chip href={qs({ mine: undefined })}>Assigned to me</Chip> : null}
            {onlyBlockers ? <Chip href={qs({ blockers: undefined })}>Has blockers</Chip> : null}
            {sp.status ? <Chip href={qs({ status: undefined })}>{STATUS_LABEL[sp.status as "APPROVED"]}</Chip> : null}
            {sp.product ? <Chip href={qs({ product: undefined })}>{PRODUCT_LABEL[sp.product as "PERSONAL_LOAN"]}</Chip> : null}
            {sp.channel ? <Chip href={qs({ channel: undefined })}>{CHANNEL_LABEL[sp.channel as "EMAIL"]}</Chip> : null}
            {sp.partner ? (
              <Chip href={qs({ partner: undefined })}>
                {partners.find((p) => p.id === sp.partner)?.name ?? "Partner"}
              </Chip>
            ) : null}
            <Link href="/queue" className="ml-1 text-[11px] text-slate-500 underline underline-offset-2 hover:text-slate-800">
              Clear all
            </Link>
          </div>
        ) : null}

        {/* min-height holds the card's footprint steady when a filter empties the
            table, so the page does not jump as you click between filters. */}
        <div className="min-h-[420px]">
        {rows.length === 0 ? (
          <EmptyState title="Nothing matches" body="Clear a filter, or every open submission has been dealt with." />
        ) : (
          <div className="max-lg:overflow-x-auto">
            <table className="w-full min-w-[920px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500">
                  <Th href={sortHref("ref")}>Ref{caret("ref")}</Th>
                  <Th>Title</Th>
                  <Th>Partner</Th>
                  <Th href={sortHref("risk")}>Risk{caret("risk")}</Th>
                  <Th href={sortHref("findings")}>Findings{caret("findings")}</Th>
                  <Th>Status</Th>
                  <Th>Owner</Th>
                  <Th href={sortHref("due")} className="pr-5">Due{caret("due")}</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map(({ s, risk, blockers, findingCount, findings, aiSummary, overdue }) => {
                  const bySource = {
                    RULE: findings.filter((f) => f.source === "RULE"),
                    AI: findings.filter((f) => f.source === "AI"),
                    REVIEWER: findings.filter((f) => f.source === "REVIEWER"),
                  };
                  return (
                    <tr key={s.id} className="transition hover:bg-slate-50">
                      <td className="whitespace-nowrap py-2.5 pl-5 pr-3">
                        <Link href={`/submissions/${s.id}`} className="font-medium text-slate-900 hover:underline">
                          {s.reference}
                        </Link>
                        {s.priority === 1 ? (
                          <Badge className="ml-1.5 bg-rose-50 text-rose-700 ring-rose-200">Expedite</Badge>
                        ) : null}
                      </td>

                      <td className="max-w-[220px] px-3 py-2.5">
                        <Link href={`/submissions/${s.id}`} className="block truncate text-slate-700 hover:underline">
                          {s.title}
                        </Link>
                        {/* Clicking a facet filters by it — the fastest way to say
                            "show me every mortgage ad" is to click one. */}
                        <span className="block truncate text-[11px]">
                          <Link
                            href={qs({ product: sp.product === s.productType ? undefined : s.productType })}
                            className={`rounded px-1 -ml-1 transition hover:bg-slate-200/70 ${sp.product === s.productType ? "bg-slate-900 text-white hover:bg-slate-800" : "text-slate-400"}`}
                          >
                            {PRODUCT_LABEL[s.productType]}
                          </Link>
                          <span className="text-slate-300"> · </span>
                          <Link
                            href={qs({ channel: sp.channel === s.channel ? undefined : s.channel })}
                            className={`rounded px-1 transition hover:bg-slate-200/70 ${sp.channel === s.channel ? "bg-slate-900 text-white hover:bg-slate-800" : "text-slate-400"}`}
                          >
                            {CHANNEL_LABEL[s.channel]}
                          </Link>
                        </span>
                      </td>

                      <td className="max-w-[140px] px-3 py-2.5">
                        <Link
                          href={qs({ partner: sp.partner === s.partnerId ? undefined : s.partnerId })}
                          className={`block truncate rounded px-1 -ml-1 text-xs transition hover:bg-slate-200/70 ${sp.partner === s.partnerId ? "bg-slate-900 text-white hover:bg-slate-800" : "text-slate-600"}`}
                        >
                          {s.partner.name}
                        </Link>
                      </td>

                      <td className="px-3 py-2.5">
                        <Tooltip
                          content={
                            <>
                              <p className="text-xs font-semibold text-slate-900">Risk {risk ?? "—"} / 100</p>
                              <p className="mt-1 text-[11px] leading-snug text-slate-600">
                                {risk === null
                                  ? "Not yet screened."
                                  : risk >= 70
                                    ? "Something objectively blocks shipping."
                                    : risk >= 40
                                      ? "A judgment call needs a human."
                                      : "Probably clean."}
                              </p>
                              {aiSummary ? (
                                <p className="mt-2 border-t border-slate-100 pt-2 text-[11px] leading-snug text-slate-600">
                                  {aiSummary}
                                </p>
                              ) : null}
                            </>
                          }
                        >
                          <RiskBar score={risk} />
                        </Tooltip>
                      </td>

                      <td className="whitespace-nowrap px-3 py-2.5">
                        {findingCount === 0 ? (
                          <span className="text-xs text-emerald-600">Clean</span>
                        ) : (
                          <Tooltip
                            content={
                              <>
                                <p className="text-xs font-semibold text-slate-900">
                                  {findingCount} open finding{findingCount > 1 ? "s" : ""}
                                </p>
                                <p className="mt-0.5 text-[11px] text-slate-500">
                                  {bySource.RULE.length} from rules · {bySource.AI.length} from AI
                                  {bySource.REVIEWER.length ? ` · ${bySource.REVIEWER.length} from reviewers` : ""}
                                </p>
                                <ul className="mt-2 space-y-1.5 border-t border-slate-100 pt-2">
                                  {findings.slice(0, 4).map((f) => (
                                    <li key={f.id} className="flex items-start gap-1.5">
                                      <span
                                        className={`mt-px shrink-0 rounded px-1 text-[9px] font-bold ${SEVERITY_CLASS[f.severity]}`}
                                      >
                                        {f.severity[0]}
                                      </span>
                                      <span className="min-w-0 flex-1">
                                        <span className="block text-[11px] leading-snug text-slate-700">{f.title}</span>
                                        <span className="block text-[10px] text-slate-400">
                                          {SOURCE_LABEL[f.source]}
                                          {f.rule ? ` · ${f.rule.citation}` : ""}
                                        </span>
                                      </span>
                                    </li>
                                  ))}
                                  {findings.length > 4 ? (
                                    <li>
                                      <Link
                                        href={`/submissions/${s.id}`}
                                        className="text-[10px] font-medium text-slate-500 underline underline-offset-2 hover:text-slate-900"
                                      >
                                        +{findings.length - 4} more — open the submission
                                      </Link>
                                    </li>
                                  ) : null}
                                </ul>
                              </>
                            }
                          >
                            <span className="text-xs text-slate-600">
                              {findingCount}
                              {blockers > 0 ? (
                                <Badge className="ml-1.5 bg-rose-600 text-white ring-rose-600">
                                  {blockers} blocker{blockers > 1 ? "s" : ""}
                                </Badge>
                              ) : null}
                            </span>
                          </Tooltip>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-3 py-2.5">
                        <Link href={qs({ status: sp.status === s.status ? undefined : s.status })}>
                          <Badge className={STATUS_CLASS[s.status]}>{STATUS_LABEL[s.status]}</Badge>
                        </Link>
                      </td>

                      <td className="px-3 py-2.5">
                        <OwnerSelect submissionId={s.id} value={s.assignedToId} reviewers={reviewerOptions} />
                      </td>

                      <td className="whitespace-nowrap py-2.5 pl-3 pr-5 text-xs">
                        <span className={overdue ? "font-medium text-rose-600" : "text-slate-500"}>
                          {relativeTime(s.dueAt)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        </div>
      </Card>
    </div>
  );
}

function Chip({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="group inline-flex items-center gap-1 rounded bg-slate-900 px-1.5 py-0.5 text-[11px] font-medium text-white transition hover:bg-slate-700"
    >
      {children}
      <span className="text-slate-400 group-hover:text-white">×</span>
    </Link>
  );
}

function pill(active: boolean) {
  return `rounded-md px-2 py-1 text-[11px] font-medium transition ${
    active ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-200/70"
  }`;
}

function Th({
  children,
  href,
  className = "",
}: {
  children: React.ReactNode;
  href?: string;
  className?: string;
}) {
  return (
    <th className={`py-2 font-medium first:pl-5 ${href ? "" : "px-3"} ${className}`}>
      {href ? (
        <Link href={href} className="-mx-1 inline-block rounded px-1 py-0.5 transition hover:bg-slate-100 hover:text-slate-800">
          {children}
        </Link>
      ) : (
        children
      )}
    </th>
  );
}

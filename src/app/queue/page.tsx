import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Badge, EmptyState, LinkButton, RiskBar } from "@/components/ui";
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
import { SEVERITY_ORDER } from "@/lib/rules";
import {
  SAVED_VIEWS,
  activeCount,
  matchesText,
  parseQuery,
  setUrl,
  toggleUrl,
} from "@/lib/queueFilters";
import type { Severity } from "@prisma/client";

export const dynamic = "force-dynamic";

const OPEN_STATUSES = ["SUBMITTED", "SCREENING", "IN_REVIEW", "CHANGES_REQUESTED"];
const ALL_STATUSES = [
  "SUBMITTED",
  "IN_REVIEW",
  "CHANGES_REQUESTED",
  "APPROVED",
  "REJECTED",
] as const;

export default async function Queue({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/signin");
  if (session.user.role === "PARTNER") redirect("/submissions");

  const sp = await searchParams;
  const q = parseQuery(sp);
  const me = session.user;

  const [all, partners, reviewers] = await Promise.all([
    prisma.submission.findMany({
      include: {
        partner: true,
        assignedTo: true,
        versions: {
          orderBy: { versionNo: "desc" },
          take: 1,
          include: {
            findings: {
              where: { status: { in: ["OPEN", "ACCEPTED"] } },
              include: { rule: { select: { citation: true } } },
            },
          },
        },
      },
      take: 500,
    }),
    prisma.partner.findMany({ orderBy: { name: "asc" } }),
    prisma.user.findMany({
      where: { role: { in: ["REVIEWER", "MANAGER"] } },
      select: { id: true, name: true, email: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const reviewerOptions = reviewers.map((r) => ({ id: r.id, label: r.name ?? r.email }));

  // Filtering happens in one place so every facet composes the same way:
  // OR within a facet, AND across facets.
  const rows = all
    .map((s) => {
      const v = s.versions[0];
      const findings = v?.findings ?? [];
      const worst = findings.length
        ? (Object.keys(SEVERITY_ORDER) as Severity[]).find((sev) =>
            findings.some((f) => f.severity === sev),
          ) ?? null
        : null;
      return {
        s,
        risk: v?.aiRiskScore ?? null,
        aiSummary: v?.aiSummary ?? null,
        findings,
        blockers: findings.filter((f) => f.severity === "BLOCKER").length,
        worst,
        overdue: isOverdue(s.dueAt, s.status),
      };
    })
    .filter((r) => {
      const { s } = r;
      if (q.status.length ? !q.status.includes(s.status) : !OPEN_STATUSES.includes(s.status)) return false;
      if (q.product.length && !q.product.includes(s.productType)) return false;
      if (q.channel.length && !q.channel.includes(s.channel)) return false;
      if (q.partner.length && !q.partner.includes(s.partnerId)) return false;
      if (q.owner === "me" && s.assignedToId !== me.id) return false;
      if (q.owner === "none" && s.assignedToId) return false;
      if (q.owner && q.owner !== "me" && q.owner !== "none" && s.assignedToId !== q.owner) return false;
      if (q.overdue && !r.overdue) return false;
      if (q.severity) {
        const threshold = SEVERITY_ORDER[q.severity];
        if (!r.findings.some((f) => SEVERITY_ORDER[f.severity] <= threshold)) return false;
      }
      if (!matchesText(q.q, { reference: s.reference, title: s.title, partnerName: s.partner.name })) return false;
      return true;
    });

  const mult = q.dir === "asc" ? 1 : -1;
  rows.sort((a, b) => {
    switch (q.sort) {
      case "risk":
        return ((a.risk ?? -1) - (b.risk ?? -1)) * mult;
      case "findings":
        return (a.findings.length - b.findings.length) * mult || b.blockers - a.blockers;
      case "created":
        return (a.s.createdAt.getTime() - b.s.createdAt.getTime()) * mult;
      case "ref":
        return a.s.reference.localeCompare(b.s.reference) * mult;
      default: {
        const av = a.s.dueAt?.getTime() ?? Number.POSITIVE_INFINITY;
        const bv = b.s.dueAt?.getTime() ?? Number.POSITIVE_INFINITY;
        if (!Number.isFinite(av) && !Number.isFinite(bv)) return a.s.reference.localeCompare(b.s.reference);
        if (!Number.isFinite(av)) return 1;
        if (!Number.isFinite(bv)) return -1;
        return (av - bv) * mult;
      }
    }
  });

  const nActive = activeCount(q);
  const sortHref = (col: typeof q.sort) =>
    setUrl(q, { sort: col, dir: q.sort === col && q.dir === "asc" ? "desc" : "asc" });
  const caret = (col: typeof q.sort) => (q.sort === col ? (q.dir === "asc" ? "↑" : "↓") : "");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Review queue</h1>
          <p className="text-xs text-slate-500">
            {rows.length} of {all.filter((s) => OPEN_STATUSES.includes(s.status)).length} open
            {nActive > 0 ? ` · ${nActive} filter${nActive > 1 ? "s" : ""}` : ""}
          </p>
        </div>
        <LinkButton href="/submissions/new">New submission</LinkButton>
      </div>

      {/* ── Saved views ──────────────────────────────────── */}
      <div className="flex flex-wrap gap-1.5">
        {SAVED_VIEWS.map((v) => (
          <Tooltip key={v.label} content={<p className="text-[11px] text-slate-600">{v.hint}</p>}>
            <Link
              href={v.href}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-slate-400 hover:bg-slate-50"
            >
              {v.label}
            </Link>
          </Tooltip>
        ))}
      </div>

      {/* ── Filter bar ───────────────────────────────────── */}
      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-2 px-3 py-2">
          <form method="GET" className="flex min-w-[200px] flex-1 items-center gap-1.5">
            {/* Preserve the other facets when searching. */}
            {q.status.length ? <input type="hidden" name="status" value={q.status.join(",")} /> : null}
            {q.product.length ? <input type="hidden" name="product" value={q.product.join(",")} /> : null}
            {q.channel.length ? <input type="hidden" name="channel" value={q.channel.join(",")} /> : null}
            {q.partner.length ? <input type="hidden" name="partner" value={q.partner.join(",")} /> : null}
            {q.owner ? <input type="hidden" name="owner" value={q.owner} /> : null}
            {q.severity ? <input type="hidden" name="severity" value={q.severity} /> : null}
            {q.overdue ? <input type="hidden" name="overdue" value="1" /> : null}
            <input
              name="q"
              defaultValue={q.q ?? ""}
              placeholder="Search reference, title or partner…"
              className="w-full rounded border-0 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 outline-none ring-1 ring-inset ring-slate-200 placeholder:text-slate-400 focus:ring-2 focus:ring-slate-900"
            />
          </form>

          <Facet label="Severity">
            {(["BLOCKER", "HIGH", "MEDIUM"] as Severity[]).map((s) => (
              <Opt key={s} href={setUrl(q, { severity: q.severity === s ? undefined : s })} on={q.severity === s}>
                {s[0] + s.slice(1).toLowerCase()}+
              </Opt>
            ))}
          </Facet>

          <Facet label="Owner">
            <Opt href={setUrl(q, { owner: q.owner === "me" ? undefined : "me" })} on={q.owner === "me"}>Me</Opt>
            <Opt href={setUrl(q, { owner: q.owner === "none" ? undefined : "none" })} on={q.owner === "none"}>
              Unassigned
            </Opt>
          </Facet>

          <Opt href={setUrl(q, { overdue: q.overdue ? undefined : "1" })} on={q.overdue}>Overdue</Opt>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-slate-100 px-3 py-2">
          <Facet label="Status">
            {ALL_STATUSES.map((s) => (
              <Opt key={s} href={toggleUrl(q, "status", s)} on={q.status.includes(s)}>
                {STATUS_LABEL[s]}
              </Opt>
            ))}
          </Facet>
          <Facet label="Product">
            {Object.entries(PRODUCT_LABEL).map(([v, l]) => (
              <Opt key={v} href={toggleUrl(q, "product", v)} on={q.product.includes(v as never)}>{l}</Opt>
            ))}
          </Facet>
          <Facet label="Channel">
            {Object.entries(CHANNEL_LABEL).map(([v, l]) => (
              <Opt key={v} href={toggleUrl(q, "channel", v)} on={q.channel.includes(v as never)}>{l}</Opt>
            ))}
          </Facet>
          <Facet label="Partner">
            {partners.map((p) => (
              <Opt key={p.id} href={toggleUrl(q, "partner", p.id)} on={q.partner.includes(p.id)}>
                {p.name.replace(/ (Media|Partners|Affiliates|In-House Marketing)$/, "")}
              </Opt>
            ))}
          </Facet>
          {nActive > 0 ? (
            <Link href="/queue" className="ml-auto text-[11px] text-slate-500 underline underline-offset-2 hover:text-slate-900">
              Clear {nActive}
            </Link>
          ) : null}
        </div>
      </div>

      {/* ── Table ────────────────────────────────────────── */}
      <div className="min-h-[420px] rounded-lg border border-slate-200 bg-white">
        {rows.length === 0 ? (
          <EmptyState
            title="Nothing matches"
            body={nActive ? "Loosen a filter, or clear them all." : "Every open submission has been dealt with."}
          />
        ) : (
          <div className="max-lg:overflow-x-auto">
            <table className="w-full min-w-[880px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-[10px] uppercase tracking-wide text-slate-400">
                  <Th href={sortHref("ref")}>Ref {caret("ref")}</Th>
                  <Th>Title</Th>
                  <Th>Partner</Th>
                  <Th href={sortHref("risk")}>Risk {caret("risk")}</Th>
                  <Th href={sortHref("findings")}>Findings {caret("findings")}</Th>
                  <Th>Status</Th>
                  <Th>Owner</Th>
                  <Th href={sortHref("due")} className="pr-4">Due {caret("due")}</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map(({ s, risk, aiSummary, findings, blockers, overdue }) => (
                  <tr key={s.id} className="transition hover:bg-slate-50">
                    <td className="whitespace-nowrap py-2 pl-4 pr-2">
                      <Link href={`/submissions/${s.id}`} className="font-mono text-xs text-slate-500 hover:text-slate-900">
                        {s.reference}
                      </Link>
                      {s.priority === 1 ? <span className="ml-1 text-[10px] text-rose-600">⚡</span> : null}
                    </td>
                    <td className="max-w-[240px] px-2 py-2">
                      <Link href={`/submissions/${s.id}`} className="block truncate text-slate-800 hover:underline">
                        {s.title}
                      </Link>
                      <span className="block truncate text-[10px] text-slate-400">
                        {PRODUCT_LABEL[s.productType]} · {CHANNEL_LABEL[s.channel]}
                      </span>
                    </td>
                    <td className="max-w-[130px] px-2 py-2">
                      <Link
                        href={toggleUrl(q, "partner", s.partnerId)}
                        className="block truncate text-xs text-slate-500 hover:text-slate-900 hover:underline"
                      >
                        {s.partner.name}
                      </Link>
                    </td>
                    <td className="px-2 py-2">
                      <Tooltip
                        content={
                          <>
                            <p className="text-xs font-semibold text-slate-900">Risk {risk ?? "—"}/100</p>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              {risk === null
                                ? "Not screened."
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
                    <td className="whitespace-nowrap px-2 py-2">
                      {findings.length === 0 ? (
                        <span className="text-xs text-emerald-600">Clean</span>
                      ) : (
                        <Tooltip
                          content={
                            <>
                              <p className="text-xs font-semibold text-slate-900">{findings.length} open</p>
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                {findings.filter((f) => f.source === "RULE").length} rules ·{" "}
                                {findings.filter((f) => f.source === "AI").length} AI
                                {findings.filter((f) => f.source === "REVIEWER").length
                                  ? ` · ${findings.filter((f) => f.source === "REVIEWER").length} reviewer`
                                  : ""}
                              </p>
                              <ul className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                                {findings.slice(0, 4).map((f) => (
                                  <li key={f.id} className="flex items-start gap-1.5">
                                    <span className={`mt-px shrink-0 rounded px-1 text-[9px] font-bold ${SEVERITY_CLASS[f.severity]}`}>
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
                                      +{findings.length - 4} more — open it
                                    </Link>
                                  </li>
                                ) : null}
                              </ul>
                            </>
                          }
                        >
                          <span className="text-xs text-slate-600">
                            {findings.length}
                            {blockers > 0 ? (
                              <span className="ml-1.5 rounded bg-rose-600 px-1 text-[10px] font-bold text-white">
                                {blockers}
                              </span>
                            ) : null}
                          </span>
                        </Tooltip>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2">
                      <Link href={toggleUrl(q, "status", s.status)}>
                        <Badge className={STATUS_CLASS[s.status]}>{STATUS_LABEL[s.status]}</Badge>
                      </Link>
                    </td>
                    <td className="px-2 py-2">
                      <OwnerSelect submissionId={s.id} value={s.assignedToId} reviewers={reviewerOptions} />
                    </td>
                    <td className="whitespace-nowrap py-2 pl-2 pr-4 text-xs">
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
      </div>
    </div>
  );
}

function Facet({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-1">
      <span className="text-[10px] uppercase tracking-wide text-slate-400">{label}</span>
      {children}
    </div>
  );
}

function Opt({ href, on, children }: { href: string; on?: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition ${
        on ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"
      }`}
    >
      {children}
    </Link>
  );
}

function Th({ children, href, className = "" }: { children: React.ReactNode; href?: string; className?: string }) {
  return (
    <th className={`py-2 font-medium first:pl-4 ${href ? "" : "px-2"} ${className}`}>
      {href ? (
        <Link href={href} className="-mx-1 inline-block rounded px-1 py-0.5 transition hover:bg-slate-100 hover:text-slate-700">
          {children}
        </Link>
      ) : (
        children
      )}
    </th>
  );
}

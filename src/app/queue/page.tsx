import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Badge, EmptyState, LinkButton, RiskBar } from "@/components/ui";
import { Tooltip } from "@/components/Tooltip";
import { OwnerSelect } from "@/components/OwnerSelect";
import { FilterChip, MenuGroup, MenuItem, MenuLink, Popover } from "@/components/FilterBar";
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
  STAGES,
  STAGE_ORDER,
  activeCount,
  matchesText,
  parseQuery,
  setUrl,
  toggleUrl,
} from "@/lib/queueFilters";
import type { Stage } from "@/lib/queueFilters";
import type { Severity } from "@prisma/client";

export const dynamic = "force-dynamic";

// The first column means different things in different stages: an SLA
// deadline while work is live, the moment it was settled once it is not.
// Renaming the column but not the sort control left the menu offering "Due
// date" while it actually sorted by decision time.
const sortLabels = (stage: Stage) =>
  ({
    due: stage === "done" ? "Decided" : stage === "all" ? "Due / decided" : "Due date",
    risk: "Risk",
    findings: "Findings",
    created: "Submitted",
    ref: "Reference",
  }) as const;

export default async function Queue({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/signin");
  if (session.user.role === "PARTNER") redirect("/rules");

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
            reviews: {
              include: { reviewer: { select: { name: true, email: true } } },
              orderBy: { createdAt: "desc" },
              take: 1,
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
        review: v?.reviews[0] ?? null,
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
      // Stage scopes the set; an explicit status filter narrows within it.
      const stageStatuses = STAGES[q.stage].statuses as readonly string[];
      if (!stageStatuses.includes(s.status)) return false;
      if (q.status.length && !q.status.includes(s.status)) return false;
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
        // In Done the column is "Decided", so sort by that.
        const pick = (x: (typeof rows)[number]) =>
          q.stage === "done" || q.stage === "all" ? (x.s.decidedAt ?? x.s.dueAt) : x.s.dueAt;
        const av = pick(a)?.getTime() ?? Number.POSITIVE_INFINITY;
        const bv = pick(b)?.getTime() ?? Number.POSITIVE_INFINITY;
        if (!Number.isFinite(av) && !Number.isFinite(bv)) return a.s.reference.localeCompare(b.s.reference);
        if (!Number.isFinite(av)) return 1;
        if (!Number.isFinite(bv)) return -1;
        return (av - bv) * mult;
      }
    }
  });

  // Tab counts ignore the stage but honour every other filter, so the numbers
  // describe what you would actually land on if you clicked.
  const stageCounts = Object.fromEntries(
    STAGE_ORDER.map((st) => [
      st,
      all.filter((s) => (STAGES[st].statuses as readonly string[]).includes(s.status)).length,
    ]),
  ) as Record<string, number>;

  const SORT_LABEL = sortLabels(q.stage);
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
            {STAGES[q.stage].hint}
            {nActive > 0 ? ` · ${nActive} filter${nActive > 1 ? "s" : ""} applied` : ""}
          </p>
        </div>
        <LinkButton href="/submissions/new">New submission</LinkButton>
      </div>

      {/* Stage tabs. Status alone did not answer "where do I see what is done" —
          a reviewer had to know which of eight statuses counted as finished. */}
      <div className="flex items-center gap-1 border-b border-slate-200">
        {STAGE_ORDER.map((st) => (
          <Link
            key={st}
            href={setUrl(q, { stage: st === "active" ? undefined : st, status: undefined })}
            className={`-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition ${
              q.stage === st
                ? "border-slate-900 font-medium text-slate-900"
                : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
            }`}
          >
            {STAGES[st].label}
            <span
              className={`tnum rounded px-1.5 text-[11px] ${
                q.stage === st ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-500"
              }`}
            >
              {stageCounts[st]}
            </span>
          </Link>
        ))}
      </div>

      {/* ── Toolbar ──────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2">
        <form method="GET" className="relative min-w-[220px] flex-1">
          {/* The tab is part of the view. Every other facet was carried
              through the search form and this one was not, so searching from
              Done or All silently dropped you back to In progress — with your
              result sitting in the tab you just left. */}
          {q.stage !== "active" ? <input type="hidden" name="stage" value={q.stage} /> : null}
          {q.status.length ? <input type="hidden" name="status" value={q.status.join(",")} /> : null}
          {q.product.length ? <input type="hidden" name="product" value={q.product.join(",")} /> : null}
          {q.channel.length ? <input type="hidden" name="channel" value={q.channel.join(",")} /> : null}
          {q.partner.length ? <input type="hidden" name="partner" value={q.partner.join(",")} /> : null}
          {q.owner ? <input type="hidden" name="owner" value={q.owner} /> : null}
          {q.severity ? <input type="hidden" name="severity" value={q.severity} /> : null}
          {q.overdue ? <input type="hidden" name="overdue" value="1" /> : null}
          {q.sort !== "due" ? <input type="hidden" name="sort" value={q.sort} /> : null}
          {q.dir !== "asc" ? <input type="hidden" name="dir" value={q.dir} /> : null}
          <input
            name="q"
            defaultValue={q.q ?? ""}
            placeholder="Search…"
            className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-slate-400"
          />
        </form>

        <Popover label="Filter" count={nActive || undefined}>
          <MenuGroup label="Severity at least">
            {(["BLOCKER", "HIGH", "MEDIUM"] as Severity[]).map((sev) => (
              <MenuItem
                key={sev}
                href={setUrl(q, { severity: q.severity === sev ? undefined : sev })}
                on={q.severity === sev}
              >
                {sev[0] + sev.slice(1).toLowerCase()}
              </MenuItem>
            ))}
          </MenuGroup>
          <MenuGroup label="Owner">
            <MenuItem href={setUrl(q, { owner: q.owner === "me" ? undefined : "me" })} on={q.owner === "me"}>
              Me
            </MenuItem>
            <MenuItem href={setUrl(q, { owner: q.owner === "none" ? undefined : "none" })} on={q.owner === "none"}>
              Unassigned
            </MenuItem>
            {reviewerOptions.map((r) => (
              <MenuItem
                key={r.id}
                href={setUrl(q, { owner: q.owner === r.id ? undefined : r.id })}
                on={q.owner === r.id}
              >
                {r.label}
              </MenuItem>
            ))}
          </MenuGroup>
          <MenuGroup label="Status">
            {(STAGES[q.stage].statuses as readonly string[]).map((st) => (
              <MenuItem key={st} href={toggleUrl(q, "status", st)} on={q.status.includes(st as never)}>
                {STATUS_LABEL[st as "APPROVED"]}
              </MenuItem>
            ))}
          </MenuGroup>
          <MenuGroup label="Product">
            {Object.entries(PRODUCT_LABEL).map(([v, l]) => (
              <MenuItem key={v} href={toggleUrl(q, "product", v)} on={q.product.includes(v as never)}>
                {l}
              </MenuItem>
            ))}
          </MenuGroup>
          <MenuGroup label="Channel">
            {Object.entries(CHANNEL_LABEL).map(([v, l]) => (
              <MenuItem key={v} href={toggleUrl(q, "channel", v)} on={q.channel.includes(v as never)}>
                {l}
              </MenuItem>
            ))}
          </MenuGroup>
          <MenuGroup label="Partner">
            {partners.map((p) => (
              <MenuItem key={p.id} href={toggleUrl(q, "partner", p.id)} on={q.partner.includes(p.id)}>
                {p.name}
              </MenuItem>
            ))}
          </MenuGroup>
          <MenuGroup label="Other">
            <MenuItem href={setUrl(q, { overdue: q.overdue ? undefined : "1" })} on={q.overdue}>
              Past SLA deadline
            </MenuItem>
          </MenuGroup>
        </Popover>

        <Popover label={`Sort: ${SORT_LABEL[q.sort]}`}>
          <MenuGroup label="Sort by">
            {(Object.keys(SORT_LABEL) as (keyof typeof SORT_LABEL)[]).map((col) => (
              <MenuItem key={col} href={setUrl(q, { sort: col, dir: q.dir })} on={q.sort === col}>
                {SORT_LABEL[col]}
              </MenuItem>
            ))}
          </MenuGroup>
          <MenuGroup label="Direction">
            <MenuItem href={setUrl(q, { dir: "asc" })} on={q.dir === "asc"}>Ascending</MenuItem>
            <MenuItem href={setUrl(q, { dir: "desc" })} on={q.dir === "desc"}>Descending</MenuItem>
          </MenuGroup>
        </Popover>

        <Popover label="Views" align="right">
          <MenuGroup label="Saved views">
            {SAVED_VIEWS.map((v) => (
              <MenuLink key={v.label} href={v.href} title={v.label} hint={v.hint} />
            ))}
          </MenuGroup>
        </Popover>
      </div>

      {/* ── Applied filters ──────────────────────────────── */}
      {nActive > 0 ? (
        // Right-aligned under the controls that produce them. Starting at the
        // far left put several centimetres of empty row between the chips and
        // the Filter button the reader just used, and left "Clear all"
        // floating in dead space where it went unnoticed.
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {q.q ? <FilterChip field="Search" value={q.q} href={setUrl(q, { q: undefined })} /> : null}
          {q.severity ? (
            <FilterChip
              field="Severity"
              value={`${q.severity[0] + q.severity.slice(1).toLowerCase()}+`}
              href={setUrl(q, { severity: undefined })}
            />
          ) : null}
          {q.owner ? (
            <FilterChip
              field="Owner"
              value={
                q.owner === "me"
                  ? "Me"
                  : q.owner === "none"
                    ? "Unassigned"
                    : reviewerOptions.find((r) => r.id === q.owner)?.label ?? "Someone"
              }
              href={setUrl(q, { owner: undefined })}
            />
          ) : null}
          {q.overdue ? <FilterChip field="" value="Overdue" href={setUrl(q, { overdue: undefined })} /> : null}
          {q.status.map((v) => (
            <FilterChip key={v} field="Status" value={STATUS_LABEL[v]} href={toggleUrl(q, "status", v)} />
          ))}
          {q.product.map((v) => (
            <FilterChip key={v} field="Product" value={PRODUCT_LABEL[v]} href={toggleUrl(q, "product", v)} />
          ))}
          {q.channel.map((v) => (
            <FilterChip key={v} field="Channel" value={CHANNEL_LABEL[v]} href={toggleUrl(q, "channel", v)} />
          ))}
          {q.partner.map((v) => (
            <FilterChip
              key={v}
              field="Partner"
              value={partners.find((p) => p.id === v)?.name ?? "Partner"}
              href={toggleUrl(q, "partner", v)}
            />
          ))}
          <Link
            href={`/queue?stage=${q.stage}`}
            className="ml-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-slate-400 hover:text-slate-900"
          >
            Clear all
          </Link>
        </div>
      ) : null}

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
                  <Th href={sortHref("due")} className="pr-4">
                    {q.stage === "done" ? "Decided" : q.stage === "all" ? "Due / decided" : "Due"}{" "}
                    {caret("due")}
                  </Th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ s, review, risk, aiSummary, findings, blockers, overdue }) => (
                  <tr key={s.id} className="border-t border-slate-100 transition hover:bg-slate-50">
                    <td className="whitespace-nowrap py-2.5 pl-4 pr-2 align-top">
                      <Link href={`/submissions/${s.id}`} className="font-mono text-xs text-slate-500 hover:text-slate-900">
                        {s.reference}
                      </Link>
                      {s.priority === 1 ? <span className="ml-1 text-[10px] text-rose-600">⚡</span> : null}
                    </td>
                    <td className="max-w-[380px] px-2 py-2.5 align-top">
                      <Link href={`/submissions/${s.id}`} className="block truncate text-slate-800 hover:underline">
                        {s.title}
                      </Link>
                      <span className="block truncate text-[10px] text-slate-400">
                        {PRODUCT_LABEL[s.productType]} · {CHANNEL_LABEL[s.channel]}
                      </span>
                      {/* The decision note, inline. A floating panel in a dense
                          table always covers a neighbouring row; this covers
                          nothing and shows every note at once. */}
                      {review?.notes ? (
                        // Not truncated. The previous version leaned on the
                        // native title attribute, which has a delay, no
                        // styling, and is undiscoverable — that is hiding the
                        // text, not offering it. These notes are two sentences
                        // and the settled tab is short, so just show them.
                        <span className="mt-1 block text-[11px] leading-snug text-slate-500">
                          <span
                            className={
                              review.decision === "APPROVE"
                                ? "text-emerald-600"
                                : review.decision === "REJECT"
                                  ? "text-rose-600"
                                  : "text-amber-600"
                            }
                          >
                            {review.decision === "APPROVE" ? "✓" : review.decision === "REJECT" ? "✕" : "↩"}
                          </span>{" "}
                          {review.notes}
                        </span>
                      ) : null}
                    </td>
                    <td className="max-w-[130px] px-2 py-2.5 align-top">
                      <Link
                        href={toggleUrl(q, "partner", s.partnerId)}
                        className="block truncate text-xs text-slate-500 hover:text-slate-900 hover:underline"
                      >
                        {s.partner.name}
                      </Link>
                    </td>
                    <td className="px-2 py-2.5 align-top">
                      <Tooltip
                        side="right"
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
                    <td className="whitespace-nowrap px-2 py-2.5 align-top">
                      {findings.length === 0 ? (
                        <span className="text-xs text-emerald-600">Clean</span>
                      ) : (
                        <Tooltip
                          side="right"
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
                    <td className="whitespace-nowrap px-2 py-2.5 align-top">
                      <Link href={toggleUrl(q, "status", s.status)}>
                        <Badge className={STATUS_CLASS[s.status]}>{STATUS_LABEL[s.status]}</Badge>
                      </Link>
                    </td>
                    <td className="px-2 py-2.5 align-top">
                      <OwnerSelect submissionId={s.id} value={s.assignedToId} reviewers={reviewerOptions} />
                    </td>
                    {/* A settled submission has no SLA left to run. Showing
                        "in 2d" against something approved yesterday is just
                        wrong; show when it was actually decided. */}
                    <td className="whitespace-nowrap py-2.5 pl-2 pr-4 text-xs align-top">
                      {s.decidedAt ? (
                        <span className="text-slate-500">{relativeTime(s.decidedAt)}</span>
                      ) : (
                        <span className={overdue ? "font-medium text-rose-600" : "text-slate-500"}>
                          {relativeTime(s.dueAt)}
                        </span>
                      )}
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

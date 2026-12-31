import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Badge, Button, Field, inputClass, selectClass } from "@/components/ui";
import { FormButton } from "@/components/FormButton";
import { Tooltip } from "@/components/Tooltip";
import { DiffBadge, FieldDiff } from "@/components/Diff";
import { FindingRow } from "@/components/Finding";
import { ShareLinkPanel } from "@/components/ShareLinkPanel";
import { versionDelta } from "@/lib/versionDelta";
import {
  CHANNEL_LABEL,
  PRODUCT_LABEL,
  STATUS_CLASS,
  STATUS_LABEL,
  isOverdue,
  relativeTime,
} from "@/lib/format";
import { SEVERITY_ORDER } from "@/lib/rules";
import { addComment, addFinding, claimSubmission, decide, rescreen, reviseCreative } from "@/lib/actions";

export const dynamic = "force-dynamic";

/**
 * Submission detail, modelled on a pull request.
 *
 * Layout notes, after a round of "too much text, too crowded":
 *  - findings collapse to one scannable line each
 *  - the per-page explainer is a single line that opens on demand
 *  - metadata is a quiet inline strip rather than a sidebar card
 *  - sections are separated by whitespace and a small heading, not by boxes
 *    inside boxes
 */
export default async function SubmissionDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ v?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/signin");
  const { id } = await params;
  const { v: vParam } = await searchParams;
  const me = session.user;
  const isStaff = me.role !== "PARTNER";

  const submission = await prisma.submission.findUnique({
    where: { id },
    include: {
      partner: true,
      submittedBy: true,
      assignedTo: true,
      versions: {
        orderBy: { versionNo: "asc" },
        include: {
          findings: {
            include: {
              rule: true,
              comments: {
                include: { author: { select: { name: true, role: true } } },
                orderBy: { createdAt: "asc" },
              },
            },
          },
          reviews: { include: { reviewer: true }, orderBy: { createdAt: "desc" } },
        },
      },
      comments: { where: { findingId: null }, include: { author: true }, orderBy: { createdAt: "asc" } },
      shareLinks: { where: { revokedAt: null }, orderBy: { createdAt: "desc" }, take: 1 },
      auditEvents: { include: { actor: true }, orderBy: { createdAt: "desc" }, take: 20 },
    },
  });
  if (!submission) notFound();
  if (!isStaff && submission.partnerId !== me.partnerId) notFound();

  const versions = submission.versions;
  const latest = versions[versions.length - 1];
  const selected = versions.find((v) => v.versionNo === Number(vParam)) ?? latest;
  const previous = versions.find((v) => v.versionNo === selected.versionNo - 1) ?? null;
  const isLatest = selected.versionNo === latest.versionNo;

  const findings = [...selected.findings].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
  );
  const openBlockers = findings.filter((f) => f.severity === "BLOCKER" && f.status === "OPEN");
  const delta = versionDelta(previous, selected);
  const visibleComments = submission.comments.filter((c) => isStaff || !c.internal);
  const overdue = isOverdue(submission.dueAt, submission.status);
  const mine = submission.assignedToId === me.id;
  const review = selected.reviews[0];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* ── Header ───────────────────────────────────────────── */}
      <div>
        <Link href="/queue" className="text-xs text-slate-400 hover:text-slate-700">
          ← Back
        </Link>

        <div className="mt-2.5 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-slate-400">{submission.reference}</span>
              <Badge className={STATUS_CLASS[submission.status]}>{STATUS_LABEL[submission.status]}</Badge>
              {submission.priority === 1 ? (
                <Badge className="bg-rose-50 text-rose-700 ring-rose-200">Expedite</Badge>
              ) : null}
              {overdue ? <Badge className="bg-rose-600 text-white ring-rose-600">Overdue</Badge> : null}
            </div>
            <h1 className="mt-1 text-lg font-semibold leading-snug text-slate-900">{submission.title}</h1>
          </div>

          {isStaff ? (
            <div className="flex shrink-0 items-center gap-1.5">
              {!mine ? (
                <Tooltip
                  align="right"
                  content={
                    <p className="text-[11px] leading-snug text-slate-600">
                      Puts this in your name and starts your review clock.{" "}
                      {submission.assignedTo
                        ? `Currently with ${submission.assignedTo.name ?? submission.assignedTo.email}.`
                        : "Currently unassigned."}
                    </p>
                  }
                >
                  <form action={claimSubmission.bind(null, submission.id)}>
                    <FormButton variant="secondary" pendingLabel="…" className="!py-1 !text-xs">Assign to me</FormButton>
                  </form>
                </Tooltip>
              ) : null}
              <Tooltip
                align="right"
                content={
                  <p className="text-[11px] leading-snug text-slate-600">
                    Re-runs the 20 rules and the AI screen on v{selected.versionNo}. Useful after a rule changes.
                    Findings you accepted or dismissed are kept.
                  </p>
                }
              >
                <form action={rescreen.bind(null, submission.id)}>
                  <FormButton variant="secondary" pendingLabel="Screening…" className="!py-1 !text-xs">Re-run screen</FormButton>
                </form>
              </Tooltip>
            </div>
          ) : null}
        </div>

        {/* Quiet metadata strip instead of a sidebar card */}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span>{submission.partner.name}</span>
          <Dot />
          <span>{PRODUCT_LABEL[submission.productType]}</span>
          <Dot />
          <span>{CHANNEL_LABEL[submission.channel]}</span>
          <Dot />
          <span>
            {mine ? (
              <span className="text-emerald-600">Assigned to you</span>
            ) : submission.assignedTo ? (
              submission.assignedTo.name ?? submission.assignedTo.email
            ) : (
              <span className="text-slate-400">Unassigned</span>
            )}
          </span>
          <Dot />
          <span className={overdue ? "font-medium text-rose-600" : ""}>Due {relativeTime(submission.dueAt)}</span>
          {isStaff ? (
            <>
              <Dot />
              <span>Partner trust {submission.partner.trustScore}/100</span>
            </>
          ) : null}
        </div>
      </div>

      {/* ── Versions ─────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200">
        {versions.map((v) => {
          const b = v.findings.filter((f) => f.severity === "BLOCKER" && f.status !== "DISMISSED").length;
          const d = v.reviews[0]?.decision;
          const active = v.versionNo === selected.versionNo;
          return (
            <Link
              key={v.id}
              href={`/submissions/${submission.id}?v=${v.versionNo}`}
              className={`-mb-px flex items-center gap-1.5 border-b-2 px-2.5 py-1.5 text-xs transition ${
                active
                  ? "border-slate-900 font-medium text-slate-900"
                  : "border-transparent text-slate-400 hover:border-slate-300 hover:text-slate-700"
              }`}
            >
              v{v.versionNo}
              {b > 0 ? (
                <span className="rounded bg-rose-600 px-1 text-[10px] font-bold text-white">{b}</span>
              ) : null}
              {d ? (
                <span
                  className={
                    d === "APPROVE" ? "text-emerald-600" : d === "REJECT" ? "text-rose-600" : "text-amber-600"
                  }
                >
                  ●
                </span>
              ) : null}
            </Link>
          );
        })}
        {!isLatest ? (
          <Link
            href={`/submissions/${submission.id}`}
            className="ml-auto pb-1.5 text-[11px] text-amber-700 hover:underline"
          >
            Viewing v{selected.versionNo} — jump to current ›
          </Link>
        ) : null}
      </div>

      {/* ── What changed since the last version ──────────────── */}
      {delta ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-400">Risk</div>
            <div className="flex items-baseline gap-1.5">
              <span className="tnum text-lg font-semibold text-slate-900">{delta.riskAfter ?? "—"}</span>
              {delta.riskDelta !== null && delta.riskDelta !== 0 ? (
                <span
                  className={`tnum text-xs font-medium ${delta.riskDelta < 0 ? "text-emerald-600" : "text-rose-600"}`}
                >
                  {delta.riskDelta < 0 ? "−" : "+"}
                  {Math.abs(delta.riskDelta)}
                </span>
              ) : (
                <span className="text-xs text-slate-400">no change</span>
              )}
            </div>
          </div>

          <div className="h-8 w-px bg-slate-200" />

          <DeltaStat n={delta.fixed.length} label="fixed" tone="good" items={delta.fixed} />
          <DeltaStat n={delta.carried.length} label="still open" tone="warn" items={delta.carried} />
          <DeltaStat n={delta.introduced.length} label="new" tone="bad" items={delta.introduced} />

          <p className="ml-auto max-w-xs text-[11px] leading-snug text-slate-400">
            Compared with v{previous!.versionNo}. Matched by regulation, so re-worded findings are not counted
            twice.
          </p>
        </div>
      ) : null}

      {/* ── Creative ─────────────────────────────────────────── */}
      <Section
        title={`Creative v${selected.versionNo}`}
        meta={
          previous
            ? selected.changeNote ?? `Changes from v${previous.versionNo} highlighted`
            : "Original submission"
        }
      >
        <div className="space-y-3.5 text-sm">
          {selected.headline || previous?.headline ? (
            <FieldBlock label="Headline" badge={<DiffBadge before={previous?.headline} after={selected.headline} />}>
              <span className="font-medium text-slate-900">
                <FieldDiff before={previous?.headline} after={selected.headline} empty="None" />
              </span>
            </FieldBlock>
          ) : null}
          <FieldBlock label="Body" badge={<DiffBadge before={previous?.bodyCopy} after={selected.bodyCopy} />}>
            <span className="leading-relaxed text-slate-700">
              <FieldDiff before={previous?.bodyCopy} after={selected.bodyCopy} />
            </span>
          </FieldBlock>
          <FieldBlock
            label="Disclosure"
            badge={<DiffBadge before={previous?.disclosure} after={selected.disclosure} />}
          >
            <span className="text-xs leading-relaxed text-slate-600">
              <FieldDiff before={previous?.disclosure} after={selected.disclosure} />
            </span>
          </FieldBlock>
          {selected.landingUrl ? (
            <FieldBlock label="Landing page">
              <span className="break-all text-xs text-slate-500">{selected.landingUrl}</span>
            </FieldBlock>
          ) : null}
        </div>
      </Section>

      {/* ── Findings ─────────────────────────────────────────── */}
      <Section
        title="Findings"
        meta={
          findings.length === 0
            ? "Nothing flagged"
            : `${findings.length} · ${findings.filter((f) => f.source === "RULE").length} rules, ${findings.filter((f) => f.source === "AI").length} AI${
                findings.filter((f) => f.source === "REVIEWER").length
                  ? `, ${findings.filter((f) => f.source === "REVIEWER").length} reviewer`
                  : ""
              }`
        }
        aside={
          selected.aiSummary ? (
            <details className="group/s">
              <summary className="cursor-pointer list-none text-[11px] text-slate-400 hover:text-slate-700">
                Screen summary ›
              </summary>
              <p className="mt-1.5 max-w-prose text-xs leading-relaxed text-slate-500">{selected.aiSummary}</p>
            </details>
          ) : null
        }
      >
        {findings.length === 0 ? (
          <p className="py-6 text-center text-sm text-emerald-700">This version passed every applicable check.</p>
        ) : (
          <div className="-mx-5 border-y border-slate-100">
            {findings.map((f) => (
              <FindingRow key={f.id} finding={f} actionable={isStaff && isLatest} submissionId={submission.id} />
            ))}
          </div>
        )}
      </Section>

      {/* ── Decision ─────────────────────────────────────────── */}
      {review ? (
        <Section title={`Decision on v${selected.versionNo}`}>
          <p className="text-sm text-slate-700">
            <span
              className={`font-medium ${
                review.decision === "APPROVE"
                  ? "text-emerald-700"
                  : review.decision === "REJECT"
                    ? "text-rose-700"
                    : "text-amber-700"
              }`}
            >
              {review.decision === "APPROVE"
                ? "Approved"
                : review.decision === "REJECT"
                  ? "Rejected"
                  : "Changes requested"}
            </span>{" "}
            <span className="text-slate-400">
              by {review.reviewer.name ?? review.reviewer.email} · {relativeTime(review.createdAt)}
            </span>
          </p>
          {review.notes ? <p className="mt-2 text-sm leading-relaxed text-slate-600">{review.notes}</p> : null}
        </Section>
      ) : null}

      {isStaff && isLatest ? (
        <Section title="Your decision">
          <form action={decide.bind(null, submission.id)} className="space-y-3">
            {openBlockers.length > 0 ? (
              <p className="rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-inset ring-rose-200">
                {openBlockers.length} open blocker{openBlockers.length > 1 ? "s" : ""} — approval is disabled until
                each is dismissed with a reason, or you request changes.
              </p>
            ) : null}
            <textarea
              name="notes"
              rows={3}
              className={inputClass}
              placeholder="Notes to the partner — what needs to change, and why."
            />
            <div className="flex flex-wrap gap-2">
              <FormButton
                name="decision"
                value="APPROVE"
                variant="success"
                pendingLabel="Approving…"
                disabled={openBlockers.length > 0}
              >
                Approve
              </FormButton>
              <FormButton name="decision" value="REQUEST_CHANGES" variant="secondary" pendingLabel="Sending…">
                Request changes
              </FormButton>
              <FormButton name="decision" value="REJECT" variant="danger" pendingLabel="Rejecting…">
                Reject
              </FormButton>
            </div>
          </form>

          <details className="mt-3 border-t border-slate-100 pt-3">
            <summary className="cursor-pointer list-none text-xs text-slate-400 hover:text-slate-700">
              Raise a finding the screens missed ›
            </summary>
            <form action={addFinding.bind(null, submission.id)} className="mt-3 grid gap-2.5 sm:grid-cols-2">
              {/* One idempotency key per render; see Comment.requestId. */}
              <input type="hidden" name="requestId" value={crypto.randomUUID()} />
              <Field label="Title" required>
                <input name="title" required className={inputClass} placeholder="Claim needs substantiation" />
              </Field>
              <Field label="Severity">
                <select name="severity" defaultValue="MEDIUM" className={selectClass}>
                  {["BLOCKER", "HIGH", "MEDIUM", "LOW", "INFO"].map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </Field>
              <Field label="Detail">
                <textarea name="detail" rows={2} className={inputClass} />
              </Field>
              <Field label="Suggested fix">
                <textarea name="suggestion" rows={2} className={inputClass} />
              </Field>
              <div className="sm:col-span-2">
                <FormButton variant="secondary" pendingLabel="Adding…">Add finding</FormButton>
              </div>
            </form>
          </details>
        </Section>
      ) : null}

      {isStaff ? (
        <Section title="Partner link" meta="Share without an account">
          <ShareLinkPanel
            submissionId={submission.id}
            existing={
              submission.shareLinks[0]
                ? {
                    token: submission.shareLinks[0].token,
                    expiresAt: submission.shareLinks[0].expiresAt.toISOString(),
                    useCount: submission.shareLinks[0].useCount,
                    lastUsedAt: submission.shareLinks[0].lastUsedAt?.toISOString() ?? null,
                  }
                : null
            }
          />
        </Section>
      ) : null}

      {!isStaff && isLatest && ["CHANGES_REQUESTED", "REJECTED"].includes(submission.status) ? (
        <Section title="Submit a revision" meta={`Creates v${latest.versionNo + 1}`}>
          <form action={reviseCreative.bind(null, submission.id)} className="space-y-2.5">
            <Field label="Headline">
              <input name="headline" defaultValue={latest.headline ?? ""} className={inputClass} />
            </Field>
            <Field label="Body copy" required>
              <textarea name="bodyCopy" rows={5} required defaultValue={latest.bodyCopy} className={inputClass} />
            </Field>
            <Field label="Disclosure">
              <textarea name="disclosure" rows={4} defaultValue={latest.disclosure ?? ""} className={inputClass} />
            </Field>
            <Field label="What changed">
              <input name="changeNote" className={inputClass} placeholder="Added APR and repayment terms" />
            </Field>
            <Button type="submit">Resubmit for review</Button>
          </form>
        </Section>
      ) : null}

      {/* ── Discussion ───────────────────────────────────────── */}
      <Section title="Discussion" meta={isStaff ? "Internal notes are hidden from the partner" : undefined}>
        {visibleComments.length === 0 ? (
          <p className="py-2 text-sm text-slate-400">No comments yet.</p>
        ) : (
          <ul className="space-y-3">
            {visibleComments.map((c) => (
              <li key={c.id} className={c.internal ? "rounded bg-amber-50/60 px-3 py-2" : ""}>
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-medium text-slate-700">{c.author.name ?? c.author.email}</span>
                  <span className="text-slate-400">{relativeTime(c.createdAt)}</span>
                  {c.internal ? <span className="text-[10px] uppercase text-amber-700">internal</span> : null}
                </div>
                <p className="mt-0.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-600">{c.body}</p>
              </li>
            ))}
          </ul>
        )}
        <form action={addComment.bind(null, submission.id)} className="mt-3 space-y-2 border-t border-slate-100 pt-3">
          <textarea name="body" rows={2} required placeholder="Add a comment…" className={inputClass} />
          {/* See Finding.tsx: one idempotency key per render, refreshed on revalidate. */}
          <input type="hidden" name="requestId" value={crypto.randomUUID()} />
          <div className="flex items-center justify-between">
            {isStaff ? (
              <label className="flex items-center gap-1.5 text-xs text-slate-500">
                <input type="checkbox" name="internal" className="rounded border-slate-300" />
                Internal only
              </label>
            ) : (
              <span />
            )}
            <FormButton variant="secondary" pendingLabel="Posting…" className="!py-1 !text-xs">Comment</FormButton>
          </div>
        </form>
      </Section>

      {/* ── History ──────────────────────────────────────────── */}
      <details className="rounded-lg border border-slate-200 bg-white">
        <summary className="cursor-pointer list-none px-5 py-3 text-xs font-medium text-slate-600 hover:bg-slate-50">
          History — {submission.auditEvents.length} events ›
        </summary>
        <ul className="border-t border-slate-100 px-5 py-2">
          {submission.auditEvents.map((e) => (
            <li key={e.id} className="flex items-baseline gap-2.5 py-1 text-xs">
              <span className="w-32 shrink-0 text-slate-400">{relativeTime(e.createdAt)}</span>
              <span className="min-w-0 flex-1 text-slate-600">{e.summary}</span>
              <span className="shrink-0 text-slate-400">{e.actor?.name ?? ""}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function Dot() {
  return <span className="text-slate-300">·</span>;
}

function Section({
  title,
  meta,
  aside,
  children,
}: {
  title: string;
  meta?: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white px-5 py-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h2>
          {meta ? <span className="text-[11px] text-slate-400">{meta}</span> : null}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function FieldBlock({
  label,
  badge,
  children,
}: {
  label: string;
  badge?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-0.5 flex items-center justify-between">
        <span className="text-[10px] uppercase tracking-wide text-slate-400">{label}</span>
        {badge}
      </div>
      <div>{children}</div>
    </div>
  );
}

function DeltaStat({
  n,
  label,
  tone,
  items,
}: {
  n: number;
  label: string;
  tone: "good" | "warn" | "bad";
  items: { title: string }[];
}) {
  const colour =
    n === 0 ? "text-slate-300" : tone === "good" ? "text-emerald-600" : tone === "warn" ? "text-amber-600" : "text-rose-600";
  const body = (
    <div>
      <div className="text-[10px] uppercase tracking-wide text-slate-400">{label}</div>
      <div className={`tnum text-lg font-semibold ${colour}`}>{n}</div>
    </div>
  );
  if (n === 0) return body;
  return (
    <Tooltip
      content={
        <ul className="space-y-1">
          {items.slice(0, 6).map((f, i) => (
            <li key={i} className="text-[11px] leading-snug text-slate-600">
              {f.title}
            </li>
          ))}
        </ul>
      }
    >
      {body}
    </Tooltip>
  );
}

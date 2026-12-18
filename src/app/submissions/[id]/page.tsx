import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Badge, Button, Card, CardHeader, Field, RiskBar, inputClass } from "@/components/ui";
import { Explainer } from "@/components/Explainer";
import { Tooltip } from "@/components/Tooltip";
import { DiffBadge, FieldDiff } from "@/components/Diff";
import {
  CHANNEL_LABEL,
  PRIORITY_LABEL,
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
  addComment,
  addFinding,
  claimSubmission,
  decide,
  rescreen,
  reviseCreative,
  setFindingStatus,
} from "@/lib/actions";

export const dynamic = "force-dynamic";

/**
 * Submission detail, modelled on a pull request.
 *
 * The first version of this page led with the automated findings, which put
 * the machine's opinion in front of the thing being reviewed — you read the
 * verdict before the evidence. Reordered: the creative comes first, then the
 * screen, then the findings on it.
 *
 * Versions work like commits on a PR. Each one is an immutable snapshot, each
 * carries its own findings and its own review decision, and selecting one shows
 * the state of the review *at that point*. A revision diffs against the version
 * before it, so re-reviewing costs only the change rather than a full re-read.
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
          findings: { include: { rule: true } },
          reviews: { include: { reviewer: true }, orderBy: { createdAt: "desc" } },
        },
      },
      comments: { include: { author: true }, orderBy: { createdAt: "asc" } },
      auditEvents: { include: { actor: true }, orderBy: { createdAt: "desc" } },
    },
  });
  if (!submission) notFound();
  if (!isStaff && submission.partnerId !== me.partnerId) notFound();

  const versions = submission.versions;
  const latest = versions[versions.length - 1];
  const selectedNo = vParam ? Number(vParam) : latest.versionNo;
  const selected = versions.find((v) => v.versionNo === selectedNo) ?? latest;
  const previous = versions.find((v) => v.versionNo === selected.versionNo - 1) ?? null;
  const isLatest = selected.versionNo === latest.versionNo;

  const findings = [...selected.findings].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
  );
  const openBlockers = findings.filter((f) => f.severity === "BLOCKER" && f.status === "OPEN");
  const visibleComments = submission.comments.filter((c) => isStaff || !c.internal);
  const overdue = isOverdue(submission.dueAt, submission.status);
  const mine = submission.assignedToId === me.id;

  return (
    <div className="space-y-5">
      {/* ---------- Header ---------- */}
      <div>
        <Link href={isStaff ? "/queue" : "/submissions"} className="text-xs text-slate-500 hover:underline">
          ← Back
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold text-slate-900">{submission.reference}</h1>
              <Badge className={STATUS_CLASS[submission.status]}>{STATUS_LABEL[submission.status]}</Badge>
              {submission.priority === 1 ? (
                <Badge className="bg-rose-50 text-rose-700 ring-rose-200">Expedite</Badge>
              ) : null}
              {overdue ? <Badge className="bg-rose-600 text-white ring-rose-600">Overdue</Badge> : null}
            </div>
            <p className="mt-1 text-sm text-slate-600">{submission.title}</p>
            <p className="mt-1 text-xs text-slate-500">
              {submission.partner.name} · {PRODUCT_LABEL[submission.productType]} ·{" "}
              {CHANNEL_LABEL[submission.channel]} · {PRIORITY_LABEL[submission.priority]} · opened{" "}
              {relativeTime(submission.createdAt)} by {submission.submittedBy.name ?? submission.submittedBy.email}
            </p>
          </div>

          {isStaff ? (
            <div className="flex items-center gap-2">
              {!mine ? (
                <Tooltip
                  align="right"
                  content={
                    <p className="text-[11px] leading-snug text-slate-600">
                      Assigns this submission to you and starts the clock on your review. Currently{" "}
                      {submission.assignedTo
                        ? `assigned to ${submission.assignedTo.name ?? submission.assignedTo.email}`
                        : "unassigned"}
                      .
                    </p>
                  }
                >
                  <form action={claimSubmission.bind(null, submission.id)}>
                    <Button type="submit" variant="secondary">Assign to me</Button>
                  </form>
                </Tooltip>
              ) : (
                <Badge className="bg-emerald-50 text-emerald-700 ring-emerald-200">Assigned to you</Badge>
              )}
              <Tooltip
                align="right"
                content={
                  <p className="text-[11px] leading-snug text-slate-600">
                    Runs the 20 published rules and the AI screen against v{selected.versionNo} again. Use it after
                    a rule changes. Findings you raised or dismissed are kept; only machine findings are replaced.
                  </p>
                }
              >
                <form action={rescreen.bind(null, submission.id)}>
                  <Button type="submit" variant="secondary">Re-run screen</Button>
                </form>
              </Tooltip>
            </div>
          ) : null}
        </div>
      </div>

      {isStaff ? (
        <Explainer title="How to review this">
          Read the creative first, then the findings on it. <span className="font-medium">Rule</span> findings are
          objective &mdash; a required disclosure is present or it is not &mdash; and each cites the regulation
          behind it. <span className="font-medium">AI</span> findings are judgment calls about the impression the
          ad leaves. Accept what you agree with, dismiss false positives (that is recorded, and it is how bad rules
          get found), add anything both screens missed, then decide.{" "}
          <span className="font-medium">You cannot approve while a BLOCKER is open.</span> Each version below is a
          separate snapshot with its own findings and its own decision, like commits on a pull request.
        </Explainer>
      ) : (
        <Explainer title="What happens now">
          Your creative was screened the moment you submitted it. Each finding cites the rule it comes from and
          suggests a concrete change. Once a reviewer requests changes you can submit a revision, which creates a
          new version &mdash; only what you changed gets highlighted for them, so re-review is quick. You can also
          test copy before submitting with <span className="font-medium">Pre-check</span>.
        </Explainer>
      )}

      {/* ---------- Version tabs ---------- */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 pb-0">
        <span className="mr-1 text-[11px] font-medium uppercase tracking-wide text-slate-500">Versions</span>
        {versions.map((v) => {
          const blockers = v.findings.filter((f) => f.severity === "BLOCKER").length;
          const decision = v.reviews[0]?.decision;
          const active = v.versionNo === selected.versionNo;
          return (
            <Link
              key={v.id}
              href={`/submissions/${submission.id}?v=${v.versionNo}`}
              className={`-mb-px flex items-center gap-1.5 border-b-2 px-3 py-1.5 text-xs font-medium transition ${
                active
                  ? "border-slate-900 text-slate-900"
                  : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
              }`}
            >
              v{v.versionNo}
              {blockers > 0 ? (
                <span className="rounded bg-rose-600 px-1 text-[10px] font-bold text-white">{blockers}</span>
              ) : v.findings.length === 0 ? (
                <span className="text-[10px] text-emerald-600">clean</span>
              ) : null}
              {decision ? (
                <span
                  className={`text-[10px] ${
                    decision === "APPROVE"
                      ? "text-emerald-600"
                      : decision === "REJECT"
                        ? "text-rose-600"
                        : "text-amber-600"
                  }`}
                >
                  {decision === "APPROVE" ? "approved" : decision === "REJECT" ? "rejected" : "changes"}
                </span>
              ) : null}
            </Link>
          );
        })}
        <span className="ml-auto text-[11px] text-slate-400">
          {isLatest ? "Viewing the current version" : `Viewing an earlier version · v${latest.versionNo} is current`}
        </span>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          {/* ---------- 1. The creative itself, first ---------- */}
          <Card>
            <CardHeader
              title={`Creative — v${selected.versionNo}`}
              subtitle={
                previous
                  ? selected.changeNote
                    ? `Partner's note: ${selected.changeNote}`
                    : `Changes from v${previous.versionNo} are highlighted`
                  : "Original submission"
              }
              action={<span className="text-[11px] text-slate-400">{relativeTime(selected.createdAt)}</span>}
            />
            <dl className="divide-y divide-slate-100 text-sm">
              {selected.headline || previous?.headline ? (
                <div className="px-5 py-3">
                  <dt className="flex items-center justify-between text-[11px] uppercase tracking-wide text-slate-500">
                    Headline
                    <DiffBadge before={previous?.headline} after={selected.headline} />
                  </dt>
                  <dd className="mt-1 font-medium text-slate-900">
                    <FieldDiff before={previous?.headline} after={selected.headline} empty="None" />
                  </dd>
                </div>
              ) : null}
              <div className="px-5 py-3">
                <dt className="flex items-center justify-between text-[11px] uppercase tracking-wide text-slate-500">
                  Body copy
                  <DiffBadge before={previous?.bodyCopy} after={selected.bodyCopy} />
                </dt>
                <dd className="mt-1 text-slate-700">
                  <FieldDiff before={previous?.bodyCopy} after={selected.bodyCopy} />
                </dd>
              </div>
              <div className="px-5 py-3">
                <dt className="flex items-center justify-between text-[11px] uppercase tracking-wide text-slate-500">
                  Disclosure
                  <DiffBadge before={previous?.disclosure} after={selected.disclosure} />
                </dt>
                <dd className="mt-1 text-xs text-slate-600">
                  <FieldDiff before={previous?.disclosure} after={selected.disclosure} />
                </dd>
              </div>
              {selected.landingUrl ? (
                <div className="px-5 py-3">
                  <dt className="text-[11px] uppercase tracking-wide text-slate-500">Landing page</dt>
                  <dd className="mt-1 break-all text-xs text-slate-600">{selected.landingUrl}</dd>
                </div>
              ) : null}
            </dl>
          </Card>

          {/* ---------- 2. What the screen concluded ---------- */}
          <Card>
            <CardHeader
              title={`Automated screen — v${selected.versionNo}`}
              subtitle={
                selected.screenedAt
                  ? `Ran ${relativeTime(selected.screenedAt)}${selected.aiModel ? ` · ${selected.aiModel}` : ""}`
                  : "Not yet screened"
              }
              action={<RiskBar score={selected.aiRiskScore} />}
            />
            <div className="px-5 py-4">
              {selected.aiSummary ? (
                <p className="text-sm text-slate-700">{selected.aiSummary}</p>
              ) : (
                <p className="text-sm text-slate-500">No summary available.</p>
              )}
              <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-500">
                <span>
                  <span className="font-medium text-slate-700">{findings.filter((f) => f.source === "RULE").length}</span>{" "}
                  from rules
                </span>
                <span>
                  <span className="font-medium text-slate-700">{findings.filter((f) => f.source === "AI").length}</span>{" "}
                  from AI
                </span>
                <span>
                  <span className="font-medium text-slate-700">
                    {findings.filter((f) => f.source === "REVIEWER").length}
                  </span>{" "}
                  from reviewers
                </span>
                {selected.aiTokensIn ? (
                  <span className="text-slate-400">
                    {selected.aiTokensIn} in / {selected.aiTokensOut} out tokens
                  </span>
                ) : null}
              </div>
            </div>
          </Card>

          {/* ---------- 3. Findings on this version ---------- */}
          <Card>
            <CardHeader
              title={`Findings on v${selected.versionNo}`}
              subtitle={
                findings.length === 0
                  ? "No issues identified"
                  : `${findings.length} total · ${openBlockers.length} open blocker(s)`
              }
            />
            {findings.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-emerald-700">
                This version passed every applicable check.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {findings.map((f) => (
                  <li key={f.id} className={`px-5 py-4 ${f.status === "DISMISSED" ? "opacity-55" : ""}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge className={`${SEVERITY_CLASS[f.severity]} ring-transparent`}>{f.severity}</Badge>
                      <Badge
                        className={
                          f.source === "AI"
                            ? "bg-violet-50 text-violet-700 ring-violet-200"
                            : f.source === "RULE"
                              ? "bg-sky-50 text-sky-700 ring-sky-200"
                              : "bg-slate-100 text-slate-700 ring-slate-200"
                        }
                      >
                        {SOURCE_LABEL[f.source]}
                      </Badge>
                      <span className="text-sm font-medium text-slate-900">{f.title}</span>
                      {f.status !== "OPEN" ? (
                        <Badge
                          className={
                            f.status === "DISMISSED"
                              ? "bg-slate-100 text-slate-600 ring-slate-200"
                              : f.status === "RESOLVED"
                                ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                                : "bg-sky-50 text-sky-700 ring-sky-200"
                          }
                        >
                          {f.status.toLowerCase()}
                        </Badge>
                      ) : null}
                    </div>

                    {f.rule ? (
                      <p className="mt-1 font-mono text-[11px] text-slate-500">
                        {f.rule.code} · {f.rule.citation}
                      </p>
                    ) : null}

                    <p className="mt-2 text-sm text-slate-700">{f.detail}</p>

                    {f.excerpt ? (
                      <blockquote className="mt-2 border-l-2 border-amber-300 bg-amber-50/60 px-3 py-1.5 text-xs text-slate-700">
                        {f.excerpt}
                      </blockquote>
                    ) : null}

                    {f.suggestion ? (
                      <p className="mt-2 rounded bg-slate-50 px-3 py-1.5 text-xs text-slate-600">
                        <span className="font-medium text-slate-700">Suggested fix: </span>
                        {f.suggestion}
                      </p>
                    ) : null}

                    {isStaff && isLatest ? (
                      <div className="mt-3 flex gap-2">
                        {f.status !== "ACCEPTED" ? (
                          <form action={setFindingStatus.bind(null, f.id, "ACCEPTED", undefined)}>
                            <Button type="submit" variant="secondary" className="!px-2 !py-1 !text-xs">
                              Accept
                            </Button>
                          </form>
                        ) : null}
                        {f.status !== "DISMISSED" ? (
                          <form
                            action={setFindingStatus.bind(
                              null,
                              f.id,
                              "DISMISSED",
                              "Reviewer judged this a false positive",
                            )}
                          >
                            <Button type="submit" variant="ghost" className="!px-2 !py-1 !text-xs">
                              Dismiss as false positive
                            </Button>
                          </form>
                        ) : (
                          <form action={setFindingStatus.bind(null, f.id, "OPEN", undefined)}>
                            <Button type="submit" variant="ghost" className="!px-2 !py-1 !text-xs">
                              Reopen
                            </Button>
                          </form>
                        )}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* ---------- 4. Discussion ---------- */}
          <Card>
            <CardHeader
              title="Discussion"
              subtitle={isStaff ? "Internal notes are hidden from the partner" : undefined}
            />
            <div className="divide-y divide-slate-100">
              {visibleComments.length === 0 ? (
                <p className="px-5 py-6 text-center text-sm text-slate-500">No comments yet.</p>
              ) : (
                visibleComments.map((c) => (
                  <div key={c.id} className={`px-5 py-3 ${c.internal ? "bg-amber-50/40" : ""}`}>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-medium text-slate-800">{c.author.name ?? c.author.email}</span>
                      <span className="text-slate-400">{relativeTime(c.createdAt)}</span>
                      {c.internal ? (
                        <Badge className="bg-amber-100 text-amber-800 ring-amber-200">Internal</Badge>
                      ) : null}
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{c.body}</p>
                  </div>
                ))
              )}
            </div>
            <form
              action={addComment.bind(null, submission.id)}
              className="space-y-2 border-t border-slate-200 px-5 py-4"
            >
              <textarea name="body" rows={2} required placeholder="Add a comment…" className={inputClass} />
              <div className="flex items-center justify-between">
                {isStaff ? (
                  <label className="flex items-center gap-1.5 text-xs text-slate-600">
                    <input type="checkbox" name="internal" className="rounded border-slate-300" />
                    Internal only
                  </label>
                ) : (
                  <span />
                )}
                <Button type="submit" variant="secondary">Comment</Button>
              </div>
            </form>
          </Card>
        </div>

        {/* ---------- Sidebar ---------- */}
        <div className="space-y-5">
          {!isLatest ? (
            <Card className="border-amber-300 bg-amber-50/60 px-4 py-3">
              <p className="text-xs text-amber-900">
                You are viewing v{selected.versionNo}, which is historical. Decisions and finding actions apply to
                the current version only.{" "}
                <Link href={`/submissions/${submission.id}`} className="font-medium underline underline-offset-2">
                  Go to v{latest.versionNo}
                </Link>
              </p>
            </Card>
          ) : null}

          {isStaff && isLatest ? (
            <Card>
              <CardHeader title="Decision" subtitle={`Applies to v${latest.versionNo}`} />
              <form action={decide.bind(null, submission.id)} className="space-y-3 px-5 py-4">
                {openBlockers.length > 0 ? (
                  <p className="rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-inset ring-rose-200">
                    {openBlockers.length} open blocker{openBlockers.length > 1 ? "s" : ""}. Approval is disabled
                    until each is dismissed with a reason, or you request changes.
                  </p>
                ) : null}
                <Field label="Notes to the partner">
                  <textarea
                    name="notes"
                    rows={3}
                    className={inputClass}
                    placeholder="What needs to change, and why."
                  />
                </Field>
                <div className="grid gap-2">
                  <Button
                    type="submit"
                    name="decision"
                    value="APPROVE"
                    disabled={openBlockers.length > 0}
                    className="w-full !bg-emerald-600 hover:!bg-emerald-500"
                  >
                    Approve
                  </Button>
                  <Button type="submit" name="decision" value="REQUEST_CHANGES" variant="secondary" className="w-full">
                    Request changes
                  </Button>
                  <Button type="submit" name="decision" value="REJECT" variant="danger" className="w-full">
                    Reject
                  </Button>
                </div>
              </form>
            </Card>
          ) : null}

          {isStaff && isLatest ? (
            <Card>
              <CardHeader title="Raise a finding" subtitle="Something the screens missed" />
              <form action={addFinding.bind(null, submission.id)} className="space-y-2.5 px-5 py-4">
                <Field label="Title" required>
                  <input name="title" required className={inputClass} placeholder="e.g. Claim needs substantiation" />
                </Field>
                <Field label="Severity">
                  <select name="severity" defaultValue="MEDIUM" className={inputClass}>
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
                <Button type="submit" variant="secondary" className="w-full">Add finding</Button>
              </form>
            </Card>
          ) : null}

          {!isStaff && isLatest && ["CHANGES_REQUESTED", "REJECTED"].includes(submission.status) ? (
            <Card>
              <CardHeader title="Submit a revision" subtitle={`Creates v${latest.versionNo + 1}`} />
              <form action={reviseCreative.bind(null, submission.id)} className="space-y-2.5 px-5 py-4">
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
                <Button type="submit" className="w-full">Resubmit for review</Button>
              </form>
            </Card>
          ) : null}

          {isStaff ? (
            <Card>
              <CardHeader title="Details" />
              <dl className="space-y-1.5 px-5 py-4 text-xs">
                <Row label="Owner" value={submission.assignedTo?.name ?? "Unassigned"} />
                <Row label="Due" value={relativeTime(submission.dueAt)} tone={overdue ? "bad" : undefined} />
                <Row label="First human touch" value={relativeTime(submission.firstTouchAt)} />
                <Row label="Partner trust" value={`${submission.partner.trustScore}/100`} />
                <Row label="Versions" value={String(versions.length)} />
              </dl>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="History" subtitle="Append-only" />
            <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
              {submission.auditEvents.map((e) => (
                <li key={e.id} className="px-5 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-700">
                      {e.action.replace(/_/g, " ").toLowerCase()}
                    </span>
                    <span className="shrink-0 text-slate-400">{relativeTime(e.createdAt)}</span>
                  </div>
                  <p className="mt-0.5 text-slate-600">{e.summary}</p>
                  {e.actor ? <p className="text-slate-400">{e.actor.name ?? e.actor.email}</p> : null}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: "bad" }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-slate-500">{label}</dt>
      <dd className={tone === "bad" ? "font-medium text-rose-600" : "text-slate-800"}>{value}</dd>
    </div>
  );
}

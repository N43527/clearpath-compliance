import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Badge, Button, Card, CardHeader, Field, RiskBar, inputClass } from "@/components/ui";
import { Explainer } from "@/components/Explainer";
import {
  CHANNEL_LABEL,
  DECISION_LABEL,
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

export default async function SubmissionDetail({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/signin");
  const { id } = await params;
  const me = session.user;
  const isStaff = me.role !== "PARTNER";

  const submission = await prisma.submission.findUnique({
    where: { id },
    include: {
      partner: true,
      submittedBy: true,
      assignedTo: true,
      versions: {
        orderBy: { versionNo: "desc" },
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

  // A partner may only read their own organisation's submissions.
  if (!isStaff && submission.partnerId !== me.partnerId) notFound();

  const current = submission.versions[0];
  const findings = [...current.findings].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
  );
  const openBlockers = findings.filter((f) => f.severity === "BLOCKER" && f.status === "OPEN");
  const visibleComments = submission.comments.filter((c) => isStaff || !c.internal);
  const overdue = isOverdue(submission.dueAt, submission.status);

  const reviewers = isStaff
    ? await prisma.user.findMany({
        where: { role: { in: ["REVIEWER", "MANAGER"] } },
        orderBy: { name: "asc" },
      })
    : [];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div>
        <Link href={isStaff ? "/queue" : "/submissions"} className="text-xs text-slate-500 hover:underline">
          ← Back
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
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
              {CHANNEL_LABEL[submission.channel]} · {PRIORITY_LABEL[submission.priority]} · submitted{" "}
              {relativeTime(submission.createdAt)} by {submission.submittedBy.name ?? submission.submittedBy.email}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {isStaff && submission.assignedToId !== me.id ? (
              <form action={claimSubmission.bind(null, submission.id)}>
                <Button type="submit" variant="secondary">Claim</Button>
              </form>
            ) : null}
            {isStaff ? (
              <form action={rescreen.bind(null, submission.id)}>
                <Button type="submit" variant="secondary">Re-screen</Button>
              </form>
            ) : null}
          </div>
        </div>
      </div>

      {isStaff ? (
        <Explainer title="How to review this">
          The findings below came from two places. <span className="font-medium">Rule</span> findings are objective
          checks &mdash; a required disclosure is present or it is not &mdash; and each cites the regulation behind
          it. <span className="font-medium">AI</span> findings are judgment calls about the impression the ad
          leaves, which no rule can settle. Accept the ones you agree with, dismiss any false positive (that is
          recorded, and it is how bad rules get found), and add anything both screens missed. Then decide on the
          right. <span className="font-medium">You cannot approve while a BLOCKER is still open</span> &mdash;
          dismiss it with a reason or send the creative back.
        </Explainer>
      ) : (
        <Explainer title="What happens now">
          Your creative was screened automatically the moment you submitted it. Anything below needs fixing before
          a reviewer will approve it &mdash; each finding cites the rule it comes from and suggests a concrete
          change. Once a reviewer requests changes you can submit a revision here, and only what changed gets
          re-screened. You can also test copy before submitting with{" "}
          <span className="font-medium">Pre-check</span>.
        </Explainer>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          {/* Pre-screen summary */}
          <Card>
            <CardHeader
              title={`Automated pre-screen — v${current.versionNo}`}
              subtitle={
                current.screenedAt
                  ? `Screened ${relativeTime(current.screenedAt)}${current.aiModel ? ` · ${current.aiModel}` : ""}`
                  : "Not yet screened"
              }
              action={<RiskBar score={current.aiRiskScore} />}
            />
            <div className="px-5 py-4">
              {current.aiSummary ? (
                <p className="text-sm text-slate-700">{current.aiSummary}</p>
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
                  <span className="font-medium text-slate-700">{findings.filter((f) => f.source === "REVIEWER").length}</span>{" "}
                  from reviewers
                </span>
                {current.aiTokensIn ? (
                  <span className="text-slate-400">
                    {current.aiTokensIn} in / {current.aiTokensOut} out tokens
                  </span>
                ) : null}
              </div>
            </div>
          </Card>

          {/* Findings */}
          <Card>
            <CardHeader
              title="Findings"
              subtitle={
                findings.length === 0
                  ? "No issues identified"
                  : `${findings.length} total · ${openBlockers.length} open blocker(s)`
              }
            />
            {findings.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-emerald-700">
                This creative passed every applicable check.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {findings.map((f) => (
                  <li key={f.id} className={`px-5 py-4 ${f.status === "DISMISSED" ? "opacity-55" : ""}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge className={`${SEVERITY_CLASS[f.severity]} ring-transparent`}>{f.severity}</Badge>
                      <Badge>{SOURCE_LABEL[f.source]}</Badge>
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
                      <p className="mt-1 text-[11px] text-slate-500">
                        <span className="font-medium text-slate-600">{f.rule.code}</span> · {f.rule.citation}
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

                    {isStaff && (f.status === "OPEN" || f.status === "ACCEPTED" || f.status === "DISMISSED") ? (
                      <div className="mt-3 flex gap-2">
                        {f.status !== "ACCEPTED" ? (
                          <form action={setFindingStatus.bind(null, f.id, "ACCEPTED", undefined)}>
                            <Button type="submit" variant="secondary" className="!px-2 !py-1 !text-xs">
                              Accept
                            </Button>
                          </form>
                        ) : null}
                        {f.status !== "DISMISSED" ? (
                          <form action={setFindingStatus.bind(null, f.id, "DISMISSED", "Reviewer judged this a false positive")}>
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

          {/* The creative itself */}
          <Card>
            <CardHeader title={`Creative — v${current.versionNo}`} subtitle={current.changeNote ?? undefined} />
            <dl className="divide-y divide-slate-100 text-sm">
              {current.headline ? (
                <div className="px-5 py-3">
                  <dt className="text-[11px] uppercase tracking-wide text-slate-500">Headline</dt>
                  <dd className="mt-1 font-medium text-slate-900">{current.headline}</dd>
                </div>
              ) : null}
              <div className="px-5 py-3">
                <dt className="text-[11px] uppercase tracking-wide text-slate-500">Body copy</dt>
                <dd className="mt-1 whitespace-pre-wrap text-slate-700">{current.bodyCopy}</dd>
              </div>
              <div className="px-5 py-3">
                <dt className="text-[11px] uppercase tracking-wide text-slate-500">Disclosure</dt>
                <dd className="mt-1 whitespace-pre-wrap text-xs text-slate-600">
                  {current.disclosure || <span className="text-rose-600">None provided</span>}
                </dd>
              </div>
              {current.landingUrl ? (
                <div className="px-5 py-3">
                  <dt className="text-[11px] uppercase tracking-wide text-slate-500">Landing page</dt>
                  <dd className="mt-1">
                    <span className="break-all text-xs text-slate-600">{current.landingUrl}</span>
                  </dd>
                </div>
              ) : null}
            </dl>
          </Card>

          {/* Discussion */}
          <Card>
            <CardHeader title="Discussion" subtitle={isStaff ? "Internal notes are hidden from the partner" : undefined} />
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
            <form action={addComment.bind(null, submission.id)} className="space-y-2 border-t border-slate-200 px-5 py-4">
              <textarea
                name="body"
                rows={2}
                required
                placeholder="Add a comment…"
                className={inputClass}
              />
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

        {/* Sidebar */}
        <div className="space-y-5">
          {isStaff ? (
            <Card>
              <CardHeader title="Decision" />
              <form action={decide.bind(null, submission.id)} className="space-y-3 px-5 py-4">
                {openBlockers.length > 0 ? (
                  <p className="rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-inset ring-rose-200">
                    {openBlockers.length} open blocker{openBlockers.length > 1 ? "s" : ""}. Approval is disabled until
                    each is accepted and fixed, or dismissed with a reason.
                  </p>
                ) : null}
                <Field label="Notes to the partner">
                  <textarea name="notes" rows={3} className={inputClass} placeholder="What needs to change, and why." />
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

          {isStaff ? (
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

          {!isStaff && ["CHANGES_REQUESTED", "REJECTED"].includes(submission.status) ? (
            <Card>
              <CardHeader title="Submit a revision" subtitle={`Creates v${current.versionNo + 1}`} />
              <form action={reviseCreative.bind(null, submission.id)} className="space-y-2.5 px-5 py-4">
                <Field label="Headline">
                  <input name="headline" defaultValue={current.headline ?? ""} className={inputClass} />
                </Field>
                <Field label="Body copy" required>
                  <textarea name="bodyCopy" rows={5} required defaultValue={current.bodyCopy} className={inputClass} />
                </Field>
                <Field label="Disclosure">
                  <textarea name="disclosure" rows={4} defaultValue={current.disclosure ?? ""} className={inputClass} />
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
              <CardHeader title="Assignment" />
              <div className="px-5 py-4 text-sm">
                <p className="text-slate-600">
                  {submission.assignedTo
                    ? `Assigned to ${submission.assignedTo.name ?? submission.assignedTo.email}`
                    : "Unassigned"}
                </p>
                <dl className="mt-3 space-y-1.5 text-xs text-slate-500">
                  <div className="flex justify-between">
                    <dt>Due</dt>
                    <dd className={overdue ? "font-medium text-rose-600" : "text-slate-700"}>
                      {relativeTime(submission.dueAt)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>First human touch</dt>
                    <dd className="text-slate-700">{relativeTime(submission.firstTouchAt)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Partner trust</dt>
                    <dd className="text-slate-700">{submission.partner.trustScore}/100</dd>
                  </div>
                </dl>
                {reviewers.length > 0 && me.role === "MANAGER" ? (
                  <div className="mt-3 space-y-1.5">
                    {reviewers
                      .filter((r) => r.id !== submission.assignedToId)
                      .map((r) => (
                        <form key={r.id} action={async () => {
                          "use server";
                          const { assignSubmission } = await import("@/lib/actions");
                          await assignSubmission(submission.id, r.id);
                        }}>
                          <button className="w-full rounded-md px-2 py-1 text-left text-xs text-slate-600 transition hover:bg-slate-100">
                            Assign to {r.name ?? r.email}
                          </button>
                        </form>
                      ))}
                  </div>
                ) : null}
              </div>
            </Card>
          ) : null}

          {/* Version history */}
          <Card>
            <CardHeader title="Versions" subtitle={`${submission.versions.length} submitted`} />
            <ul className="divide-y divide-slate-100">
              {submission.versions.map((v) => (
                <li key={v.id} className="px-5 py-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-800">v{v.versionNo}</span>
                    <span className="text-slate-500">{relativeTime(v.createdAt)}</span>
                  </div>
                  {v.changeNote ? <p className="mt-0.5 text-slate-600">{v.changeNote}</p> : null}
                  {v.reviews.map((r) => (
                    <p key={r.id} className="mt-0.5 text-slate-500">
                      {DECISION_LABEL[r.decision]} by {r.reviewer.name ?? r.reviewer.email}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          </Card>

          {/* Audit trail */}
          <Card>
            <CardHeader title="Audit trail" subtitle="Append-only" />
            <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
              {submission.auditEvents.map((e) => (
                <li key={e.id} className="px-5 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-700">{e.action.replace(/_/g, " ").toLowerCase()}</span>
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

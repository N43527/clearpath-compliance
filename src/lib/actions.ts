"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/auth";
import { prisma } from "./prisma";
import { createRevision, createSubmission, recordAudit, screenVersion } from "./screening";
import type { Channel, Decision, ProductType, Role, Severity } from "@prisma/client";

async function requireUser(roles?: Role[]) {
  const session = await auth();
  if (!session?.user) redirect("/signin");
  if (roles && !roles.includes(session.user.role)) {
    throw new Error("You do not have permission to perform this action.");
  }
  return session.user;
}

const submissionSchema = z.object({
  title: z.string().min(3).max(200),
  productType: z.enum(["PERSONAL_LOAN", "CREDIT_CARD", "MORTGAGE_PREQUAL"]),
  channel: z.enum(["PAID_SEARCH", "PAID_SOCIAL", "DISPLAY", "EMAIL", "SMS", "AFFILIATE_LANDING_PAGE"]),
  priority: z.coerce.number().int().min(1).max(3),
  headline: z.string().max(300).optional(),
  bodyCopy: z.string().min(10, "Body copy is required"),
  disclosure: z.string().optional(),
  landingUrl: z.string().url().optional().or(z.literal("")),
  partnerId: z.string().optional(),
});

export async function submitCreative(formData: FormData) {
  const user = await requireUser();
  const parsed = submissionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => i.message).join("; ");
    redirect(`/submissions/new?error=${encodeURIComponent(msg)}`);
  }
  const d = parsed.data;

  // A partner can only ever submit on behalf of their own organisation. Staff
  // choose. This is enforced here, not in the form, because the form is
  // client-side and the server is the only thing that actually decides.
  let partnerId = user.partnerId ?? undefined;
  if (user.role !== "PARTNER") partnerId = d.partnerId || undefined;
  if (!partnerId) {
    const fallback = await prisma.partner.findFirst({ orderBy: { name: "asc" } });
    partnerId = fallback?.id;
  }
  if (!partnerId) throw new Error("No partner organisation available to submit under.");

  const submission = await createSubmission({
    title: d.title,
    productType: d.productType,
    channel: d.channel,
    priority: d.priority,
    partnerId,
    submittedById: user.id,
    headline: d.headline || undefined,
    bodyCopy: d.bodyCopy,
    disclosure: d.disclosure || undefined,
    landingUrl: d.landingUrl || undefined,
  });

  revalidatePath("/queue");
  revalidatePath("/submissions");
  redirect(`/submissions/${submission.id}`);
}

export async function reviseCreative(submissionId: string, formData: FormData) {
  const user = await requireUser();
  const bodyCopy = String(formData.get("bodyCopy") ?? "");
  if (bodyCopy.trim().length < 10) throw new Error("Body copy is required.");

  await createRevision(submissionId, user.id, {
    headline: String(formData.get("headline") ?? "") || undefined,
    bodyCopy,
    disclosure: String(formData.get("disclosure") ?? "") || undefined,
    landingUrl: String(formData.get("landingUrl") ?? "") || undefined,
    changeNote: String(formData.get("changeNote") ?? "") || undefined,
  });

  revalidatePath(`/submissions/${submissionId}`);
  revalidatePath("/queue");
}

export async function claimSubmission(submissionId: string) {
  const user = await requireUser(["REVIEWER", "MANAGER", "ADMIN"]);
  const existing = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: { firstTouchAt: true, reference: true, status: true },
  });

  await prisma.submission.update({
    where: { id: submissionId },
    data: {
      assignedToId: user.id,
      // Taking a submission is what starts the review; screening only prepared
      // it. Statuses already past review are left alone.
      status: existing && ["SUBMITTED", "SCREENING"].includes(existing.status) ? "IN_REVIEW" : undefined,
      // firstTouchAt is set once and never overwritten — it measures how long a
      // submission waited for a human, which is the number a manager needs.
      firstTouchAt: existing?.firstTouchAt ?? new Date(),
    },
  });

  await recordAudit("ASSIGNED", `${existing?.reference} claimed by ${user.name ?? user.email}.`, {
    submissionId,
    actorId: user.id,
  });
  revalidatePath("/queue");
  revalidatePath(`/submissions/${submissionId}`);
}

/**
 * Assign or unassign. Reviewers may reassign among themselves as well as
 * managers: on a compliance team of three, work changes hands constantly and
 * routing every handoff through a manager would be the bottleneck this product
 * exists to remove.
 */
export async function assignSubmission(submissionId: string, reviewerId: string | null) {
  const user = await requireUser(["REVIEWER", "MANAGER", "ADMIN"]);
  const reviewer = reviewerId
    ? await prisma.user.findUnique({ where: { id: reviewerId }, select: { name: true, email: true } })
    : null;
  const current = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: { status: true, firstTouchAt: true },
  });
  const inTriage = current && ["SUBMITTED", "SCREENING", "IN_REVIEW"].includes(current.status);
  await prisma.submission.update({
    where: { id: submissionId },
    data: {
      assignedToId: reviewerId,
      // Giving it an owner starts the review; handing it back to the pool
      // returns it to the backlog where someone will see it.
      status: inTriage ? (reviewerId ? "IN_REVIEW" : "SUBMITTED") : undefined,
      firstTouchAt: reviewerId ? current?.firstTouchAt ?? new Date() : current?.firstTouchAt,
    },
  });
  await recordAudit(
    reviewerId ? "ASSIGNED" : "UNASSIGNED",
    reviewerId ? `Assigned to ${reviewer?.name ?? reviewer?.email}.` : "Returned to the unassigned pool.",
    { submissionId, actorId: user.id },
  );
  revalidatePath("/queue");
  revalidatePath(`/submissions/${submissionId}`);
}

export async function decide(submissionId: string, formData: FormData) {
  const user = await requireUser(["REVIEWER", "MANAGER", "ADMIN"]);
  const decision = String(formData.get("decision") ?? "") as Decision;
  if (!["APPROVE", "REQUEST_CHANGES", "REJECT"].includes(decision)) {
    throw new Error("Unknown decision.");
  }
  const notes = String(formData.get("notes") ?? "") || undefined;

  const version = await prisma.submissionVersion.findFirst({
    where: { submissionId },
    orderBy: { versionNo: "desc" },
    include: { findings: true },
  });
  if (!version) throw new Error("Nothing to decide on.");

  // An open BLOCKER cannot be approved away silently. The reviewer must either
  // dismiss the finding (recording why) or request changes. This is the single
  // most important control in the product: it is what makes the audit trail
  // mean something.
  const openBlockers = version.findings.filter(
    (f) => f.severity === "BLOCKER" && f.status === "OPEN",
  );
  if (decision === "APPROVE" && openBlockers.length > 0) {
    throw new Error(
      `Cannot approve with ${openBlockers.length} open blocker(s). Dismiss them with a reason or request changes.`,
    );
  }

  // One decision per reviewer per version. A second press would create a
  // second review row and a second email to the partner.
  const existingDecision = await prisma.review.findFirst({
    where: { versionId: version.id, reviewerId: user.id, decision },
    select: { id: true },
  });
  if (existingDecision) {
    revalidatePath(`/submissions/${submissionId}`);
    return;
  }

  await prisma.review.create({
    data: { versionId: version.id, reviewerId: user.id, decision, notes },
  });

  const status =
    decision === "APPROVE" ? "APPROVED" : decision === "REJECT" ? "REJECTED" : "CHANGES_REQUESTED";

  await prisma.submission.update({
    where: { id: submissionId },
    data: {
      status,
      decidedAt: decision === "REQUEST_CHANGES" ? null : new Date(),
      firstTouchAt: undefined,
    },
  });

  await recordAudit(decision, `v${version.versionNo} — ${status.toLowerCase().replace("_", " ")}.`, {
    submissionId,
    actorId: user.id,
    metadata: { decision, notes: notes ?? null, versionNo: version.versionNo },
  });

  await updateTrustScore(submissionId);
  await emailDecision(submissionId, version.id, decision, notes, user.name ?? user.email ?? "the compliance team");

  revalidatePath("/queue");
  revalidatePath("/analytics");
  revalidatePath(`/submissions/${submissionId}`);
}

export async function setFindingStatus(findingId: string, status: "ACCEPTED" | "DISMISSED" | "OPEN", reason?: string) {
  const user = await requireUser(["REVIEWER", "MANAGER", "ADMIN"]);
  const finding = await prisma.finding.update({
    where: { id: findingId },
    data: { status },
    include: { version: { select: { submissionId: true, versionNo: true } } },
  });

  await recordAudit(
    `FINDING_${status}`,
    `${status === "DISMISSED" ? "Dismissed" : status === "ACCEPTED" ? "Accepted" : "Reopened"}: ${finding.title}` +
      (reason ? ` — ${reason}` : ""),
    { submissionId: finding.version.submissionId, actorId: user.id, metadata: { findingId, status } },
  );

  revalidatePath(`/submissions/${finding.version.submissionId}`);
}

export async function addFinding(submissionId: string, formData: FormData) {
  const user = await requireUser(["REVIEWER", "MANAGER", "ADMIN"]);
  const version = await prisma.submissionVersion.findFirst({
    where: { submissionId },
    orderBy: { versionNo: "desc" },
  });
  if (!version) throw new Error("No version to annotate.");

  const title = String(formData.get("title") ?? "").trim();
  if (!title) throw new Error("A finding needs a title.");

  // Burst protection. A reviewer who gets no feedback from the button presses
  // it again, and two identical findings on one ad is worse than none: the
  // partner reads it as the tool being confused, and the second one has to be
  // dismissed by hand. Matching on title rather than a time window because
  // the same title twice on one version is never intentional.
  const duplicate = await prisma.finding.findFirst({
    where: {
      versionId: version.id,
      source: "REVIEWER",
      title,
      status: { not: "DISMISSED" },
    },
    select: { id: true },
  });
  if (duplicate) {
    revalidatePath(`/submissions/${submissionId}`);
    return;
  }

  await prisma.finding.create({
    data: {
      versionId: version.id,
      source: "REVIEWER",
      severity: (String(formData.get("severity")) || "MEDIUM") as "BLOCKER",
      status: "ACCEPTED",
      title,
      detail: String(formData.get("detail") ?? ""),
      suggestion: String(formData.get("suggestion") ?? "") || undefined,
    },
  });

  await recordAudit("FINDING_ADDED", `Reviewer raised: ${title}`, { submissionId, actorId: user.id });
  revalidatePath(`/submissions/${submissionId}`);
}

export async function addComment(submissionId: string, formData: FormData) {
  const user = await requireUser();
  const body = String(formData.get("body") ?? "").trim();
  if (!body) return;
  // Only staff may post internal notes; a partner's "internal" flag is ignored.
  const internal = user.role !== "PARTNER" && formData.get("internal") === "on";
  const findingId = String(formData.get("findingId") ?? "") || null;

  // Same burst protection: identical text from the same author within a
  // minute is a double click, not two comments.
  const echo = await prisma.comment.findFirst({
    where: {
      submissionId,
      authorId: user.id,
      body,
      createdAt: { gt: new Date(Date.now() - 60_000) },
    },
    select: { id: true },
  });
  if (echo) {
    revalidatePath(`/submissions/${submissionId}`);
    return;
  }

  await prisma.comment.create({
    data: { submissionId, authorId: user.id, body, internal, findingId },
  });

  // Internal notes are, by definition, not for the partner.
  if (!internal && user.role !== "PARTNER") {
    await emailPartnerComment(submissionId, body, user.name ?? user.email ?? "the compliance team");
  }
  revalidatePath(`/submissions/${submissionId}`);
}

export async function rescreen(submissionId: string) {
  const user = await requireUser(["REVIEWER", "MANAGER", "ADMIN"]);
  const version = await prisma.submissionVersion.findFirst({
    where: { submissionId },
    orderBy: { versionNo: "desc" },
  });
  if (!version) return;
  await screenVersion(version.id, user.id);
  revalidatePath(`/submissions/${submissionId}`);
}

/**
 * Partner trust score.
 *
 * The first version divided approvals by rejections over the last twenty
 * decided submissions. One approval therefore produced a score of 100, and the
 * partner with the worst findings-per-ad in the product sat at the top of the
 * list — two quality signals on the same row flatly contradicting each other,
 * which makes both useless.
 *
 * Three things actually distinguish a partner worth trusting:
 *
 *   outcomes   — what share of decided work was approved rather than rejected
 *   cleanliness— how many findings their ads carry, since that is reviewer
 *                time spent whether or not the ad is eventually approved
 *   rework     — how many revisions it takes, which is the round-trip cost
 *
 * And all three are shrunk toward neutral while the sample is small. A score
 * of 100 off a single approval is not confidence, it is noise with a decimal
 * point: `confidence = n / (n + 5)` means a partner needs roughly five pieces
 * of evidence before the number carries its full weight.
 */
async function updateTrustScore(submissionId: string) {
  const sub = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: { partnerId: true },
  });
  if (!sub) return;

  const history = await prisma.submission.findMany({
    where: { partnerId: sub.partnerId },
    orderBy: { updatedAt: "desc" },
    take: 30,
    select: {
      status: true,
      versions: { select: { findings: { where: { status: { not: "DISMISSED" } }, select: { severity: true } } } },
    },
  });
  if (history.length === 0) return;

  const decided = history.filter((h) => ["APPROVED", "REJECTED"].includes(h.status));
  const approved = decided.filter((h) => h.status === "APPROVED").length;
  const rejected = decided.length - approved;

  // Outcomes: −1 (all rejected) to +1 (all approved).
  const outcomeSignal = decided.length ? (approved - rejected) / decided.length : 0;

  // Cleanliness: findings per ad, where two or fewer is good and six or more
  // is bad. Blockers count double — they are the ones that cannot ship.
  const totalFindings = history.reduce(
    (n, h) =>
      n +
      h.versions.reduce(
        (m, v) => m + v.findings.reduce((k, f) => k + (f.severity === "BLOCKER" ? 2 : 1), 0),
        0,
      ),
    0,
  );
  const perAd = totalFindings / history.length;
  const cleanSignal = Math.max(-1, Math.min(1, (3 - perAd) / 3));

  // Rework: one version is ideal, three or more is a partner who is not
  // reading the feedback.
  const avgVersions = history.reduce((n, h) => n + h.versions.length, 0) / history.length;
  const reworkSignal = Math.max(-1, Math.min(1, (2 - avgVersions) / 1.5));

  const signal = 0.45 * outcomeSignal + 0.35 * cleanSignal + 0.2 * reworkSignal;
  const confidence = history.length / (history.length + 5);
  const score = Math.max(0, Math.min(100, Math.round(50 + 50 * signal * confidence)));

  await prisma.partner.update({ where: { id: sub.partnerId }, data: { trustScore: score } });
}

/**
 * Run the screens without creating anything.
 *
 * Deliberately deterministic-only: this is an unauthenticated-cost surface a
 * partner can hit repeatedly, and billing a model call per keystroke-fix cycle
 * would be the wrong trade. The rules are the part a partner can act on anyway
 * — a net-impression judgment needs a reviewer.
 */
export async function precheck(input: {
  productType: "PERSONAL_LOAN" | "CREDIT_CARD" | "MORTGAGE_PREQUAL";
  channel: "PAID_SEARCH" | "PAID_SOCIAL" | "DISPLAY" | "EMAIL" | "SMS" | "AFFILIATE_LANDING_PAGE";
  headline: string;
  bodyCopy: string;
  disclosure: string;
}) {
  await requireUser();
  const { runDeterministicRules, RULES_BY_CODE, SEVERITY_ORDER } = await import("./rules");

  const raw = runDeterministicRules({
    headline: input.headline || null,
    bodyCopy: input.bodyCopy,
    disclosure: input.disclosure || null,
    landingUrl: null,
    productType: input.productType,
    channel: input.channel,
  });

  const findings = raw
    .map((f) => ({ ...f, citation: RULES_BY_CODE.get(f.ruleCode)?.citation ?? "" }))
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  const blockers = findings.filter((f) => f.severity === "BLOCKER").length;
  const worst = findings.length ? Math.min(...findings.map((f) => SEVERITY_ORDER[f.severity])) : 99;
  const riskScore = findings.length === 0 ? 5 : Math.min(100, ([90, 70, 45, 25, 10][worst] ?? 10) + findings.length * 2);

  return { findings, blockers, riskScore, productType: input.productType, channel: input.channel };
}

/**
 * Revise through a capability link, with no signed-in user.
 *
 * The token is re-resolved here rather than trusted from the page render. A
 * server action is a public endpoint: anyone can post to it with any argument,
 * so the fact that the page already checked the token proves nothing about
 * this request.
 */
export async function reviseViaLink(token: string, formData: FormData) {
  const { resolveShareLink } = await import("./shareLinks");
  const link = await resolveShareLink(token);
  if (!link.ok) throw new Error("This link is no longer valid.");

  const submission = await prisma.submission.findUnique({
    where: { id: link.submissionId },
    select: { status: true, submittedById: true },
  });
  if (!submission) throw new Error("Submission not found.");

  // A link holder may revise anything that is not finished. Settled work is
  // off limits — a stale link must not overwrite an approved ad.
  //
  // This deliberately allows revising while a submission is merely queued or
  // under review, because the page offers exactly that when the automated
  // re-screen still reports problems: the partner already knows what is wrong
  // and should not have to wait for a human to repeat it. An earlier version
  // of this guard only allowed CHANGES_REQUESTED, so the page offered an edit
  // the server then refused — the UI and the rule disagreed, and the partner
  // got a server error for doing what they were invited to do.
  if (["APPROVED", "WITHDRAWN"].includes(submission.status)) {
    throw new Error("This ad has already been settled and can no longer be changed.");
  }

  const bodyCopy = String(formData.get("bodyCopy") ?? "");
  if (bodyCopy.trim().length < 10) throw new Error("Body copy is required.");

  await createRevision(link.submissionId, submission.submittedById, {
    headline: String(formData.get("headline") ?? "") || undefined,
    bodyCopy,
    disclosure: String(formData.get("disclosure") ?? "") || undefined,
    changeNote: "Revised by the partner via a share link.",
  });

  const { notifyStaff, staffRecipients } = await import("./notify");
  const sub = await prisma.submission.findUnique({
    where: { id: link.submissionId },
    select: { reference: true, title: true, assignedToId: true, versions: { select: { id: true } } },
  });
  // Tell the person who owns it, or everyone if it is unowned.
  const targets = sub?.assignedToId
    ? [{ id: sub.assignedToId }]
    : await staffRecipients();
  for (const t of targets) {
    await notifyStaff({
      dedupeKey: `revision:${link.submissionId}:${sub?.versions.length}:${t.id}`,
      toUserId: t.id,
      subject: `${sub?.reference} — partner sent a revision`,
      body: `${sub?.title}. The new version has already been screened.`,
      actionUrl: `/submissions/${link.submissionId}`,
      submissionId: link.submissionId,
    });
  }

  revalidatePath(`/p/${token}`);
  revalidatePath("/queue");
}

/** Issue (or re-issue) the partner link for a submission. */
export async function issueShareLink(submissionId: string) {
  const user = await requireUser(["REVIEWER", "MANAGER", "ADMIN"]);
  const { createShareLink } = await import("./shareLinks");
  const link = await createShareLink(submissionId, user.id);
  await recordAudit("LINK_ISSUED", "Partner link issued; any previous link was revoked.", {
    submissionId,
    actorId: user.id,
  });
  revalidatePath(`/submissions/${submissionId}`);
  return link.token;
}

/**
 * Rewrite a finding before it reaches the partner.
 *
 * The screens produce a draft, not a verdict. A reviewer who can fix a
 * half-right suggestion or soften a phrasing in ten seconds saves the partner a
 * whole round trip — and a round trip is the unit of cost this product exists
 * to reduce. The original text is preserved so the edit is auditable and so
 * pre-screen precision is still measured against what the machine actually
 * wrote, not against what a human improved it into.
 */
export async function updateFinding(findingId: string, formData: FormData) {
  const user = await requireUser(["REVIEWER", "MANAGER", "ADMIN"]);
  const existing = await prisma.finding.findUnique({
    where: { id: findingId },
    include: { version: { select: { submissionId: true } } },
  });
  if (!existing) throw new Error("Unknown finding.");

  const title = String(formData.get("title") ?? "").trim();
  const detail = String(formData.get("detail") ?? "").trim();
  const suggestion = String(formData.get("suggestion") ?? "").trim();
  const excerpt = String(formData.get("excerpt") ?? "").trim();
  const severity = String(formData.get("severity") ?? existing.severity);
  if (!title) throw new Error("A finding needs a title.");

  await prisma.finding.update({
    where: { id: findingId },
    data: {
      title,
      detail,
      suggestion: suggestion || null,
      excerpt: excerpt || null,
      severity: severity as "BLOCKER",
      editedAt: new Date(),
      editedById: user.id,
      // Capture the machine's wording the first time it is changed, not on
      // every subsequent edit.
      originalTitle: existing.originalTitle ?? existing.title,
      originalDetail: existing.originalDetail ?? existing.detail,
      originalSuggestion: existing.originalSuggestion ?? existing.suggestion,
      // Editing is an implicit endorsement: you do not rewrite a finding you
      // think is wrong, you dismiss it.
      status: existing.status === "DISMISSED" ? existing.status : "ACCEPTED",
    },
  });

  await recordAudit("FINDING_EDITED", `Reworded before sending to the partner: ${title}`, {
    submissionId: existing.version.submissionId,
    actorId: user.id,
    metadata: { findingId },
  });
  revalidatePath(`/submissions/${existing.version.submissionId}`);
}

/** A partner replying through their link. Public by definition — no internal notes. */
export async function commentViaLink(token: string, formData: FormData) {
  const { resolveShareLink } = await import("./shareLinks");
  const link = await resolveShareLink(token);
  if (!link.ok) throw new Error("This link is no longer valid.");

  const body = String(formData.get("body") ?? "").trim();
  if (!body) return;
  const findingId = String(formData.get("findingId") ?? "") || null;

  const submission = await prisma.submission.findUnique({
    where: { id: link.submissionId },
    select: { submittedById: true },
  });
  if (!submission) throw new Error("Submission not found.");

  // A link holder may only comment on findings belonging to their own
  // submission; the id arrives from a form and is not trustworthy.
  if (findingId) {
    const owns = await prisma.finding.findFirst({
      where: { id: findingId, version: { submissionId: link.submissionId } },
      select: { id: true },
    });
    if (!owns) throw new Error("Unknown finding.");
  }

  const echo = await prisma.comment.findFirst({
    where: {
      submissionId: link.submissionId,
      body,
      createdAt: { gt: new Date(Date.now() - 60_000) },
    },
    select: { id: true },
  });
  if (echo) {
    revalidatePath(`/p/${token}`);
    return;
  }

  await prisma.comment.create({
    data: {
      submissionId: link.submissionId,
      authorId: submission.submittedById,
      body,
      internal: false,
      findingId,
    },
  });
  await recordAudit("PARTNER_COMMENT", "Partner replied via their link.", {
    submissionId: link.submissionId,
    actorId: submission.submittedById,
  });

  {
    const { notifyStaff, staffRecipients } = await import("./notify");
    const sub = await prisma.submission.findUnique({
      where: { id: link.submissionId },
      select: { reference: true, assignedToId: true },
    });
    const targets = sub?.assignedToId ? [{ id: sub.assignedToId }] : await staffRecipients();
    for (const t of targets) {
      await notifyStaff({
        dedupeKey: `partner-comment:${link.submissionId}:${body.slice(0, 40)}:${t.id}`,
        toUserId: t.id,
        subject: `${sub?.reference} — partner replied`,
        body: body.length > 160 ? `${body.slice(0, 160)}…` : body,
        actionUrl: `/submissions/${link.submissionId}`,
        submissionId: link.submissionId,
      });
    }
  }

  revalidatePath(`/p/${token}`);
  revalidatePath(`/submissions/${link.submissionId}`);
}

// ------------------------------------------------------------ notifications

/**
 * Email the partner a decision, with a working link.
 *
 * A fresh capability link is minted per decision rather than reusing an old
 * one. The partner should never have to hunt for the right email, and the
 * previous link is revoked so only the most recent one works.
 */
async function emailDecision(
  submissionId: string,
  versionId: string,
  decision: Decision,
  notes: string | undefined,
  reviewerName: string,
) {
  const { sendEmail, decisionEmail, appUrl } = await import("./notify");
  const { createShareLink } = await import("./shareLinks");

  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: { submittedBy: { select: { email: true, id: true } }, partner: true },
  });
  if (!submission?.submittedBy.email) return;

  const findings = await prisma.finding.findMany({
    where: { versionId, status: { not: "DISMISSED" } },
    select: { severity: true, title: true, suggestion: true },
    orderBy: { severity: "asc" },
  });

  const link = await createShareLink(submissionId, submission.submittedBy.id);
  const linkUrl = appUrl(`/p/${link.token}`);

  const mail = decisionEmail({
    decision,
    reference: submission.reference,
    title: submission.title,
    reviewerName,
    notes,
    findings,
    linkUrl,
  });

  await sendEmail({
    // One email per decision per version, so a double-clicked button cannot
    // send twice.
    dedupeKey: `decision:${versionId}:${decision}`,
    to: submission.submittedBy.email,
    subject: mail.subject,
    body: mail.text,
    html: mail.html,
    actionUrl: linkUrl,
    submissionId,
  });
}

/** Email the partner when a reviewer replies to them. */
async function emailPartnerComment(submissionId: string, body: string, author: string) {
  const { sendEmail, appUrl, escapeHtml } = await import("./notify");

  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: {
      submittedBy: { select: { email: true } },
      shareLinks: { where: { revokedAt: null }, orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!submission?.submittedBy.email) return;

  // Only notify if the partner has somewhere to go. Without a live link there
  // is nothing actionable in the email.
  const token = submission.shareLinks[0]?.token;
  if (!token) return;
  const linkUrl = appUrl(`/p/${token}`);

  await sendEmail({
    dedupeKey: `comment:${submissionId}:${body.slice(0, 60)}`,
    to: submission.submittedBy.email,
    subject: `${submission.reference} — ${author} replied`,
    body: `${author} wrote:\n\n${body}\n\nReply here: ${linkUrl}`,
    html: `<div style="max-width:560px;margin:0 auto;font:14px/1.6 system-ui,-apple-system,sans-serif;color:#0f172a">
  <div style="font:12px system-ui;color:#94a3b8;margin-bottom:16px">ClearPath Financial · Marketing compliance</div>
  <div style="font:600 15px system-ui">${escapeHtml(author)} replied on ${escapeHtml(submission.reference)}</div>
  <div style="background:#f8fafc;border-radius:8px;padding:12px 14px;margin:12px 0;color:#334155">${escapeHtml(body)}</div>
  <a href="${linkUrl}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;padding:11px 18px;border-radius:8px;font:600 14px system-ui">Reply</a>
</div>`,
    actionUrl: linkUrl,
    submissionId,
  });
}

export async function markAllRead() {
  const user = await requireUser();
  await prisma.notification.updateMany({
    where: { toUserId: user.id, readAt: null },
    data: { readAt: new Date() },
  });
  revalidatePath("/notifications");
  revalidatePath("/queue");
}

/**
 * Run the screens against an unsaved draft.
 *
 * The loop this enables is the point: edit, check, edit, check, and only
 * involve a human once the machine is satisfied. Without it every iteration
 * costs a version and a notification, so a partner who wants to get it right
 * has to spam the reviewer's queue to do it — which is precisely the cost this
 * product is supposed to remove.
 *
 * Nothing is persisted. No version, no findings, no notification, no SLA
 * clock. The only thing recorded is a counter on the link, because this runs
 * a paid model call and an unauthenticated page should not be able to spend
 * without bound.
 */
const DRAFT_CHECKS_PER_LINK = 25;

export async function checkDraft(
  token: string,
  draft: { headline: string; bodyCopy: string; disclosure: string },
): Promise<{
  ok: boolean;
  reason?: string;
  checksLeft: number;
  aiRan: boolean;
  findings: {
    severity: Severity;
    title: string;
    detail: string;
    suggestion: string | null;
    excerpt: string | null;
    source: "RULE" | "AI";
    citation: string | null;
  }[];
}> {
  const { resolveShareLink } = await import("./shareLinks");
  const link = await resolveShareLink(token);
  if (!link.ok) return { ok: false, reason: "This link is no longer valid.", checksLeft: 0, aiRan: false, findings: [] };

  const row = await prisma.shareLink.findUnique({
    where: { id: link.linkId },
    select: { aiCheckCount: true },
  });
  const used = row?.aiCheckCount ?? 0;

  const submission = await prisma.submission.findUnique({
    where: { id: link.submissionId },
    select: { productType: true, channel: true, status: true },
  });
  if (!submission) return { ok: false, reason: "Not found.", checksLeft: 0, aiRan: false, findings: [] };

  const input = {
    headline: draft.headline || null,
    bodyCopy: draft.bodyCopy,
    disclosure: draft.disclosure || null,
    landingUrl: null,
    productType: submission.productType,
    channel: submission.channel,
  };

  const { runDeterministicRules, RULES_BY_CODE, SEVERITY_ORDER } = await import("./rules");

  type DraftFinding = {
    severity: Severity;
    title: string;
    detail: string;
    suggestion: string | null;
    excerpt: string | null;
    source: "RULE" | "AI";
    citation: string | null;
  };

  const rawRules = runDeterministicRules(input);
  const rules: DraftFinding[] = rawRules.map((f) => ({
    severity: f.severity,
    title: f.title,
    detail: f.detail,
    suggestion: f.suggestion ?? null,
    excerpt: f.excerpt ?? null,
    source: "RULE" as const,
    citation: RULES_BY_CODE.get(f.ruleCode)?.citation ?? null,
  }));

  // The judgment screen is the expensive half, so it is the half that is
  // rationed. Deterministic rules keep running after the allowance is gone,
  // which is most of what a partner needs to iterate on anyway.
  let ai: DraftFinding[] = [];
  let aiRan = false;
  const allowance = DRAFT_CHECKS_PER_LINK - used;
  if (allowance > 0) {
    const { screenWithAi } = await import("./ai");
    const res = await screenWithAi(
      input,
      rawRules.map((f) => ({ code: f.ruleCode, title: f.title })),
    );
    aiRan = res.available;
    if (res.available) {
      ai = res.findings.map((f) => ({
        severity: f.severity,
        title: f.title,
        detail: f.detail,
        suggestion: f.suggestion ?? null,
        excerpt: f.excerpt ?? null,
        source: "AI" as const,
        citation: RULES_BY_CODE.get(f.ruleCode)?.citation ?? null,
      }));
      await prisma.shareLink.update({
        where: { id: link.linkId },
        data: { aiCheckCount: { increment: 1 } },
      });
    }
  }

  const findings = [...rules, ...ai].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  return { ok: true, checksLeft: Math.max(0, allowance - (aiRan ? 1 : 0)), aiRan, findings };
}

// ------------------------------------------------------------------ intake

/** Issue (or re-issue) a partner's standing intake link. */
export async function issueIntakeLink(partnerId: string) {
  const user = await requireUser(["MANAGER", "ADMIN"]);
  const { createIntakeLink } = await import("./intakeLinks");
  const link = await createIntakeLink(partnerId, user.id);
  revalidatePath("/partners");
  return link.token;
}

export async function revokeIntakeLink(partnerId: string) {
  await requireUser(["MANAGER", "ADMIN"]);
  await prisma.intakeLink.updateMany({
    where: { partnerId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  revalidatePath("/partners");
}

/**
 * Run the screens against an intake draft, before any submission exists.
 *
 * Same contract as checkDraft on the revision page: nothing is persisted and
 * nobody is notified. The point is that a partner can arrive at a clean first
 * submission on their own, which is the cheapest review there is — the one
 * that never reaches a human.
 */
export async function checkIntakeDraft(
  token: string,
  draft: {
    productType: ProductType;
    channel: Channel;
    headline: string;
    bodyCopy: string;
    disclosure: string;
  },
) {
  const { resolveIntakeLink } = await import("./intakeLinks");
  const link = await resolveIntakeLink(token);
  if (!link.ok) return { ok: false as const, findings: [], aiRan: false };

  const row = await prisma.intakeLink.findUnique({
    where: { id: link.linkId },
    select: { aiCheckCount: true },
  });
  const { runDeterministicRules, RULES_BY_CODE, SEVERITY_ORDER } = await import("./rules");

  type DraftFinding = {
    severity: Severity;
    title: string;
    detail: string;
    suggestion: string | null;
    excerpt: string | null;
    source: "RULE" | "AI";
    citation: string | null;
  };

  const input = {
    headline: draft.headline || null,
    bodyCopy: draft.bodyCopy,
    disclosure: draft.disclosure || null,
    landingUrl: null,
    productType: draft.productType,
    channel: draft.channel,
  };

  const rawRules = runDeterministicRules(input);
  const rules: DraftFinding[] = rawRules.map((f) => ({
    severity: f.severity,
    title: f.title,
    detail: f.detail,
    suggestion: f.suggestion ?? null,
    excerpt: f.excerpt ?? null,
    source: "RULE",
    citation: RULES_BY_CODE.get(f.ruleCode)?.citation ?? null,
  }));

  let ai: DraftFinding[] = [];
  let aiRan = false;
  if ((row?.aiCheckCount ?? 0) < 50) {
    const { screenWithAi } = await import("./ai");
    const res = await screenWithAi(
      input,
      rawRules.map((f) => ({ code: f.ruleCode, title: f.title })),
    );
    aiRan = res.available;
    if (res.available) {
      ai = res.findings.map((f) => ({
        severity: f.severity,
        title: f.title,
        detail: f.detail,
        suggestion: f.suggestion ?? null,
        excerpt: f.excerpt ?? null,
        source: "AI" as const,
        citation: RULES_BY_CODE.get(f.ruleCode)?.citation ?? null,
      }));
      await prisma.intakeLink.update({
        where: { id: link.linkId },
        data: { aiCheckCount: { increment: 1 } },
      });
    }
  }

  return {
    ok: true as const,
    aiRan,
    findings: [...rules, ...ai].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]),
  };
}

/** Create a submission through a partner's intake link. */
export async function submitViaIntake(token: string, formData: FormData) {
  const { resolveIntakeLink, recordIntakeUse } = await import("./intakeLinks");
  const link = await resolveIntakeLink(token);
  if (!link.ok) throw new Error("This link is no longer valid.");

  const parsed = submissionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((i) => i.message).join("; "));
  }
  const d = parsed.data;

  // The partner on the link is the partner on the submission. The form cannot
  // choose, because a capability token authorises one partner and nothing else.
  const partner = await prisma.partner.findUnique({
    where: { id: link.partnerId },
    include: { users: { where: { role: "PARTNER" }, take: 1 } },
  });
  if (!partner) throw new Error("Partner not found.");

  // Submissions need an author. A partner using a link may have no user row at
  // all, so fall back to whoever is attached to the partner, then to staff.
  const author =
    partner.users[0] ??
    (await prisma.user.findFirst({ where: { role: { in: ["MANAGER", "ADMIN"] } } }));
  if (!author) throw new Error("No account available to attribute this to.");

  const submission = await createSubmission({
    title: d.title,
    productType: d.productType,
    channel: d.channel,
    priority: d.priority,
    partnerId: link.partnerId,
    submittedById: author.id,
    headline: d.headline || undefined,
    bodyCopy: d.bodyCopy,
    disclosure: d.disclosure || undefined,
    landingUrl: d.landingUrl || undefined,
  });

  await recordIntakeUse(link.linkId);

  // Hand them straight to the page for the ad they just sent, so "what
  // happened to it" never requires asking anyone.
  const { createShareLink } = await import("./shareLinks");
  const share = await createShareLink(submission.id, author.id);

  revalidatePath("/queue");
  redirect(`/p/${share.token}`);
}

/**
 * Open one of this partner's own submissions from their intake page.
 *
 * The intake token already proves which partner is asking, so requiring a
 * pre-existing share link to view their own work was an accident of how the
 * data happened to be created: ads submitted through intake had one, ads
 * seeded or created by staff did not, and the list silently rendered half its
 * rows unclickable with nothing to explain why.
 *
 * Ownership is re-checked here rather than trusted from the page, and an
 * existing live link is reused so a partner clicking around does not quietly
 * invalidate the link they were emailed.
 */
export async function openOwnSubmission(intakeToken: string, submissionId: string) {
  const { resolveIntakeLink } = await import("./intakeLinks");
  const link = await resolveIntakeLink(intakeToken);
  if (!link.ok) throw new Error("This link is no longer valid.");

  const submission = await prisma.submission.findFirst({
    where: { id: submissionId, partnerId: link.partnerId },
    select: { id: true, submittedById: true },
  });
  if (!submission) throw new Error("Not found.");

  const live = await prisma.shareLink.findFirst({
    where: { submissionId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    select: { token: true },
  });
  if (live) redirect(`/p/${live.token}`);

  const { createShareLink } = await import("./shareLinks");
  const fresh = await createShareLink(submissionId, submission.submittedById);
  redirect(`/p/${fresh.token}`);
}

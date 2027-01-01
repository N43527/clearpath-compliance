/**
 * Submission lifecycle: intake, screening, routing, decisions.
 *
 * The throughput argument this product makes:
 *
 *   In the Excel-and-email process, a reviewer's time is spent on three things —
 *   finding the submission, re-checking objective requirements by eye, and
 *   writing the same feedback they wrote last week. Only the third of those
 *   needs a human, and only sometimes.
 *
 *   So: intake is structured (nothing to find), objective requirements are
 *   checked deterministically before a human sees the work (nothing to
 *   re-check), and findings carry a citation and a suggested rewrite (the
 *   feedback is already written). The reviewer's job becomes accept, dismiss,
 *   or add — which is a judgment task, not a clerical one.
 */

import type { Channel, Prisma, ProductType } from "@prisma/client";
import { prisma } from "./prisma";
import { runDeterministicRules, type CreativeInput } from "./rules";
import { blendRiskScore, deterministicRiskScore } from "./riskScore";
import * as Sentry from "@sentry/nextjs";
import { screenWithAi } from "./ai";
import { enqueueScreening, runScreeningForVersion } from "./screeningJobs";

/** Hours allowed before a submission is late, by priority. */
const SLA_HOURS: Record<number, number> = { 1: 4, 2: 24, 3: 72 };

export function slaDueDate(priority: number, from = new Date()): Date {
  const hours = SLA_HOURS[priority] ?? 24;
  return new Date(from.getTime() + hours * 3600_000);
}

/**
 * The next human-facing reference, from a database sequence.
 *
 * This used to be `2000 + count + 1`, which is wrong in two ways that both
 * showed up in practice. Deleting a submission lowers the count, so the next
 * reference collides with one already issued — the insert fails and the
 * partner sees a server error for a correctly filled form. And two partners
 * submitting at the same moment read the same count and race for the same
 * reference.
 *
 * A sequence has neither problem: it is monotonic, it is not affected by
 * deletes, and nextval is atomic. References are permanent identifiers that
 * people quote in email, so gaps are fine and reuse is not.
 */
export async function nextReference(): Promise<string> {
  await prisma.$executeRawUnsafe(`CREATE SEQUENCE IF NOT EXISTS submission_reference_seq START WITH 2001`);

  // Bring the sequence past anything that already exists, once. Harmless to
  // re-run: setval only ever moves it forward.
  const [{ max }] = await prisma.$queryRawUnsafe<{ max: number | null }[]>(
    `SELECT MAX(NULLIF(regexp_replace(reference, '\\D', '', 'g'), '')::int) AS max FROM "Submission"`,
  );
  const [{ last }] = await prisma.$queryRawUnsafe<{ last: number }[]>(
    `SELECT last_value::int AS last FROM submission_reference_seq`,
  );
  if (max !== null && max >= last) {
    await prisma.$executeRawUnsafe(`SELECT setval('submission_reference_seq', ${max + 1}, false)`);
  }

  const [{ next }] = await prisma.$queryRawUnsafe<{ next: number }[]>(
    `SELECT nextval('submission_reference_seq')::int AS next`,
  );
  return `CP-${next}`;
}

export async function recordAudit(
  action: string,
  summary: string,
  opts: { submissionId?: string; actorId?: string | null; metadata?: Prisma.InputJsonValue } = {},
) {
  await prisma.auditEvent.create({
    data: {
      action,
      summary,
      submissionId: opts.submissionId,
      actorId: opts.actorId ?? undefined,
      metadata: opts.metadata,
    },
  });
}

/**
 * Run both screens against a version and persist the findings.
 *
 * Deterministic rules always run. The AI screen is best-effort: if the key is
 * missing, the budget is spent, or the model errors, the submission still moves
 * and the reviewer is told the screen was partial. A compliance queue that
 * stalls because a vendor is down is worse than one with fewer hints.
 */
export async function screenVersion(versionId: string, actorId?: string | null) {
  const version = await prisma.submissionVersion.findUnique({
    where: { id: versionId },
    include: { submission: true },
  });
  if (!version) throw new Error(`Unknown version ${versionId}`);

  await prisma.submission.update({
    where: { id: version.submissionId },
    data: { status: "SCREENING" },
  });

  const input: CreativeInput = {
    headline: version.headline,
    bodyCopy: version.bodyCopy,
    disclosure: version.disclosure,
    landingUrl: version.landingUrl,
    productType: version.submission.productType,
    channel: version.submission.channel,
  };

  const deterministic = runDeterministicRules(input);
  const ai = await screenWithAi(
    input,
    deterministic.map((f) => ({ code: f.ruleCode, title: f.title })),
  );

  // Map rule codes to ids once; findings reference the published rule so the UI
  // can show the citation and the reviewer can read the underlying guidance.
  const codes = [...deterministic, ...ai.findings].map((f) => f.ruleCode);
  const rules = await prisma.rule.findMany({
    where: { code: { in: codes } },
    select: { id: true, code: true },
  });
  const ruleIdByCode = new Map(rules.map((r) => [r.code, r.id]));

  // Re-screening a version replaces its machine findings but preserves anything
  // a human raised — a reviewer's note must not be erased by a re-run.
  await prisma.finding.deleteMany({
    where: { versionId, source: { in: ["RULE", "AI"] } },
  });

  await prisma.finding.createMany({
    data: [
      ...deterministic.map((f) => ({
        versionId,
        ruleId: ruleIdByCode.get(f.ruleCode),
        source: "RULE" as const,
        severity: f.severity,
        title: f.title,
        detail: f.detail,
        excerpt: f.excerpt,
        suggestion: f.suggestion,
      })),
      ...ai.findings.map((f) => ({
        versionId,
        ruleId: ruleIdByCode.get(f.ruleCode),
        source: "AI" as const,
        severity: f.severity,
        title: f.title,
        detail: f.detail,
        excerpt: f.excerpt,
        suggestion: f.suggestion,
      })),
    ],
  });

  const all = [...deterministic, ...ai.findings];
  // Risk score. The deterministic findings are a floor the model can raise but
  // never lower; the reasoning and the bug that produced it are in riskScore.ts,
  // next to the tests that hold it in place.
  const floor = deterministicRiskScore(deterministic.map((f) => f.severity));
  const riskScore = blendRiskScore(floor, ai.riskScore);

  await prisma.submissionVersion.update({
    where: { id: versionId },
    data: {
      screenedAt: new Date(),
      aiSummary: ai.available ? ai.summary : ai.reason,
      aiRiskScore: riskScore,
      aiModel: ai.available ? ai.model : null,
      aiTokensIn: ai.tokensIn,
      aiTokensOut: ai.tokensOut,
    },
  });

  const blockers = all.filter((f) => f.severity === "BLOCKER").length;

  // Screening does not start a review — it prepares one. The submission stays
  // SUBMITTED until a human takes it, which is what makes "backlog" a real
  // state rather than a status nothing ever sits in. Previously everything
  // jumped to IN_REVIEW on arrival, so the queue could not distinguish work
  // nobody had picked up from work someone was actually doing.
  const submission = await prisma.submission.findUnique({
    where: { id: version.submissionId },
    select: { assignedToId: true },
  });
  await prisma.submission.update({
    where: { id: version.submissionId },
    data: { status: submission?.assignedToId ? "IN_REVIEW" : "SUBMITTED" },
  });

  await recordAudit(
    "SCREENED",
    `Automated pre-screen on v${version.versionNo}: ${all.length} finding(s), ${blockers} blocker(s). ` +
      (ai.available ? `AI screen ran (${ai.model}).` : `AI screen skipped: ${ai.reason}`),
    {
      submissionId: version.submissionId,
      actorId,
      metadata: {
        deterministic: deterministic.length,
        ai: ai.findings.length,
        blockers,
        riskScore,
        aiAvailable: ai.available,
      },
    },
  );

  return { deterministic, ai, riskScore, blockers, total: all.length };
}

export type CreateSubmissionInput = {
  title: string;
  productType: ProductType;
  channel: Channel;
  priority: number;
  partnerId: string;
  submittedById: string;
  headline?: string;
  bodyCopy: string;
  disclosure?: string;
  landingUrl?: string;
  creativeUrl?: string;
};

export async function createSubmission(input: CreateSubmissionInput) {
  const reference = await nextReference();

  // The submission and the record that it owes a screen commit together.
  // Two inserts and nothing else in here: no model call, so no database
  // connection is held across five seconds of network wait.
  const submission = await prisma.$transaction(async (tx) => {
    const created = await tx.submission.create({
      data: {
      reference,
      title: input.title,
      productType: input.productType,
      channel: input.channel,
      priority: input.priority,
      partnerId: input.partnerId,
      submittedById: input.submittedById,
      status: "SUBMITTED",
      dueAt: slaDueDate(input.priority),
      versions: {
        create: {
          versionNo: 1,
          headline: input.headline,
          bodyCopy: input.bodyCopy,
          disclosure: input.disclosure,
          landingUrl: input.landingUrl,
          creativeUrl: input.creativeUrl,
        },
      },
    },
      include: { versions: true },
    });
    await enqueueScreening(tx, created.versions[0].id);
    return created;
  });

  await recordAudit("SUBMITTED", `${reference} submitted for review.`, {
    submissionId: submission.id,
    actorId: input.submittedById,
  });

  // The fast path. The partner seeing findings on submit is the product's main
  // argument, so this still runs on the request.
  //
  // A failure here is no longer fatal to the submission, and that is the whole
  // point of the job row: the work is recorded, so the sweep will drive it
  // again. Before, a throw from screenVersion failed the partner's submit even
  // though their submission had already been created -- an error page for work
  // that succeeded. Now the submission stands and the screen is owed.
  //
  // Swallowed, but not hidden: Sentry gets the exception and the job row keeps
  // the message for the diagnostics endpoint.
  try {
    await runScreeningForVersion(submission.versions[0].id, input.submittedById);
  } catch (e) {
    Sentry.captureException(e, {
      tags: { stage: "inline-screen", reference },
      extra: { submissionId: submission.id, versionId: submission.versions[0].id },
    });
  }

  // Tell the queue something arrived. Unassigned by definition at this point,
  // so everyone who could pick it up hears about it.
  const { notifyStaff, staffRecipients } = await import("./notify");
  const screened = await prisma.submissionVersion.findFirst({
    where: { submissionId: submission.id },
    select: { aiRiskScore: true, findings: { where: { severity: "BLOCKER" } } },
  });
  for (const t of await staffRecipients(input.submittedById)) {
    await notifyStaff({
      dedupeKey: `new:${submission.id}:${t.id}`,
      toUserId: t.id,
      subject: `${reference} — new submission`,
      body:
        `${input.title}. Screened on arrival: risk ${screened?.aiRiskScore ?? "—"}` +
        `${screened?.findings.length ? `, ${screened.findings.length} blocker(s)` : ", no blockers"}.`,
      actionUrl: `/submissions/${submission.id}`,
      submissionId: submission.id,
    });
  }

  return submission;
}

/** A partner resubmitting after changes requested. Creates v(n+1) and re-screens. */
export async function createRevision(
  submissionId: string,
  actorId: string,
  data: { headline?: string; bodyCopy: string; disclosure?: string; landingUrl?: string; changeNote?: string },
) {
  const last = await prisma.submissionVersion.findFirst({
    where: { submissionId },
    orderBy: { versionNo: "desc" },
  });

  // A double-clicked submit must not become two versions. If the content is
  // byte-identical to the version we already hold, this is the same intent
  // arriving twice, not a new revision.
  const unchanged =
    last &&
    (last.headline ?? "") === (data.headline ?? "") &&
    last.bodyCopy === data.bodyCopy &&
    (last.disclosure ?? "") === (data.disclosure ?? "");
  if (unchanged) return last;

  const versionNo = (last?.versionNo ?? 0) + 1;

  // Same outbox commit as createSubmission: the version and its owed screen
  // land together or not at all.
  const version = await prisma.$transaction(async (tx) => {
    const created = await tx.submissionVersion.create({
      data: {
        submissionId,
        versionNo,
        headline: data.headline,
        bodyCopy: data.bodyCopy,
        disclosure: data.disclosure,
        landingUrl: data.landingUrl,
        changeNote: data.changeNote,
      },
    });
    await enqueueScreening(tx, created.id);
    return created;
  });

  // Findings fixed in this revision are marked resolved on the prior version,
  // so the history shows what the partner actually addressed.
  if (last) {
    await prisma.finding.updateMany({
      where: { versionId: last.id, status: "OPEN" },
      data: { status: "RESOLVED", resolvedAt: new Date() },
    });
  }

  await prisma.submission.update({
    where: { id: submissionId },
    data: { status: "SUBMITTED", decidedAt: null },
  });

  await recordAudit("REVISED", `Revision v${versionNo} submitted.`, { submissionId, actorId });

  // As above: the revision stands even if its screen does not.
  try {
    await runScreeningForVersion(version.id, actorId);
  } catch (e) {
    Sentry.captureException(e, {
      tags: { stage: "inline-screen" },
      extra: { submissionId, versionId: version.id },
    });
  }
  return version;
}

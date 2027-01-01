import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

type ScreeningTx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export type ScreenWork = (versionId: string, actorId?: string | null) => Promise<unknown>;

const LEASE_MS = 2 * 60 * 1000;
const GRACE_MS = 2 * 60 * 1000;
const MAX_ATTEMPTS = 3;
const MAX_ERROR_CHARS = 2_000;

const FUNCTION_LIMIT_MS = 300_000;
const SWEEP_DEADLINE_MS = FUNCTION_LIMIT_MS / 2;
const SWEEP_BATCH = 50;

export function enqueueScreening(tx: ScreeningTx, versionId: string) {
  return tx.screeningJob.create({ data: { versionId } });
}

export async function claimScreeningJob(jobId: string): Promise<boolean> {
  const now = new Date();
  const claimed = await prisma.screeningJob.updateMany({
    where: {
      id: jobId,
      status: { in: ["PENDING", "RUNNING"] },
      attempts: { lt: MAX_ATTEMPTS },
      OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
    },
    data: {
      status: "RUNNING",
      leaseUntil: new Date(now.getTime() + LEASE_MS),
      attempts: { increment: 1 },
    },
  });
  return claimed.count === 1;
}

export async function completeScreeningJob(jobId: string) {
  await prisma.screeningJob.update({
    where: { id: jobId },
    data: { status: "DONE", leaseUntil: null, completedAt: new Date(), lastError: null },
  });
}

export async function releaseScreeningJob(jobId: string, error: unknown) {
  const job = await prisma.screeningJob.findUnique({
    where: { id: jobId },
    select: { attempts: true },
  });
  if (!job) return;

  const message = error instanceof Error ? error.message : String(error);
  await prisma.screeningJob.update({
    where: { id: jobId },
    data: {
      status: job.attempts >= MAX_ATTEMPTS ? "FAILED" : "PENDING",
      leaseUntil: null,
      lastError: message.slice(0, MAX_ERROR_CHARS),
    },
  });
}

export async function parkExhaustedScreeningJobs() {
  const expired: Prisma.ScreeningJobWhereInput = {
    status: { in: ["PENDING", "RUNNING"] },
    attempts: { gte: MAX_ATTEMPTS },
    OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }],
  };

  const explained = await prisma.screeningJob.updateMany({
    where: { ...expired, lastError: null },
    data: {
      status: "FAILED",
      leaseUntil: null,
      lastError: "Attempt limit reached without the worker reporting an outcome.",
    },
  });

  const alreadyExplained = await prisma.screeningJob.updateMany({
    where: expired,
    data: { status: "FAILED", leaseUntil: null },
  });

  return explained.count + alreadyExplained.count;
}

export async function runScreeningJob(
  jobId: string,
  versionId: string,
  work: ScreenWork,
  actorId?: string | null,
): Promise<boolean> {
  if (!(await claimScreeningJob(jobId))) return false;

  try {
    await work(versionId, actorId);
    await completeScreeningJob(jobId);
    return true;
  } catch (e) {
    await releaseScreeningJob(jobId, e);
    throw e;
  }
}

export async function runScreeningForVersion(
  versionId: string,
  work: ScreenWork,
  actorId?: string | null,
): Promise<boolean> {
  const job = await prisma.screeningJob.findUnique({
    where: { versionId },
    select: { id: true },
  });
  if (!job) return false;
  return runScreeningJob(job.id, versionId, work, actorId);
}

export async function requeueScreening(versionId: string) {
  return prisma.screeningJob.upsert({
    where: { versionId },
    create: { versionId },
    update: { status: "PENDING", attempts: 0, leaseUntil: null, lastError: null, completedAt: null },
  });
}

export async function sweepStrandedScreenings(
  work: ScreenWork,
  deadlineMs = SWEEP_DEADLINE_MS,
) {
  const parked = await parkExhaustedScreeningJobs();
  const startedAt = Date.now();

  const cutoff = new Date(Date.now() - GRACE_MS);
  const stranded = await prisma.screeningJob.findMany({
    where: {
      status: { in: ["PENDING", "RUNNING"] },
      attempts: { lt: MAX_ATTEMPTS },
      createdAt: { lt: cutoff },
      OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }],
    },
    select: { id: true, versionId: true },
    orderBy: { createdAt: "asc" },
    take: SWEEP_BATCH,
  });

  const recovered: string[] = [];
  const failed: { versionId: string; error: string }[] = [];
  let examined = 0;
  let ranOutOfTime = false;

  for (const job of stranded) {
    if (Date.now() - startedAt >= deadlineMs) {
      ranOutOfTime = true;
      break;
    }
    examined += 1;
    try {
      if (await runScreeningJob(job.id, job.versionId, work)) recovered.push(job.versionId);
    } catch (e) {
      failed.push({
        versionId: job.versionId,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  return {
    examined,
    pending: stranded.length - examined,
    recovered,
    failed,
    parked,
    ranOutOfTime,
    elapsedMs: Date.now() - startedAt,
  };
}

export const SCREENING_JOB_TUNING = { LEASE_MS, GRACE_MS, MAX_ATTEMPTS, SWEEP_DEADLINE_MS, SWEEP_BATCH } as const;

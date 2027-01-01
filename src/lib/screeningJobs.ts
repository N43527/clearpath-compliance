import { prisma } from "./prisma";

type ScreeningTx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

const LEASE_MS = 2 * 60 * 1000;
const GRACE_MS = 2 * 60 * 1000;
const MAX_ATTEMPTS = 3;
const MAX_ERROR_CHARS = 2_000;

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
  const message = error instanceof Error ? error.message : String(error);
  await prisma.screeningJob.update({
    where: { id: jobId },
    data: {
      status: (job?.attempts ?? 0) >= MAX_ATTEMPTS ? "FAILED" : "PENDING",
      leaseUntil: null,
      lastError: message.slice(0, MAX_ERROR_CHARS),
    },
  });
}

export async function runScreeningJob(
  jobId: string,
  versionId: string,
  actorId?: string | null,
): Promise<boolean> {
  if (!(await claimScreeningJob(jobId))) return false;

  const { screenVersion } = await import("./screening");

  try {
    await screenVersion(versionId, actorId);
    await completeScreeningJob(jobId);
    return true;
  } catch (e) {
    await releaseScreeningJob(jobId, e);
    throw e;
  }
}

export async function sweepStrandedScreenings(limit = 5) {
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
    take: limit,
  });

  const recovered: string[] = [];
  const failed: { versionId: string; error: string }[] = [];

  for (const job of stranded) {
    try {
      if (await runScreeningJob(job.id, job.versionId)) recovered.push(job.versionId);
    } catch (e) {
      failed.push({
        versionId: job.versionId,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  return { examined: stranded.length, recovered, failed, limit };
}

export const SCREENING_JOB_TUNING = { LEASE_MS, GRACE_MS, MAX_ATTEMPTS } as const;

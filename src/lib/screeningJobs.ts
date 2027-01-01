import { prisma } from "./prisma";

/**
 * The transaction client as *this* project's client produces it.
 *
 * Not `Prisma.TransactionClient`: prisma.ts wraps the client in the retry
 * extension, which changes its type, so the stock alias does not match and the
 * assignment is rejected. Deriving the type from the real `$transaction`
 * signature means it keeps matching if the extension changes.
 */
type ScreeningTx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/**
 * Durable recovery for the screening pipeline.
 *
 * The failure being fixed is narrow and real. screenVersion sets the
 * submission to SCREENING, calls the model for about five seconds, then writes
 * findings. A process killed in between -- a deploy, an OOM, a timeout --
 * leaves a submission in SCREENING that nothing retries, because the only
 * record that the work was owed lived in the call stack.
 *
 * What this is NOT: a work queue. Nothing is scheduled through here. The
 * inline screen still runs on the request, because a partner seeing findings
 * the instant they submit is the product's main argument and a queue would
 * take it away. This is only the recovery half -- the part that notices work
 * was dropped and drives it again.
 *
 * A real queue earns its place when arrival rate exceeds service rate, and
 * ours does not: 36 submissions lifetime, a 5s screen against a 300s function
 * budget. The first constraint at volume would be the model provider's rate
 * limit rather than compute, and at that point the queue's job is converting a
 * silent degradation to rules-only into a delayed but complete screen. The
 * table below is the one a worker pool would read from, so that change is an
 * addition rather than a rewrite.
 */

/**
 * How long a claim is good for. A screen is p50 4.9s / p95 6.8s, so two
 * minutes is roughly 18x the worst measured case -- long enough that a slow
 * run is never mistaken for a dead one, short enough that a genuinely dead
 * worker's submission is recovered while someone still cares.
 */
const LEASE_MS = 2 * 60 * 1000;

/**
 * Jobs younger than this are left alone. Without a grace window a sweep would
 * race the inline attempt for every brand-new job -- harmless, because the
 * claim is atomic and exactly one wins, but it would burn a paid model call to
 * discover that.
 */
const GRACE_MS = 2 * 60 * 1000;

/**
 * A screen that has failed three times is not failing transiently. Retrying
 * forever would spend real money rediscovering the same answer, so the job
 * parks in FAILED where the diagnostics endpoint reports it and a human
 * decides. Bounded retry is the difference between resilience and a loop.
 */
const MAX_ATTEMPTS = 3;

/** Postgres will take more than this; the dashboard will not read it. */
const MAX_ERROR_CHARS = 2_000;

/**
 * Record that a version owes a screen.
 *
 * Takes a transaction client rather than using `prisma` directly, because the
 * entire point is that this row commits with the version it refers to. Called
 * outside a transaction it would be an ordinary second write with a window in
 * between, which is the bug it exists to prevent.
 */
export function enqueueScreening(tx: ScreeningTx, versionId: string) {
  return tx.screeningJob.create({ data: { versionId } });
}

/**
 * Take ownership of a job, or discover that someone else already has.
 *
 * This is one UPDATE with the guard in its WHERE clause, not a read followed
 * by a write. Two workers arriving together both match the predicate before
 * either commits, but the second blocks on the row lock, re-evaluates after
 * the first commits, sees a lease in the future and updates nothing. Checking
 * first and writing second would lose exactly that race -- the same reasoning
 * as the unique constraints guarding `decide` and `addComment`.
 *
 * `attempts` increments on claim rather than on failure, deliberately. A
 * process that dies mid-screen never reaches a failure handler, so counting
 * failures would let a crash loop retry without limit.
 */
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

/** The screen finished. Release the lease so nothing sweeps it again. */
export async function completeScreeningJob(jobId: string) {
  await prisma.screeningJob.update({
    where: { id: jobId },
    data: { status: "DONE", leaseUntil: null, completedAt: new Date(), lastError: null },
  });
}

/**
 * The screen threw. Release the lease so the next sweep can retry, unless the
 * attempt budget is spent -- in which case park it for a human.
 */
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

/**
 * Claim a job, screen it, and record the outcome.
 *
 * Returns false when the job was already claimed by someone else, which is a
 * normal outcome rather than an error: it means the work is in hand.
 */
export async function runScreeningJob(
  jobId: string,
  versionId: string,
  actorId?: string | null,
): Promise<boolean> {
  if (!(await claimScreeningJob(jobId))) return false;

  // Imported here rather than at the top because screening.ts imports this
  // module to enqueue. The codebase already uses dynamic imports to break
  // these cycles (see notify, shareLinks).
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

/**
 * Run the job belonging to a version.
 *
 * versionId is unique on the table, so this is a single indexed lookup. The
 * alternative -- returning the job id out of the transaction and threading it
 * through to the call site -- makes every caller carry a value it has no other
 * use for, to save a query that costs less than a millisecond.
 *
 * Returns false when there is no job, which happens only for versions created
 * before this table existed.
 */
export async function runScreeningForVersion(
  versionId: string,
  actorId?: string | null,
): Promise<boolean> {
  const job = await prisma.screeningJob.findUnique({
    where: { versionId },
    select: { id: true },
  });
  if (!job) return false;
  return runScreeningJob(job.id, versionId, actorId);
}

/**
 * Find work that was dropped and drive it again.
 *
 * Bounded by `limit` because this runs inside a request: an unbounded sweep
 * after an outage would try to screen every stranded submission in one
 * invocation and be killed partway, which is the failure it exists to fix.
 * Whatever is left over is picked up by the next sweep.
 *
 * Failures are swallowed per job, on purpose. One version the model will
 * always refuse must not stop the sweep from recovering the others; the job
 * row already records the error, and three attempts parks it.
 */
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

/**
 * Reset the job for a version that is being screened again on purpose.
 *
 * versionId is unique, so a version has one job for its whole life: the job
 * represents "this version owes a screen", a state, rather than "a screen was
 * requested", an event. A deliberate re-screen therefore resets the existing
 * row rather than adding a second one -- including `attempts`, because a
 * human asking again is new information, not a fourth retry of an old
 * failure. Without the reset a version that had already burned its attempt
 * budget could never be re-screened by hand, which is exactly when someone
 * would want to.
 */
export async function requeueScreening(versionId: string) {
  return prisma.screeningJob.upsert({
    where: { versionId },
    create: { versionId },
    update: { status: "PENDING", attempts: 0, leaseUntil: null, lastError: null, completedAt: null },
  });
}

export const SCREENING_JOB_TUNING = { LEASE_MS, GRACE_MS, MAX_ATTEMPTS } as const;

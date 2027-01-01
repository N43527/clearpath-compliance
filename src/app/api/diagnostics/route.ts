import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { aiBudgetRemaining } from "@/lib/ai";

/**
 * Operability endpoint. Two jobs, both of which exist because the answer to
 * "how do you know the monitoring works?" should not be "I assume it does".
 *
 *   GET /api/diagnostics           -- report what the instrumentation can see
 *   GET /api/diagnostics?throw=1   -- raise a real error, on purpose
 *
 * The throw is the important one. Alerting that has never fired is not
 * alerting; it is a configuration file. This route exercises the whole chain
 * in production -- Sentry.init in instrumentation.ts, the onRequestError hook,
 * delivery, issue grouping, and the email rule -- so that the first time an
 * alert fires is not the first time it matters.
 *
 * Gated to MANAGER and ADMIN. A route that deliberately throws is a denial of
 * service if anyone can call it, and the error it raises is indistinguishable
 * from a real one in the dashboard, so an open version would also let a
 * stranger pollute the signal it exists to prove.
 */

/** A screen takes about five seconds. Two minutes means it is not coming back. */
const STRANDED_AFTER_MS = 2 * 60 * 1000;

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user) {
    return Response.json({ error: "Not signed in." }, { status: 401 });
  }
  if (!["MANAGER", "ADMIN"].includes(session.user.role)) {
    return Response.json({ error: "Not permitted." }, { status: 403 });
  }

  if (new URL(request.url).searchParams.get("throw") === "1") {
    // Deliberate. See the comment above.
    throw new Error(
      "ClearPath diagnostics: deliberate test error raised from /api/diagnostics",
    );
  }

  // The failure this app can actually have: screenVersion sets status to
  // SCREENING before the model call and writes findings after it, so a
  // function killed mid-call leaves a row that no longer moves. Nothing
  // retries it and, until this endpoint, nothing reported it either.
  const stranded = await prisma.submission.findMany({
    where: {
      status: "SCREENING",
      updatedAt: { lt: new Date(Date.now() - STRANDED_AFTER_MS) },
    },
    select: { reference: true, updatedAt: true },
    orderBy: { updatedAt: "asc" },
    take: 20,
  });

  // The job table is the durable record of work owed. Its shape is the fastest
  // read on whether the pipeline is healthy: anything sitting in PENDING or
  // RUNNING past its lease is work that was dropped, and anything in FAILED has
  // spent its retries and needs a person.
  const jobs = await prisma.screeningJob.groupBy({
    by: ["status"],
    _count: { _all: true },
  });
  const byStatus = Object.fromEntries(jobs.map((j) => [j.status, j._count._all]));
  const failed = await prisma.screeningJob.findMany({
    where: { status: "FAILED" },
    select: { versionId: true, attempts: true, lastError: true },
    orderBy: { updatedAt: "desc" },
    take: 10,
  });

  return Response.json({
    observability: {
      // Whether register() had a DSN to work with. A missing DSN is a valid
      // configuration, so this reports rather than fails.
      sentryConfigured: Boolean(process.env.SENTRY_DSN),
      environment: process.env.VERCEL_ENV ?? "development",
      release: process.env.VERCEL_DEPLOYMENT_ID ?? null,
    },
    stranded: {
      // The number that should always be zero.
      count: stranded.length,
      thresholdMinutes: STRANDED_AFTER_MS / 60_000,
      submissions: stranded.map((s) => ({
        reference: s.reference,
        stuckForMinutes: Math.round((Date.now() - s.updatedAt.getTime()) / 60_000),
      })),
    },
    screeningJobs: {
      byStatus,
      // Should be empty. Each entry is a version the pipeline gave up on.
      failed,
      sweep: "/api/cron/sweep-screenings",
    },
    aiBudget: {
      // Process-local on purpose, and therefore per-instance. It stops a
      // runaway loop inside one process; it does not cap spend across the
      // deployment. A shared counter would need to live in the database.
      remainingThisInstance: aiBudgetRemaining(),
      scope: "this serverless instance only",
    },
    checkedAt: new Date().toISOString(),
  });
}

// Never cached: a stale stranded-submission count is worse than none.
export const dynamic = "force-dynamic";

import * as Sentry from "@sentry/nextjs";
import { auth } from "@/auth";
import { sweepStrandedScreenings } from "@/lib/screeningJobs";

/**
 * The recovery half of the screening pipeline: find work that was dropped and
 * drive it again.
 *
 * Two callers are allowed, which is deliberate.
 *
 *   Vercel Cron, authenticated by a bearer secret. Cron issues a GET, so this
 *   is a GET with a side effect -- a rule worth breaking only where the
 *   platform requires it, and only on a route whose name says exactly what it
 *   does.
 *
 *   A signed-in MANAGER or ADMIN, so recovery can be triggered by hand. On the
 *   Hobby plan a cron may run at most once a day, and a daily sweep is a floor
 *   rather than a remedy: a submission stranded at 09:00 should not wait until
 *   tomorrow because the schedule says so. The manual trigger is what makes
 *   this operable on this plan, and it is how the recovery can be demonstrated
 *   rather than described.
 *
 * On Pro the same route would be scheduled every minute and the manual path
 * would become a convenience rather than the main one. Nothing else changes --
 * which is the argument for putting the logic in sweepStrandedScreenings and
 * leaving this file as nothing but authorization.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const authorized = secret
    ? request.headers.get("authorization") === `Bearer ${secret}`
    : false;

  if (!authorized) {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "Not signed in." }, { status: 401 });
    }
    if (!["MANAGER", "ADMIN"].includes(session.user.role)) {
      return Response.json({ error: "Not permitted." }, { status: 403 });
    }
  }

  const result = await sweepStrandedScreenings();

  // A sweep that recovered something means a screen was dropped and nobody
  // noticed at the time. That is worth a breadcrumb even though the recovery
  // worked, because the frequency of recoveries is the real signal.
  if (result.recovered.length || result.failed.length) {
    Sentry.captureMessage(
      `Screening sweep recovered ${result.recovered.length}, failed ${result.failed.length}`,
      {
        level: result.failed.length ? "warning" : "info",
        tags: { stage: "screening-sweep" },
        extra: { recovered: result.recovered, failed: result.failed },
      },
    );
  }

  return Response.json({
    ...result,
    triggeredBy: authorized ? "cron" : "manual",
    sweptAt: new Date().toISOString(),
  });
}

export const dynamic = "force-dynamic";

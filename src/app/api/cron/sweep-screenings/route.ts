import * as Sentry from "@sentry/nextjs";
import { auth } from "@/auth";
import { screenVersion } from "@/lib/screening";
import { sweepStrandedScreenings } from "@/lib/screeningJobs";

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

  const result = await sweepStrandedScreenings(screenVersion);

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

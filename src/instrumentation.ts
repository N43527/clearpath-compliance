import * as Sentry from "@sentry/nextjs";
import type { ExhaustiveDataCollection } from "@sentry/core";

/**
 * Error reporting, server side only.
 *
 * The gap this closes is specific. Before this file existed there was no
 * logger, no error reporting and no console output anywhere in src/lib, so a
 * submission stranded mid-screen, a model call that failed, or a database cold
 * start that exhausted its retries all failed the same way: silently, and
 * visible only if someone happened to look at the row.
 *
 * Three deliberate limits, each with a reason:
 *
 *   1. `tracesSampleRate: 0`. Tracing is off. The latency profile is already
 *      measured and is not in question: the Haiku call is p50 4.9s / p95 6.8s
 *      and is 95% of the request, the rules pass is 0.02ms, and warm pages are
 *      under 250ms. Paying for spans to rediscover that would be spending on a
 *      question already answered. Errors were the gap, so errors are what this
 *      collects.
 *
 *   2. No `withSentryConfig` wrapper in next.config.ts. That wrapper uploads
 *      source maps and proxies events through a tunnel route; it also rewrites
 *      the build. This app builds with Turbopack on Next 16 and is three days
 *      from a demo freeze, so the build config is left alone. The cost is real
 *      and accepted: server stack traces point at compiled output rather than
 *      source. Adding the wrapper later does not change anything in this file.
 *
 *   3. Server only, no client SDK. Every failure mode identified in this
 *      codebase is server side — the screen pipeline, the model call, the
 *      database. A browser SDK would add bundle weight to catch a class of
 *      error that has not yet occurred.
 */
export function register() {
  const dsn = process.env.SENTRY_DSN;

  // No DSN is a valid configuration, not an error. Local development and any
  // environment not given one should run exactly as before rather than crash
  // on startup — the same degrade-quietly rule the AI screen follows when
  // ANTHROPIC_API_KEY is absent.
  if (!dsn) return;

  Sentry.init({
    dsn,
    environment: process.env.VERCEL_ENV ?? "development",

    // Tie an event to the deployment that produced it. next.config.ts already
    // stamps VERCEL_DEPLOYMENT_ID into the build to detect version skew; the
    // same id here means an error can be traced to a specific deploy.
    release: process.env.VERCEL_DEPLOYMENT_ID,

    tracesSampleRate: 0,

    /**
     * What is NOT sent to Sentry, and why.
     *
     * Every field below defaults to `true` in the SDK. That default is wrong
     * for this application specifically: the data this system handles is
     * unpublished partner marketing copy under regulatory review, and the
     * whole product is an argument that such copy is handled carefully.
     * Forwarding it to a third-party dashboard to make debugging slightly
     * easier would contradict the thing being demonstrated.
     *
     * Left on by default, four categories would each have leaked that copy:
     * `httpBodies` carries the submitted creative in the request body,
     * `genAI` carries it again as the model prompt and completion,
     * `databaseQueryData` carries it a third time as the write payload, and
     * `stackFrameVariables` carries it a fourth time as the local `bodyCopy`
     * in any frame that happens to throw. `cookies` would have carried the
     * session JWT, which is a credential.
     *
     * The honest tradeoff: this is strictly harder to debug. A stack trace
     * with no locals and no request body is less informative. It is enough,
     * because the interesting state is a row in a database I own, and the
     * audit log already records who did what. Identity belongs in that audit
     * trail rather than in someone else's dashboard.
     *
     * `satisfies ExhaustiveDataCollection` is the load-bearing part. The type
     * requires every key, including nested ones, so when an SDK update adds a
     * new category of collectable data the build fails and the choice is made
     * deliberately — rather than a minor version bump silently beginning to
     * collect something new. The Sentry docs recommend this precisely because
     * it can break a build, which is the point.
     */
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      // The only one left on. A serverless hostname identifies which instance
      // failed and reveals nothing about the creative under review.
      hostName: true,
      stackFrameVariables: false,
      // Source context around a frame is code, not data. Code is already
      // something Sentry would need to be useful at all.
      frameContextLines: 5,
    } satisfies ExhaustiveDataCollection,
  });
}

/**
 * Captures errors thrown in Server Components, Route Handlers and Server
 * Actions. Without this, a Server Action that throws shows the user a generic
 * error and leaves no trace anywhere else — and every mutation in this app is
 * a Server Action.
 */
export const onRequestError = Sentry.captureRequestError;

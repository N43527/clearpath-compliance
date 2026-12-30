import { PrismaClient, Prisma } from "@prisma/client";

/**
 * Prisma client, with a retry for a sleeping database.
 *
 * Neon suspends the compute after a few minutes of inactivity and the first
 * connection afterwards is refused rather than queued — Prisma surfaces it as
 * P1001 "Can't reach database server", or as a closed-connection
 * initialisation error. The wake-up takes well under a second, so the request
 * that triggered it fails for no reason other than being first.
 *
 * This is not a theoretical problem. A partner opens the link in the email,
 * reads the findings, thinks for five minutes and clicks — and that pause is
 * exactly long enough to suspend the database, so the one interaction the
 * product exists for is the one most likely to land on a cold start. It
 * happened in production to the first person who used a share link.
 *
 * Whether a retry is safe depends on how far the query got, so the error codes
 * are split by that rather than lumped together as "connection trouble":
 *
 *   Never reached Postgres — the connection was refused or timed out before
 *   the query was sent. Replaying it cannot double-apply anything, so reads
 *   and writes are both retried.
 *
 *   Reached Postgres, outcome unknown — the server accepted a connection and
 *   then closed it. A write may already have been applied, and the reply is
 *   simply lost. Retrying a read costs nothing; retrying a write risks a
 *   duplicate, so writes surface the error instead.
 *
 * The second case is the one that matters and it is easy to get wrong: P1017
 * reads like a connection error and sits naturally beside P1001, but it is the
 * only one of the three that can fire after the database has already done the
 * work.
 */

/** Refused or timed out before the query was sent. Nothing can have been applied. */
const NEVER_SENT = new Set(["P1001", "P1002"]);

/** Connection closed by the server. The query may or may not have been applied. */
const OUTCOME_UNKNOWN = new Set(["P1017"]);

/**
 * Prisma operations that only read. Anything not listed here is treated as a
 * write, so a new operation is conservative by default rather than silently
 * inheriting retry-on-unknown-outcome.
 */
const READ_OPERATIONS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
]);

/**
 * Exported for the tests. The decision is pure — an error and an operation name
 * in, a boolean out — and it is the part of this file worth holding in place,
 * because getting it wrong produces a duplicate row rather than an error.
 */
export function isRetryable(e: unknown, operation: string): boolean {
  // Pool initialisation failures arrive untyped, as "kind: Closed". These come
  // from failing to open a connection at all, so nothing was sent.
  if (e instanceof Prisma.PrismaClientInitializationError) return true;

  if (!(e instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (NEVER_SENT.has(e.code)) return true;
  if (OUTCOME_UNKNOWN.has(e.code)) return READ_OPERATIONS.has(operation);
  return false;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function createClient() {
  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  }).$extends({
    query: {
      async $allOperations({ query, args, operation }) {
        let lastError: unknown;
        // Three attempts over roughly a second and a half. A Neon wake-up is
        // far quicker than that; anything still failing is a real outage and
        // should surface rather than hold the request open.
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            return await query(args);
          } catch (e) {
            if (!isRetryable(e, operation)) throw e;
            lastError = e;
            await sleep(150 * 2 ** attempt);
          }
        }
        throw lastError;
      },
    },
  });
}

const globalForPrisma = globalThis as unknown as { prisma?: ReturnType<typeof createClient> };

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

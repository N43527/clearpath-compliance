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
 * Only connection failures are retried. A P1001 means the query never reached
 * Postgres, so replaying it cannot double-apply a write — which is why this is
 * safe to put in front of every operation rather than reads alone.
 */

const RETRYABLE = new Set(["P1001", "P1002", "P1017"]);

function isTransient(e: unknown): boolean {
  if (e instanceof Prisma.PrismaClientKnownRequestError) return RETRYABLE.has(e.code);
  // Pool initialisation failures arrive untyped, as "kind: Closed".
  if (e instanceof Prisma.PrismaClientInitializationError) return true;
  return false;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function createClient() {
  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  }).$extends({
    query: {
      async $allOperations({ query, args }) {
        let lastError: unknown;
        // Three attempts over roughly a second and a half. A Neon wake-up is
        // far quicker than that; anything still failing is a real outage and
        // should surface rather than hold the request open.
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            return await query(args);
          } catch (e) {
            if (!isTransient(e)) throw e;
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

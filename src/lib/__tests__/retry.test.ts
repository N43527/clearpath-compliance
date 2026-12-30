/**
 * Tests for which database errors are safe to replay.
 *
 * The failure this guards against does not look like a failure. Retrying a
 * write whose outcome is unknown produces a second row, and a second row in
 * this product means a partner emailed twice, or a submission that exists
 * twice in the queue — no error, no stack trace, just data that is wrong.
 *
 * The distinction the whole file rests on: P1001 and P1002 happen before the
 * query is sent, so nothing can have been applied. P1017 happens when the
 * server closes a connection it had already accepted, so a write may already
 * be committed and only the reply was lost.
 */

import { strict as assert } from "node:assert";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { isRetryable } from "../prisma";

function err(code: string) {
  return new Prisma.PrismaClientKnownRequestError("boom", { code, clientVersion: "test" });
}

const READS = ["findUnique", "findFirst", "findMany", "count", "aggregate", "groupBy"];
const WRITES = ["create", "createMany", "update", "updateMany", "upsert", "delete", "deleteMany"];

test("a refused connection is replayed for reads and writes alike", () => {
  // The Neon cold start this file exists for. The query never left the app, so
  // replaying it cannot double-apply anything.
  for (const code of ["P1001", "P1002"]) {
    for (const op of [...READS, ...WRITES]) {
      assert.equal(isRetryable(err(code), op), true, `${code} on ${op} should retry`);
    }
  }
});

test("a connection closed mid-query is replayed for reads only", () => {
  // P1017 is the one that can fire after Postgres has already done the work.
  for (const op of READS) {
    assert.equal(isRetryable(err("P1017"), op), true, `P1017 on ${op} is safe to replay`);
  }
  for (const op of WRITES) {
    assert.equal(
      isRetryable(err("P1017"), op),
      false,
      `P1017 on ${op} must surface — the write may already have landed`,
    );
  }
});

test("an unknown operation is treated as a write", () => {
  // Prisma gains operations over time. A new one must not quietly inherit
  // retry-on-unknown-outcome just because nobody updated the read list.
  assert.equal(isRetryable(err("P1017"), "someFutureOperation"), false);
  // ...but it is still safe to replay something that was never sent.
  assert.equal(isRetryable(err("P1001"), "someFutureOperation"), true);
});

test("a real database error is never replayed", () => {
  // P2002 is a unique constraint violation: the database did its job and said
  // no. Retrying it would just fail again more slowly, and it would mask the
  // dedupe guards that depend on this error surfacing.
  for (const code of ["P2002", "P2025", "P2003"]) {
    for (const op of [...READS, ...WRITES]) {
      assert.equal(isRetryable(err(code), op), false, `${code} on ${op} must not retry`);
    }
  }
});

test("a failure to open a connection at all is replayed", () => {
  // Pool initialisation failures arrive untyped. Nothing was sent, so this is
  // the same case as P1001 however it is reported.
  const init = new Prisma.PrismaClientInitializationError("closed", "test");
  assert.equal(isRetryable(init, "create"), true);
  assert.equal(isRetryable(init, "findMany"), true);
});

test("something that is not a Prisma error is never replayed", () => {
  assert.equal(isRetryable(new Error("TypeError somewhere"), "findMany"), false);
  assert.equal(isRetryable(null, "findMany"), false);
  assert.equal(isRetryable("a string", "findMany"), false);
});

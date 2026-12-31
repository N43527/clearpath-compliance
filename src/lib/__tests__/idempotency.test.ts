import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";

/**
 * These exercise real unique constraints, so they need a database. The rest of
 * the suite is pure and runs offline in milliseconds; keeping these behind a
 * flag means `npm test` stays fast and works on a plane.
 *
 *   RUN_DB_TESTS=1 npm test
 *
 * Every row created here carries a requestId starting with "test-", and the
 * after() hook deletes exactly those.
 */
const ENABLED = process.env.RUN_DB_TESTS === "1";
const TAG = `test-${Date.now()}-`;

const isP2002 = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

describe("idempotency keys", { skip: ENABLED ? false : "set RUN_DB_TESTS=1" }, () => {
  let versionId = "";
  let submissionId = "";
  let authorId = "";

  before(async () => {
    const v = await prisma.submissionVersion.findFirst({ select: { id: true, submissionId: true } });
    const u = await prisma.user.findFirst({ select: { id: true } });
    assert.ok(v && u, "needs seeded data");
    versionId = v!.id;
    submissionId = v!.submissionId;
    authorId = u!.id;
  });

  after(async () => {
    await prisma.finding.deleteMany({ where: { requestId: { startsWith: TAG } } });
    await prisma.comment.deleteMany({ where: { requestId: { startsWith: TAG } } });
    await prisma.$disconnect();
  });

  const finding = (requestId: string, title: string) =>
    prisma.finding.create({
      data: { versionId, source: "REVIEWER", severity: "MEDIUM", status: "ACCEPTED",
              title, detail: "fixture", requestId },
    });

  const comment = (requestId: string, body: string, findingId: string | null = null) =>
    prisma.comment.create({ data: { submissionId, authorId, body, findingId, requestId } });

  test("a replayed finding submission is refused", async () => {
    const id = TAG + "f1";
    await finding(id, "Missing APR disclosure");
    await assert.rejects(() => finding(id, "Missing APR disclosure"), isP2002);
  });

  test("two findings may share a title under different request ids", async () => {
    // The earlier guard keyed on title and blocked this. Two APR problems in
    // different spans of one creative are two findings, not one.
    const a = await finding(TAG + "f2a", "Add APR");
    const b = await finding(TAG + "f2b", "Add APR");
    assert.notEqual(a.id, b.id);
  });

  test("a replayed comment submission is refused", async () => {
    const id = TAG + "c1";
    await comment(id, "fix grammar");
    await assert.rejects(() => comment(id, "fix grammar"), isP2002);
  });

  test("the same comment text posts twice under different request ids", async () => {
    // The regression this replaces: the old 60s echo check ignored findingId,
    // so "fix grammar" on one finding silently swallowed it on another.
    const a = await comment(TAG + "c2a", "fix grammar");
    const b = await comment(TAG + "c2b", "fix grammar");
    assert.notEqual(a.id, b.id);
  });

  test("a null request id never collides", async () => {
    // Rows created before this change, and any path that does not supply a
    // key, must still insert freely. NULLs are distinct in a unique column.
    const a = await prisma.comment.create({
      data: { submissionId, authorId, body: TAG + "null-a", requestId: null } });
    const b = await prisma.comment.create({
      data: { submissionId, authorId, body: TAG + "null-b", requestId: null } });
    assert.notEqual(a.id, b.id);
    await prisma.comment.deleteMany({ where: { id: { in: [a.id, b.id] } } });
  });
});

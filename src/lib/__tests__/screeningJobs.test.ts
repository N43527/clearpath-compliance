import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../prisma";
import {
  claimScreeningJob,
  completeScreeningJob,
  enqueueScreening,
  releaseScreeningJob,
  requeueScreening,
  sweepStrandedScreenings,
  SCREENING_JOB_TUNING,
} from "../screeningJobs";

/**
 * These exercise real row locks and a real transaction rollback, so they need
 * a database.
 *
 *   RUN_DB_TESTS=1 npm test
 *
 * Everything created here hangs off one submission whose reference starts with
 * "TEST-", and the after() hook deletes exactly that submission. Versions,
 * jobs and findings go with it by cascade.
 *
 * No screen is ever run: these create rows directly rather than going through
 * createSubmission, because a test that costs a paid model call per assertion
 * is a test nobody runs.
 */
const ENABLED = process.env.RUN_DB_TESTS === "1";
const REFERENCE = `TEST-${Date.now()}`;

let submissionId = "";
let versionIds: string[] = [];

/** A fresh version with no job, for a test that needs to enqueue its own. */
async function newVersion(versionNo: number) {
  const v = await prisma.submissionVersion.create({
    data: { submissionId, versionNo, bodyCopy: "Test copy for the job lifecycle." },
    select: { id: true },
  });
  versionIds.push(v.id);
  return v.id;
}

/** A version that already owes a screen. */
async function newJob(versionNo: number) {
  const versionId = await newVersion(versionNo);
  const job = await prisma.screeningJob.create({ data: { versionId }, select: { id: true } });
  return { jobId: job.id, versionId };
}

describe("screening job lifecycle", { skip: ENABLED ? false : "set RUN_DB_TESTS=1" }, () => {
  before(async () => {
    const partner = await prisma.partner.findFirst({ select: { id: true } });
    const user = await prisma.user.findFirst({ select: { id: true } });
    assert.ok(partner && user, "needs a seeded partner and user");
    const s = await prisma.submission.create({
      data: {
        reference: REFERENCE,
        title: "Job lifecycle fixture",
        productType: "PERSONAL_LOAN",
        channel: "PAID_SEARCH",
        priority: 3,
        partnerId: partner.id,
        submittedById: user.id,
        status: "SUBMITTED",
      },
      select: { id: true },
    });
    submissionId = s.id;
  });

  after(async () => {
    if (submissionId) {
      await prisma.submission.delete({ where: { id: submissionId } }).catch(() => {});
    }
    const leftover = await prisma.screeningJob.count({ where: { versionId: { in: versionIds } } });
    assert.equal(leftover, 0, "test jobs should be gone by cascade");
  });

  test("a job can be claimed once", async () => {
    const { jobId } = await newJob(900);
    assert.equal(await claimScreeningJob(jobId), true);
  });

  test("a second claim loses while the lease is held", async () => {
    const { jobId } = await newJob(901);
    assert.equal(await claimScreeningJob(jobId), true);
    assert.equal(await claimScreeningJob(jobId), false);
  });

  test("two workers racing: exactly one wins", async () => {
    // The point of putting the guard in the WHERE clause. A read-then-write
    // claim would let both of these through.
    const { jobId } = await newJob(902);
    const results = await Promise.all([
      claimScreeningJob(jobId),
      claimScreeningJob(jobId),
      claimScreeningJob(jobId),
    ]);
    assert.equal(results.filter(Boolean).length, 1, `expected one winner, got ${results}`);
  });

  test("an expired lease makes the job claimable again", async () => {
    const { jobId } = await newJob(903);
    assert.equal(await claimScreeningJob(jobId), true);
    await prisma.screeningJob.update({
      where: { id: jobId },
      data: { leaseUntil: new Date(Date.now() - 1000) },
    });
    assert.equal(await claimScreeningJob(jobId), true, "expired lease should be reclaimable");
  });

  test("attempts increments on claim, not on failure", async () => {
    // A process that dies mid-screen never reaches a failure handler, so
    // counting failures would let a crash loop retry forever.
    const { jobId } = await newJob(904);
    await claimScreeningJob(jobId);
    const after1 = await prisma.screeningJob.findUnique({ where: { id: jobId }, select: { attempts: true } });
    assert.equal(after1?.attempts, 1);
  });

  test("a job that has spent its attempts cannot be claimed", async () => {
    const { jobId } = await newJob(905);
    await prisma.screeningJob.update({
      where: { id: jobId },
      data: { attempts: SCREENING_JOB_TUNING.MAX_ATTEMPTS, leaseUntil: null },
    });
    assert.equal(await claimScreeningJob(jobId), false);
  });

  test("completing releases the lease and records the time", async () => {
    const { jobId } = await newJob(906);
    await claimScreeningJob(jobId);
    await completeScreeningJob(jobId);
    const job = await prisma.screeningJob.findUnique({ where: { id: jobId } });
    assert.equal(job?.status, "DONE");
    assert.equal(job?.leaseUntil, null);
    assert.ok(job?.completedAt);
  });

  test("releasing under budget returns the job to PENDING with the error", async () => {
    const { jobId } = await newJob(907);
    await claimScreeningJob(jobId);
    await releaseScreeningJob(jobId, new Error("neon went away"));
    const job = await prisma.screeningJob.findUnique({ where: { id: jobId } });
    assert.equal(job?.status, "PENDING");
    assert.equal(job?.leaseUntil, null);
    assert.match(job?.lastError ?? "", /neon went away/);
  });

  test("releasing at the attempt ceiling parks the job as FAILED", async () => {
    const { jobId } = await newJob(908);
    await prisma.screeningJob.update({
      where: { id: jobId },
      data: { attempts: SCREENING_JOB_TUNING.MAX_ATTEMPTS },
    });
    await releaseScreeningJob(jobId, new Error("still broken"));
    const job = await prisma.screeningJob.findUnique({ where: { id: jobId } });
    assert.equal(job?.status, "FAILED");
  });

  test("a manual re-screen resets a job that had given up", async () => {
    const { jobId, versionId } = await newJob(909);
    await prisma.screeningJob.update({
      where: { id: jobId },
      data: { status: "FAILED", attempts: SCREENING_JOB_TUNING.MAX_ATTEMPTS, lastError: "old" },
    });
    await requeueScreening(versionId);
    const job = await prisma.screeningJob.findUnique({ where: { id: jobId } });
    assert.equal(job?.status, "PENDING");
    assert.equal(job?.attempts, 0);
    assert.equal(job?.lastError, null);
    assert.equal(await claimScreeningJob(jobId), true, "should be claimable again");
  });

  test("the sweep leaves brand-new jobs alone", async () => {
    // Without the grace window the sweep would race the inline screen for
    // every new submission and burn a paid model call to lose.
    const { versionId } = await newJob(910);
    const result = await sweepStrandedScreenings();
    assert.ok(
      !result.recovered.includes(versionId),
      "a job created seconds ago is not stranded",
    );
  });
});

describe("the outbox property", { skip: ENABLED ? false : "set RUN_DB_TESTS=1" }, () => {
  test("a rolled-back transaction leaves neither the version nor its job", async () => {
    // This is the claim the whole design rests on: there is no instant at
    // which a version exists without a record that it owes a screen. If these
    // were two separate writes, the version would survive and the job would
    // not.
    const partner = await prisma.partner.findFirst({ select: { id: true } });
    const user = await prisma.user.findFirst({ select: { id: true } });
    const ref = `TEST-ROLLBACK-${Date.now()}`;

    await assert.rejects(
      prisma.$transaction(async (tx) => {
        const s = await tx.submission.create({
          data: {
            reference: ref,
            title: "Rollback fixture",
            productType: "PERSONAL_LOAN",
            channel: "PAID_SEARCH",
            priority: 3,
            partnerId: partner!.id,
            submittedById: user!.id,
            status: "SUBMITTED",
            versions: { create: { versionNo: 1, bodyCopy: "Rolled back." } },
          },
          include: { versions: true },
        });
        await enqueueScreening(tx, s.versions[0].id);
        throw new Error("deliberate rollback");
      }),
      /deliberate rollback/,
    );

    assert.equal(
      await prisma.submission.count({ where: { reference: ref } }),
      0,
      "the submission must not survive a rolled-back transaction",
    );
  });
});

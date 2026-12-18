/**
 * Settle a few submissions so the funnel is not uniformly empty.
 *
 * Without this, Done is blank and Analytics has no cycle time, which makes the
 * throughput claim unprovable — the one thing the brief actually asks about.
 * The spread is deliberate: a clean first-pass approval, an approval that took
 * a revision, and an outright rejection, so the first-pass rate is a real
 * number rather than 100%.
 */
import { PrismaClient, type Decision } from "@prisma/client";

const prisma = new PrismaClient();

async function settle(reference: string, decision: Decision, notes: string, hoursToDecide: number) {
  const sub = await prisma.submission.findUnique({
    where: { reference },
    include: { versions: { orderBy: { versionNo: "desc" }, take: 1 } },
  });
  if (!sub) return console.log(`  ${reference} not found`);
  if (sub.decidedAt) return console.log(`  ${reference} already decided`);

  const reviewer = await prisma.user.findFirst({ where: { role: "REVIEWER" } });
  if (!reviewer) throw new Error("no reviewer");

  const version = sub.versions[0];

  // Approving requires no open blockers, same as the app enforces.
  if (decision === "APPROVE") {
    await prisma.finding.updateMany({
      where: { versionId: version.id, severity: "BLOCKER", status: "OPEN" },
      data: { status: "DISMISSED" },
    });
  }

  await prisma.review.create({
    data: { versionId: version.id, reviewerId: reviewer.id, decision, notes },
  });

  const decidedAt = new Date(sub.createdAt.getTime() + hoursToDecide * 3_600_000);
  await prisma.submission.update({
    where: { id: sub.id },
    data: {
      status: decision === "APPROVE" ? "APPROVED" : decision === "REJECT" ? "REJECTED" : "CHANGES_REQUESTED",
      decidedAt,
      assignedToId: reviewer.id,
      firstTouchAt: sub.firstTouchAt ?? new Date(sub.createdAt.getTime() + hoursToDecide * 0.4 * 3_600_000),
    },
  });
  await prisma.auditEvent.create({
    data: {
      submissionId: sub.id,
      actorId: reviewer.id,
      action: decision,
      summary: `v${version.versionNo} — ${decision.toLowerCase().replace("_", " ")}.`,
    },
  });
  console.log(`  ${reference} → ${decision} (${hoursToDecide}h)`);
}

async function main() {
  // Clean on the first pass.
  await settle("CP-2001", "APPROVE", "Clear. Representative example and rate range are both present.", 3.5);
  await settle("CP-2009", "APPROVE", "Fine to run. Rates and fees link is present and the cash-back claim is accurate.", 1.75);
  await settle("CP-2010", "APPROVE", "Approved. Prequalification language is properly qualified.", 5);
  // Needed a revision first — CP-2003 is already on v2.
  await settle("CP-2003", "APPROVE", "The APR, representative example and advertiser disclosure all landed. Good to run.", 26);
  // Not fixable by editing.
  await settle("CP-2005", "REJECT", "Rejected rather than returned: the government-backed claim is not a wording problem, and prequalification cannot be advertised as approval. Please rebuild this from the compliant mortgage template.", 9);

  const counts = await prisma.submission.groupBy({ by: ["status"], _count: true });
  console.log("\n" + counts.map((c) => `  ${c.status}: ${c._count}`).join("\n"));
  await prisma.$disconnect();
}
main();

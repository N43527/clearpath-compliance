/** Reproduce the approve path locally against the same database. */
import { PrismaClient } from "@prisma/client";
const p = new PrismaClient();

async function main() {
  const id = process.argv[2];
  const sub = await p.submission.findUnique({
    where: { id },
    include: {
      submittedBy: true,
      partner: true,
      versions: { orderBy: { versionNo: "desc" }, take: 1, include: { findings: true } },
    },
  });
  if (!sub) return console.log("not found");
  const v = sub.versions[0];
  console.log(`${sub.reference}  status=${sub.status}  v${v.versionNo}`);
  console.log(`submittedBy: ${sub.submittedBy.email}`);
  console.log(`open blockers: ${v.findings.filter((f) => f.severity === "BLOCKER" && f.status === "OPEN").length}`);

  // The exact call emailDecision makes.
  try {
    const findings = await p.finding.findMany({
      where: { versionId: v.id, status: { not: "DISMISSED" } },
      select: { severity: true, title: true, suggestion: true },
      orderBy: { severity: "asc" },
    });
    console.log(`findings query ok: ${findings.length}`);
  } catch (e) {
    console.log("FINDINGS QUERY FAILED:", e instanceof Error ? e.message.split("\n")[0] : e);
  }

  try {
    const { createShareLink } = await import("../src/lib/shareLinks");
    const link = await createShareLink(sub.id, sub.submittedById);
    console.log("share link ok:", link.token.slice(0, 10) + "…");
  } catch (e) {
    console.log("SHARE LINK FAILED:", e instanceof Error ? e.message.split("\n")[0] : e);
  }
  await p.$disconnect();
}
main();

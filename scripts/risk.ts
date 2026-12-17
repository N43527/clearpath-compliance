import { PrismaClient } from "@prisma/client";
async function main() {
  const p = new PrismaClient();
  const subs = await p.submission.findMany({
    orderBy: { reference: "asc" },
    include: { versions: { include: { findings: true }, orderBy: { versionNo: "desc" }, take: 1 } },
  });
  console.log("ref      risk  blockers  findings");
  for (const s of subs) {
    const v = s.versions[0];
    const b = v.findings.filter((f) => f.severity === "BLOCKER").length;
    console.log(`${s.reference}  ${String(v.aiRiskScore).padStart(4)}  ${String(b).padStart(8)}  ${v.findings.length}`);
  }
  await p.$disconnect();
}
main();

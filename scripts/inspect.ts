import { PrismaClient } from "@prisma/client";
async function main() {
  const p = new PrismaClient();
  const subs = await p.submission.findMany({
    orderBy: { reference: "asc" },
    include: { versions: { include: { findings: { include: { rule: true } } } } },
  });
  for (const s of subs) {
    const v = s.versions[0];
    const f = v.findings;
    const blockers = f.filter((x) => x.severity === "BLOCKER").length;
    console.log(`\n${s.reference} [risk ${v.aiRiskScore}] ${s.title}`);
    console.log(`  ${f.length} finding(s), ${blockers} blocker(s)`);
    for (const x of f) console.log(`   - ${x.severity.padEnd(7)} ${x.rule?.code ?? "?"}`);
  }
  await p.$disconnect();
}
main();

import { PrismaClient } from "@prisma/client";
async function main() {
  const p = new PrismaClient();
  for (const ref of ["CP-2001", "CP-2009", "CP-2010"]) {
    const s = await p.submission.findUnique({
      where: { reference: ref },
      include: { versions: { include: { findings: { include: { rule: true } } }, orderBy: { versionNo: "desc" }, take: 1 } },
    });
    const v = s!.versions[0];
    console.log(`\n${ref} (risk ${v.aiRiskScore}) — ${s!.title}`);
    console.log(`  AI: ${v.aiSummary}`);
    for (const f of v.findings) {
      console.log(`  [${f.severity}] ${f.rule?.code} (${f.source}): ${f.title}`);
      console.log(`      ${f.detail}`);
    }
  }
  await p.$disconnect();
}
main();

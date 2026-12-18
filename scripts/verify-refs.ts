/** The README points at specific references; make sure they still exist. */
import { PrismaClient } from "@prisma/client";
async function main() {
  const p = new PrismaClient();
  for (const ref of ["CP-2002", "CP-2007", "CP-2008", "CP-2009"]) {
    const s = await p.submission.findUnique({
      where: { reference: ref },
      include: { versions: { include: { findings: true } } },
    });
    if (!s) { console.log(`  MISSING ${ref}`); continue; }
    const f = s.versions.at(-1)!.findings.filter((x) => x.status !== "DISMISSED").length;
    console.log(`  ${ref}  v${s.versions.length}  ${s.status.padEnd(18)} ${f} finding(s)  ${s.title.slice(0, 44)}`);
  }
  console.log(`\ntotal submissions: ${await p.submission.count()}`);
  await p.$disconnect();
}
main();

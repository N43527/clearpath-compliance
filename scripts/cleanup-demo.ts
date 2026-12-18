/** Remove throwaway rows so the deployed data reads like real work. */
import { PrismaClient } from "@prisma/client";
const p = new PrismaClient();

const JUNK = /^(E2E|hello|test|asdf|fwef|Q1 debt$)/i;

async function main() {
  const subs = await p.submission.findMany({ select: { id: true, reference: true, title: true } });
  const doomed = subs.filter((s) => JUNK.test(s.title.trim()));
  for (const s of doomed) {
    await p.submission.delete({ where: { id: s.id } });
    console.log(`  removed ${s.reference} — "${s.title}"`);
  }

  // Findings a reviewer typed while poking at the UI.
  const junkFindings = await p.finding.deleteMany({
    where: { source: "REVIEWER", OR: [{ title: { contains: "no title" } }, { title: { startsWith: "test" } }] },
  });
  if (junkFindings.count) console.log(`  removed ${junkFindings.count} scratch finding(s)`);

  const junkComments = await p.comment.deleteMany({
    where: { OR: [{ body: { in: ["used ur suggestion", "makes sense, i'll fix this"] } }] },
  });
  if (junkComments.count) console.log(`  removed ${junkComments.count} scratch comment(s)`);

  const left = await p.submission.count();
  const counts = await p.submission.groupBy({ by: ["status"], _count: true });
  console.log(`\n${left} submissions remain`);
  for (const c of counts) console.log(`  ${c.status}: ${c._count}`);
  await p.$disconnect();
}
main();

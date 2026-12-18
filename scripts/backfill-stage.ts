/** Existing rows predate the lifecycle fix: everything was flipped to
 *  IN_REVIEW on screening, including work nobody had picked up. */
import { PrismaClient } from "@prisma/client";
async function main() {
  const p = new PrismaClient();
  const r = await p.submission.updateMany({
    where: { status: "IN_REVIEW", assignedToId: null },
    data: { status: "SUBMITTED" },
  });
  console.log(`moved ${r.count} unassigned submission(s) back to the backlog`);
  const counts = await p.submission.groupBy({ by: ["status"], _count: true });
  for (const c of counts) console.log(`  ${c.status}: ${c._count}`);
  await p.$disconnect();
}
main();

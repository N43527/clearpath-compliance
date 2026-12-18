/** The first seed set firstTouchAt relative to now rather than to each
 *  submission's own creation time, so some rows claimed a human opened them
 *  before they existed. */
import { PrismaClient } from "@prisma/client";
async function main() {
  const p = new PrismaClient();
  const subs = await p.submission.findMany({
    select: { id: true, reference: true, createdAt: true, firstTouchAt: true, decidedAt: true },
  });
  let fixed = 0;
  for (const s of subs) {
    const patch: Record<string, Date> = {};
    if (s.firstTouchAt && s.firstTouchAt < s.createdAt) {
      // Put first touch a plausible distance after arrival instead.
      patch.firstTouchAt = new Date(s.createdAt.getTime() + 40 * 60_000);
    }
    const ft = patch.firstTouchAt ?? s.firstTouchAt;
    if (s.decidedAt && ft && s.decidedAt < ft) {
      patch.decidedAt = new Date(ft.getTime() + 90 * 60_000);
    }
    if (Object.keys(patch).length) {
      await p.submission.update({ where: { id: s.id }, data: patch });
      console.log(`  ${s.reference} corrected`);
      fixed++;
    }
  }
  console.log(`${fixed} row(s) fixed`);
  await p.$disconnect();
}
main();

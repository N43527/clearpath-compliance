import { PrismaClient } from "@prisma/client";
async function main() {
  const p = new PrismaClient();
  const subs = await p.submission.findMany({ select: { createdAt: true, decidedAt: true, firstTouchAt: true, versions: { select: { id: true } } } });
  const decided = subs.filter((s) => s.decidedAt);
  const lat = subs.filter((s) => s.firstTouchAt).map((s) => Math.max(0, s.firstTouchAt!.getTime() - s.createdAt.getTime()) / 36e5);
  const cyc = decided.map((s) => Math.max(0, s.decidedAt!.getTime() - s.createdAt.getTime()) / 36e5);
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y) / a.length : 0);
  const firstPass = decided.filter((s) => s.versions.length === 1).length;
  console.log(`submissions ${subs.length}, decided ${decided.length}`);
  console.log(`avg latency ${avg(lat).toFixed(1)}h, avg cycle ${avg(cyc).toFixed(1)}h`);
  console.log(`first-pass  ${Math.round((firstPass / decided.length) * 100)}%`);
  const days = new Set(subs.map((s) => s.createdAt.toISOString().slice(0, 10)));
  console.log(`spread over ${days.size} days`);
  const f = await p.finding.groupBy({ by: ["source"], _count: true });
  console.log("findings:", f.map((x) => `${x.source} ${x._count}`).join(", "));
  await p.$disconnect();
}
main();

/** Recompute every partner's trust score under the new model. */
import { PrismaClient } from "@prisma/client";
const p = new PrismaClient();

async function score(partnerId: string) {
  const history = await p.submission.findMany({
    where: { partnerId },
    orderBy: { updatedAt: "desc" },
    take: 30,
    select: {
      status: true,
      versions: { select: { findings: { where: { status: { not: "DISMISSED" } }, select: { severity: true } } } },
    },
  });
  if (!history.length) return null;
  const decided = history.filter((h) => ["APPROVED", "REJECTED"].includes(h.status));
  const approved = decided.filter((h) => h.status === "APPROVED").length;
  const outcome = decided.length ? (approved - (decided.length - approved)) / decided.length : 0;
  const totalFindings = history.reduce(
    (n, h) => n + h.versions.reduce((m, v) => m + v.findings.reduce((k, f) => k + (f.severity === "BLOCKER" ? 2 : 1), 0), 0),
    0,
  );
  const perAd = totalFindings / history.length;
  const clean = Math.max(-1, Math.min(1, (3 - perAd) / 3));
  const avgVersions = history.reduce((n, h) => n + h.versions.length, 0) / history.length;
  const rework = Math.max(-1, Math.min(1, (2 - avgVersions) / 1.5));
  const signal = 0.45 * outcome + 0.35 * clean + 0.2 * rework;
  const confidence = history.length / (history.length + 5);
  return {
    score: Math.max(0, Math.min(100, Math.round(50 + 50 * signal * confidence))),
    perAd, avgVersions, n: history.length, decided: decided.length,
  };
}

async function main() {
  for (const partner of await p.partner.findMany({ orderBy: { name: "asc" } })) {
    const r = await score(partner.id);
    if (!r) { console.log(`${partner.name}: no history`); continue; }
    await p.partner.update({ where: { id: partner.id }, data: { trustScore: r.score } });
    console.log(
      `${partner.name.padEnd(30)} ${String(partner.trustScore).padStart(3)} → ${String(r.score).padStart(3)}` +
      `   (${r.perAd.toFixed(1)}/ad, ${r.avgVersions.toFixed(1)} versions, ${r.n} ads, ${r.decided} decided)`,
    );
  }
  await p.$disconnect();
}
main();

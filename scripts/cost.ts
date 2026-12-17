import { PrismaClient } from "@prisma/client";
async function main() {
  const p = new PrismaClient();
  const vs = await p.submissionVersion.findMany({ select: { aiTokensIn: true, aiTokensOut: true } });
  const inTok = vs.reduce((n, v) => n + (v.aiTokensIn ?? 0), 0);
  const outTok = vs.reduce((n, v) => n + (v.aiTokensOut ?? 0), 0);
  // Haiku 4.5: $1 / MTok in, $5 / MTok out
  const cost = (inTok / 1e6) * 1 + (outTok / 1e6) * 5;
  console.log(`screens: ${vs.filter((v) => v.aiTokensIn).length}`);
  console.log(`tokens:  ${inTok} in / ${outTok} out`);
  console.log(`cost:    $${cost.toFixed(4)} total  ·  $${(cost / Math.max(1, vs.length)).toFixed(4)} per submission`);
  await p.$disconnect();
}
main();

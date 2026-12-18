/** References must be unique even under deletion and concurrency. */
import { PrismaClient } from "@prisma/client";
import { nextReference } from "../src/lib/screening";
async function main() {
  const p = new PrismaClient();
  const existing = (await p.submission.findMany({ select: { reference: true } })).map((s) => s.reference);
  console.log(`existing: ${existing.length}, highest ${existing.sort().at(-1)}`);

  const burst = await Promise.all(Array.from({ length: 8 }, () => nextReference()));
  console.log("8 concurrent:", burst.join(" "));
  const unique = new Set(burst).size === burst.length;
  const clashes = burst.filter((r) => existing.includes(r));
  console.log(`all unique: ${unique}`);
  console.log(`collides with existing: ${clashes.length ? clashes.join(", ") : "none"}`);
  await p.$disconnect();
}
main();

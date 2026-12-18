/** Issue an intake link so the first-submission flow can be walked. */
import { PrismaClient } from "@prisma/client";
import { createIntakeLink } from "../src/lib/intakeLinks";
async function main() {
  const p = new PrismaClient();
  const manager = await p.user.findFirst({ where: { role: "MANAGER" } });
  const partner = await p.partner.findFirst({ where: { name: { contains: "RateScout" } } });
  if (!manager || !partner) throw new Error("fixtures missing");
  const link = await createIntakeLink(partner.id, manager.id);
  console.log(`${partner.name}: /s/${link.token}`);
  await p.$disconnect();
}
main();

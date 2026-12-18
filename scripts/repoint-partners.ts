/** Move existing partner users off .test onto a deliverable address. */
import { PrismaClient } from "@prisma/client";
const INBOX = process.env.DEMO_PARTNER_INBOX || "nivedh@gmail.com";
const [local, domain] = INBOX.split("@");
async function main() {
  const p = new PrismaClient();
  const map: Record<string, string> = {
    "partner@ratescout.test": `${local}+ratescout@${domain}`,
    "partner@fastcash.test": `${local}+fastcash@${domain}`,
  };
  for (const [from, to] of Object.entries(map)) {
    const u = await p.user.findUnique({ where: { email: from } });
    if (!u) { console.log(`  ${from} not present`); continue; }
    await p.user.update({ where: { id: u.id }, data: { email: to } });
    console.log(`  ${from} → ${to}`);
  }
  await p.$disconnect();
}
main();

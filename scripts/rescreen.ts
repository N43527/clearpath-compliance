/** Re-run the screens over every existing version. Non-destructive: reviewer
 *  findings are preserved, machine findings are replaced. */
import { PrismaClient } from "@prisma/client";
import { screenVersion } from "../src/lib/screening";

async function main() {
  const p = new PrismaClient();
  const versions = await p.submissionVersion.findMany({ select: { id: true } });
  for (const v of versions) await screenVersion(v.id);
  console.log(`Re-screened ${versions.length} version(s).`);
  await p.$disconnect();
}
main();

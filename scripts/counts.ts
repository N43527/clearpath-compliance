import { PrismaClient } from "@prisma/client";
async function main() {
  const p = new PrismaClient();
  console.log({
    submissions: await p.submission.count(),
    versions: await p.submissionVersion.count(),
    findings: await p.finding.count(),
    auditEvents: await p.auditEvent.count(),
    rules: await p.rule.count(),
  });
  await p.$disconnect();
}
main();

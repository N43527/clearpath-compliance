/** Create two identical in-progress submissions for the A4A live demo. */
import { PrismaClient } from "@prisma/client";
import { createSubmission } from "../src/lib/screening";

const COPY = {
  productType: "PERSONAL_LOAN" as const,
  channel: "DISPLAY" as const,
  priority: 2,
  headline: "Personal loans at a 5.99% rate",
  bodyCopy:
    "Fixed monthly payments on loan amounts up to $25,000. Terms from 24 to 60 months. Check your options in minutes.",
  disclosure: "ClearPath Financial. NMLS #1234567. Loans subject to credit approval.",
  landingUrl: "https://clearpath.example.com/personal-loans",
};

async function main() {
  const p = new PrismaClient();
  const partner = await p.partner.findFirst({ where: { name: { contains: "RateScout" } } });
  if (!partner) throw new Error("RateScout partner not found");
  const user = await p.user.findFirst({ where: { role: "PARTNER", partnerId: partner.id } });
  if (!user) throw new Error("no partner user for RateScout");

  for (const title of ["Spring personal loan display — rehearsal", "Spring personal loan display — demo"]) {
    const s = await createSubmission({
      ...COPY,
      title,
      partnerId: partner.id,
      submittedById: user.id,
    });
    const v = await p.submissionVersion.findFirst({
      where: { submissionId: s.id },
      include: { findings: { include: { rule: { select: { code: true } } } } },
    });
    console.log(
      `${s.reference}  "${title}"  risk=${v?.aiRiskScore}  findings=${v?.findings.length}`,
    );
    for (const f of v?.findings ?? []) console.log(`    [${f.severity}] ${f.rule?.code ?? "AD_HOC"} — ${f.title}`);
  }
  await p.$disconnect();
}
main();

/**
 * Give one submission a full lifecycle so the version view has something real
 * to show: screened, reviewed, sent back, revised, re-screened.
 *
 * CP-2003 is the right one — its original has a rate with no APR, triggering
 * terms with no repayment terms, and a missing affiliate disclosure. A partner
 * fixing those is exactly the round trip the product is meant to shorten.
 */
import { PrismaClient } from "@prisma/client";
import { createRevision, recordAudit } from "../src/lib/screening";

async function main() {
  const p = new PrismaClient();

  const sub = await p.submission.findUnique({
    where: { reference: "CP-2003" },
    include: { versions: { orderBy: { versionNo: "desc" }, take: 1 } },
  });
  if (!sub) throw new Error("CP-2003 not found");
  if (sub.versions[0].versionNo > 1) {
    console.log("CP-2003 already has a revision — nothing to do.");
    await p.$disconnect();
    return;
  }

  const reviewer = await p.user.findUnique({ where: { email: "reviewer@clearpath.test" } });
  const partner = await p.user.findUnique({ where: { email: "partner@ratescout.test" } });
  if (!reviewer || !partner) throw new Error("demo users missing");

  const v1 = sub.versions[0];

  // The reviewer works the findings, then sends it back.
  await p.finding.updateMany({
    where: { versionId: v1.id, source: { in: ["RULE", "AI"] } },
    data: { status: "ACCEPTED" },
  });
  await p.review.create({
    data: {
      versionId: v1.id,
      reviewerId: reviewer.id,
      decision: "REQUEST_CHANGES",
      notes:
        "The 6.49% needs to be stated as an APR, and quoting a monthly payment triggers a requirement to show the repayment terms alongside it. Please also add the advertiser disclosure above the fold — you are compensated on approval and that has to be visible before the recommendation.",
    },
  });
  await p.submission.update({
    where: { id: sub.id },
    data: { status: "CHANGES_REQUESTED", assignedToId: reviewer.id },
  });
  await recordAudit("REQUEST_CHANGES", "v1 — changes requested.", {
    submissionId: sub.id,
    actorId: reviewer.id,
  });
  await p.comment.create({
    data: {
      submissionId: sub.id,
      authorId: reviewer.id,
      body: "Flagging that this is the third RateScout page this month missing the advertiser disclosure. Worth raising with their account manager rather than catching it one at a time.",
      internal: true,
    },
  });

  // The partner fixes it and resubmits. createRevision marks the v1 findings
  // resolved, creates v2, and re-screens it through the same path a real
  // revision takes.
  await createRevision(sub.id, partner.id, {
    headline: "Consolidate your debt from 6.49% APR",
    bodyCopy:
      "ClearPath Financial offers fixed-rate consolidation loans. Representative example: a $12,000 loan over 60 months at 6.49% APR costs $234.76 per month, total repayable $14,085.60. Terms of repayment range from 24 to 60 months. See how much you could save compared to your current credit card rates.",
    disclosure:
      "Advertiser Disclosure: we receive compensation when you are approved through our links. Rates from 6.49% APR to 29.99% APR; your rate depends on credit profile, loan amount and term. All loans subject to credit approval. ClearPath Financial, 1400 Harbor Street, Oakland, CA 94607.",
    changeNote: "Stated the rate as an APR, added a representative example and repayment terms, moved the advertiser disclosure up.",
  });

  await p.comment.create({
    data: {
      submissionId: sub.id,
      authorId: partner.id,
      body: "Updated — APR on the headline, representative example added, and the advertiser disclosure now leads the fine print. Let me know if the example figures need to match a different loan amount.",
    },
  });

  const after = await p.submission.findUnique({
    where: { id: sub.id },
    include: { versions: { include: { findings: true }, orderBy: { versionNo: "asc" } } },
  });
  for (const v of after!.versions) {
    const open = v.findings.filter((f) => f.status === "OPEN").length;
    console.log(`  v${v.versionNo}: ${v.findings.length} finding(s), ${open} open, risk ${v.aiRiskScore}`);
  }
  await p.$disconnect();
}

main();

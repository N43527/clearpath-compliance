/**
 * Give the product the shape of a team that has been running for a fortnight.
 *
 * Ten submissions over two days makes every average noisy, every trust score
 * sit at 50, and the seven-day chart mostly empty. None of that is wrong — it
 * is the honest picture of the data present — but it does not show whether the
 * analytics would say anything useful at real volume, which is the thing worth
 * demonstrating.
 *
 * The spread is deliberate rather than random: in-house copy is mostly clean,
 * the two aggregators are middling, FastCash is bad and gets rejected, and
 * roughly a third of everything takes a revision. Those are the ratios the
 * charts exist to surface.
 */
import { PrismaClient, type Channel, type ProductType } from "@prisma/client";

const prisma = new PrismaClient();

type Template = {
  title: string;
  productType: ProductType;
  channel: Channel;
  headline?: string;
  bodyCopy: string;
  disclosure?: string;
  clean: boolean;
};

const CLEAN_DISCLOSURE =
  "Rates from 8.99% APR to 29.99% APR. Terms of repayment range from 24 to 60 months. Your rate depends on credit profile, loan amount and term. Checking your rate is a soft inquiry and does not affect your credit score. All loans subject to credit approval. ClearPath Financial, 1400 Harbor Street, Oakland, CA 94607.";

const AFFILIATE_DISCLOSURE =
  "Advertiser Disclosure: we receive compensation when you are approved through our links. " + CLEAN_DISCLOSURE;

const TEMPLATES: Template[] = [
  {
    title: "Personal loan — brand search, exact match",
    productType: "PERSONAL_LOAN",
    channel: "PAID_SEARCH",
    headline: "Personal loans from 8.99% APR",
    bodyCopy:
      "Check your rate in two minutes without affecting your credit score. Fixed monthly payments and no prepayment penalty. Representative example: a $10,000 loan over 36 months at 8.99% APR costs $317.95 per month, total repayable $11,446.20.",
    disclosure: CLEAN_DISCLOSURE,
    clean: true,
  },
  {
    title: "Personal loan — home improvement angle",
    productType: "PERSONAL_LOAN",
    channel: "DISPLAY",
    headline: "Fund the work from 8.99% APR",
    bodyCopy:
      "A fixed-rate personal loan for home improvements. Terms of repayment from 24 to 60 months. Representative example: a $15,000 loan over 48 months at 10.49% APR costs $383.71 per month.",
    disclosure: CLEAN_DISCLOSURE,
    clean: true,
  },
  {
    title: "Credit card — cashback comparison",
    productType: "CREDIT_CARD",
    channel: "DISPLAY",
    headline: "2% cash back, no annual fee",
    bodyCopy: "Earn 2% on every purchase with no category limits. See Rates and Fees for full terms.",
    disclosure: AFFILIATE_DISCLOSURE,
    clean: true,
  },
  {
    title: "Mortgage prequalification — first-time buyers",
    productType: "MORTGAGE_PREQUAL",
    channel: "PAID_SEARCH",
    headline: "See if you prequalify — from 5.75% APR",
    bodyCopy:
      "Find out what you could borrow in minutes with no impact to your credit score. Terms of repayment from 15 to 30 years.",
    disclosure:
      "Prequalification is not a commitment to lend and is subject to credit approval, income verification and property appraisal. Rates from 5.75% APR. Equal Housing Lender. NMLS ID #1884420. ClearPath Financial, 1400 Harbor Street, Oakland, CA 94607.",
    clean: true,
  },
  {
    title: "Debt consolidation — rate comparison table",
    productType: "PERSONAL_LOAN",
    channel: "AFFILIATE_LANDING_PAGE",
    headline: "Compare consolidation rates at 7.25%",
    bodyCopy:
      "ClearPath offers fixed-rate consolidation. Payments from $212/mo with no money down. See how much you could save against your current cards.",
    disclosure: "ClearPath Financial, 1400 Harbor Street, Oakland, CA 94607. Subject to credit approval.",
    clean: false,
  },
  {
    title: "Pre-approved card offer — segment B",
    productType: "CREDIT_CARD",
    channel: "EMAIL",
    headline: "You're pre-approved for the ClearPath Rewards Card",
    bodyCopy:
      "Based on your profile you have been preselected for our Rewards Card with 2% cash back and a 0% intro rate for 15 months.",
    disclosure: "ClearPath Financial, 1400 Harbor Street, Oakland, CA 94607.",
    clean: false,
  },
  {
    title: "Fast funding — social carousel",
    productType: "PERSONAL_LOAN",
    channel: "PAID_SOCIAL",
    headline: "Money in your account tomorrow — guaranteed approval",
    bodyCopy:
      "Bad credit, no problem! No credit check needed. Everyone qualifies. Only 8 spots left this week. Rates as low as 6.49%.",
    disclosure: "Terms apply.",
    clean: false,
  },
  {
    title: "Rate drop alert — SMS campaign",
    productType: "PERSONAL_LOAN",
    channel: "SMS",
    bodyCopy:
      "ClearPath: rates just dropped. Check yours in 2 minutes, from 8.99% APR. clearpath.test/rates. Reply STOP to opt out.",
    disclosure: "Message and data rates may apply. Subject to credit approval.",
    clean: true,
  },
  {
    title: "Mortgage refinance — display retargeting",
    productType: "MORTGAGE_PREQUAL",
    channel: "DISPLAY",
    headline: "Refinance and lock your rate today",
    bodyCopy: "Our government-backed program gets you approved fast. Rates at 5.5%.",
    disclosure: "Subject to terms.",
    clean: false,
  },
  {
    title: "Best personal loans 2026 — editorial",
    productType: "PERSONAL_LOAN",
    channel: "AFFILIATE_LANDING_PAGE",
    headline: "The lenders we rate highest this year",
    bodyCopy:
      "Our editorial team reviewed the market. Borrowers typically save $3,800 versus credit card debt. Rates start at 8.99% APR with terms of repayment from 24 to 60 months.",
    disclosure: AFFILIATE_DISCLOSURE,
    clean: true,
  },
];

async function main() {
  const partners = await prisma.partner.findMany({ orderBy: { name: "asc" } });
  const users = await prisma.user.findMany();
  const reviewers = users.filter((u) => ["REVIEWER", "MANAGER"].includes(u.role));
  if (!partners.length || !reviewers.length) throw new Error("seed the base data first");

  const byName = (n: string) => partners.find((p) => p.name.includes(n))!;
  const inHouse = byName("In-House");
  const rateScout = byName("RateScout");
  const lendingCompare = byName("LendingCompare");
  const fastCash = byName("FastCash");

  const existing = await prisma.submission.count();
  if (existing > 25) {
    console.log(`${existing} submissions already — skipping.`);
    await prisma.$disconnect();
    return;
  }

  const { createSubmission } = await import("../src/lib/screening");
  const { runDeterministicRules } = await import("../src/lib/rules");

  let created = 0;
  // Fourteen days back to today, a few per day, weighted toward weekdays.
  for (let dayOffset = 13; dayOffset >= 1; dayOffset--) {
    const day = new Date();
    day.setDate(day.getDate() - dayOffset);
    const weekday = day.getDay() !== 0 && day.getDay() !== 6;
    const count = weekday ? 1 + (dayOffset % 3) : dayOffset % 2;

    for (let i = 0; i < count; i++) {
      const t = TEMPLATES[(dayOffset * 3 + i) % TEMPLATES.length];
      // In-house copy is mostly clean; FastCash is mostly not.
      const partner = t.clean
        ? [inHouse, inHouse, rateScout, lendingCompare][(dayOffset + i) % 4]
        : [fastCash, fastCash, lendingCompare, rateScout][(dayOffset + i) % 4];
      const author = users.find((u) => u.partnerId === partner.id) ?? reviewers[0];

      const sub = await createSubmission({
        title: `${t.title}`,
        productType: t.productType,
        channel: t.channel,
        priority: (dayOffset + i) % 7 === 0 ? 1 : 2,
        partnerId: partner.id,
        submittedById: author.id,
        headline: t.headline,
        bodyCopy: t.bodyCopy,
        disclosure: t.disclosure,
      });
      created++;

      // Backdate so the fortnight actually looks like a fortnight.
      const createdAt = new Date(day);
      createdAt.setHours(8 + ((dayOffset + i) % 9), (i * 17) % 60, 0, 0);
      await prisma.submission.update({ where: { id: sub.id }, data: { createdAt } });
      await prisma.submissionVersion.updateMany({ where: { submissionId: sub.id }, data: { createdAt } });

      // Work it through: picked up, then decided. Clean ones clear first pass;
      // about a third of the rest take a revision; the worst get rejected.
      const reviewer = reviewers[(dayOffset + i) % reviewers.length];
      const touchedAt = new Date(createdAt.getTime() + (20 + ((dayOffset * 13 + i * 7) % 180)) * 60_000);
      const findingCount = runDeterministicRules({
        headline: t.headline ?? null,
        bodyCopy: t.bodyCopy,
        disclosure: t.disclosure ?? null,
        landingUrl: null,
        productType: t.productType,
        channel: t.channel,
      }).length;

      const needsRevision = !t.clean && (dayOffset + i) % 3 === 0;
      const rejected = !t.clean && findingCount >= 4 && (dayOffset + i) % 4 === 0;

      if (needsRevision) {
        // Sent back, fixed, approved on v2.
        const v1 = await prisma.submissionVersion.findFirst({
          where: { submissionId: sub.id },
          orderBy: { versionNo: "desc" },
        });
        await prisma.review.create({
          data: {
            versionId: v1!.id,
            reviewerId: reviewer.id,
            decision: "REQUEST_CHANGES",
            notes: "A few required disclosures are missing — details on the list.",
            createdAt: touchedAt,
          },
        });
        const v2At = new Date(touchedAt.getTime() + 4 * 3600_000);
        await prisma.submissionVersion.create({
          data: {
            submissionId: sub.id,
            versionNo: 2,
            headline: t.headline,
            bodyCopy: t.bodyCopy,
            disclosure: CLEAN_DISCLOSURE,
            changeNote: "Added the full disclosure block and restated the rate as an APR.",
            createdAt: v2At,
            screenedAt: v2At,
            aiRiskScore: 18,
            aiSummary: "Revised copy carries the required disclosures and reads accurately.",
          },
        });
      }

      const decidedAt = new Date(touchedAt.getTime() + (needsRevision ? 7 : 2) * 3600_000);
      const latest = await prisma.submissionVersion.findFirst({
        where: { submissionId: sub.id },
        orderBy: { versionNo: "desc" },
      });
      if (!rejected) {
        await prisma.finding.updateMany({
          where: { versionId: latest!.id, severity: "BLOCKER", status: "OPEN" },
          data: { status: "DISMISSED" },
        });
      }
      await prisma.review.create({
        data: {
          versionId: latest!.id,
          reviewerId: reviewer.id,
          decision: rejected ? "REJECT" : "APPROVE",
          notes: rejected
            ? "Not fixable by editing — the claims here are prohibited outright. Please rebuild from the compliant template."
            : "Cleared.",
          createdAt: decidedAt,
        },
      });
      await prisma.submission.update({
        where: { id: sub.id },
        data: {
          status: rejected ? "REJECTED" : "APPROVED",
          assignedToId: reviewer.id,
          firstTouchAt: touchedAt,
          decidedAt,
          dueAt: new Date(createdAt.getTime() + 24 * 3600_000),
        },
      });
    }
  }

  console.log(`created ${created} historical submissions`);
  const counts = await prisma.submission.groupBy({ by: ["status"], _count: true });
  for (const c of counts) console.log(`  ${c.status}: ${c._count}`);
  await prisma.$disconnect();
}

main();

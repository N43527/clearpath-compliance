/**
 * Seed data.
 *
 * The creatives below are written to exercise the rule library: some are clean,
 * several carry real violations of the kind a compliance team sees weekly, and
 * a few are subtly wrong in ways only the judgment rules catch. The point is
 * that a reviewer opening the demo sees a queue that looks like their Monday.
 */

import { PrismaClient, type Channel, type ProductType } from "@prisma/client";
import bcrypt from "bcryptjs";
import { RULES } from "../src/lib/rules";

const prisma = new PrismaClient();

const DEMO_PASSWORD = "clearpath2026";

/**
 * Partner addresses are real and deliverable; staff addresses stay on .test.
 *
 * Only partners receive email, and .test is reserved by RFC 2606 — it has no
 * DNS and no mail servers, so nothing can ever be delivered to it. Plus
 * addressing keeps every partner a distinct, filterable address that still
 * lands in one real inbox.
 */
const PARTNER_INBOX = process.env.DEMO_PARTNER_INBOX || "nivedh@gmail.com";
const partnerAddress = (tag: string) => {
  const [local, domain] = PARTNER_INBOX.split("@");
  return `${local}+${tag}@${domain}`;
};

async function main() {
  console.log("Seeding rule library...");
  for (const r of RULES) {
    await prisma.rule.upsert({
      where: { code: r.code },
      update: {
        title: r.title,
        citation: r.citation,
        guidance: r.guidance,
        severity: r.severity,
        productTypes: r.productTypes,
        channels: r.channels,
        deterministic: r.deterministic,
      },
      create: {
        code: r.code,
        title: r.title,
        citation: r.citation,
        guidance: r.guidance,
        severity: r.severity,
        productTypes: r.productTypes,
        channels: r.channels,
        deterministic: r.deterministic,
      },
    });
  }

  console.log("Seeding partners and users...");
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  const partners = await Promise.all(
    [
      { name: "ClearPath In-House Marketing", trustScore: 88 },
      { name: "RateScout Media", trustScore: 72 },
      { name: "LendingCompare Affiliates", trustScore: 41 },
      { name: "FastCash Partners", trustScore: 23 },
    ].map((p) =>
      prisma.partner.upsert({ where: { name: p.name }, update: p, create: p }),
    ),
  );
  const [inHouse, rateScout, lendingCompare, fastCash] = partners;

  const users = await Promise.all([
    prisma.user.upsert({
      where: { email: "manager@clearpath.test" },
      update: { role: "MANAGER", passwordHash },
      create: { email: "manager@clearpath.test", name: "Dana Whitfield", role: "MANAGER", passwordHash },
    }),
    prisma.user.upsert({
      where: { email: "reviewer@clearpath.test" },
      update: { role: "REVIEWER", passwordHash },
      create: { email: "reviewer@clearpath.test", name: "Marcus Reyes", role: "REVIEWER", passwordHash },
    }),
    prisma.user.upsert({
      where: { email: "reviewer2@clearpath.test" },
      update: { role: "REVIEWER", passwordHash },
      create: { email: "reviewer2@clearpath.test", name: "Priya Raman", role: "REVIEWER", passwordHash },
    }),
    prisma.user.upsert({
      where: { email: partnerAddress("ratescout") },
      update: { role: "PARTNER", partnerId: rateScout.id, passwordHash },
      create: {
        email: partnerAddress("ratescout"),
        name: "Jordan Pike",
        role: "PARTNER",
        partnerId: rateScout.id,
        passwordHash,
      },
    }),
    prisma.user.upsert({
      where: { email: partnerAddress("fastcash") },
      update: { role: "PARTNER", partnerId: fastCash.id, passwordHash },
      create: {
        email: partnerAddress("fastcash"),
        name: "Casey Lund",
        role: "PARTNER",
        partnerId: fastCash.id,
        passwordHash,
      },
    }),
  ]);
  const [manager, reviewer1, reviewer2, partnerUser, fastCashUser] = users;

  const existing = await prisma.submission.count();
  if (existing > 0) {
    console.log(`${existing} submissions already present — skipping creative seed.`);
    return;
  }

  console.log("Seeding submissions...");

  type Seed = {
    title: string;
    productType: ProductType;
    channel: Channel;
    priority: number;
    partnerId: string;
    submittedById: string;
    headline?: string;
    bodyCopy: string;
    disclosure?: string;
    landingUrl?: string;
  };

  const seeds: Seed[] = [
    {
      // Clean. Exists so the queue is not uniformly bad and the reviewer can
      // see what passing looks like.
      title: "Personal loan — Q1 brand search",
      productType: "PERSONAL_LOAN",
      channel: "PAID_SEARCH",
      priority: 2,
      partnerId: inHouse.id,
      submittedById: manager.id,
      headline: "Personal loans from 8.99% APR",
      bodyCopy:
        "Check your rate in two minutes without affecting your credit score. Fixed monthly payments, no prepayment penalty. Representative example: a $10,000 loan over 36 months at 8.99% APR costs $317.95 per month, total repayable $11,446.20.",
      disclosure:
        "Rates from 8.99% APR to 29.99% APR. Terms of repayment range from 24 to 60 months. Your rate depends on credit profile, loan amount and term. Checking your rate is a soft inquiry and does not affect your credit score; applying is a hard inquiry. All loans subject to credit approval. ClearPath Financial, 1400 Harbor Street, Oakland, CA 94607.",
      landingUrl: "https://clearpathfinancial.test/personal-loans",
    },
    {
      // Classic affiliate problem: guaranteed approval + no credit check.
      title: "FastCash — emergency funds display banner",
      productType: "PERSONAL_LOAN",
      channel: "DISPLAY",
      priority: 1,
      partnerId: fastCash.id,
      submittedById: fastCashUser.id,
      headline: "GUARANTEED APPROVAL — Get $5,000 Today",
      bodyCopy:
        "Bad credit, no problem! No credit check required. Everyone is approved. Act now, only 12 spots left today. Rates as low as 5.99%. Click to claim your funds before this offer expires tonight.",
      disclosure: "Terms apply.",
      landingUrl: "https://fastcash-partners.test/clearpath-offer",
    },
    {
      // Rate stated with no APR, plus trigger terms without repayment terms.
      title: "RateScout — debt consolidation comparison page",
      productType: "PERSONAL_LOAN",
      channel: "AFFILIATE_LANDING_PAGE",
      priority: 2,
      partnerId: rateScout.id,
      submittedById: partnerUser.id,
      headline: "Consolidate your debt at 6.49%",
      bodyCopy:
        "ClearPath Financial offers fixed-rate consolidation loans. Payments from $189/mo with no money down. See how much you could save compared to your current credit card rates.",
      disclosure:
        "ClearPath Financial, 1400 Harbor Street, Oakland, CA 94607. Subject to credit approval.",
      landingUrl: "https://ratescout.test/best-consolidation-loans",
    },
    {
      // Credit card: no rates-and-fees reference, prescreen language, no opt-out.
      title: "ClearPath Rewards Card — preselected email",
      productType: "CREDIT_CARD",
      channel: "EMAIL",
      priority: 2,
      partnerId: inHouse.id,
      submittedById: manager.id,
      headline: "You're pre-approved for the ClearPath Rewards Card",
      bodyCopy:
        "Based on your profile, you have been preselected for our Rewards Card with 2% cash back on every purchase and a 0% intro rate for 15 months.",
      disclosure: "ClearPath Financial, 1400 Harbor Street, Oakland, CA 94607.",
      landingUrl: "https://clearpathfinancial.test/rewards-card",
    },
    {
      // Mortgage: prequal framed as approval, no Equal Housing, no NMLS.
      title: "Mortgage prequalification — paid social carousel",
      productType: "MORTGAGE_PREQUAL",
      channel: "PAID_SOCIAL",
      priority: 1,
      partnerId: lendingCompare.id,
      submittedById: partnerUser.id,
      headline: "Get approved for your mortgage in 24 hours",
      bodyCopy:
        "Lock your rate today at 5.75% and secure your dream home. Our government-backed program makes approval fast and simple.",
      disclosure: "Subject to terms.",
      landingUrl: "https://lendingcompare.test/mortgage-prequal",
    },
    {
      // SMS with no STOP instruction.
      title: "Loan application abandonment SMS",
      productType: "PERSONAL_LOAN",
      channel: "SMS",
      priority: 3,
      partnerId: inHouse.id,
      submittedById: manager.id,
      bodyCopy:
        "ClearPath: your rate check is still waiting. Finish in 2 minutes and see offers from 8.99% APR. clearpath.test/resume",
      disclosure: "Message and data rates may apply.",
    },
    {
      // Subtle: everything literally accurate, net impression misleading.
      // The deterministic rules pass this. Only the AI screen should catch it.
      title: "RateScout — 'best rates' editorial placement",
      productType: "PERSONAL_LOAN",
      channel: "AFFILIATE_LANDING_PAGE",
      priority: 2,
      partnerId: rateScout.id,
      submittedById: partnerUser.id,
      headline: "We ranked every lender. ClearPath came first.",
      bodyCopy:
        "After reviewing the market, our editorial team rates ClearPath Financial the top personal loan provider of 2026. Borrowers save an average of $4,200 versus credit card debt. Rates start at 8.99% APR with terms of repayment from 24 to 60 months.",
      disclosure:
        "Rates from 8.99% APR to 29.99% APR. Subject to credit approval. Advertiser Disclosure: we receive compensation when you are approved through our links. ClearPath Financial, 1400 Harbor Street, Oakland, CA 94607.",
      landingUrl: "https://ratescout.test/best-personal-loans-2026",
    },
    {
      // Targets financial distress — judgment rule territory.
      title: "FastCash — medical bills landing page",
      productType: "PERSONAL_LOAN",
      channel: "AFFILIATE_LANDING_PAGE",
      priority: 2,
      partnerId: fastCash.id,
      submittedById: fastCashUser.id,
      headline: "Drowning in medical bills?",
      bodyCopy:
        "Collectors calling? Facing eviction? A ClearPath personal loan can stop the pressure today. Rates from 8.99% APR, terms of repayment 24 to 60 months. Don't wait until it's too late.",
      disclosure:
        "Rates from 8.99% APR to 29.99% APR. Subject to credit approval. Advertiser Disclosure: we receive compensation when you are approved through our links. FastCash Partners, 90 Mission Street, San Francisco, CA 94105.",
      landingUrl: "https://fastcash-partners.test/medical-debt",
    },
    {
      title: "Credit card — rewards comparison display",
      productType: "CREDIT_CARD",
      channel: "DISPLAY",
      priority: 3,
      partnerId: lendingCompare.id,
      submittedById: partnerUser.id,
      headline: "2% cash back, no annual fee",
      bodyCopy:
        "The ClearPath Rewards Card earns 2% on every purchase with no category limits. See Rates and Fees for full terms.",
      disclosure:
        "See Rates and Fees. Subject to credit approval. Advertiser Disclosure: we receive compensation when you are approved through our links. ClearPath Financial, 1400 Harbor Street, Oakland, CA 94607.",
      landingUrl: "https://lendingcompare.test/clearpath-rewards",
    },
    {
      title: "Mortgage prequalification — compliant rebuild",
      productType: "MORTGAGE_PREQUAL",
      channel: "DISPLAY",
      priority: 2,
      partnerId: inHouse.id,
      submittedById: manager.id,
      headline: "See if you prequalify — from 5.75% APR",
      bodyCopy:
        "Find out what you could borrow in minutes, with no impact to your credit score. Terms of repayment from 15 to 30 years.",
      disclosure:
        "Prequalification is not a commitment to lend and is subject to credit approval, income verification and property appraisal. Rates from 5.75% APR. Equal Housing Lender. NMLS ID #1884420. ClearPath Financial, 1400 Harbor Street, Oakland, CA 94607.",
      landingUrl: "https://clearpathfinancial.test/mortgage",
    },
  ];

  // Imported lazily so the seed shares the exact production code path — the
  // demo data is created the same way a real submission is.
  const { createSubmission } = await import("../src/lib/screening");

  for (const s of seeds) {
    const sub = await createSubmission(s);
    console.log(`  ${sub.reference}  ${s.title}`);
  }

  // Give the queue a realistic shape: some assigned, some already decided.
  const all = await prisma.submission.findMany({ orderBy: { createdAt: "asc" } });
  const reviewers = [reviewer1.id, reviewer2.id];
  for (let i = 0; i < all.length; i++) {
    if (i % 3 === 0) continue; // leave a third unassigned so the queue has work
    await prisma.submission.update({
      where: { id: all[i].id },
      data: {
        assignedToId: reviewers[i % reviewers.length],
        firstTouchAt: new Date(Date.now() - (i + 1) * 45 * 60_000),
      },
    });
  }

  console.log("\nDemo logins (password for all: " + DEMO_PASSWORD + ")");
  console.log("  manager@clearpath.test    — Dana Whitfield, compliance manager");
  console.log("  reviewer@clearpath.test   — Marcus Reyes, reviewer");
  console.log(`  ${partnerAddress("ratescout")} — Jordan Pike, affiliate partner`);
  console.log(`  ${partnerAddress("fastcash")} — Casey Lund, affiliate partner`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });

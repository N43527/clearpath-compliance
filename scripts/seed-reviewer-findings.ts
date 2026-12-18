/**
 * Reviewer-raised findings.
 *
 * Every finding in the seed data came from a screen, which made the product
 * look like the screens catch everything — and left the analytics row
 * "findings raised by reviewers / what the screens missed" reading zero, so
 * the one metric that measures the machine against a human said nothing.
 *
 * The findings below are deliberately ones no screen could produce. Each turns
 * on a fact that is not in the copy: what the rate sheet says today, what the
 * product's promotional terms actually are, what the landing page does, where
 * the send list came from. A regex cannot know them and neither can the model
 * — it only sees the ad. That is the real division of labour the product is
 * built around, and it is worth showing rather than asserting.
 *
 * Idempotent: re-running does not duplicate, so it is safe against a database
 * that has already had it applied.
 */
import { PrismaClient, type Severity, type FindingStatus } from "@prisma/client";

const prisma = new PrismaClient();

type Seed = {
  reference: string;
  severity: Severity;
  status: FindingStatus;
  title: string;
  detail: string;
  excerpt?: string;
  suggestion?: string;
};

const SEEDS: Seed[] = [
  {
    // Product knowledge. The copy is internally consistent; it is simply
    // describing a card that does not exist on these terms.
    reference: "CP-2004",
    severity: "BLOCKER",
    status: "ACCEPTED",
    title: "Intro rate does not match the card's actual terms",
    detail:
      "The Rewards Card's promotional purchase APR is 0% for 12 months, not 15. I checked against the current product sheet before flagging this. Advertising a longer promotional period than the product carries is a straightforward misrepresentation of a material term, and it is the kind that generates complaints at month 13 when the rate moves and the customer points at the ad.",
    excerpt: "a 0% intro rate for 15 months",
    suggestion:
      "Change to 12 months. If marketing wants 15, that is a product change and has to go through the card team first — it cannot be fixed in the copy.",
  },
  {
    // Landing-page knowledge. The screens only ever see the creative.
    reference: "CP-2002",
    severity: "HIGH",
    status: "ACCEPTED",
    title: "Landing page does not carry the offer the ad promises",
    detail:
      "Followed the click-through. The page the banner lands on is a generic application form with no mention of $5,000, no rate information and no reference to same-day funding. The ad and the destination have to tell the same story — a consumer who clicks this cannot verify a single claim that got them there, which is where a net-impression argument comes from regardless of what the small print says.",
    excerpt: "Click to claim your funds before this offer expires tonight.",
    suggestion:
      "Either point this at a landing page that states the amount, the rate range and the funding timeline, or drop the specifics from the banner.",
  },
  {
    // Substantiation. "Is there a study on file" is not a question about text.
    reference: "CP-2007",
    severity: "HIGH",
    status: "ACCEPTED",
    title: "Average-saving figure has no substantiation on file",
    detail:
      "I cannot find support for $4,200 anywhere — not in the analytics pack, not from the lending team. A quantified savings claim needs a documented basis and a stated comparison, and right now there is neither. It is also stated flatly rather than as a representative figure, which invites a reader to treat it as what they personally would save.",
    excerpt: "Borrowers save an average of $4,200 versus credit card debt.",
    suggestion:
      "Get the underlying figure and the period from the lending team, then state it with its basis — the comparison rate, the balance assumed and the term. If nobody can produce it, the sentence comes out.",
  },
  {
    // Relationship knowledge: what this partner actually does.
    reference: "CP-2007",
    severity: "MEDIUM",
    status: "OPEN",
    title: "\"Ranked every lender\" overstates the review that happened",
    detail:
      "RateScout's comparison set is the lenders they have affiliate agreements with, which is roughly a dozen and does not include the largest banks. \"We ranked every lender\" describes a market-wide review that did not take place. The advertiser disclosure is present and correct, but it discloses the compensation — it does not cure a false statement about methodology.",
    excerpt: "We ranked every lender. ClearPath came first.",
    suggestion:
      "\"We compared 12 lenders\" or similar, with a link to which ones. Accurate and no less persuasive.",
  },
  {
    // List provenance. The copy is fine; who receives it is the problem.
    reference: "CP-2006",
    severity: "MEDIUM",
    status: "OPEN",
    title: "Confirm the send list is genuinely abandoned applications",
    detail:
      "The message tells the recipient their rate check \"is still waiting\", which is only true for someone who actually started one. If this goes to a broader re-engagement segment — and the campaign brief is not specific about it — then it is asserting a relationship that does not exist, on top of the consent question for anyone who never began an application. Nothing in the text itself is wrong; it depends entirely on the audience.",
    excerpt: "your rate check is still waiting",
    suggestion:
      "Get the segment definition from the lifecycle team in writing. If it is wider than abandoned applications, reword so the message does not claim an application in progress.",
  },
];

async function main() {
  let added = 0;
  let skipped = 0;

  for (const s of SEEDS) {
    const submission = await prisma.submission.findFirst({
      where: { reference: s.reference },
      select: {
        id: true,
        versions: { orderBy: { versionNo: "desc" }, take: 1, select: { id: true, versionNo: true } },
      },
    });
    if (!submission?.versions[0]) {
      console.log(`  ${s.reference}  not found — skipped`);
      continue;
    }
    const version = submission.versions[0];

    const already = await prisma.finding.findFirst({
      where: { versionId: version.id, source: "REVIEWER", title: s.title },
      select: { id: true },
    });
    if (already) {
      skipped++;
      console.log(`  ${s.reference}  already present — skipped`);
      continue;
    }

    await prisma.finding.create({
      data: {
        versionId: version.id,
        source: "REVIEWER",
        severity: s.severity,
        status: s.status,
        title: s.title,
        detail: s.detail,
        excerpt: s.excerpt,
        suggestion: s.suggestion,
      },
    });
    added++;
    console.log(`  ${s.reference} v${version.versionNo}  ${s.severity.padEnd(7)} ${s.title}`);
  }

  const total = await prisma.finding.count({ where: { source: "REVIEWER" } });
  console.log(`\n${added} added, ${skipped} skipped. ${total} reviewer findings in total.`);
}

main().finally(() => prisma.$disconnect());

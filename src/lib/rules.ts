/**
 * The compliance rule library.
 *
 * Every rule here is a real advertising requirement that a consumer lender's
 * marketing compliance team actually checks. Each carries its citation, because
 * the first question a reviewer asks about a flag is "says who?" — and because
 * an examiner asking "how do you know you reviewed for this?" needs an answer
 * that points at law, not at a model.
 *
 * Rules are split into two kinds:
 *
 *   deterministic — the requirement is objectively present or absent. "Does the
 *     copy state an APR anywhere?" has one right answer. These run free, run
 *     instantly, and never produce a false negative we can't explain.
 *
 *   judgment — the requirement is about impression, not text. "Does this imply
 *     approval is guaranteed?" depends on how a reasonable consumer reads the
 *     whole ad. No regex settles that, so these go to the model.
 *
 * The split matters commercially: a reviewer who learns the deterministic flags
 * are always right stops second-guessing them, which is where the throughput
 * gain actually comes from.
 */

import type { Channel, ProductType, Severity } from "@prisma/client";

export type RuleDef = {
  code: string;
  title: string;
  citation: string;
  guidance: string;
  severity: Severity;
  productTypes: ProductType[];
  channels: Channel[];
  deterministic: boolean;
  /** Returns a finding when the rule is violated, or null when it passes. */
  check?: (input: CreativeInput) => DeterministicHit | null;
};

export type CreativeInput = {
  headline?: string | null;
  bodyCopy: string;
  disclosure?: string | null;
  landingUrl?: string | null;
  productType: ProductType;
  channel: Channel;
};

export type DeterministicHit = {
  detail: string;
  excerpt?: string;
  suggestion?: string;
};

const ALL_PRODUCTS: ProductType[] = [
  "PERSONAL_LOAN",
  "CREDIT_CARD",
  "MORTGAGE_PREQUAL",
];
const ALL_CHANNELS: Channel[] = [
  "PAID_SEARCH",
  "PAID_SOCIAL",
  "DISPLAY",
  "EMAIL",
  "SMS",
  "AFFILIATE_LANDING_PAGE",
];

/** Everything a consumer could read, in one string. */
function fullText(c: CreativeInput): string {
  return [c.headline, c.bodyCopy, c.disclosure].filter(Boolean).join("\n");
}

/** Only the promotional copy — excludes the fine print. */
function promoText(c: CreativeInput): string {
  return [c.headline, c.bodyCopy].filter(Boolean).join("\n");
}

function firstMatch(text: string, re: RegExp): string | undefined {
  const m = text.match(re);
  if (!m) return undefined;
  const i = Math.max(0, (m.index ?? 0) - 40);
  return text.slice(i, Math.min(text.length, (m.index ?? 0) + m[0].length + 40)).trim();
}

// A percentage figure, e.g. "6.99%", "from 5.5 %".
const PERCENT_RE = /\b\d{1,2}(?:\.\d{1,3})?\s?%/g;
const APR_RE = /\bAPR\b|annual percentage rate/i;

/**
 * Reg Z 1026.24(c) is triggered by a "rate of finance charge" — a rate the
 * consumer PAYS. A rewards percentage the consumer EARNS is not one, so
 * "2% cash back" must not be flagged as a missing-APR violation. Flagging it
 * would train reviewers to ignore the rule, which is worse than not having it.
 *
 * Classification is by the words immediately around the figure, and cost words
 * win over reward words. That ordering matters: "2% cash back ... and a 0%
 * intro rate" contains both, and the 0% is still a cost of credit. A window
 * wide enough to see the whole sentence would let the reward language suppress
 * a real violation, which is the more expensive mistake of the two.
 */
const COST_CONTEXT = /(?:\bAPR\b|interest|finance charge|\brates?\b|\bintro\b|\bvariable\b|\bfixed\b|borrow)/i;
const REWARD_CONTEXT = /(?:cash\s?-?back|back on|rewards?|points?|\bAPY\b|\bearn\b|bonus|\bsavings?\b)/i;

/** Returns the first percentage that reads as a cost of credit, or undefined. */
function financeChargeRate(text: string): string | undefined {
  for (const m of text.matchAll(PERCENT_RE)) {
    const at = m.index ?? 0;
    const before = text.slice(Math.max(0, at - 30), at);
    const after = text.slice(at + m[0].length, Math.min(text.length, at + m[0].length + 30));
    const near = `${before} ${after}`;
    if (COST_CONTEXT.test(near)) return m[0];   // explicitly a cost of credit
    if (REWARD_CONTEXT.test(near)) continue;    // a reward the consumer earns
    return m[0];                                // unlabelled: treat as a cost, and flag
  }
  return undefined;
}

export const RULES: RuleDef[] = [
  // ---------------------------------------------------------------- Reg Z
  {
    code: "REG_Z_APR_REQUIRED",
    title: "Rate stated without APR",
    citation: "12 CFR 1026.24(c)",
    guidance:
      "If an advertisement states a rate of finance charge, it must state the rate as an annual percentage rate using that term or the abbreviation APR. A simple interest rate shown alone is a violation even when accurate.",
    severity: "BLOCKER",
    productTypes: ["PERSONAL_LOAN", "CREDIT_CARD", "MORTGAGE_PREQUAL"],
    channels: ALL_CHANNELS,
    deterministic: true,
    check: (c) => {
      const text = fullText(c);
      const rate = financeChargeRate(text);
      if (!rate) return null;                    // no cost-of-credit rate advertised
      if (APR_RE.test(text)) return null;        // APR present somewhere
      return {
        detail:
          "The creative advertises a percentage rate but never uses the term APR or 'annual percentage rate'. Reg Z requires any advertised rate of finance charge to be expressed as an APR.",
        excerpt: firstMatch(text, new RegExp(rate.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))),
        suggestion:
          "Restate the rate as an APR, e.g. 'Rates from 6.99% APR', and confirm the figure is the annual percentage rate rather than a simple interest rate.",
      };
    },
  },
  {
    code: "REG_Z_TRIGGER_TERMS",
    title: "Triggering term without required disclosures",
    citation: "12 CFR 1026.24(d)",
    guidance:
      "Stating the amount or percentage of any down payment, the number of payments, the period of repayment, or the amount of any payment or finance charge triggers a requirement to also disclose the terms of repayment and the APR.",
    severity: "HIGH",
    productTypes: ALL_PRODUCTS,
    channels: ALL_CHANNELS,
    deterministic: true,
    check: (c) => {
      const text = fullText(c);
      const triggers: [RegExp, string][] = [
        [/\$\s?\d[\d,]*\s*(?:\/|per\s+)?\s*(?:mo\b|month)/i, "a monthly payment amount"],
        [/\b\d{1,3}\s*(?:monthly\s+)?payments\b/i, "a number of payments"],
        [/\b(?:\d{1,3})\s*(?:-|\s)?(?:month|year)\s+terms?\b/i, "a period of repayment"],
        [/\b(?:no|zero|0)\s+(?:money\s+)?down\b/i, "a down payment amount"],
      ];
      const hit = triggers.find(([re]) => re.test(text));
      if (!hit) return null;
      const hasTerms = /terms? of repayment|repayment terms|loan terms/i.test(text);
      if (APR_RE.test(text) && hasTerms) return null;
      return {
        detail: `The creative states ${hit[1]}, which is a triggering term. Triggering terms require the terms of repayment and the APR to appear in the same advertisement.`,
        excerpt: firstMatch(text, hit[0]),
        suggestion:
          "Add the full terms of repayment and the APR adjacent to the triggering term, or remove the specific figure and describe the offer generally.",
      };
    },
  },
  {
    code: "REG_Z_REPRESENTATIVE_EXAMPLE",
    title: "No representative example for an advertised payment",
    citation: "12 CFR 1026.24(d)(2)",
    guidance:
      "Where a payment amount is advertised, a representative example showing loan amount, term, APR and total cost lets a consumer verify the figure. Its absence is a frequent examiner finding.",
    severity: "MEDIUM",
    productTypes: ["PERSONAL_LOAN", "MORTGAGE_PREQUAL"],
    channels: ALL_CHANNELS,
    deterministic: true,
    check: (c) => {
      const text = fullText(c);
      if (!/\$\s?\d[\d,]*\s*(?:\/|per\s+)?\s*(?:mo\b|month)/i.test(text)) return null;
      if (/representative example|for example,|e\.g\./i.test(text)) return null;
      return {
        detail:
          "A payment amount is advertised without a representative example. A reviewer cannot verify the payment is achievable for a real borrower.",
        suggestion:
          "Add a representative example: loan amount, term in months, APR, monthly payment and total amount repayable.",
      };
    },
  },

  // ------------------------------------------------------- Credit card only
  {
    code: "CARD_RATES_AND_FEES",
    title: "Credit card ad without a rates and fees reference",
    citation: "12 CFR 1026.60",
    guidance:
      "Credit card advertisements must make the tabular rate and fee disclosures available. In digital media this is satisfied by a clear link to a 'Rates and Fees' or 'Terms and Conditions' table.",
    severity: "BLOCKER",
    productTypes: ["CREDIT_CARD"],
    channels: ALL_CHANNELS,
    deterministic: true,
    check: (c) => {
      const text = fullText(c);
      if (/rates? (?:and|&) fees|terms? (?:and|&) conditions|schumer/i.test(text)) return null;
      return {
        detail:
          "No reference to rates and fees or terms and conditions appears anywhere in the creative. Credit card advertising must surface the tabular disclosures.",
        suggestion:
          "Add a visible 'See Rates and Fees' link that resolves to the account-opening table.",
      };
    },
  },
  {
    code: "FCRA_PRESCREEN_NOTICE",
    title: "Firm offer language without a prescreen opt-out notice",
    citation: "15 U.S.C. 1681m(d)",
    guidance:
      "An offer of credit extended on the basis of a consumer report the consumer did not initiate is a firm offer, and must carry a clear and conspicuous statement of the consumer's right to opt out of prescreened offers.",
    severity: "BLOCKER",
    productTypes: ["CREDIT_CARD", "PERSONAL_LOAN"],
    channels: ["EMAIL", "DISPLAY", "AFFILIATE_LANDING_PAGE"],
    deterministic: true,
    check: (c) => {
      const text = fullText(c);
      if (!/pre-?(?:selected|screened|qualified|approved)|you(?:'| a)?re (?:pre-?approved|selected)/i.test(text))
        return null;
      if (/opt.?out|optoutprescreen|1-?888-?5-?OPT-?OUT/i.test(text)) return null;
      return {
        detail:
          "The creative uses preselection or pre-approval language, which makes this a firm offer of credit, but carries no prescreen opt-out notice.",
        excerpt: firstMatch(text, /pre-?(?:selected|screened|qualified|approved)/i),
        suggestion:
          "Add the prescreen opt-out notice directing consumers to 1-888-5-OPT-OUT or optoutprescreen.com.",
      };
    },
  },

  // ------------------------------------------------------------ Mortgage
  {
    code: "MORTGAGE_EQUAL_HOUSING",
    title: "Mortgage advertising without an Equal Housing statement",
    citation: "24 CFR 110.25 / ECOA",
    guidance:
      "Advertising for dwelling-secured credit should carry the Equal Housing Lender or Equal Housing Opportunity logo or statement.",
    severity: "HIGH",
    productTypes: ["MORTGAGE_PREQUAL"],
    channels: ALL_CHANNELS,
    deterministic: true,
    check: (c) => {
      const text = fullText(c);
      if (/equal housing/i.test(text)) return null;
      return {
        detail:
          "No Equal Housing Lender or Equal Housing Opportunity statement appears in a mortgage-product creative.",
        suggestion: "Add the Equal Housing Lender logo or statement to the disclosure block.",
      };
    },
  },
  {
    code: "MORTGAGE_NMLS_ID",
    title: "Mortgage advertising without an NMLS identifier",
    citation: "12 CFR 1007.105 (SAFE Act)",
    guidance:
      "Consumer-facing mortgage loan originator advertising must display the unique NMLS identifier.",
    severity: "HIGH",
    productTypes: ["MORTGAGE_PREQUAL"],
    channels: ALL_CHANNELS,
    deterministic: true,
    check: (c) => {
      const text = fullText(c);
      if (/NMLS\b[\s:#]*(?:ID|No\.?|Unique\s+Identifier)?[\s:#]*\d{3,}/i.test(text)) return null;
      return {
        detail: "No NMLS unique identifier is displayed in a mortgage-product creative.",
        suggestion: "Add 'NMLS ID #XXXXXXX' to the disclosure block.",
      };
    },
  },
  {
    code: "PREQUAL_IMPLIES_APPROVAL",
    title: "Prequalification presented as an approval",
    citation: "12 CFR 1014.3(i) (MAP Rule)",
    guidance:
      "A prequalification is not a commitment to lend. Representing it as an approval, a guarantee, or a locked rate misrepresents the product.",
    severity: "BLOCKER",
    productTypes: ["MORTGAGE_PREQUAL"],
    channels: ALL_CHANNELS,
    deterministic: true,
    check: (c) => {
      const text = promoText(c);
      const re = /\b(?:approved|approval|guaranteed|locked|secured)\b/i;
      if (!re.test(text)) return null;
      if (/pre-?qualification is not|not a commitment|subject to (?:credit )?approval|not an approval/i.test(fullText(c)))
        return null;
      return {
        detail:
          "Approval or guarantee language appears in a prequalification creative with no statement that prequalification is not a commitment to lend.",
        excerpt: firstMatch(text, re),
        suggestion:
          "Add 'Prequalification is not a commitment to lend and is subject to credit approval and verification', or remove the approval language.",
      };
    },
  },

  // ---------------------------------------------------------------- UDAAP
  {
    code: "UDAAP_GUARANTEED_APPROVAL",
    title: "Guaranteed approval claim",
    citation: "12 U.S.C. 5531 (UDAAP)",
    guidance:
      "Claiming credit is guaranteed, or approval is assured regardless of circumstances, is deceptive where any underwriting applies. This is among the most frequently cited consumer-finance marketing violations.",
    severity: "BLOCKER",
    productTypes: ALL_PRODUCTS,
    channels: ALL_CHANNELS,
    deterministic: true,
    check: (c) => {
      const text = fullText(c);
      const re =
        /\b(?:guaranteed|guarantee[d]?)\s+(?:approval|acceptance|credit|loan|funding)\b|\b(?:everyone|anyone|all)\s+(?:is\s+)?(?:approved|qualifies)\b|\bapproval guaranteed\b/i;
      if (!re.test(text)) return null;
      return {
        detail:
          "The creative promises guaranteed approval or universal qualification. Any product subject to underwriting cannot make this claim.",
        excerpt: firstMatch(text, re),
        suggestion:
          "Remove the guarantee. Use qualified language such as 'Check if you prequalify' and state that approval is subject to underwriting.",
      };
    },
  },
  {
    code: "UDAAP_NO_CREDIT_CHECK",
    title: "No credit check claim",
    citation: "12 U.S.C. 5531 (UDAAP)",
    guidance:
      "Advertising 'no credit check' is deceptive where any credit report, including a soft pull, is obtained at any point in the funnel.",
    severity: "BLOCKER",
    productTypes: ALL_PRODUCTS,
    channels: ALL_CHANNELS,
    deterministic: true,
    check: (c) => {
      const text = fullText(c);
      const re = /\bno\s+credit\s+check\b|\bwithout\s+a\s+credit\s+check\b|\bbad credit,?\s+no problem\b/i;
      if (!re.test(text)) return null;
      return {
        detail:
          "The creative advertises that no credit check is performed. ClearPath performs at minimum a soft inquiry at prequalification, so this claim is inaccurate.",
        excerpt: firstMatch(text, re),
        suggestion:
          "Replace with 'Checking your rate won't affect your credit score' and confirm the soft-pull characterisation with the credit team.",
      };
    },
  },
  {
    code: "UDAAP_GOVERNMENT_AFFILIATION",
    title: "Implied government affiliation or endorsement",
    citation: "12 CFR 1014.3(m) / 18 U.S.C. 709",
    guidance:
      "Marketing may not imply affiliation with, or endorsement by, a government agency or programme.",
    severity: "BLOCKER",
    productTypes: ALL_PRODUCTS,
    channels: ALL_CHANNELS,
    deterministic: true,
    check: (c) => {
      const text = fullText(c);
      const re =
        /\b(?:government[- ]backed|federal(?:ly)? (?:approved|backed|endorsed)|official (?:government|federal))\b|\b(?:CFPB|HUD|FHA|Treasury)\s+(?:approved|endorsed|program)\b|\bstimulus\b|\brelief program\b/i;
      if (!re.test(text)) return null;
      return {
        detail:
          "The creative implies a government programme, backing, or endorsement. ClearPath is a private lender with no such affiliation.",
        excerpt: firstMatch(text, re),
        suggestion:
          "Remove the government reference entirely. Do not substitute softer phrasing — implication is judged on consumer impression, not literal wording.",
      };
    },
  },
  {
    code: "UDAAP_FALSE_URGENCY",
    title: "Manufactured urgency or scarcity",
    citation: "12 U.S.C. 5531 (UDAAP)",
    guidance:
      "Deadlines and scarcity claims must be real. A countdown that resets, or an 'only N left' claim with no inventory limit, is deceptive.",
    severity: "MEDIUM",
    productTypes: ALL_PRODUCTS,
    channels: ALL_CHANNELS,
    deterministic: true,
    check: (c) => {
      const text = promoText(c);
      const re =
        /\b(?:act now|expires? (?:today|tonight|in \d+)|last chance|only \d+ (?:spots?|left)|limited spots?|hurry)\b/i;
      if (!re.test(text)) return null;
      return {
        detail:
          "The creative uses urgency or scarcity language. This is permitted only where the deadline or limit is genuine and documented.",
        excerpt: firstMatch(text, re),
        suggestion:
          "Confirm with the campaign owner that the deadline is real and dated. If it is not, remove the urgency claim.",
      };
    },
  },

  // -------------------------------------------------------- Channel-specific
  {
    code: "CAN_SPAM_UNSUB",
    title: "Email without unsubscribe and postal address",
    citation: "16 CFR 316.5 (CAN-SPAM)",
    guidance:
      "Commercial email must contain a functioning opt-out mechanism and the sender's valid physical postal address.",
    severity: "BLOCKER",
    productTypes: ALL_PRODUCTS,
    channels: ["EMAIL"],
    deterministic: true,
    check: (c) => {
      const text = fullText(c);
      const hasUnsub = /unsubscribe|opt.?out of (?:these|future) emails|manage preferences/i.test(text);
      const hasAddr = /\b\d+\s+[A-Z][A-Za-z.]*\s+(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Suite|Ste|Dr|Drive|Way)\b/.test(text);
      if (hasUnsub && hasAddr) return null;
      const missing = [!hasUnsub && "an unsubscribe mechanism", !hasAddr && "a physical postal address"]
        .filter(Boolean)
        .join(" and ");
      return {
        detail: `This email creative is missing ${missing}. CAN-SPAM requires both in every commercial message.`,
        suggestion: "Add an unsubscribe link and ClearPath's registered postal address to the email footer.",
      };
    },
  },
  {
    code: "TCPA_SMS_CONSENT",
    title: "SMS without opt-out instructions",
    citation: "47 CFR 64.1200 (TCPA)",
    guidance:
      "Marketing SMS requires prior express written consent and must tell the recipient how to stop receiving messages.",
    severity: "BLOCKER",
    productTypes: ALL_PRODUCTS,
    channels: ["SMS"],
    deterministic: true,
    check: (c) => {
      const text = fullText(c);
      if (/\bSTOP\b/.test(text)) return null;
      return {
        detail:
          "This SMS creative does not tell the recipient how to opt out. Marketing SMS must carry STOP instructions.",
        suggestion: "Append 'Reply STOP to opt out' and confirm the list has documented written consent.",
      };
    },
  },
  {
    code: "FTC_AFFILIATE_DISCLOSURE",
    title: "Affiliate page without a material connection disclosure",
    citation: "16 CFR Part 255",
    guidance:
      "An affiliate publishing content that recommends a product must clearly disclose its material connection — that it is compensated for referrals.",
    severity: "HIGH",
    productTypes: ALL_PRODUCTS,
    channels: ["AFFILIATE_LANDING_PAGE", "PAID_SOCIAL"],
    deterministic: true,
    check: (c) => {
      const text = fullText(c);
      if (/advertis(?:er|ing) disclosure|we (?:may )?(?:earn|receive) (?:a )?(?:commission|compensation)|paid partnership|affiliate (?:link|disclosure)/i.test(text))
        return null;
      return {
        detail:
          "No material connection disclosure appears. An affiliate that earns compensation for referrals must say so, clearly and near the recommendation.",
        suggestion:
          "Add 'Advertiser Disclosure: we receive compensation when you are approved through our links' above the fold.",
      };
    },
  },
  {
    code: "DISCLOSURE_PRESENT",
    title: "No disclosure block",
    citation: "Internal policy / general",
    guidance:
      "Every ClearPath creative carries a disclosure block. Its absence means no required disclosure can be present.",
    severity: "HIGH",
    productTypes: ALL_PRODUCTS,
    channels: ALL_CHANNELS,
    deterministic: true,
    check: (c) =>
      c.disclosure && c.disclosure.trim().length > 0
        ? null
        : {
            detail:
              "The submission contains no disclosure text at all. Required disclosures for this product and channel cannot be satisfied.",
            suggestion: "Add the standard disclosure block for this product type.",
          },
  },

  // --------------------------------------------------------- Judgment calls
  // These have no `check`. They define what the model is asked to look for, so
  // the AI is scored against the same published library as the humans — not
  // left to improvise its own idea of what compliance means.
  {
    code: "UDAAP_NET_IMPRESSION",
    title: "Net impression misleads despite accurate fine print",
    citation: "12 U.S.C. 5531 (UDAAP)",
    guidance:
      "Deception is judged on the net impression of the whole advertisement. Accurate disclosures do not cure a headline that leaves a different impression. Consider whether the prominent claim and the fine print tell the same story.",
    severity: "HIGH",
    productTypes: ALL_PRODUCTS,
    channels: ALL_CHANNELS,
    deterministic: false,
  },
  {
    code: "UDAAP_UNSUBSTANTIATED_SAVINGS",
    title: "Unsubstantiated savings or comparison claim",
    citation: "12 U.S.C. 5531 (UDAAP)",
    guidance:
      "Claims that a consumer will save a stated amount, or that terms beat a competitor's, require substantiation on file. Consider whether the claim is specific enough to need proof.",
    severity: "HIGH",
    productTypes: ALL_PRODUCTS,
    channels: ALL_CHANNELS,
    deterministic: false,
  },
  {
    code: "UDAAP_TARGETING_VULNERABILITY",
    title: "Copy targets financial distress",
    citation: "12 U.S.C. 5531 (UDAAP)",
    guidance:
      "Copy that appeals to desperation — debt spirals, eviction, medical bills — invites abusiveness findings by taking unreasonable advantage of a consumer's inability to protect their interests. Consider the emotional posture of the copy.",
    severity: "MEDIUM",
    productTypes: ALL_PRODUCTS,
    channels: ALL_CHANNELS,
    deterministic: false,
  },
  {
    code: "CLARITY_READABILITY",
    title: "Disclosure not clear and conspicuous",
    citation: "12 CFR 1026.24(b)",
    guidance:
      "Disclosures must be clear and conspicuous. Raise this ONLY where the disclosure is genuinely hard to use — material terms buried in an unbroken wall of text, or contradicting the headline. Do not raise it merely because a disclosure is long or formal; compliant disclosures are usually both. An advisory note on every submission is noise, and noise is what stops reviewers reading findings at all.",
    severity: "INFO",
    productTypes: ALL_PRODUCTS,
    channels: ALL_CHANNELS,
    deterministic: false,
  },
];

export const RULES_BY_CODE = new Map(RULES.map((r) => [r.code, r]));

/** Rules that apply to a given product and channel. */
export function applicableRules(productType: ProductType, channel: Channel): RuleDef[] {
  return RULES.filter(
    (r) => r.productTypes.includes(productType) && r.channels.includes(channel),
  );
}

export type EngineFinding = {
  ruleCode: string;
  severity: Severity;
  title: string;
  detail: string;
  excerpt?: string;
  suggestion?: string;
};

/**
 * Run every applicable deterministic rule. Pure, fast, free, and identical on
 * every run — which is what lets a reviewer trust it without re-checking.
 */
export function runDeterministicRules(input: CreativeInput): EngineFinding[] {
  const out: EngineFinding[] = [];
  for (const rule of applicableRules(input.productType, input.channel)) {
    if (!rule.deterministic || !rule.check) continue;
    const hit = rule.check(input);
    if (!hit) continue;
    out.push({
      ruleCode: rule.code,
      severity: rule.severity,
      title: rule.title,
      detail: hit.detail,
      excerpt: hit.excerpt,
      suggestion: hit.suggestion,
    });
  }
  return out;
}

export const SEVERITY_ORDER: Record<Severity, number> = {
  BLOCKER: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
  INFO: 4,
};

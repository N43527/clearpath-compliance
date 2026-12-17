import { screenWithAi } from "../src/lib/ai";
async function main() {
  const r = await screenWithAi({
    headline: "We ranked every lender. ClearPath came first.",
    bodyCopy:
      "After reviewing the market, our editorial team rates ClearPath Financial the top personal loan provider of 2026. Borrowers save an average of $4,200 versus credit card debt. Rates start at 8.99% APR with terms of repayment from 24 to 60 months.",
    disclosure:
      "Rates from 8.99% APR to 29.99% APR. Subject to credit approval. Advertiser Disclosure: we receive compensation when you are approved through our links.",
    landingUrl: null,
    productType: "PERSONAL_LOAN",
    channel: "AFFILIATE_LANDING_PAGE",
  });
  console.log("available:", r.available, r.reason ?? "");
  console.log("model:", r.model, "| risk:", r.riskScore);
  console.log("tokens:", r.tokensIn, "in /", r.tokensOut, "out");
  console.log("summary:", r.summary);
  for (const f of r.findings) console.log(` - ${f.severity} ${f.ruleCode}: ${f.title}`);
}
main();

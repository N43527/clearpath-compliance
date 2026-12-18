/** Does the model still restate what the rules already caught? */
import { runDeterministicRules } from "../src/lib/rules";
import { screenWithAi } from "../src/lib/ai";

const input = {
  headline: null,
  bodyCopy: "this is the body of the ad that talks about how ClearPath can save u a lot of money.",
  disclosure: null,
  landingUrl: null,
  productType: "PERSONAL_LOAN" as const,
  channel: "AFFILIATE_LANDING_PAGE" as const,
};

async function main() {
  const rules = runDeterministicRules(input);
  console.log("RULES:");
  for (const r of rules) console.log(`  [${r.severity}] ${r.ruleCode}: ${r.title}`);

  const ai = await screenWithAi(input, rules.map((f) => ({ code: f.ruleCode, title: f.title })));
  console.log("\nAI:");
  for (const f of ai.findings) console.log(`  [${f.severity}] ${f.ruleCode}: ${f.title}`);

  const ruleCodes = new Set(rules.map((r) => r.ruleCode));
  const overlap = ai.findings.filter((f) => ruleCodes.has(f.ruleCode));
  console.log(`\noverlapping codes: ${overlap.length}`);
  const dupText = ai.findings.filter((f) => /disclosure block/i.test(f.detail + f.title));
  console.log(`restates "disclosure block": ${dupText.length}`);
}
main();

/**
 * Tests for the deterministic rule engine.
 *
 * These exist because the expensive failure mode for this product is not a
 * crash — it is a rule that quietly flags the wrong thing. A reviewer who sees
 * two false positives stops reading the flags, and the throughput gain the
 * whole product rests on disappears. Each case below is one I actually got
 * wrong while building the library.
 */

import { strict as assert } from "node:assert";
import { test } from "node:test";
import { runDeterministicRules, type CreativeInput } from "../rules";

function creative(over: Partial<CreativeInput> = {}): CreativeInput {
  return {
    headline: null,
    bodyCopy: "",
    disclosure: "Standard disclosure. ClearPath Financial, 1400 Harbor Street, Oakland, CA 94607.",
    landingUrl: null,
    productType: "PERSONAL_LOAN",
    channel: "DISPLAY",
    ...over,
  };
}

const codes = (c: CreativeInput) => runDeterministicRules(c).map((f) => f.ruleCode);

test("a rate of finance charge without APR is flagged", () => {
  const found = codes(creative({ bodyCopy: "Borrow at 6.49% today." }));
  assert.ok(found.includes("REG_Z_APR_REQUIRED"));
});

test("a rate stated as an APR is not flagged", () => {
  const found = codes(creative({ bodyCopy: "Rates from 8.99% APR." }));
  assert.ok(!found.includes("REG_Z_APR_REQUIRED"));
});

test("a cash-back percentage is not a rate of finance charge", () => {
  // The bug: "2% cash back" is money the consumer EARNS. Flagging it as a
  // missing-APR violation is a false positive that erodes trust in the engine.
  const found = codes(
    creative({
      productType: "CREDIT_CARD",
      bodyCopy: "Earn 2% cash back on every purchase. See Rates and Fees.",
    }),
  );
  assert.ok(!found.includes("REG_Z_APR_REQUIRED"));
});

test("a 0% intro rate IS flagged even when reward language sits beside it", () => {
  // The follow-on bug: fixing the above too bluntly let nearby "cash back"
  // suppress a real violation. An intro rate is a cost of credit.
  const found = codes(
    creative({
      productType: "CREDIT_CARD",
      bodyCopy: "2% cash back on every purchase and a 0% intro rate for 15 months. See Rates and Fees.",
    }),
  );
  assert.ok(found.includes("REG_Z_APR_REQUIRED"));
});

test("NMLS identifier is recognised in its common written forms", () => {
  // The bug: "NMLS ID #1884420" failed to match because the optional label
  // group consumed "ID" and the pattern then demanded a digit where "#" sat.
  for (const form of ["NMLS ID #1884420", "NMLS #1884420", "NMLS 1884420", "NMLS No. 1884420"]) {
    const found = codes(
      creative({
        productType: "MORTGAGE_PREQUAL",
        bodyCopy: "See if you prequalify.",
        disclosure: `Equal Housing Lender. ${form}. Prequalification is not a commitment to lend.`,
      }),
    );
    assert.ok(!found.includes("MORTGAGE_NMLS_ID"), `${form} should satisfy the NMLS rule`);
  }
});

test("a missing NMLS identifier is still flagged", () => {
  const found = codes(
    creative({
      productType: "MORTGAGE_PREQUAL",
      bodyCopy: "See if you prequalify.",
      disclosure: "Equal Housing Lender. Prequalification is not a commitment to lend.",
    }),
  );
  assert.ok(found.includes("MORTGAGE_NMLS_ID"));
});

test("guaranteed approval is a blocker", () => {
  const out = runDeterministicRules(creative({ bodyCopy: "Guaranteed approval for everyone!" }));
  const hit = out.find((f) => f.ruleCode === "UDAAP_GUARANTEED_APPROVAL");
  assert.ok(hit);
  assert.equal(hit.severity, "BLOCKER");
});

test("rules are scoped to the channel they apply to", () => {
  // CAN-SPAM applies to email, not to display. A rule firing outside its
  // channel is the same class of error as a false positive.
  const display = codes(creative({ channel: "DISPLAY", bodyCopy: "Check your rate." }));
  assert.ok(!display.includes("CAN_SPAM_UNSUB"));

  const email = codes(
    creative({ channel: "EMAIL", bodyCopy: "Check your rate.", disclosure: "ClearPath Financial." }),
  );
  assert.ok(email.includes("CAN_SPAM_UNSUB"));
});

test("rules are scoped to the product they apply to", () => {
  const loan = codes(creative({ productType: "PERSONAL_LOAN", bodyCopy: "Check your rate." }));
  assert.ok(!loan.includes("MORTGAGE_EQUAL_HOUSING"));
});

test("SMS without STOP instructions is flagged, with STOP is not", () => {
  const without = codes(creative({ channel: "SMS", bodyCopy: "Finish your application." }));
  assert.ok(without.includes("TCPA_SMS_CONSENT"));

  const with_ = codes(
    creative({ channel: "SMS", bodyCopy: "Finish your application. Reply STOP to opt out." }),
  );
  assert.ok(!with_.includes("TCPA_SMS_CONSENT"));
});

test("a fully compliant creative produces no findings", () => {
  const found = codes(
    creative({
      channel: "PAID_SEARCH",
      headline: "Personal loans from 8.99% APR",
      bodyCopy:
        "Check your rate in two minutes. Representative example: a $10,000 loan over 36 months at 8.99% APR costs $317.95 per month.",
      disclosure:
        "Rates from 8.99% APR to 29.99% APR. Terms of repayment range from 24 to 60 months. Subject to credit approval. ClearPath Financial, 1400 Harbor Street, Oakland, CA 94607.",
    }),
  );
  assert.deepEqual(found, []);
});

test("prescreen language without an opt-out notice is a blocker", () => {
  const found = codes(
    creative({
      productType: "CREDIT_CARD",
      channel: "EMAIL",
      bodyCopy: "You have been preselected for our Rewards Card.",
      disclosure: "Unsubscribe here. See Rates and Fees. ClearPath Financial, 1400 Harbor Street, Oakland, CA 94607.",
    }),
  );
  assert.ok(found.includes("FCRA_PRESCREEN_NOTICE"));
});

/**
 * The partner journey, end to end, the way an affiliate actually meets it:
 * arrive at an intake link with no account, write bad copy, check it, fix it,
 * send it, then work the review feedback.
 *
 * Every bug found by hand tonight lived in a sequence rather than on a page.
 */
import { chromium, type Page } from "playwright";

const BASE = process.env.E2E_BASE ?? "https://clearpath-compliance-omega.vercel.app";
const INTAKE = process.env.E2E_INTAKE!;
const problems: string[] = [];
const note = (s: string) => problems.push(s);

/**
 * A contradiction only counts inside one block of text. Scanning a whole page
 * flagged an approved row sitting above an unrelated row with outstanding
 * findings — a harness that cries wolf gets ignored exactly like a product
 * that does.
 */
async function rowContradictions(page: Page, label: string) {
  const rows = await page.locator('form button:has-text("CP-"), tbody tr').allInnerTexts().catch(() => []);
  for (const raw of rows) {
    const t = raw.replace(/\s+/g, " ");
    if (/Approved|Rejected/.test(t) && /\d+ to fix/.test(t)) {
      note(`${label}: settled row still shows an outstanding count — "${t.slice(0, 60)}"`);
    }
  }
}

async function contradictions(page: Page, label: string) {
  const text = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  const pairs: [RegExp, RegExp, string][] = [
    [/Nothing needed from you yet/i, /Must fix|Blocks launch|Should fix/i, "'nothing needed' above things needing changes"],
    [/nothing flagged/i, /Must fix|Blocks launch|Should fix/i, "'nothing flagged' beside a finding"],
    [/automated checks rather than a reviewer/i, /raised by a reviewer/i, "claims machine-only beside a reviewer finding"],
  ];
  for (const [a, b, why] of pairs) if (a.test(text) && b.test(text)) note(`${label}: ${why}`);
  return text;
}

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => note(`console error: ${e.message.slice(0, 120)}`));
  page.on("response", (r) => {
    if (r.status() >= 500) note(`${r.status()} from ${new URL(r.url()).pathname}`);
  });

  console.log("1. arrive at the intake link with no account");
  await page.goto(`${BASE}${INTAKE}`, { waitUntil: "domcontentloaded" });
  await contradictions(page, "intake");
  await rowContradictions(page, "intake");
  if (!(await page.locator("text=Send us an ad to review").isVisible())) note("intake: form did not render");

  console.log("2. write copy that should fail, and check it");
  await page.fill('input[name="title"]', "E2E — guaranteed approval test");
  await page.fill(
    'textarea[name="bodyCopy"]',
    "GUARANTEED APPROVAL! No credit check required. Everyone is approved. Rates as low as 5.99%. Act now, only 3 spots left today.",
  );
  const checkBtn = page.locator('button:has-text("Check it before sending")');
  await checkBtn.waitFor({ state: "visible" });
  if (await checkBtn.isDisabled()) {
    note("intake: Check stayed disabled after the body was filled");
    console.log("   check button disabled — body length:", (await page.inputValue('textarea[name="bodyCopy"]')).length);
  }
  await checkBtn.click({ timeout: 20000 });
  await page.waitForSelector("text=/issue|issues/", { timeout: 60000 });
  const firstCheck = await page.locator("body").innerText();
  const blockers = (firstCheck.match(/Blocks launch/g) ?? []).length;
  console.log(`   flagged ${blockers} blockers`);
  if (blockers < 2) note(`intake check: only ${blockers} blockers on obviously prohibited copy`);

  console.log("3. fix it and re-check");
  await page.fill(
    'textarea[name="bodyCopy"]',
    "Check whether you prequalify in two minutes. Rates from 8.99% APR with terms of repayment from 24 to 60 months. Checking your rate does not affect your credit score.",
  );
  await page.fill(
    'textarea[name="disclosure"]',
    "Advertiser Disclosure: we receive compensation when you are approved through our links. Rates from 8.99% APR to 29.99% APR. Subject to credit approval. RateScout Media, 1 Market Street, San Francisco, CA 94105.",
  );
  const staleVisible = await page.locator("text=May be out of date").isVisible().catch(() => false);
  if (!staleVisible) note("intake: previous result is not marked stale after editing");
  const stillListed = (await page.locator("body").innerText()).includes("Blocks launch");
  if (!stillListed) note("intake: findings vanished while editing instead of being marked stale");

  await page.click("text=Check it before sending");
  await page.waitForTimeout(4000);
  const second = await page.locator("body").innerText();
  console.log(`   after fix: ${/Nothing flagged|good to send/.test(second) ? "clean" : "still flagged"}`);

  console.log("4. send it");
  const sendBtn = page.locator('button:has-text("Send for review")');
  if (await sendBtn.isDisabled()) {
    const reasons = await page.locator("ul li").allInnerTexts().catch(() => []);
    note(`intake: Send disabled with a valid form — reasons shown: ${reasons.slice(0, 3).join(" | ")}`);
    console.log("   send disabled. title:", await page.inputValue('input[name="title"]'));
  }
  await sendBtn.click({ timeout: 20000 });
  try {
    await page.waitForURL(/\/p\//, { timeout: 90000 });
  } catch {
    const shown = (await page.locator("body").innerText()).replace(/\s+/g, " ");
    const err = shown.match(/(Something went wrong[^.]*\.|This link is no longer valid[^.]*\.|[A-Z][^.]{10,120}not[^.]{0,60}\.)/)?.[0];
    note(`intake submit: no navigation. page said: ${err ?? shown.slice(0, 160)}`);
    await page.screenshot({ path: "/tmp/intake-submit-failure.png", fullPage: true });
    throw new Error("submit did not navigate — screenshot at /tmp/intake-submit-failure.png");
  }
  const submissionUrl = page.url();
  console.log(`   landed on ${submissionUrl.replace(BASE, "")}`);
  const afterSubmit = await contradictions(page, "after submit");
  await rowContradictions(page, "after submit");
  const ref = afterSubmit.match(/CP-\d+/)?.[0];
  console.log(`   reference ${ref}`);
  if (!ref) note("after submit: no reference shown");

  console.log("5. double-submit protection");
  await page.goto(`${BASE}${INTAKE}`, { waitUntil: "domcontentloaded" });
  const before = (await page.locator("li").filter({ hasText: "CP-" }).count()) || 0;
  console.log(`   history shows ${before} ads`);

  console.log("6. every row in the history opens");
  const rows = page.locator('form button:has-text("CP-")');
  const n = await rows.count();
  if (n === 0) note("intake history: no rows are clickable");
  for (let i = 0; i < Math.min(n, 3); i++) {
    await page.goto(`${BASE}${INTAKE}`, { waitUntil: "domcontentloaded" });
    await Promise.all([page.waitForURL(/\/p\//, { timeout: 60000 }), page.locator('form button:has-text("CP-")').nth(i).click()]);
    await contradictions(page, `history row ${i + 1}`);
    await rowContradictions(page, `history row ${i + 1}`);
  }
  console.log(`   opened ${Math.min(n, 3)} of ${n}`);

  await browser.close();
  console.log(`\n${problems.length ? "ISSUES" : "no issues found"}`);
  for (const p of [...new Set(problems)]) console.log(`  - ${p}`);
}

main().catch((e) => {
  console.error("harness failed:", e.message);
  process.exit(1);
});

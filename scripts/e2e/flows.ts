/**
 * Browser walkthroughs of the real journeys.
 *
 * Everything found tonight came from using the product in sequence rather than
 * testing pages in isolation: a banner contradicting the list beneath it, a
 * page offering an edit the server refused, a count that slid out of its
 * column. HTTP checks cannot see any of that.
 */
import { chromium, type Page } from "playwright";

const BASE = process.env.E2E_BASE ?? "https://clearpath-compliance-omega.vercel.app";
const PASSWORD = "clearpath2026";

const problems: string[] = [];
const note = (s: string) => problems.push(s);

async function signIn(page: Page, email: string) {
  await page.goto(`${BASE}/signin`, { waitUntil: "domcontentloaded" });
  // The one-click demo buttons carry hidden email inputs, so target the
  // visible credentials form rather than the first match on the page.
  const form = page.locator("form").filter({ has: page.locator('input[type="password"]') });
  await form.locator('input[name="email"]').fill(email);
  await form.locator('input[name="password"]').fill(PASSWORD);
  await Promise.all([
    page.waitForURL(/\/(queue|rules)/, { timeout: 30000 }),
    form.locator('button[type="submit"]').click(),
  ]);
}

/** Any text that is laid out on top of other text, or spilling its container. */
async function layoutIssues(page: Page, label: string) {
  const overflow = await page.evaluate(() => {
    const out: string[] = [];
    const doc = document.documentElement;
    if (doc.scrollWidth > doc.clientWidth + 2) out.push(`page scrolls horizontally by ${doc.scrollWidth - doc.clientWidth}px`);
    for (const el of Array.from(document.querySelectorAll("main *"))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > window.innerWidth + 2) {
        const t = (el.textContent ?? "").trim().slice(0, 40);
        if (t) out.push(`overflows right: "${t}"`);
      }
    }
    return [...new Set(out)].slice(0, 5);
  });
  for (const o of overflow) note(`${label}: ${o}`);
}

/** Statements that cannot both be true on the same screen. */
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
  const text = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  const pairs: [RegExp, RegExp, string][] = [
    [/Nothing needed from you yet/i, /needs? changing|Must fix|Blocks launch/i, "says nothing needed above items needing changes"],
    [/nothing flagged/i, /Must fix|Blocks launch|Should fix/i, "says nothing flagged beside a finding"],
    [/automated checks rather than a reviewer/i, /raised by a reviewer/i, "claims machine-only findings beside a reviewer finding"],
  ];
  for (const [a, b, why] of pairs) if (a.test(text) && b.test(text)) note(`${label}: ${why}`);
}

/** Controls that look clickable but go nowhere. */
async function deadAffordances(page: Page, label: string) {
  const dead = await page.evaluate(() => {
    const out: string[] = [];
    for (const a of Array.from(document.querySelectorAll("a"))) {
      const href = a.getAttribute("href");
      if (!href || href === "#") out.push(`link with no target: "${(a.textContent ?? "").trim().slice(0, 30)}"`);
    }
    return [...new Set(out)].slice(0, 5);
  });
  for (const d of dead) note(`${label}: ${d}`);
}

async function check(page: Page, label: string) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await layoutIssues(page, label);
  await contradictions(page, label);
  await rowContradictions(page, label);
  await deadAffordances(page, label);
}

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => note(`console error: ${e.message.slice(0, 120)}`));
  page.on("response", (r) => {
    if (r.status() >= 500) note(`${r.status()} from ${new URL(r.url()).pathname}`);
  });

  console.log("manager journey");
  await signIn(page, "manager@clearpath.test");
  for (const path of ["/queue", "/queue?stage=backlog", "/queue?stage=done", "/queue?stage=all", "/partners", "/analytics", "/rules", "/notifications"]) {
    await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" });
    await check(page, path);
    console.log(`  ${path}`);
  }

  console.log("open a submission and read it");
  await page.goto(`${BASE}/queue?stage=all`, { waitUntil: "domcontentloaded" });
  const first = page.locator('a[href^="/submissions/"]').first();
  await first.click();
  await page.waitForURL(/\/submissions\//);
  await check(page, "/submissions/[id]");

  console.log("public rule library, signed out");
  const anon = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const anonPage = await anon.newPage();
  anonPage.on("pageerror", (e) => note(`anon console error: ${e.message.slice(0, 120)}`));
  await anonPage.goto(`${BASE}/rules`, { waitUntil: "domcontentloaded" });
  await check(anonPage, "/rules (anon)");
  const anonText = await anonPage.locator("body").innerText();
  if (/overridden/.test(anonText)) note("/rules (anon): shows staff-only override statistics");
  if (/Sign out|Review queue/.test(anonText)) note("/rules (anon): shows staff navigation");

  console.log("rule filters");
  await anonPage.goto(`${BASE}/rules?product=MORTGAGE_PREQUAL&channel=SMS`, { waitUntil: "domcontentloaded" });
  await check(anonPage, "/rules filtered");
  const filteredCount = await anonPage.locator("li[id]").count();
  console.log(`  mortgage + SMS → ${filteredCount} rules`);
  if (filteredCount === 0) note("/rules: a plausible product+channel combination returns nothing");

  await browser.close();

  console.log(`\n${problems.length ? "ISSUES" : "no issues found"}`);
  for (const p of [...new Set(problems)]) console.log(`  - ${p}`);
}

main().catch((e) => {
  console.error("harness failed:", e.message);
  process.exit(1);
});

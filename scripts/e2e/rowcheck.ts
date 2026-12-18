/** Is the approved/to-fix contradiction real, or is it two different rows? */
import { chromium } from "playwright";
const BASE = "https://clearpath-compliance-omega.vercel.app";
const INTAKE = process.env.E2E_INTAKE!;

async function main() {
  const b = await chromium.launch();
  const p = await (await b.newContext()).newPage();
  await p.goto(`${BASE}${INTAKE}`, { waitUntil: "domcontentloaded" });
  const rows = await p.locator('form button:has-text("CP-")').allInnerTexts();
  console.log("rows as rendered:");
  let real = 0;
  for (const r of rows) {
    const t = r.replace(/\s+/g, " ").trim();
    const settled = /Approved|Rejected/.test(t);
    const toFix = /\d+ to fix/.test(t);
    if (settled && toFix) real++;
    console.log(`  ${settled && toFix ? "!!" : "  "} ${t}`);
  }
  console.log(`\nrows with both a settled status and a to-fix count: ${real}`);
  await b.close();
}
main();

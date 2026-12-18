/**
 * Filter semantics. Tested because "OR within a facet, AND across facets" is
 * easy to state and easy to get subtly wrong, and a filter that silently drops
 * rows is worse than no filter: a reviewer concludes the queue is empty.
 */
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { activeCount, matchesText, parseQuery, setUrl, toggleUrl } from "../queueFilters";

test("defaults are deadline-ascending with nothing filtered", () => {
  const q = parseQuery({});
  assert.equal(q.sort, "due");
  assert.equal(q.dir, "asc");
  assert.equal(activeCount(q), 0);
});

test("a facet parses as a list and toggles both ways", () => {
  const q = parseQuery({ product: "PERSONAL_LOAN,CREDIT_CARD" });
  assert.deepEqual(q.product, ["PERSONAL_LOAN", "CREDIT_CARD"]);

  const removed = toggleUrl(q, "product", "CREDIT_CARD");
  assert.ok(removed.includes("product=PERSONAL_LOAN"));
  assert.ok(!removed.includes("CREDIT_CARD"));

  const added = toggleUrl(q, "product", "MORTGAGE_PREQUAL");
  assert.ok(added.includes("MORTGAGE_PREQUAL"));
});

test("toggling the last value in a facet drops the parameter entirely", () => {
  const q = parseQuery({ status: "APPROVED" });
  assert.ok(!toggleUrl(q, "status", "APPROVED").includes("status="));
});

test("changing one facet preserves the others", () => {
  const q = parseQuery({ product: "CREDIT_CARD", owner: "me", q: "ratescout" });
  const url = setUrl(q, { severity: "BLOCKER" });
  assert.ok(url.includes("product=CREDIT_CARD"));
  assert.ok(url.includes("owner=me"));
  assert.ok(url.includes("ratescout"));
  assert.ok(url.includes("severity=BLOCKER"));
});

test("default sort is omitted from the URL but a non-default is kept", () => {
  assert.ok(!setUrl(parseQuery({}), {}).includes("sort="));
  assert.ok(setUrl(parseQuery({ sort: "risk" }), {}).includes("sort=risk"));
});

test("an unknown sort or severity falls back instead of filtering everything out", () => {
  const q = parseQuery({ sort: "; DROP TABLE", severity: "SEVERE" });
  assert.equal(q.sort, "due");
  assert.equal(q.severity, undefined);
});

test("search spans reference, title and partner, case-insensitively", () => {
  const row = { reference: "CP-2003", title: "Debt consolidation page", partnerName: "RateScout Media" };
  for (const needle of ["cp-2003", "DEBT", "ratescout"]) {
    assert.ok(matchesText(needle, row), `${needle} should match`);
  }
  assert.ok(!matchesText("mortgage", row));
  assert.ok(matchesText(undefined, row), "no query matches everything");
});

test("active filter count reflects every facet", () => {
  const q = parseQuery({ product: "CREDIT_CARD,PERSONAL_LOAN", owner: "me", overdue: "1", q: "x" });
  assert.equal(activeCount(q), 5); // 2 products + owner + overdue + search
});

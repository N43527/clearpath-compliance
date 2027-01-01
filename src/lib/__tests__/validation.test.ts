import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  addCommentSchema,
  addFindingSchema,
  commentViaLinkSchema,
  decideSchema,
  parseForm,
  reviseSchema,
  updateFindingSchema,
} from "../validation";

/**
 * Input validation is the kind of code that looks obviously correct and is
 * not. These run offline in milliseconds and pin the behaviour that the
 * actions now depend on: that a bad enum is refused rather than asserted into
 * the type system, that text is trimmed before it is measured, and that the
 * two places which deliberately tolerate empty input still do.
 */

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return fd;
};

const UUID = "3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

describe("enums are checked, not asserted", () => {
  test("an unknown severity is refused", () => {
    assert.throws(
      () => parseForm(addFindingSchema, form({ title: "Add APR", severity: "CATASTROPHIC" })),
      /severity/i,
    );
  });

  test("a known severity passes through as itself", () => {
    const r = parseForm(addFindingSchema, form({ title: "Add APR", severity: "BLOCKER" }));
    assert.equal(r.severity, "BLOCKER");
  });

  test("an absent severity defaults to MEDIUM", () => {
    assert.equal(parseForm(addFindingSchema, form({ title: "Add APR" })).severity, "MEDIUM");
  });

  test("an unknown decision is refused", () => {
    assert.throws(() => parseForm(decideSchema, form({ decision: "MAYBE" })), /decision/i);
  });

  test("each real decision is accepted", () => {
    for (const d of ["APPROVE", "REQUEST_CHANGES", "REJECT"]) {
      assert.equal(parseForm(decideSchema, form({ decision: d })).decision, d);
    }
  });

  test("an absent severity on an edit means 'leave it alone', not a default", () => {
    // The action falls back to the finding's existing severity, so undefined
    // here is meaningful and must not be coerced to MEDIUM.
    const r = parseForm(updateFindingSchema, form({ title: "Add APR" }));
    assert.equal(r.severity, undefined);
  });
});

describe("text is trimmed before it is measured", () => {
  test("a whitespace-only title is empty, not valid", () => {
    assert.throws(() => parseForm(addFindingSchema, form({ title: "   " })), /required/i);
  });

  test("surrounding whitespace is stripped from a title", () => {
    assert.equal(parseForm(addFindingSchema, form({ title: "  Add APR  " })).title, "Add APR");
  });

  test("body copy of nine visible characters is refused", () => {
    assert.throws(() => parseForm(reviseSchema, form({ bodyCopy: "123456789" })), /required/i);
  });

  test("ten visible characters is accepted", () => {
    assert.equal(parseForm(reviseSchema, form({ bodyCopy: "1234567890" })).bodyCopy, "1234567890");
  });

  test("whitespace padding does not buy length", () => {
    assert.throws(() => parseForm(reviseSchema, form({ bodyCopy: "    abc    " })), /required/i);
  });
});

describe("length bounds exist at all", () => {
  test("body copy beyond the bound is refused", () => {
    assert.throws(
      () => parseForm(reviseSchema, form({ bodyCopy: "x".repeat(20_001) })),
      /too long/i,
    );
  });

  test("a comment beyond the bound is refused", () => {
    assert.throws(
      () => parseForm(addCommentSchema, form({ body: "x".repeat(10_001) })),
      /too long/i,
    );
  });

  test("the longest value the system actually holds is comfortably inside", () => {
    // Longest body copy on record is 297 characters.
    assert.ok(parseForm(reviseSchema, form({ bodyCopy: "x".repeat(300) })).bodyCopy);
  });
});

describe("empty comments stay a no-op, not an error", () => {
  // Throwing here would render an error page for pressing send with nothing
  // typed. The action's `if (!body) return` depends on getting "" back.
  test("an absent body parses to the empty string", () => {
    assert.equal(parseForm(addCommentSchema, form({})).body, "");
  });

  test("a whitespace-only body parses to the empty string", () => {
    assert.equal(parseForm(commentViaLinkSchema, form({ body: "   " })).body, "");
  });
});

describe("identifiers", () => {
  test("a malformed request id is refused rather than ignored", () => {
    assert.throws(
      () => parseForm(addCommentSchema, form({ body: "hi", requestId: "not-a-uuid" })),
      /request id/i,
    );
  });

  test("a real uuid is accepted", () => {
    assert.equal(parseForm(addCommentSchema, form({ body: "hi", requestId: UUID })).requestId, UUID);
  });

  test("an absent request id is null, so it never collides", () => {
    assert.equal(parseForm(addCommentSchema, form({ body: "hi" })).requestId, null);
  });

  test("a malformed finding id is refused before it reaches the database", () => {
    assert.throws(
      () => parseForm(addCommentSchema, form({ body: "hi", findingId: "../../etc/passwd" })),
      /finding id/i,
    );
  });

  test("a cuid-shaped finding id is accepted", () => {
    const id = "cm5abc123def456ghi789jkl0";
    assert.equal(parseForm(addCommentSchema, form({ body: "hi", findingId: id })).findingId, id);
  });
});

describe("the internal flag", () => {
  test("a ticked checkbox is true", () => {
    assert.equal(parseForm(addCommentSchema, form({ body: "hi", internal: "on" })).internal, true);
  });

  test("an absent checkbox is false", () => {
    assert.equal(parseForm(addCommentSchema, form({ body: "hi" })).internal, false);
  });

  test("any other value is false, not truthy", () => {
    // A forged "internal=true" must not read as ticked. The action also gates
    // this on role, so this is the second of two guards.
    assert.equal(parseForm(addCommentSchema, form({ body: "hi", internal: "true" })).internal, false);
  });
});

describe("error messages name the field", () => {
  test("so a rejected form says which input was wrong", () => {
    assert.throws(
      () => parseForm(addFindingSchema, form({ title: "" })),
      (e: Error) => e.message.includes("title"),
    );
  });
});

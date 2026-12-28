/**
 * Tests for the risk score.
 *
 * The rule tests exist because a wrong finding costs a reviewer's trust. These
 * exist because a wrong score costs a reviewer's morning: the queue sorts by
 * this number, so there is no error message and nothing to notice — the work
 * just comes out in the wrong order, and the submission that should have been
 * read first is somewhere below the fold.
 *
 * The invariant every case below defends: a submission that objectively blocks
 * shipping can never sort below one that does not.
 */

import { strict as assert } from "node:assert";
import test from "node:test";
import type { Severity } from "@prisma/client";
import { blendRiskScore, deterministicRiskScore } from "../riskScore";

const SEVERITIES: Severity[] = ["BLOCKER", "HIGH", "MEDIUM", "LOW", "INFO"];

/** The lowest and highest score a creative whose worst finding is `s` can get. */
function band(s: Severity) {
  return {
    min: deterministicRiskScore([s]),
    // Ten findings is past the point the count bonus stops growing, so this is
    // the ceiling for the tier however bad the creative gets.
    max: deterministicRiskScore(Array(10).fill(s)),
  };
}

test("a clean creative scores 5, not 0", () => {
  assert.equal(deterministicRiskScore([]), 5);
});

test("the worst finding present sets the band, not the average", () => {
  // One blocker beside four INFO notes is a blocker, and it has to read as one.
  const withNoise: Severity[] = ["INFO", "INFO", "BLOCKER", "INFO", "INFO"];
  assert.ok(
    deterministicRiskScore(withNoise) >= band("BLOCKER").min,
    "a blocker diluted by low-severity findings must still score as a blocker",
  );
});

test("more findings of the same severity score higher", () => {
  assert.ok(
    deterministicRiskScore(["BLOCKER", "BLOCKER", "BLOCKER", "BLOCKER"]) >
      deterministicRiskScore(["BLOCKER"]),
    "four blockers must outrank one",
  );
});

test("the count bonus can never promote a creative into a worse tier", () => {
  // This is the load-bearing property. The bands have to stay disjoint: if the
  // bonus for having many findings could reach the next tier, then a creative
  // with twenty trivial notes would outrank one with a single blocker, and the
  // queue would put cosmetic work above an ad that cannot legally run.
  for (let i = 0; i < SEVERITIES.length - 1; i++) {
    const worse = SEVERITIES[i]!;
    const milder = SEVERITIES[i + 1]!;
    assert.ok(
      band(milder).max < band(worse).min,
      `however many ${milder} findings a creative carries, it must stay below any ${worse}`,
    );
  }
});

test("any finding at all outranks a clean creative", () => {
  for (const s of SEVERITIES) {
    assert.ok(
      deterministicRiskScore([s]) > deterministicRiskScore([]),
      `a single ${s} finding must score above a clean creative`,
    );
  }
});

test("the model can raise the score but never lower it", () => {
  const floor = deterministicRiskScore(["BLOCKER"]); // 92

  assert.equal(blendRiskScore(floor, null), floor, "no model run leaves the floor standing");
  assert.equal(blendRiskScore(floor, 15), floor, "a low model score cannot talk the floor down");
  assert.equal(blendRiskScore(floor, floor), floor, "an agreeing model changes nothing");
  assert.equal(blendRiskScore(floor, 99), 99, "a higher model score is allowed to win");
});

test("a blocker outranks a clean creative whatever the model says about either", () => {
  // The regression this file was written for. Before the floor existed the
  // model's number replaced the deterministic one, so a creative with four
  // blockers that the model felt relaxed about sorted below a clean creative
  // the model felt uneasy about — triage inverted, silently, in the one view
  // the whole product is supposed to fix.
  const blockers = blendRiskScore(
    deterministicRiskScore(["BLOCKER", "BLOCKER", "BLOCKER", "BLOCKER"]),
    10, // the model is unbothered
  );
  const clean = blendRiskScore(
    deterministicRiskScore([]),
    85, // the model is nervous about something it cannot cite
  );

  assert.ok(
    blockers > clean,
    `four blockers (${blockers}) must outrank a clean creative (${clean}) regardless of the model`,
  );
});

test("a nervous model on a clean creative still surfaces it above a quiet one", () => {
  // The floor is a floor, not a ceiling. An unciteable worry is exactly what the
  // judgment screen is for, so it has to be able to lift a creative the rules
  // had nothing to say about.
  const worrying = blendRiskScore(deterministicRiskScore([]), 85);
  const quiet = blendRiskScore(deterministicRiskScore([]), null);

  assert.ok(worrying > quiet, "the model must be able to raise a creative the rules cleared");
  assert.ok(
    worrying < deterministicRiskScore(["BLOCKER"]),
    "but a model's worry must not outrank an objective blocker",
  );
});

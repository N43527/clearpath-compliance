/**
 * How a submission's risk score is decided.
 *
 * Pulled out of the screening pipeline because it is the one part of that
 * pipeline that is pure. Everything else in screenVersion talks to Postgres or
 * to a model, so the only way to exercise it is to run the whole thing; this is
 * arithmetic over a list of severities, and it is also the part whose failure
 * mode is worst. The queue sorts by this number, so a bug here does not throw —
 * it silently reorders a reviewer's morning.
 *
 * The policy, in one sentence: the deterministic findings set a floor the model
 * can raise but never lower.
 */

import type { Severity } from "@prisma/client";
import { SEVERITY_ORDER } from "./rules";

/**
 * Risk score from the deterministic findings alone.
 *
 * Also the score when the model did not run, so a rules-only screen still sorts
 * a queue sensibly instead of showing nothing.
 *
 * The worst severity present picks the base; the number of findings adds up to
 * ten more, so four blockers outrank one. A creative with no findings scores 5
 * rather than 0: nothing here is ever certified risk-free, it has only failed to
 * trip anything we know how to check.
 */
export function deterministicRiskScore(severities: Severity[]): number {
  if (severities.length === 0) return 5;
  const worst = Math.min(...severities.map((s) => SEVERITY_ORDER[s]));
  const base = [90, 70, 45, 25, 10][worst] ?? 10;
  return Math.min(100, base + Math.min(10, severities.length * 2));
}

/**
 * Combine the deterministic floor with the model's judgment.
 *
 * The model's number is an opinion about net impression; a deterministic
 * finding is a fact about the text. So the floor wins ties and the model only
 * gets to argue upwards.
 *
 * This was a real bug. Letting the model's score replace the deterministic one
 * put a submission with four blockers below one with none, and a submission
 * with a blocker at 15 — and because the queue sorts by risk, that silently
 * inverted triage, which is the exact thing the product claims to fix.
 */
export function blendRiskScore(floor: number, aiRiskScore: number | null): number {
  return aiRiskScore === null ? floor : Math.max(floor, aiRiskScore);
}

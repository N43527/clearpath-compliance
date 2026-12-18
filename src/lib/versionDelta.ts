/**
 * What changed between two versions of a review.
 *
 * Greptile-style tools list every comment top to bottom and leave you to work
 * out which ones are new since you last looked. That is the expensive part of
 * re-reviewing, so it is computed here instead:
 *
 *   fixed     — raised on the previous version, gone from this one
 *   carried   — raised on both, still not addressed
 *   introduced— new on this version, usually caused by the fix itself
 *
 * Matching is by rule code. Two findings citing the same regulation on the same
 * creative are the same issue even if the model worded them differently.
 */

import type { Severity } from "@prisma/client";

type FindingLike = {
  severity: Severity;
  title: string;
  status: string;
  rule: { code: string } | null;
};

export type VersionDelta = {
  fixed: FindingLike[];
  carried: FindingLike[];
  introduced: FindingLike[];
  riskBefore: number | null;
  riskAfter: number | null;
  riskDelta: number | null;
};

const key = (f: FindingLike) => f.rule?.code ?? `adhoc:${f.title}`;

export function versionDelta(
  previous: { findings: FindingLike[]; aiRiskScore: number | null } | null,
  current: { findings: FindingLike[]; aiRiskScore: number | null },
): VersionDelta | null {
  if (!previous) return null;

  // Only count issues that were actually live on the previous version. A
  // finding the reviewer had already dismissed as a false positive was never a
  // problem, so its absence is not a fix.
  const prevLive = previous.findings.filter((f) => f.status !== "DISMISSED");
  const currLive = current.findings.filter((f) => f.status !== "DISMISSED");

  const prevKeys = new Set(prevLive.map(key));
  const currKeys = new Set(currLive.map(key));

  return {
    fixed: prevLive.filter((f) => !currKeys.has(key(f))),
    carried: currLive.filter((f) => prevKeys.has(key(f))),
    introduced: currLive.filter((f) => !prevKeys.has(key(f))),
    riskBefore: previous.aiRiskScore,
    riskAfter: current.aiRiskScore,
    riskDelta:
      previous.aiRiskScore !== null && current.aiRiskScore !== null
        ? current.aiRiskScore - previous.aiRiskScore
        : null,
  };
}

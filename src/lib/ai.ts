/**
 * AI pre-screen.
 *
 * What this is for: the deterministic rules catch everything objectively
 * checkable. What they cannot catch is net impression — whether a creative that
 * passes every literal requirement still leaves a consumer with the wrong idea.
 * That is a judgment call, so it goes to a model.
 *
 * Three deliberate constraints:
 *
 *  1. The model is given the published rule library and told to work only
 *     within it. It cannot invent a regulation. Every finding must name a rule
 *     code we already recognise, or it is discarded on the way in.
 *
 *  2. There is a hard call budget. A demo click-loop or a runaway retry cannot
 *     produce a surprise bill. When the budget is gone the product degrades to
 *     rules-only and says so, rather than failing.
 *
 *  3. Results are cached per version. Re-opening a submission never re-bills,
 *     and two reviewers looking at the same creative see identical findings —
 *     which matters more than it sounds: inconsistent AI output between
 *     reviewers destroys trust in the tool faster than no AI at all.
 */

import Anthropic from "@anthropic-ai/sdk";
import type { Channel, ProductType } from "@prisma/client";
import { applicableRules, RULES_BY_CODE, type CreativeInput, type EngineFinding } from "./rules";

const MODEL = process.env.ANTHROPIC_MODEL || "claude-haiku-4-5-20251001";
const BUDGET = Number(process.env.AI_CALL_BUDGET || "250");

// Process-local counter. A real deployment would persist this; for a single
// deployment it is enough to stop a loop from running away.
let callsUsed = 0;

export type AiScreenResult = {
  available: boolean;
  reason?: string;
  riskScore: number | null;
  summary: string | null;
  findings: EngineFinding[];
  model?: string;
  tokensIn?: number;
  tokensOut?: number;
};

export function aiBudgetRemaining(): number {
  return Math.max(0, BUDGET - callsUsed);
}

function buildPrompt(input: CreativeInput, alreadyFound: { code: string; title: string }[] = []): string {
  const judgment = applicableRules(input.productType, input.channel).filter((r) => !r.deterministic);

  const rulebook = judgment
    .map((r) => `- ${r.code} (${r.severity}) — ${r.title}\n  ${r.citation}\n  ${r.guidance}`)
    .join("\n");

  return `You are reviewing a marketing creative for ClearPath Financial, a consumer lender, on behalf of its marketing compliance team.

Deterministic checks for objective requirements (missing APR, missing disclosures, prohibited phrases) have ALREADY been run by a separate rules engine. Your job is only the judgment calls listed below.

${
    alreadyFound.length
      ? `The rules engine has ALREADY flagged the following on this exact copy. They will be shown to the reviewer alongside your findings, so restating any of them — in any wording — is duplicate noise:
${alreadyFound.map((f) => `  - ${f.code}: ${f.title}`).join("\n")}`
      : "The rules engine found nothing on this copy."
  }

JUDGMENT RULES IN SCOPE — you may only cite these codes:
${rulebook}

CREATIVE UNDER REVIEW
Product: ${input.productType}
Channel: ${input.channel}
Headline: ${input.headline || "(none)"}
Body copy:
${input.bodyCopy}
Disclosure:
${input.disclosure || "(none provided)"}

Assess the NET IMPRESSION the whole ad leaves on a reasonable consumer — not whether individual sentences are literally true.

Your 'detail' and 'suggestion' text is shown directly to the marketing partner who wrote the ad, who is not a compliance professional. Write for them: say "this ad", not "the creative"; "small print", not "the disclosure block"; plain sentences, no regulatory shorthand. Name the exact words that cause the problem.

Respond with JSON only, no prose, in exactly this shape:
{
  "riskScore": <integer 0-100, where 0 is clean and 100 is certain enforcement risk>,
  "summary": "<two sentences for the reviewer: what this creative is, and where the risk sits>",
  "findings": [
    {
      "ruleCode": "<one of the codes above, exactly>",
      "severity": "<BLOCKER|HIGH|MEDIUM|LOW|INFO>",
      "title": "<short label>",
      "detail": "<why this creative triggers that rule, referring to specific language>",
      "excerpt": "<the exact span of the creative that causes the concern>",
      "suggestion": "<a concrete rewrite or action the partner can take>"
    }
  ]
}

Return an empty findings array if the creative leaves an accurate net impression. Do not invent findings to appear thorough — a false positive costs a reviewer more time than it saves.`;
}

/**
 * @param alreadyFound what the deterministic rules caught on this exact copy.
 *   Telling the model not to repeat objective checks is not enough on its own:
 *   without the actual list it has no way to know what was caught, and reports
 *   "add a disclosure block" next to a rule that just said the same thing.
 */
export async function screenWithAi(
  input: CreativeInput,
  alreadyFound: { code: string; title: string }[] = [],
): Promise<AiScreenResult> {
  const empty = { riskScore: null, summary: null, findings: [] as EngineFinding[] };

  if (!process.env.ANTHROPIC_API_KEY) {
    return { available: false, reason: "No ANTHROPIC_API_KEY configured — running rules-only.", ...empty };
  }
  if (aiBudgetRemaining() <= 0) {
    return {
      available: false,
      reason: `AI call budget of ${BUDGET} exhausted for this deployment — running rules-only.`,
      ...empty,
    };
  }

  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  try {
    callsUsed += 1;
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 2000,
      messages: [{ role: "user", content: buildPrompt(input, alreadyFound) }],
    });

    const text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");

    const parsed = parseJson(text);
    if (!parsed) {
      return { available: false, reason: "Model returned unparseable output — running rules-only.", ...empty };
    }

    // Discard any finding citing a rule we do not publish. The model does not
    // get to expand the rule library at review time. Also collapse duplicates:
    // the model sometimes raises the same rule twice with different wording,
    // and a reviewer seeing the same issue listed twice reads it as sloppiness.
    const seenCodes = new Set<string>();
    const findings: EngineFinding[] = (parsed.findings ?? [])
      .flatMap((f) => {
        const code = f?.ruleCode;
        if (typeof code !== "string") return [];
        const rule = RULES_BY_CODE.get(code);
        if (!rule) return [];
        if (seenCodes.has(code)) return [];
        seenCodes.add(code);
        return [{
          ruleCode: code,
          // The published library sets the ceiling. The model may downgrade a
          // finding's severity for a mild case, but it may not escalate past
          // what the rule declares — otherwise a judgment call could become a
          // BLOCKER and gate approval on the model's opinion alone, which is
          // not a decision a model should get to make.
          severity: capSeverity(isSeverity(f.severity) ? f.severity : rule.severity, rule.severity),
          title: f.title?.slice(0, 200) || rule.title,
          detail: f.detail || rule.guidance,
          excerpt: f.excerpt || undefined,
          suggestion: f.suggestion || undefined,
        }];
      });

    return {
      available: true,
      riskScore: clampScore(parsed.riskScore),
      summary: parsed.summary ?? null,
      findings,
      model: MODEL,
      tokensIn: res.usage?.input_tokens,
      tokensOut: res.usage?.output_tokens,
    };
  } catch (err) {
    // A model outage must never block a submission. The queue keeps moving on
    // deterministic rules alone and the reviewer is told the screen was partial.
    const reason = err instanceof Error ? err.message : "Unknown error calling the model";
    return { available: false, reason: `AI screen unavailable (${reason}) — running rules-only.`, ...empty };
  }
}

type RawFinding = {
  ruleCode?: string;
  severity?: string;
  title?: string;
  detail?: string;
  excerpt?: string;
  suggestion?: string;
};

function parseJson(text: string): { riskScore?: number; summary?: string; findings?: RawFinding[] } | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

const SEVERITY_RANK: Record<EngineFinding["severity"], number> = {
  BLOCKER: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
  INFO: 4,
};

/** Never more severe than the rule allows; less severe is fine. */
function capSeverity(
  proposed: EngineFinding["severity"],
  ceiling: EngineFinding["severity"],
): EngineFinding["severity"] {
  return SEVERITY_RANK[proposed] < SEVERITY_RANK[ceiling] ? ceiling : proposed;
}

function isSeverity(v: unknown): v is EngineFinding["severity"] {
  return typeof v === "string" && ["BLOCKER", "HIGH", "MEDIUM", "LOW", "INFO"].includes(v);
}

function clampScore(v: unknown): number | null {
  if (typeof v !== "number" || Number.isNaN(v)) return null;
  return Math.max(0, Math.min(100, Math.round(v)));
}

export type { ProductType, Channel };

"use client";

import { useState, useTransition } from "react";
import { checkIntakeDraft, submitViaIntake } from "@/lib/actions";
import { CHANNEL_LABEL, PARTNER_SEVERITY, PRIORITY_LABEL, PRODUCT_LABEL } from "@/lib/format";
import type { Channel, ProductType, Severity } from "@prisma/client";

/**
 * First submission, with the same check-before-you-send loop as a revision.
 *
 * The cheapest review is the one that never reaches a human, so the checks are
 * available before anything is created rather than after. A partner who can
 * see that their headline is missing an APR will fix it in the box; the
 * alternative is that they submit it, wait a day, and get told the same thing
 * by a person.
 *
 * Product and channel sit at the top and are required because the applicable
 * rules depend entirely on them — a check cannot mean anything until it knows
 * whether this is an SMS about a mortgage or a display ad for a credit card.
 */

type DraftFinding = {
  severity: Severity;
  title: string;
  detail: string;
  suggestion: string | null;
  source: "RULE" | "AI";
  citation: string | null;
};

const input =
  "mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-900";

export function IntakeForm({ token }: { token: string }) {
  const [productType, setProductType] = useState<ProductType>("PERSONAL_LOAN");
  const [channel, setChannel] = useState<Channel>("AFFILIATE_LANDING_PAGE");
  const [title, setTitle] = useState("");
  const [headline, setHeadline] = useState("");
  const [bodyCopy, setBodyCopy] = useState("");
  const [disclosure, setDisclosure] = useState("");
  const [landingUrl, setLandingUrl] = useState("");

  const [result, setResult] = useState<{ findings: DraftFinding[]; aiRan: boolean } | null>(null);
  const [checkedText, setCheckedText] = useState<string | null>(null);
  const [checking, startCheck] = useTransition();
  const [submitting, startSubmit] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const signature = [productType, channel, headline, bodyCopy, disclosure].join("|");
  const stale = result !== null && checkedText !== signature;
  const ready = title.trim().length >= 3 && bodyCopy.trim().length >= 10;
  const blockers = result?.findings.filter((f) => ["BLOCKER", "HIGH"].includes(f.severity)).length ?? 0;

  function runCheck() {
    startCheck(async () => {
      const res = await checkIntakeDraft(token, { productType, channel, headline, bodyCopy, disclosure });
      if (!res.ok) return;
      setResult({ findings: res.findings as DraftFinding[], aiRan: res.aiRan });
      setCheckedText(signature);
    });
  }

  function submit(formData: FormData) {
    setError(null);
    startSubmit(async () => {
      try {
        await submitViaIntake(token, formData);
      } catch (e) {
        // A redirect throws by design; only surface anything else.
        if ((e as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw e;
        setError(e instanceof Error ? e.message : "Something went wrong. Nothing was sent.");
      }
    });
  }

  return (
    <form action={submit} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)] lg:items-start">
      <div className="space-y-3.5 rounded-lg border border-slate-200 bg-white px-5 py-5">
        <label className="block">
          <span className="text-xs font-medium text-slate-600">
            What is this ad called? <span className="text-rose-500">*</span>
          </span>
          <span className="block text-[11px] text-slate-400">Just so both of us can refer to it later.</span>
          <input
            name="title"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Q1 debt consolidation landing page"
            className={input}
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Product</span>
            <select
              name="productType"
              value={productType}
              onChange={(e) => setProductType(e.target.value as ProductType)}
              className={input}
            >
              {Object.entries(PRODUCT_LABEL).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Where it runs</span>
            <select
              name="channel"
              value={channel}
              onChange={(e) => setChannel(e.target.value as Channel)}
              className={input}
            >
              {Object.entries(CHANNEL_LABEL).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Urgency</span>
            <select name="priority" defaultValue="2" className={input}>
              {Object.entries(PRIORITY_LABEL).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </label>
        </div>
        <p className="-mt-1 text-[11px] text-slate-400">
          Product and channel decide which rules apply, so the check below only means something once they are
          right.
        </p>

        <label className="block">
          <span className="text-xs font-medium text-slate-600">Headline</span>
          <input
            name="headline"
            value={headline}
            onChange={(e) => setHeadline(e.target.value)}
            className={input}
          />
        </label>

        <label className="block">
          <span className="text-xs font-medium text-slate-600">
            Main text <span className="text-rose-500">*</span>
          </span>
          <textarea
            name="bodyCopy"
            required
            rows={6}
            value={bodyCopy}
            onChange={(e) => setBodyCopy(e.target.value)}
            className={`${input} leading-relaxed`}
          />
        </label>

        <label className="block">
          <span className="text-xs font-medium text-slate-600">Small print</span>
          <span className="block text-[11px] text-slate-400">
            Rates, terms and required wording. Most findings come from here, so leaving it out guarantees a round
            trip.
          </span>
          <textarea
            name="disclosure"
            rows={5}
            value={disclosure}
            onChange={(e) => setDisclosure(e.target.value)}
            className={`${input} text-xs leading-relaxed`}
          />
        </label>

        <label className="block">
          <span className="text-xs font-medium text-slate-600">Landing page URL</span>
          <input
            name="landingUrl"
            type="url"
            value={landingUrl}
            onChange={(e) => setLandingUrl(e.target.value)}
            placeholder="https://"
            className={input}
          />
        </label>
      </div>

      <div className="space-y-3 lg:sticky lg:top-6">
        <button
          type="button"
          onClick={runCheck}
          disabled={checking || bodyCopy.trim().length < 10}
          className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:border-slate-400 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {checking ? (
            <>
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" />
              Checking&hellip;
            </>
          ) : (
            "Check it before sending"
          )}
        </button>

        {result ? (
          <div
            className={`rounded-lg border px-3 py-2.5 ${
              stale
                ? "border-slate-200 bg-slate-50"
                : result.findings.length === 0
                  ? "border-emerald-200 bg-emerald-50"
                  : "border-amber-200 bg-amber-50/70"
            }`}
          >
            <p className="text-xs font-semibold text-slate-800">
              {stale
                ? "You have edited since this check"
                : result.findings.length === 0
                  ? "Nothing flagged — good to send"
                  : `${result.findings.length} ${result.findings.length === 1 ? "issue" : "issues"}${
                      blockers ? `, ${blockers} that would block it` : ""
                    }`}
            </p>
            {stale ? (
              <p className="mt-0.5 text-[11px] text-slate-500">Run it again to see where you are.</p>
            ) : (
              <>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Nothing has been sent. These are the same checks a reviewer sees
                  {result.aiRan ? "" : " (the judgment check did not run)"}.
                </p>
                <ul className="mt-2 space-y-2">
                  {result.findings.map((f, i) => (
                    <li key={i} className="rounded-md border border-slate-200 bg-white px-2.5 py-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-px text-[10px] font-semibold ${PARTNER_SEVERITY[f.severity].chip}`}
                        >
                          {PARTNER_SEVERITY[f.severity].label}
                        </span>
                        <span className="text-xs font-medium text-slate-800">{f.title}</span>
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-slate-600">
                        {f.suggestion ? (
                          <>
                            <span className="font-medium text-emerald-700">Do this: </span>
                            {f.suggestion}
                          </>
                        ) : (
                          f.detail
                        )}
                      </p>
                      {f.citation ? (
                        <p className="mt-1 font-mono text-[10px] text-slate-400">{f.citation}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        ) : (
          <p className="text-center text-[11px] leading-snug text-slate-400">
            Check as often as you like. Nothing is sent and nobody is notified until you press Send.
          </p>
        )}

        {error ? (
          <p className="rounded-md bg-rose-50 px-3 py-2 text-[11px] text-rose-700 ring-1 ring-inset ring-rose-200">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={submitting || !ready}
          className="flex w-full items-center justify-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-400"
        >
          {submitting ? (
            <>
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
              Sending&hellip;
            </>
          ) : (
            "Send for review"
          )}
        </button>

        {!ready ? (
          <p className="text-center text-[11px] text-slate-400">A name and the main text are needed to send.</p>
        ) : blockers > 0 && !stale ? (
          // Not blocked from sending: the checks are advice until a reviewer
          // decides, and a partner who disagrees should be able to say so in
          // the review rather than be stopped by a machine.
          <p className="text-center text-[11px] text-amber-700">
            You can still send this — a reviewer will decide. Fixing the blockers first will be faster.
          </p>
        ) : null}
      </div>
    </form>
  );
}

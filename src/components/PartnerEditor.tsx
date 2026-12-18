"use client";

import { useState, useTransition } from "react";
import { checkDraft } from "@/lib/actions";
import { PARTNER_SEVERITY } from "@/lib/format";
import type { Severity } from "@prisma/client";

/**
 * The partner's edit surface, with a check-before-you-send loop.
 *
 * The loop is the point. Without it, the only way to find out whether a fix
 * worked was to submit it, which creates a version, notifies a reviewer and
 * starts a clock. A partner trying to get it right therefore had to spam the
 * queue to do so, which is the exact cost this product exists to remove.
 *
 * "Check changes" runs the same screens against the unsaved draft and persists
 * nothing. Edit, check, edit, check, and involve a human once the machine is
 * satisfied, or once you have decided its remaining nits are not worth it.
 *
 * Each field also keeps its baseline, because the findings quote the original
 * wording and the first keystroke would otherwise destroy what they refer to.
 */

type DraftFinding = {
  severity: Severity;
  title: string;
  detail: string;
  suggestion: string | null;
  excerpt: string | null;
  source: "RULE" | "AI";
  citation: string | null;
};

function Field({
  name,
  label,
  hint,
  original,
  value,
  onChange,
  rows,
  small,
}: {
  name: string;
  label: string;
  hint?: string;
  original: string;
  value: string;
  onChange: (v: string) => void;
  rows: number;
  small?: boolean;
}) {
  const [showOriginal, setShowOriginal] = useState(false);
  const dirty = value !== original;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-slate-600">{label}</span>
        {dirty ? (
          <span className="flex items-center gap-1.5 text-[10px]">
            <span className="rounded bg-amber-100 px-1 py-px font-medium text-amber-800">edited</span>
            <button
              type="button"
              onClick={() => setShowOriginal((v) => !v)}
              className="text-slate-400 underline underline-offset-2 hover:text-slate-700"
            >
              {showOriginal ? "hide" : "show"} original
            </button>
            <button
              type="button"
              onClick={() => {
                onChange(original);
                setShowOriginal(false);
              }}
              className="text-slate-400 underline underline-offset-2 hover:text-slate-700"
            >
              revert
            </button>
          </span>
        ) : null}
      </div>
      {hint ? <span className="block text-[11px] text-slate-400">{hint}</span> : null}

      {rows === 1 ? (
        <input
          name={name}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-900"
        />
      ) : (
        <textarea
          name={name}
          rows={rows}
          required={name === "bodyCopy"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`mt-1 w-full rounded-md border border-slate-200 px-3 py-2 leading-relaxed outline-none focus:border-slate-900 ${
            small ? "text-xs" : "text-sm"
          }`}
        />
      )}

      {showOriginal ? (
        <div className="mt-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Original &mdash; what the checklist refers to
          </p>
          <p
            className={`mt-0.5 whitespace-pre-wrap leading-relaxed text-slate-500 ${small ? "text-[11px]" : "text-xs"}`}
          >
            {original || "(empty)"}
          </p>
        </div>
      ) : null}
    </div>
  );
}

export function PartnerEditor({
  token,
  headline,
  bodyCopy,
  disclosure,
}: {
  token: string;
  headline: string;
  bodyCopy: string;
  disclosure: string;
}) {
  const [h, setH] = useState(headline);
  const [b, setB] = useState(bodyCopy);
  const [d, setD] = useState(disclosure);
  const [result, setResult] = useState<{ findings: DraftFinding[]; aiRan: boolean } | null>(null);
  const [checkedText, setCheckedText] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const signature = [h, b, d].join(" ");
  // Results describe the text they were run against. The moment that text
  // changes they are stale, and showing stale results as current is worse
  // than showing none at all.
  const stale = result !== null && checkedText !== signature;

  function runCheck() {
    start(async () => {
      const res = await checkDraft(token, { headline: h, bodyCopy: b, disclosure: d });
      if (!res.ok) return;
      setResult({ findings: res.findings, aiRan: res.aiRan });
      setCheckedText(signature);
      setCheckedAt(new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
    });
  }

  return (
    <div className="space-y-3">
      <Field name="headline" label="Headline" original={headline} value={h} onChange={setH} rows={1} />
      <Field name="bodyCopy" label="Main text" original={bodyCopy} value={b} onChange={setB} rows={5} />
      <Field
        name="disclosure"
        label="Small print"
        hint="Rates, terms and required wording. Most of the list on the left is fixed here."
        original={disclosure}
        value={d}
        onChange={setD}
        rows={5}
        small
      />

      <button
        type="button"
        onClick={runCheck}
        disabled={pending}
        className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:border-slate-400 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
      >
        {pending ? (
          <>
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" />
            Checking&hellip;
          </>
        ) : (
          <>Check changes</>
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
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-xs font-semibold text-slate-800">
              {stale
                ? "May be out of date — you have edited since"
                : result.findings.length === 0
                  ? "Nothing flagged — looks ready to send"
                  : `${result.findings.length} ${result.findings.length === 1 ? "issue" : "issues"} in your draft`}
            </p>
            {checkedAt ? <span className="shrink-0 text-[10px] text-slate-400">checked {checkedAt}</span> : null}
          </div>

          {/* The findings stay visible while the text is being edited. Hiding
              them on the first keystroke removed the suggestion at exactly the
              moment someone was acting on it — you read the fix, start typing
              it, and the instructions vanish. Staleness is a caveat on the
              list, not a reason to take it away. */}
          <p className="mt-0.5 text-[11px] text-slate-500">
            {stale
              ? "Showing the last result. Run the check again when you are done editing."
              : `Nothing has been sent. These are the same checks a reviewer sees${
                  result.aiRan ? "" : " (the judgment check did not run this time)"
                }.`}
          </p>
          {result.findings.length > 0 ? (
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
                  {f.suggestion ? (
                    <p className="mt-1 text-[11px] leading-snug text-slate-600">
                      <span className="font-medium text-emerald-700">Do this: </span>
                      {f.suggestion}
                    </p>
                  ) : (
                    <p className="mt-1 text-[11px] leading-snug text-slate-600">{f.detail}</p>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <p className="text-center text-[11px] leading-snug text-slate-400">
          Check as many times as you like. Nothing is sent and nobody is notified until you press the button
          below.
        </p>
      )}
    </div>
  );
}

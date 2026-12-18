"use client";

import { useState } from "react";

/**
 * The partner's edit surface.
 *
 * The problem it solves: the findings on the left all quote the *original*
 * wording, so the moment you start editing, the text the checklist is talking
 * about is gone. You are left comparing a list of complaints against copy that
 * no longer matches them.
 *
 * So each field keeps its baseline. A field that has been touched says so,
 * can show the original underneath for comparison, and can be reverted on its
 * own. Nothing is lost by editing, which is what makes it safe to edit freely.
 */
function Field({
  name,
  label,
  hint,
  original,
  rows,
  small,
}: {
  name: string;
  label: string;
  hint?: string;
  original: string;
  rows: number;
  small?: boolean;
}) {
  const [value, setValue] = useState(original);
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
                setValue(original);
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
          onChange={(e) => setValue(e.target.value)}
          className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-900"
        />
      ) : (
        <textarea
          name={name}
          rows={rows}
          required={name === "bodyCopy"}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className={`mt-1 w-full rounded-md border border-slate-200 px-3 py-2 leading-relaxed outline-none focus:border-slate-900 ${
            small ? "text-xs" : "text-sm"
          }`}
        />
      )}

      {showOriginal ? (
        <div className="mt-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Original — what the checklist refers to
          </p>
          <p className={`mt-0.5 whitespace-pre-wrap leading-relaxed text-slate-500 ${small ? "text-[11px]" : "text-xs"}`}>
            {original || "(empty)"}
          </p>
        </div>
      ) : null}
    </div>
  );
}

export function PartnerEditor({
  headline,
  bodyCopy,
  disclosure,
}: {
  headline: string;
  bodyCopy: string;
  disclosure: string;
}) {
  return (
    <div className="space-y-3">
      <Field name="headline" label="Headline" original={headline} rows={1} />
      <Field name="bodyCopy" label="Main text" original={bodyCopy} rows={5} />
      <Field
        name="disclosure"
        label="Small print"
        hint="Rates, terms and required wording. Most of the list on the left is fixed here."
        original={disclosure}
        rows={5}
        small
      />
    </div>
  );
}

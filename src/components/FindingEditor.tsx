"use client";

import { useState } from "react";
import { updateFinding } from "@/lib/actions";

/**
 * Inline rewrite of a finding.
 *
 * Collapsed to a single "Edit wording" link so it does not compete with the
 * accept/dismiss decision, which is the more common action.
 */
export function FindingEditor({
  finding,
}: {
  finding: {
    id: string;
    title: string;
    detail: string;
    excerpt: string | null;
    suggestion: string | null;
    severity: string;
    editedAt: Date | null;
  };
}) {
  const [open, setOpen] = useState(false);
  const input =
    "w-full rounded border border-slate-200 px-2 py-1 text-xs outline-none focus:border-slate-900";

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded px-2 py-0.5 text-[11px] text-slate-400 transition hover:bg-slate-100 hover:text-slate-800"
      >
        {finding.editedAt ? "Edit wording (edited)" : "Edit wording"}
      </button>
    );
  }

  return (
    <form
      action={async (fd) => {
        await updateFinding(finding.id, fd);
        setOpen(false);
      }}
      className="mt-1 space-y-2 rounded-md border border-slate-200 bg-slate-50 p-2.5"
    >
      <p className="text-[10px] uppercase tracking-wide text-slate-400">
        Rewrite before this reaches the partner
      </p>
      <label className="block">
        <span className="text-[10px] text-slate-500">Title</span>
        <input name="title" defaultValue={finding.title} className={input} required />
      </label>
      <label className="block">
        <span className="text-[10px] text-slate-500">Severity</span>
        <select name="severity" defaultValue={finding.severity} className={`${input} select-field pr-8`}>
          {["BLOCKER", "HIGH", "MEDIUM", "LOW", "INFO"].map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-[10px] text-slate-500">Explanation</span>
        <textarea name="detail" rows={3} defaultValue={finding.detail} className={input} />
      </label>
      <label className="block">
        <span className="text-[10px] text-slate-500">Quoted phrase</span>
        <input name="excerpt" defaultValue={finding.excerpt ?? ""} className={input} />
      </label>
      <label className="block">
        <span className="text-[10px] text-slate-500">How to fix it</span>
        <textarea name="suggestion" rows={3} defaultValue={finding.suggestion ?? ""} className={input} />
      </label>
      <div className="flex gap-1.5">
        <button
          type="submit"
          className="rounded bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
        >
          Save
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-100"
        >
          Cancel
        </button>
      </div>
      <p className="text-[10px] leading-snug text-slate-400">
        Saving marks this accepted, so the partner will see it. The machine&rsquo;s original wording is kept for
        the audit trail.
      </p>
    </form>
  );
}

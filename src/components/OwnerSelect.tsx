"use client";

import { useTransition } from "react";
import { assignSubmission } from "@/lib/actions";

/**
 * Inline owner assignment.
 *
 * Reassigning used to require opening the submission, which is the wrong place
 * for it — triage is a queue-level activity. A manager balancing load across
 * reviewers is looking at the whole list, not one row.
 */
export function OwnerSelect({
  submissionId,
  value,
  reviewers,
}: {
  submissionId: string;
  value: string | null;
  reviewers: { id: string; label: string }[];
}) {
  const [pending, startTransition] = useTransition();

  return (
    <select
      defaultValue={value ?? ""}
      disabled={pending}
      aria-label="Assign reviewer"
      onChange={(e) => {
        const next = e.target.value;
        startTransition(() => {
          void assignSubmission(submissionId, next || null);
        });
      }}
      className={`w-full max-w-[128px] truncate rounded border-0 bg-transparent py-0.5 pl-1 pr-5 text-xs outline-none ring-1 ring-inset transition focus:ring-2 focus:ring-slate-900 ${
        pending
          ? "text-slate-400 ring-slate-200"
          : value
            ? "text-slate-700 ring-transparent hover:bg-white hover:ring-slate-300"
            : "text-slate-400 ring-transparent hover:bg-white hover:ring-slate-300"
      }`}
    >
      <option value="">Unassigned</option>
      {reviewers.map((r) => (
        <option key={r.id} value={r.id}>
          {r.label}
        </option>
      ))}
    </select>
  );
}

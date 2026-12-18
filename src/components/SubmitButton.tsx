"use client";

import { useFormStatus } from "react-dom";

/**
 * A submit button that shows it is working.
 *
 * Without this the form posted silently for a second or two, so a partner who
 * was not sure the click registered pressed it again — and a second press is
 * a second revision. Feedback here is not polish, it is the thing that stops
 * duplicate submissions.
 */
export function SubmitButton({
  children,
  pendingLabel,
  className = "",
}: {
  children: React.ReactNode;
  pendingLabel: string;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      // slate-900 → slate-700 is a visible step; → slate-800 was not.
      className={`inline-flex items-center justify-center gap-2 rounded-md px-4 py-2.5 text-sm font-medium text-white shadow-sm transition ${
        pending
          ? "cursor-wait bg-slate-400"
          : "bg-slate-900 hover:bg-slate-700 active:bg-slate-950"
      } ${className}`}
    >
      {pending ? (
        <>
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
          {pendingLabel}
        </>
      ) : (
        children
      )}
    </button>
  );
}

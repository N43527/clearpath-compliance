"use client";

import { useEffect } from "react";

/**
 * Staff-side error boundary.
 *
 * The common cause here is deployment skew: a tab open across a deploy posts
 * a Server Action id that no longer exists, and the user sees a blank failure
 * immediately after pressing Approve. That reads as "the app lost my
 * decision", when in fact nothing was recorded and a reload is the whole fix.
 * Saying so is the difference between a confusing failure and a trivial one.
 */
export default function SubmissionError({ error, reset }: { error: Error; reset: () => void }) {
  const stale = /Server Action|deployment/i.test(error.message);

  useEffect(() => {
    if (stale) console.warn("Likely deployment skew:", error.message);
  }, [stale, error.message]);

  return (
    <div className="mx-auto mt-16 max-w-md text-center">
      <h1 className="text-base font-semibold text-slate-900">
        {stale ? "This page is out of date" : "Something went wrong"}
      </h1>
      <p className="mt-2 text-sm text-slate-600">
        {stale
          ? "A new version of the app was released while this tab was open, so that action could not be completed. Nothing was saved. Reloading will pick up the new version."
          : "Your action was not completed and nothing was saved. Try again, and if it persists the submission is unchanged."}
      </p>
      <div className="mt-5 flex justify-center gap-2">
        <button
          onClick={() => window.location.reload()}
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-700"
        >
          Reload
        </button>
        <button
          onClick={reset}
          className="rounded-md border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
        >
          Try again
        </button>
      </div>
    </div>
  );
}

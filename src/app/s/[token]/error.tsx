"use client";

/**
 * Intake-side error boundary.
 *
 * Someone here has no account and no support channel inside the product, so a
 * bare platform error reads as "the link is broken" — the worst impression for
 * the page that is supposed to be their way in.
 */
export default function IntakeError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto mt-20 max-w-md px-5 text-center">
      <h1 className="text-lg font-semibold text-slate-900">Something went wrong on our side</h1>
      <p className="mt-2 text-sm text-slate-600">
        Your ad was not sent, so nothing is lost by trying again. If it keeps happening, email your ClearPath
        contact and send the copy across that way — we will get it reviewed either route.
      </p>
      <button
        onClick={reset}
        className="mt-5 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-700"
      >
        Try again
      </button>
    </div>
  );
}

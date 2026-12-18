"use client";

/**
 * Partner-facing error boundary.
 *
 * A partner who hits a failure has no account, no support channel inside the
 * product, and no idea what went wrong. The platform's default "a server error
 * occurred" page tells them nothing and looks like the link is broken, which
 * is the worst possible impression for the one page they were emailed.
 */
export default function PartnerError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto mt-20 max-w-md px-5 text-center">
      <h1 className="text-lg font-semibold text-slate-900">Something went wrong on our side</h1>
      <p className="mt-2 text-sm text-slate-600">
        Your changes were not saved. Nothing has been sent to the compliance team, so nothing is lost by trying
        again.
      </p>
      <button
        onClick={reset}
        className="mt-5 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-700"
      >
        Try again
      </button>
      <p className="mt-4 text-xs text-slate-400">
        If it keeps happening, reply to the email you received and we will sort it out.
      </p>
    </div>
  );
}

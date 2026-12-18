"use client";

import { useState, useTransition } from "react";
import { issueIntakeLink, revokeIntakeLink } from "@/lib/actions";

/**
 * Issue a partner their standing intake link.
 *
 * This is the onboarding step: send it once when the affiliate agreement is
 * signed, and they can submit ads from then on without an account. Re-issuing
 * revokes the previous link, so there is only ever one live token per partner
 * and "which link is current" never needs working out.
 */
export function IntakeLinkPanel({
  partnerId,
  existing,
}: {
  partnerId: string;
  existing: { token: string; expiresAt: string; useCount: number } | null;
}) {
  const [token, setToken] = useState(existing?.token ?? null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();

  const url = token ? `${typeof window === "undefined" ? "" : window.location.origin}/s/${token}` : null;

  return (
    <div className="space-y-1.5">
      {url ? (
        <>
          <div className="flex gap-1.5">
            <input
              readOnly
              value={url}
              onFocus={(e) => e.currentTarget.select()}
              className="min-w-0 flex-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-600 outline-none"
            />
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(url);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="shrink-0 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-50"
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="text-[11px] text-slate-400">
            Expires {existing ? new Date(existing.expiresAt).toLocaleDateString() : "in a year"}
            {existing ? ` · used ${existing.useCount}×` : ""}
          </p>
        </>
      ) : (
        <p className="text-[11px] text-slate-400">
          No intake link yet — this partner cannot send anything without one.
        </p>
      )}

      <div className="flex gap-1.5">
        <button
          type="button"
          disabled={pending}
          onClick={() => start(async () => setToken(await issueIntakeLink(partnerId)))}
          className="rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
        >
          {pending ? "Working…" : token ? "Replace link" : "Create intake link"}
        </button>
        {token ? (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                await revokeIntakeLink(partnerId);
                setToken(null);
              })
            }
            className="rounded px-2 py-1 text-[11px] text-slate-500 transition hover:bg-slate-100 hover:text-rose-700 disabled:opacity-50"
          >
            Revoke
          </button>
        ) : null}
      </div>
    </div>
  );
}

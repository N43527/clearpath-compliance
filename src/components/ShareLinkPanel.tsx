"use client";

import { useState, useTransition } from "react";
import { issueShareLink } from "@/lib/actions";

/**
 * Reviewer-side control for the partner link.
 *
 * The flow this supports: reviewer requests changes, copies the link, pastes it
 * into the email they were going to send anyway. The partner clicks it and
 * fixes the ad without ever creating an account. Meeting partners where they
 * already are beats asking them to adopt a tool they use twice a year.
 */
export function ShareLinkPanel({
  submissionId,
  existing,
}: {
  submissionId: string;
  existing: { token: string; expiresAt: string; useCount: number; lastUsedAt: string | null } | null;
}) {
  const [token, setToken] = useState(existing?.token ?? null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();

  const url = token ? `${typeof window === "undefined" ? "" : window.location.origin}/p/${token}` : null;

  return (
    <div className="space-y-2">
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
            No account needed. Scoped to this submission, expires{" "}
            {existing ? new Date(existing.expiresAt).toLocaleDateString() : "in 30 days"}
            {existing?.useCount ? ` · opened ${existing.useCount}×` : " · not opened yet"}.
          </p>
        </>
      ) : (
        <p className="text-[11px] text-slate-400">
          Send the partner a link instead of asking them to make an account. Scoped to this submission, expires in
          30 days, revocable.
        </p>
      )}
      <button
        type="button"
        disabled={pending}
        onClick={() => start(async () => setToken(await issueShareLink(submissionId)))}
        className="rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
      >
        {pending ? "Working…" : token ? "Replace link" : "Create partner link"}
      </button>
    </div>
  );
}

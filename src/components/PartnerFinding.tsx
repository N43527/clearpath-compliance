import { PARTNER_SEVERITY, relativeTime } from "@/lib/format";
import { commentViaLink } from "@/lib/actions";
import type { Severity } from "@prisma/client";

/**
 * One item on the partner's checklist.
 *
 * Collapsed to the two things that are actually actionable: what is wrong, and
 * what to do about it. The explanation, the quoted phrase and the regulation
 * are real but secondary — showing all three on every item produced six screens
 * of reading for a job that is "change four sentences".
 *
 * Each item carries its own reply thread. A partner saying "I can't drop this
 * one, it's a real campaign end date" needs that to land against the finding it
 * is about, not in a general channel where a reviewer has to guess.
 */
export function PartnerFinding({
  index,
  finding,
  token,
}: {
  index: number;
  token: string;
  finding: {
    id: string;
    severity: Severity;
    title: string;
    detail: string;
    excerpt: string | null;
    suggestion: string | null;
    rule: { guidance: string; citation: string } | null;
    comments: {
      id: string;
      body: string;
      createdAt: Date;
      author: { name: string | null; role: string };
    }[];
  };
}) {
  const sev = PARTNER_SEVERITY[finding.severity];
  const replies = finding.comments.length;

  return (
    <li className="rounded-lg border border-slate-200 bg-white">
      <div className="flex items-start gap-2.5 px-4 py-3">
        <span className="mt-0.5 text-xs font-semibold text-slate-300">{index}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded px-1.5 py-px text-[10px] font-semibold ${sev.chip}`}>{sev.label}</span>
            <span className="text-sm font-medium text-slate-900">{finding.title}</span>
          </div>

          {finding.suggestion ? (
            <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
              <span className="font-medium text-emerald-700">Do this: </span>
              {finding.suggestion}
            </p>
          ) : (
            <p className="mt-1.5 text-sm leading-relaxed text-slate-700">{finding.detail}</p>
          )}

          {/* These were a flex row with flex-1 on the reply block. Opening the
              reply then reflowed and wrapped the whole row, changing the card's
              height in a way that cascaded into the grid and visibly shoved the
              column beside it. They stack now: opening one grows the card
              downwards and nothing beside it moves. */}
          <div className="mt-2 space-y-1.5">
            <details className="group/d">
              <summary className="inline-flex cursor-pointer list-none items-center gap-0.5 rounded px-1 -ml-1 text-[11px] text-slate-400 transition hover:bg-slate-50 hover:text-slate-700">
                Why this matters
                <span className="group-open/d:hidden">›</span>
                <span className="hidden group-open/d:inline">⌄</span>
              </summary>
              <div className="mt-1.5 space-y-1.5">
                <p className="text-xs leading-relaxed text-slate-600">{finding.detail}</p>
                {finding.excerpt ? (
                  <p className="border-l-2 border-amber-300 bg-amber-50/60 px-2.5 py-1.5 text-xs text-slate-700">
                    &ldquo;{finding.excerpt}&rdquo;
                  </p>
                ) : null}
                {finding.rule ? (
                  <p className="text-[11px] leading-relaxed text-slate-500">
                    {finding.rule.guidance}{" "}
                    <span className="font-mono text-slate-400">({finding.rule.citation})</span>
                  </p>
                ) : null}
              </div>
            </details>

            <details className="group/r">
              <summary className="inline-flex cursor-pointer list-none items-center gap-0.5 rounded px-1 -ml-1 text-[11px] text-slate-400 transition hover:bg-slate-50 hover:text-slate-700">
                {replies ? `${replies} repl${replies === 1 ? "y" : "ies"}` : "Reply about this"}
                <span className="group-open/r:hidden">›</span>
                <span className="hidden group-open/r:inline">⌄</span>
              </summary>
              <div className="mt-1.5">
                {replies ? (
                  <ul className="mb-2 space-y-1.5">
                    {finding.comments.map((c) => {
                      const fromUs = c.author.role !== "PARTNER";
                      return (
                        <li key={c.id} className={`rounded px-2.5 py-1.5 ${fromUs ? "bg-slate-50" : "bg-sky-50/70"}`}>
                          <span className="text-[10px] font-medium text-slate-500">
                            {fromUs ? c.author.name ?? "ClearPath" : "You"} · {relativeTime(c.createdAt)}
                          </span>
                          <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700">{c.body}</p>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                <form action={commentViaLink.bind(null, token)} className="flex gap-1.5">
                  <input type="hidden" name="findingId" value={finding.id} />
                  <input type="hidden" name="requestId" value={crypto.randomUUID()} />
                  <input
                    name="body"
                    required
                    placeholder="Reply about this one…"
                    className="min-w-0 flex-1 rounded border border-slate-200 px-2 py-1 text-xs outline-none focus:border-slate-900"
                  />
                  <button
                    type="submit"
                    className="shrink-0 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Send
                  </button>
                </form>
              </div>
            </details>
          </div>
        </div>
      </div>
    </li>
  );
}

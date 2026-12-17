import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Per-page orientation.
 *
 * Added after watching someone open the queue and say "I don't understand what
 * I'm supposed to be doing here." The app assumed its reader already knew what
 * a compliance reviewer does, which is true of the eventual user and false of
 * everyone seeing it for the first time.
 *
 * It is a <details> element, open by default and collapsible, with no state
 * stored anywhere. A persisted dismissal would mean someone's second visit is
 * silently different from their first, and for a tool being evaluated that is
 * the wrong default — but it still folds away in one click once you know the
 * page.
 */
export function Explainer({
  title,
  children,
  steps,
}: {
  title: string;
  children: ReactNode;
  steps?: { label: string; body: string; href?: string }[];
}) {
  return (
    <details open className="group rounded-lg border border-sky-200 bg-sky-50/60">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5">
        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-sky-600 text-[10px] font-bold text-white">
          ?
        </span>
        <span className="text-xs font-semibold text-sky-900">{title}</span>
        <span className="ml-auto text-[11px] text-sky-700 group-open:hidden">Show</span>
        <span className="ml-auto hidden text-[11px] text-sky-700 group-open:inline">Hide</span>
      </summary>
      <div className="px-4 pb-3.5 pt-0.5">
        <div className="max-w-3xl text-xs leading-relaxed text-sky-900/80">{children}</div>
        {steps ? (
          <ol className="mt-3 grid gap-2 sm:grid-cols-3">
            {steps.map((s, i) => (
              <li key={s.label} className="rounded-md bg-white/70 px-3 py-2 ring-1 ring-inset ring-sky-200">
                <div className="flex items-center gap-1.5">
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-sky-600 text-[10px] font-bold text-white">
                    {i + 1}
                  </span>
                  <span className="text-xs font-semibold text-sky-900">
                    {s.href ? (
                      <Link href={s.href} className="underline underline-offset-2">{s.label}</Link>
                    ) : (
                      s.label
                    )}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-snug text-sky-900/75">{s.body}</p>
              </li>
            ))}
          </ol>
        ) : null}
      </div>
    </details>
  );
}

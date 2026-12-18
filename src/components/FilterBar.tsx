import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Notion-style filter toolbar.
 *
 * The previous version rendered every value of every facet inline — about
 * twenty-five clickable words stacked in a block. That is not a filter UI, it
 * is a tag cloud: the full option space is always on screen whether or not you
 * want it, and nothing distinguishes "available" from "applied".
 *
 * This inverts it. Resting state is a search box and two quiet buttons.
 * Options live behind a popover, and what is currently applied shows as chips.
 * You only see the option space when you ask for it.
 *
 * Built on <details>/<summary> so it works without client JS. The trade is that
 * popovers do not close when you click elsewhere on the page — acceptable for
 * a menu you close by picking something.
 */

export function Popover({
  label,
  count,
  children,
  align = "left",
}: {
  label: string;
  count?: number;
  children: ReactNode;
  align?: "left" | "right";
}) {
  return (
    <details className="group/pop relative">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:text-slate-900 group-open/pop:border-slate-400 group-open/pop:text-slate-900">
        {label}
        {count ? (
          <span className="rounded bg-slate-900 px-1 text-[10px] font-semibold text-white">{count}</span>
        ) : null}
        <span className="text-slate-400 transition group-open/pop:rotate-180">⌄</span>
      </summary>
      <div
        className={`absolute top-full z-40 mt-1 max-h-[22rem] w-60 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg ${
          align === "right" ? "right-0" : "left-0"
        }`}
      >
        {children}
      </div>
    </details>
  );
}

export function MenuGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-b border-slate-100 py-1 last:border-0">
      <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</div>
      {children}
    </div>
  );
}

export function MenuItem({
  href,
  on,
  children,
}: {
  href: string;
  on?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="flex items-center gap-2 px-3 py-1.5 text-xs text-slate-700 transition hover:bg-slate-50"
    >
      <span
        className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border text-[9px] ${
          on ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300"
        }`}
      >
        {on ? "✓" : ""}
      </span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </Link>
  );
}

/** An applied filter. Clicking it removes that one. */
export function FilterChip({
  field,
  value,
  href,
}: {
  field: string;
  value: string;
  href: string;
}) {
  return (
    <Link
      href={href}
      className="group inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white py-0.5 pl-2 pr-1.5 text-[11px] transition hover:border-slate-300"
    >
      <span className="text-slate-400">{field}</span>
      <span className="font-medium text-slate-800">{value}</span>
      <span className="text-slate-300 transition group-hover:text-rose-600">×</span>
    </Link>
  );
}

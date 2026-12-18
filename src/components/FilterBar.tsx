"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Notion-style filter toolbar.
 *
 * The first version rendered every value of every facet inline — about
 * twenty-five clickable words with nothing distinguishing "available" from
 * "applied". This inverts it: resting state is a search box and three quiet
 * buttons, options live behind popovers, and what is applied shows as chips.
 *
 * The second version built those popovers on <details>/<summary> to avoid
 * client JS. That trade did not hold: two menus could sit open on top of each
 * other, and neither closed when you clicked away, which is exactly the
 * behaviour a popover exists to avoid. It is now a small client component with
 * outside-click and Escape handling. The right amount of JS here is not zero.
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
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    // Capture phase, so a click on another trigger closes this one before that
    // trigger toggles itself open — otherwise both end up visible.
    document.addEventListener("mousedown", onPointer, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
          open
            ? "border-slate-400 bg-white text-slate-900"
            : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
        }`}
      >
        {label}
        {count ? (
          <span className="rounded bg-slate-900 px-1 text-[10px] font-semibold text-white">{count}</span>
        ) : null}
        <span className={`text-slate-400 transition ${open ? "rotate-180" : ""}`}>⌄</span>
      </button>

      {open ? (
        <div
          className={`absolute top-full z-40 mt-1 max-h-[22rem] w-60 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {children}
        </div>
      ) : null}
    </div>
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

export function MenuItem({ href, on, children }: { href: string; on?: boolean; children: ReactNode }) {
  return (
    <Link href={href} className="flex items-center gap-2 px-3 py-1.5 text-xs text-slate-700 transition hover:bg-slate-50">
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

export function MenuLink({ href, title, hint }: { href: string; title: string; hint: string }) {
  return (
    <Link href={href} className="block px-3 py-1.5 transition hover:bg-slate-50">
      <span className="block text-xs font-medium text-slate-800">{title}</span>
      <span className="block text-[10px] text-slate-400">{hint}</span>
    </Link>
  );
}

export function FilterChip({ field, value, href }: { field: string; value: string; href: string }) {
  return (
    <Link
      href={href}
      className="group inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white py-0.5 pl-2 pr-1.5 text-[11px] transition hover:border-slate-300"
    >
      {field ? <span className="text-slate-400">{field}</span> : null}
      <span className="font-medium text-slate-800">{value}</span>
      <span className="text-slate-300 transition group-hover:text-rose-600">×</span>
    </Link>
  );
}

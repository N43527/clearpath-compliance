import type { ReactNode } from "react";

/**
 * Hover detail.
 *
 * Added because the queue showed a risk number and a findings count with no
 * way to learn what either meant short of opening the submission — and opening
 * it dumps the entire review on you. A reviewer scanning a queue needs to know
 * "is this worth opening" without paying the cost of opening it.
 *
 * CSS-only, no JS, no portal. The trade is that it clips inside a horizontally
 * scrolling container, so the queue table only scrolls below the lg breakpoint
 * where the tooltip would be unusable anyway.
 */
export function Tooltip({
  children,
  content,
  align = "left",
}: {
  children: ReactNode;
  content: ReactNode;
  align?: "left" | "right";
}) {
  return (
    <span className="group/tt relative inline-flex">
      <span className="cursor-help border-b border-dotted border-slate-300">{children}</span>
      <span
        role="tooltip"
        className={`pointer-events-none absolute bottom-full z-50 mb-1.5 hidden w-72 rounded-lg border border-slate-200 bg-white p-3 text-left shadow-lg group-hover/tt:block ${
          align === "right" ? "right-0" : "left-0"
        }`}
      >
        {content}
      </span>
    </span>
  );
}

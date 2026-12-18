import type { ReactNode } from "react";

/**
 * Hover detail.
 *
 * Added because the queue showed a risk number and a findings count with no way
 * to learn what either meant short of opening the submission — and opening it
 * dumps the entire review on you. A reviewer scanning a queue needs to know "is
 * this worth opening" without paying the cost of opening it.
 *
 * Two things the first version got wrong, both of which made the panel
 * unusable: it had `pointer-events-none`, so nothing inside could be clicked,
 * and it was offset with a margin, which left a dead gap that dismissed the
 * panel as soon as you moved the cursor toward it. The offset is now padding on
 * a wrapper that is itself part of the hover target, so the trigger and the
 * panel form one continuous hoverable region.
 */
export function Tooltip({
  children,
  content,
  align = "left",
  side = "top",
}: {
  children: ReactNode;
  content: ReactNode;
  align?: "left" | "right";
  /**
   * "top" floats above the trigger. Fine for a toolbar, wrong inside a table:
   * the panel then covers the rows above, which are exactly the rows you were
   * about to hover next. "right" opens beside the trigger instead, leaving the
   * column it belongs to clear.
   */
  side?: "top" | "right";
}) {
  // Anchored to the top of the trigger rather than centred on it. Centring a
  // tall panel in a table row means it spills equally over the row above and
  // the row below; growing downward from the top edge keeps the rows you have
  // already scanned clear.
  const position =
    side === "right"
      ? "left-full top-0 -mt-1 pl-2"
      : `bottom-full pb-2 ${align === "right" ? "right-0" : "left-0"}`;

  return (
    <span className="group/tt relative inline-flex">
      <span className="cursor-help border-b border-dotted border-slate-300">{children}</span>
      {/* The offset is padding on this wrapper rather than a margin, so the
          trigger and the panel form one continuous hover region with no dead
          gap that dismisses the panel as you move toward it. */}
      <span className={`absolute z-50 hidden group-hover/tt:block ${position}`}>
        <span
          role="tooltip"
          className="block w-64 rounded-lg border border-slate-200 bg-white p-2.5 text-left shadow-lg"
        >
          {content}
        </span>
      </span>
    </span>
  );
}

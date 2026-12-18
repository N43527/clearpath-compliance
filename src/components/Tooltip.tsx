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
}: {
  children: ReactNode;
  content: ReactNode;
  align?: "left" | "right";
}) {
  return (
    <span className="group/tt relative inline-flex">
      <span className="cursor-help border-b border-dotted border-slate-300">{children}</span>
      {/* The wrapper carries the offset as padding so there is no dead zone
          between the trigger and the panel. */}
      <span
        className={`absolute bottom-full z-50 hidden pb-2 group-hover/tt:block ${
          align === "right" ? "right-0" : "left-0"
        }`}
      >
        <span
          role="tooltip"
          className="block w-72 rounded-lg border border-slate-200 bg-white p-3 text-left shadow-lg"
        >
          {content}
        </span>
      </span>
    </span>
  );
}

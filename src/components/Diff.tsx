import { diffStats, diffWords } from "@/lib/diff";

/**
 * Renders a field's change between two versions. When there is no previous
 * version, or nothing changed, it falls back to showing the text plainly —
 * a diff view of an unchanged field is just noise with colours.
 */
export function FieldDiff({
  before,
  after,
  empty = "None provided",
}: {
  before: string | null | undefined;
  after: string | null | undefined;
  empty?: string;
}) {
  const a = after ?? "";
  if (before === undefined || before === null) {
    return a ? <span className="whitespace-pre-wrap">{a}</span> : <span className="text-rose-600">{empty}</span>;
  }

  const parts = diffWords(before, a);
  const stats = diffStats(parts);
  if (!stats.changed) {
    return a ? <span className="whitespace-pre-wrap">{a}</span> : <span className="text-rose-600">{empty}</span>;
  }

  return (
    <span className="whitespace-pre-wrap">
      {parts.map((p, i) =>
        p.type === "added" ? (
          <mark key={i} className="rounded bg-emerald-100 text-emerald-900 decoration-clone">
            {p.text}
          </mark>
        ) : p.type === "removed" ? (
          <del key={i} className="rounded bg-rose-100 text-rose-900/70 decoration-clone">
            {p.text}
          </del>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </span>
  );
}

export function DiffBadge({ before, after }: { before: string | null | undefined; after: string | null | undefined }) {
  if (before === undefined || before === null) return null;
  const stats = diffStats(diffWords(before, after ?? ""));
  if (!stats.changed) return <span className="text-[11px] text-slate-400">unchanged</span>;
  return (
    <span className="text-[11px] font-medium tabular-nums">
      <span className="text-emerald-600">+{stats.added}</span>{" "}
      <span className="text-rose-600">−{stats.removed}</span>
    </span>
  );
}

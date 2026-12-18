/**
 * Word-level diff between two versions of a creative.
 *
 * Reviewing a revision in the old process meant re-reading the whole ad to find
 * what moved. The point of versioning is that you should only have to read the
 * change — so the second review of a submission costs a fraction of the first.
 *
 * Standard LCS over whitespace-delimited tokens. Copy is short enough that the
 * O(n·m) table is irrelevant, and token-level granularity reads better than
 * character-level for prose: "8.99%" changing to "8.99% APR" should show as one
 * word added, not three characters.
 */

export type DiffPart = { type: "same" | "added" | "removed"; text: string };

export function diffWords(before: string, after: string): DiffPart[] {
  const a = tokenize(before);
  const b = tokenize(after);

  // lcs[i][j] = length of the longest common subsequence of a[i:] and b[j:]
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  const out: DiffPart[] = [];
  const push = (type: DiffPart["type"], text: string) => {
    const last = out[out.length - 1];
    if (last && last.type === type) last.text += text;
    else out.push({ type, text });
  };

  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push("same", a[i]);
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      push("removed", a[i]);
      i++;
    } else {
      push("added", b[j]);
      j++;
    }
  }
  while (i < a.length) push("removed", a[i++]);
  while (j < b.length) push("added", b[j++]);

  return out;
}

/** Keep the whitespace attached so reassembled text preserves its shape. */
function tokenize(s: string): string[] {
  return s.match(/\S+\s*/g) ?? [];
}

export function diffStats(parts: DiffPart[]): { added: number; removed: number; changed: boolean } {
  const count = (t: DiffPart["type"]) =>
    parts.filter((p) => p.type === t).reduce((n, p) => n + (p.text.trim().split(/\s+/).filter(Boolean).length), 0);
  const added = count("added");
  const removed = count("removed");
  return { added, removed, changed: added > 0 || removed > 0 };
}

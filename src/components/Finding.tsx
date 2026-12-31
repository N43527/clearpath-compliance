import { FormButton } from "@/components/FormButton";
import { SEVERITY_CLASS, SOURCE_LABEL } from "@/lib/format";
import { setFindingStatus } from "@/lib/actions";
import { FindingEditor } from "@/components/FindingEditor";
import { addComment } from "@/lib/actions";
import { relativeTime } from "@/lib/format";
import type { Finding as FindingModel, Rule } from "@prisma/client";

/**
 * One finding, collapsed by default.
 *
 * Every finding carries a detail paragraph, the offending excerpt and a
 * suggested rewrite. Rendering all of that for six findings produced a page you
 * had to scroll past rather than read. Triage is a scanning task first — which
 * of these matter — and only then a reading task, so the row shows severity,
 * title, source and citation, and opens on click.
 *
 * Blockers start open: they are the ones that stop the submission shipping, so
 * hiding them behind an interaction is the wrong default.
 */
export function FindingRow({
  finding,
  actionable,
  submissionId,
}: {
  finding: FindingModel & {
    rule: Rule | null;
    comments?: { id: string; body: string; createdAt: Date; author: { name: string | null; role: string } }[];
  };
  actionable: boolean;
  submissionId: string;
}) {
  const f = finding;
  const dim = f.status === "DISMISSED" || f.status === "RESOLVED";

  // Settled findings are de-emphasised, not faded out. Blanket opacity drops
  // body text to roughly 2:1 contrast — under the 4.5:1 floor and genuinely
  // hard to read — which punishes anyone who wants to know what was dismissed
  // and why. The signal comes from a label and a tinted rail instead, and the
  // text stays legible.
  return (
    <details
      open={f.severity === "BLOCKER" && f.status === "OPEN"}
      className={`group border-b border-slate-100 last:border-0 ${
        dim ? "border-l-2 border-l-slate-300 bg-slate-50/60" : ""
      }`}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2.5 px-5 py-2.5 hover:bg-slate-50">
        <span
          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded text-[9px] font-bold ${
            dim ? "bg-slate-200 text-slate-500" : SEVERITY_CLASS[f.severity]
          }`}
          title={f.severity}
        >
          {f.severity[0]}
        </span>
        <span className={`min-w-0 flex-1 truncate text-sm ${dim ? "text-slate-500" : "text-slate-800"}`}>
          {f.title}
        </span>
        {/* "Accepted" was the enum name leaking into the interface: it reads as
            "the ad was accepted", which is close to the opposite of what it
            means — that the reviewer agrees the finding is real. And on a
            finding the reviewer wrote themselves it says nothing at all, so
            it is hidden there. */}
        {f.status !== "OPEN" && !(f.status === "ACCEPTED" && f.source === "REVIEWER") ? (
          <span
            title={
              f.status === "DISMISSED"
                ? "A reviewer judged this a false positive. The partner does not see it."
                : f.status === "RESOLVED"
                  ? "Addressed in a later version."
                  : "A reviewer agrees this is a real issue. The partner sees it."
            }
            className={`shrink-0 rounded px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide ring-1 ring-inset ${
              f.status === "DISMISSED"
                ? "bg-slate-200 text-slate-600 ring-slate-300"
                : f.status === "RESOLVED"
                  ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                  : "bg-sky-50 text-sky-700 ring-sky-200"
            }`}
          >
            {f.status === "ACCEPTED" ? "confirmed" : f.status === "RESOLVED" ? "fixed" : "dismissed"}
          </span>
        ) : null}
        {f.comments?.length ? (
          <span className="shrink-0 text-[10px] text-sky-600">{f.comments.length} 💬</span>
        ) : null}
        <span className="shrink-0 font-mono text-[10px] text-slate-400">
          {f.rule?.citation ?? SOURCE_LABEL[f.source]}
        </span>
        <span className="shrink-0 text-slate-300 transition group-open:rotate-90">›</span>
      </summary>

      <div className="space-y-2 px-5 pb-4 pl-[42px]">
        <p className="text-[11px] text-slate-500">
          {SOURCE_LABEL[f.source]}
          {f.rule ? ` · ${f.rule.code}` : ""}
        </p>
        <p className="text-sm leading-relaxed text-slate-600">{f.detail}</p>

        {f.excerpt ? (
          <p className="border-l-2 border-amber-300 bg-amber-50/50 px-2.5 py-1.5 text-xs text-slate-700">
            {f.excerpt}
          </p>
        ) : null}

        {f.suggestion ? (
          <p className="rounded bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">
            <span className="font-medium text-slate-700">Fix: </span>
            {f.suggestion}
          </p>
        ) : null}

        {f.editedAt ? (
          <p className="text-[10px] text-slate-400">Reworded by a reviewer before sending.</p>
        ) : null}

        {/* Replies from the partner about this specific item. */}
        {f.comments?.length ? (
          <ul className="space-y-1.5">
            {f.comments.map((c) => {
              const fromPartner = c.author.role === "PARTNER";
              return (
                <li key={c.id} className={`rounded px-2.5 py-1.5 ${fromPartner ? "bg-sky-50" : "bg-slate-50"}`}>
                  <span className="text-[10px] font-medium text-slate-500">
                    {fromPartner ? "Partner" : c.author.name ?? "Reviewer"} · {relativeTime(c.createdAt)}
                  </span>
                  <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700">{c.body}</p>
                </li>
              );
            })}
          </ul>
        ) : null}

        {actionable ? (
          <form action={addComment.bind(null, submissionId)} className="flex gap-1.5">
            <input type="hidden" name="findingId" value={f.id} />
            {/* Idempotency key, fixed for this render. A double click replays
                it and the duplicate insert is refused; revalidatePath re-renders
                with a fresh one, so a genuine second comment is never blocked. */}
            <input type="hidden" name="requestId" value={crypto.randomUUID()} />
            <input
              name="body"
              required
              placeholder="Reply to the partner about this item…"
              className="min-w-0 flex-1 rounded border border-slate-200 px-2 py-1 text-xs outline-none focus:border-slate-900"
            />
            <FormButton variant="secondary" pendingLabel="…" className="shrink-0 !px-2 !py-1 !text-[11px]">
              Send
            </FormButton>
          </form>
        ) : null}

        {actionable ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {f.status !== "ACCEPTED" ? (
              <form action={setFindingStatus.bind(null, f.id, "ACCEPTED", undefined)}>
                <FormButton variant="secondary" pendingLabel="…" className="!px-2 !py-0.5 !text-[11px]">
                  Confirm
                </FormButton>
              </form>
            ) : null}
            {f.status !== "DISMISSED" ? (
              <form
                action={setFindingStatus.bind(null, f.id, "DISMISSED", "Reviewer judged this a false positive")}
              >
                <FormButton variant="ghost" pendingLabel="…" className="!px-2 !py-0.5 !text-[11px]">
                  False positive
                </FormButton>
              </form>
            ) : (
              <form action={setFindingStatus.bind(null, f.id, "OPEN", undefined)}>
                <FormButton variant="secondary" pendingLabel="…" className="!px-2 !py-0.5 !text-[11px]">
                  Reopen
                </FormButton>
              </form>
            )}
            <FindingEditor finding={f} />
            <span
              className={`ml-auto text-[10px] font-medium ${
                f.status === "DISMISSED" ? "text-slate-600" : "text-emerald-700"
              }`}
            >
              {f.status === "DISMISSED" ? "Hidden from the partner" : "Visible to the partner"}
            </span>
          </div>
        ) : null}
      </div>
    </details>
  );
}

import { Button } from "@/components/ui";
import { SEVERITY_CLASS, SOURCE_LABEL } from "@/lib/format";
import { setFindingStatus } from "@/lib/actions";
import { FindingEditor } from "@/components/FindingEditor";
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
}: {
  finding: FindingModel & { rule: Rule | null };
  actionable: boolean;
}) {
  const f = finding;
  const dim = f.status === "DISMISSED" || f.status === "RESOLVED";

  return (
    <details
      open={f.severity === "BLOCKER" && f.status === "OPEN"}
      className={`group border-b border-slate-100 last:border-0 ${dim ? "opacity-50" : ""}`}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2.5 px-5 py-2.5 hover:bg-slate-50">
        <span
          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded text-[9px] font-bold ${SEVERITY_CLASS[f.severity]}`}
          title={f.severity}
        >
          {f.severity[0]}
        </span>
        <span className="min-w-0 flex-1 truncate text-sm text-slate-800">{f.title}</span>
        {f.status !== "OPEN" ? (
          <span className="shrink-0 text-[10px] uppercase tracking-wide text-slate-400">
            {f.status.toLowerCase()}
          </span>
        ) : null}
        <span className="shrink-0 font-mono text-[10px] text-slate-400">
          {f.rule?.citation ?? SOURCE_LABEL[f.source]}
        </span>
        <span className="shrink-0 text-slate-300 transition group-open:rotate-90">›</span>
      </summary>

      <div className="space-y-2 px-5 pb-4 pl-[42px]">
        <p className="text-[11px] text-slate-400">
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

        {actionable ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {f.status !== "ACCEPTED" ? (
              <form action={setFindingStatus.bind(null, f.id, "ACCEPTED", undefined)}>
                <Button type="submit" variant="secondary" className="!px-2 !py-0.5 !text-[11px]">
                  Accept
                </Button>
              </form>
            ) : null}
            {f.status !== "DISMISSED" ? (
              <form
                action={setFindingStatus.bind(null, f.id, "DISMISSED", "Reviewer judged this a false positive")}
              >
                <Button type="submit" variant="ghost" className="!px-2 !py-0.5 !text-[11px]">
                  False positive
                </Button>
              </form>
            ) : (
              <form action={setFindingStatus.bind(null, f.id, "OPEN", undefined)}>
                <Button type="submit" variant="ghost" className="!px-2 !py-0.5 !text-[11px]">
                  Reopen
                </Button>
              </form>
            )}
            <FindingEditor finding={f} />
            <span className="ml-auto text-[10px] text-slate-400">
              {f.status === "DISMISSED" ? "Hidden from the partner" : "Visible to the partner"}
            </span>
          </div>
        ) : null}
      </div>
    </details>
  );
}

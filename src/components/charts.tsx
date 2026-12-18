/**
 * Small charts, hand-rolled in SVG.
 *
 * No charting library: the four shapes here are a few dozen lines each, and a
 * dependency would cost more in bundle size than it saves in code.
 *
 * Each chart exists to inform a decision a compliance manager can actually
 * take — hire, re-prioritise, fix a rule at source, or call a partner. A chart
 * that does not change one of those is decoration, and decoration on an
 * analytics page is worse than nothing because it dilutes the parts that do
 * matter.
 *
 * Deliberately no pie charts. A pie reads part-of-a-whole and nothing here is
 * naturally that, and humans compare angles far worse than lengths — the one
 * candidate (finding source) is clearer as a single stacked bar.
 */

export function ChartFrame({
  title,
  insight,
  children,
}: {
  title: string;
  insight: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-5 py-4">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{insight}</p>
      <div className="mt-3">{children}</div>
    </div>
  );
}

/** Submitted against decided, per day. Answers: are we keeping up with intake? */
export function ThroughputChart({
  days,
}: {
  days: { label: string; submitted: number; decided: number }[];
}) {
  const max = Math.max(1, ...days.flatMap((d) => [d.submitted, d.decided]));
  return (
    <div>
      {/* Percentage heights need an ancestor with a definite height all the way
          down. The column div had none, so `h-full` on the bar wrapper resolved
          to auto and every bar rendered at zero — a chart that looked like it
          had no data when it had plenty. */}
      <div className="flex items-end gap-2" style={{ height: 112 }}>
        {days.map((d) => (
          <div key={d.label} className="flex h-full min-w-0 flex-1 flex-col items-center gap-1">
            <div className="flex min-h-0 w-full flex-1 items-end justify-center gap-1">
              <div
                title={`${d.submitted} submitted`}
                className="w-1/2 rounded-t bg-sky-400"
                style={{ height: `${Math.max(d.submitted ? 4 : 0, (d.submitted / max) * 100)}%` }}
              />
              <div
                title={`${d.decided} decided`}
                className="w-1/2 rounded-t bg-emerald-500"
                style={{ height: `${Math.max(d.decided ? 4 : 0, (d.decided / max) * 100)}%` }}
              />
            </div>
            <span className="truncate text-[9px] text-slate-400">
              {d.label}
              {d.submitted || d.decided ? (
                <span className="ml-0.5 tabular-nums text-slate-500">
                  {d.submitted}/{d.decided}
                </span>
              ) : null}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-3 text-[10px] text-slate-500">
        <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-sky-400" /> submitted</span>
        <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-emerald-500" /> decided</span>
      </div>
    </div>
  );
}

/**
 * Waiting against working. Answers: is the delay a staffing problem or a
 * tooling one? They have different fixes and a single cycle-time number hides
 * which you have.
 */
export function TimeSplitChart({ waitingH, workingH }: { waitingH: number; workingH: number }) {
  const total = Math.max(0.01, waitingH + workingH);
  const wPct = (waitingH / total) * 100;
  const fmt = (h: number) => (h < 1 ? `${Math.round(h * 60)}m` : `${h.toFixed(1)}h`);

  return (
    <div>
      {/* The numbers are printed, not written inside the bars. A segment is
          only wide enough to hold its label when it is the large one, so the
          figure you most want — how long work sits waiting — was the one that
          disappeared. */}
      <div className="mb-2 flex items-baseline justify-between gap-4">
        <span className="text-sm">
          <span className="tnum font-semibold text-amber-700">{fmt(waitingH)}</span>{" "}
          <span className="text-xs text-slate-500">waiting for a human</span>
        </span>
        <span className="text-sm">
          <span className="tnum font-semibold text-slate-700">{fmt(workingH)}</span>{" "}
          <span className="text-xs text-slate-500">under review</span>
        </span>
      </div>

      <div className="flex h-5 overflow-hidden rounded-md">
        <div className="bg-amber-400" style={{ width: `${wPct}%` }} />
        <div className="bg-slate-700" style={{ width: `${100 - wPct}%` }} />
      </div>

      <div className="mt-1.5 flex justify-between text-[10px]">
        <span className="text-amber-700">
          <span className="font-semibold">{Math.round(wPct)}%</span> &mdash; routing and staffing
        </span>
        <span className="text-slate-500">
          <span className="tnum font-medium text-slate-700">{fmt(total)}</span> total
        </span>
        <span className="text-slate-600">
          <span className="font-semibold">{Math.round(100 - wPct)}%</span> &mdash; tooling
        </span>
      </div>
    </div>
  );
}

/**
 * How many versions it took to clear. Answers: how much rework are we
 * creating, and is the pre-screen actually preventing round trips?
 */
export function RoundsChart({ buckets }: { buckets: { label: string; count: number; hint: string }[] }) {
  const total = Math.max(1, buckets.reduce((n, b) => n + b.count, 0));
  const tone = ["bg-emerald-500", "bg-amber-400", "bg-rose-500"];
  return (
    <ul className="space-y-1.5">
      {buckets.map((b, i) => (
        <li key={b.label} className="flex items-center gap-2">
          <span className="w-24 shrink-0 text-[11px] text-slate-600">{b.label}</span>
          <div className="h-4 flex-1 overflow-hidden rounded bg-slate-100">
            <div
              className={`h-full rounded ${tone[i] ?? "bg-slate-400"}`}
              style={{ width: `${(b.count / total) * 100}%` }}
              title={b.hint}
            />
          </div>
          <span className="tnum w-14 shrink-0 text-right text-[11px] text-slate-500">
            {b.count} · {Math.round((b.count / total) * 100)}%
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Findings per submission, by partner. Answers: which partner is worth a
 * conversation? One bad affiliate consumes more reviewer time than a dozen
 * clean ones, and that is a relationship problem, not a queue problem.
 */
export function PartnerQualityChart({
  partners,
}: {
  partners: { name: string; perSubmission: number; submissions: number; trust: number }[];
}) {
  const max = Math.max(1, ...partners.map((p) => p.perSubmission));
  return (
    <ul className="space-y-2">
      {partners.map((p) => (
        <li key={p.name}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="min-w-0 truncate text-[11px] text-slate-700">{p.name}</span>
            <span className="tnum shrink-0 text-[11px] text-slate-500">
              {p.perSubmission.toFixed(1)} per ad
              <span className="text-slate-400"> · {p.submissions} ads</span>
            </span>
          </div>
          <div className="mt-0.5 h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full ${
                p.perSubmission >= 4 ? "bg-rose-500" : p.perSubmission >= 2 ? "bg-amber-400" : "bg-emerald-500"
              }`}
              style={{ width: `${(p.perSubmission / max) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Where findings come from. One stacked bar, because three parts of a whole
 *  is exactly the case a pie handles worse than a line. */
export function SourceSplitChart({ rule, ai, reviewer }: { rule: number; ai: number; reviewer: number }) {
  const total = Math.max(1, rule + ai + reviewer);
  const seg = [
    { n: rule, cls: "bg-sky-500", label: "rules" },
    { n: ai, cls: "bg-violet-500", label: "AI" },
    { n: reviewer, cls: "bg-slate-500", label: "reviewers" },
  ];
  return (
    <div>
      <div className="flex h-5 overflow-hidden rounded">
        {seg.map((s) => (
          <div key={s.label} className={s.cls} style={{ width: `${(s.n / total) * 100}%` }} title={`${s.n} from ${s.label}`} />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-3 text-[10px] text-slate-500">
        {seg.map((s) => (
          <span key={s.label} className="flex items-center gap-1">
            <i className={`h-2 w-2 rounded-sm ${s.cls}`} />
            {s.n} {s.label}
          </span>
        ))}
      </div>
    </div>
  );
}

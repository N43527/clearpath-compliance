import Link from "next/link";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Metric } from "@/components/ui";
import { CHANNEL_LABEL, PRODUCT_LABEL, SEVERITY_CLASS } from "@/lib/format";
import { SEVERITY_ORDER } from "@/lib/rules";
import type { Channel, ProductType } from "@prisma/client";

export const dynamic = "force-dynamic";

/**
 * The published rule library.
 *
 * Public on purpose, and the only page written for both audiences. Most
 * rejected affiliate copy is not malicious — the partner did not know an
 * advertised rate has to be stated as an APR. Publishing the rules with their
 * citations moves the work left: the partner fixes it before submitting and no
 * reviewer ever sees it, which is throughput that costs zero reviewer time.
 *
 * Two consequences of that audience:
 *
 *   The language is the partner's, not the compliance team's. Anyone arriving
 *   here from an ad they are trying to fix should not have to decode
 *   "creative" or "pre-screen".
 *
 *   The operational statistics — how often a rule fires, how often a reviewer
 *   overrode it — are staff-only. A high override rate tells a compliance lead
 *   a rule needs rewriting; to a partner it reads as "this one is negotiable",
 *   which is the opposite of useful.
 */
export default async function Rules({
  searchParams,
}: {
  searchParams: Promise<{ code?: string; product?: string; channel?: string; q?: string }>;
}) {
  const session = await auth();
  const isStaff = Boolean(session?.user && session.user.role !== "PARTNER");

  const sp = await searchParams;
  const code = sp.code;
  const product = sp.product as ProductType | undefined;
  const channel = sp.channel as Channel | undefined;
  const query = sp.q?.trim().toLowerCase() ?? "";

  const [allRules, findingStats] = await Promise.all([
    prisma.rule.findMany({ orderBy: { code: "asc" } }),
    isStaff
      ? prisma.finding.groupBy({ by: ["ruleId", "status"], _count: true })
      : Promise.resolve([] as { ruleId: string | null; status: string; _count: number }[]),
  ]);

  const stats = new Map<string, { fired: number; dismissed: number }>();
  for (const f of findingStats) {
    if (!f.ruleId) continue;
    const cur = stats.get(f.ruleId) ?? { fired: 0, dismissed: 0 };
    cur.fired += f._count;
    if (f.status === "DISMISSED") cur.dismissed += f._count;
    stats.set(f.ruleId, cur);
  }

  const rules = allRules.filter((r) => {
    if (product && !r.productTypes.includes(product)) return false;
    if (channel && !r.channels.includes(channel)) return false;
    if (query && !`${r.title} ${r.code} ${r.guidance} ${r.citation}`.toLowerCase().includes(query)) return false;
    return true;
  });

  const sorted = [...rules].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.code.localeCompare(b.code),
  );

  const filtered = Boolean(product || channel || query);
  const qs = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { product, channel, q: sp.q, ...over };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, String(v));
    const s = p.toString();
    return s ? `/rules?${s}` : "/rules";
  };

  const pill = (on: boolean) =>
    `rounded-md px-2 py-1 text-[11px] font-medium transition ${
      on ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-slate-50"
    }`;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Rule library</h1>
        <p className="mt-0.5 max-w-2xl text-sm text-slate-500">
          Every check we run on an ad before it can go live, with the regulation behind it. An ad that satisfies
          these rarely comes back for a second round.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Metric label="Rules" value={allRules.length} />
        <Metric
          label="Stop an ad"
          value={allRules.filter((r) => r.severity === "BLOCKER").length}
          tone="bad"
          hint="Cannot run until fixed"
        />
        <Metric
          label="Objective"
          value={allRules.filter((r) => r.deterministic).length}
          hint="Wording is there or it is not"
        />
        <Metric
          label="Judgment"
          value={allRules.filter((r) => !r.deterministic).length}
          hint="About the impression it leaves"
        />
      </div>

      {/* Twenty-one rules is too many to scan when you are holding one ad and
          want to know what applies to it. Product and channel are the two
          facts that decide that, so they are the two filters. */}
      <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
        <form method="GET" className="mb-2.5">
          {product ? <input type="hidden" name="product" value={product} /> : null}
          {channel ? <input type="hidden" name="channel" value={channel} /> : null}
          <input
            name="q"
            defaultValue={sp.q ?? ""}
            placeholder="Search rules — APR, disclosure, unsubscribe…"
            className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-slate-400"
          />
        </form>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="w-14 text-[10px] uppercase tracking-wide text-slate-400">Product</span>
          <Link href={qs({ product: undefined })} className={pill(!product)}>Any</Link>
          {Object.entries(PRODUCT_LABEL).map(([v, l]) => (
            <Link key={v} href={qs({ product: product === v ? undefined : v })} className={pill(product === v)}>
              {l}
            </Link>
          ))}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span className="w-14 text-[10px] uppercase tracking-wide text-slate-400">Channel</span>
          <Link href={qs({ channel: undefined })} className={pill(!channel)}>Any</Link>
          {Object.entries(CHANNEL_LABEL).map(([v, l]) => (
            <Link key={v} href={qs({ channel: channel === v ? undefined : v })} className={pill(channel === v)}>
              {l}
            </Link>
          ))}
        </div>

        {filtered ? (
          <p className="mt-2.5 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
            {sorted.length} of {allRules.length} rules apply ·{" "}
            <Link href="/rules" className="underline underline-offset-2 hover:text-slate-900">
              show all
            </Link>
          </p>
        ) : null}
      </div>

      {sorted.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-white px-5 py-10 text-center text-sm text-slate-500">
          No rule matches that.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {sorted.map((r) => {
            const st = stats.get(r.id);
            const overrideRate = st && st.fired > 1 ? Math.round((st.dismissed / st.fired) * 100) : null;
            return (
              <li
                key={r.id}
                id={r.code}
                className={`scroll-mt-20 px-5 py-4 ${
                  code === r.code ? "bg-amber-50 ring-1 ring-inset ring-amber-200" : ""
                }`}
              >
                <div className="flex items-start gap-3">
                  {/* Fixed width, so every title starts at the same place. */}
                  <span
                    className={`${SEVERITY_CLASS[r.severity]} mt-0.5 inline-flex w-[4.5rem] shrink-0 items-center justify-center rounded px-1.5 py-0.5 text-[11px] font-medium`}
                  >
                    {r.severity}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-medium text-slate-900">{r.title}</h2>
                      <span
                        className={`rounded px-1.5 py-px text-[10px] font-medium ring-1 ring-inset ${
                          r.deterministic
                            ? "bg-sky-50 text-sky-700 ring-sky-200"
                            : "bg-violet-50 text-violet-700 ring-violet-200"
                        }`}
                        title={
                          r.deterministic
                            ? "Checked exactly: the required wording is either there or it is not."
                            : "A judgment call about the impression the ad leaves."
                        }
                      >
                        {r.deterministic ? "objective" : "judgment"}
                      </span>
                      {isStaff && st ? (
                        <span className="text-[11px] text-slate-400">
                          fired {st.fired}×
                          {overrideRate !== null ? (
                            <span className={overrideRate > 30 ? " text-amber-600" : ""}>
                              {" "}
                              · {overrideRate}% overridden
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                    </div>

                    <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-slate-600">{r.guidance}</p>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[10px] text-slate-400">{r.citation}</span>
                      <span className="text-slate-200">·</span>
                      {r.productTypes.length === 3 ? (
                        <span className="text-[10px] text-slate-400">all products</span>
                      ) : (
                        r.productTypes.map((pt) => (
                          <span key={pt} className="rounded bg-slate-100 px-1.5 py-px text-[10px] text-slate-500">
                            {PRODUCT_LABEL[pt]}
                          </span>
                        ))
                      )}
                      <span className="text-slate-200">·</span>
                      {r.channels.length === 6 ? (
                        <span className="text-[10px] text-slate-400">all channels</span>
                      ) : (
                        r.channels.map((c) => (
                          <span key={c} className="rounded bg-slate-100 px-1.5 py-px text-[10px] text-slate-500">
                            {CHANNEL_LABEL[c]}
                          </span>
                        ))
                      )}
                    </div>
                  </div>

                  <span className="hidden shrink-0 font-mono text-[10px] text-slate-300 sm:block">{r.code}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!session?.user ? (
        <p className="pb-4 text-center text-[11px] leading-relaxed text-slate-400">
          ClearPath Financial · Marketing compliance
          <br />
          These rules apply to every ad about a ClearPath product, including ones a partner publishes on their own
          site.
        </p>
      ) : null}
    </div>
  );
}

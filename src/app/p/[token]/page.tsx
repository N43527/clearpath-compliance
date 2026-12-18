import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { recordUse, resolveShareLink } from "@/lib/shareLinks";
import { commentViaLink, reviseViaLink } from "@/lib/actions";
import { CHANNEL_LABEL, PARTNER_SEVERITY, PRODUCT_LABEL, relativeTime } from "@/lib/format";
import { SEVERITY_ORDER } from "@/lib/rules";

export const dynamic = "force-dynamic";

/**
 * The partner surface.
 *
 * Deliberately not the product the compliance team uses. A partner opens this
 * once or twice after an email. They need to know what is wrong, why, and how
 * to fix it — then send the fix back and say something about it.
 *
 * Layout: the checklist and the editor sit side by side on a wide screen, with
 * the editor sticky. Reading an issue and fixing it are the same action here,
 * and making someone scroll between the two means they fix one, scroll up, lose
 * their place, and miss the third. On narrow screens it stacks, checklist
 * first.
 *
 * No industry language. "Creative" is the correct noun for an ad asset and it
 * is exactly the kind of insider word that makes an outsider feel they are
 * reading someone else's tool.
 */
export default async function PartnerView({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await resolveShareLink(token);

  if (!link.ok) {
    return (
      <div className="mx-auto mt-16 max-w-md px-5 text-center">
        <h1 className="text-lg font-semibold text-slate-900">
          {link.reason === "expired" ? "This link has expired" : "This link is no longer valid"}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          {link.reason === "expired"
            ? "Links last 30 days. Reply to the email you received and we will send a new one."
            : "It may have been replaced by a newer link. Check for a more recent email, or reply to ask for another."}
        </p>
      </div>
    );
  }

  await recordUse(link.linkId);

  const submission = await prisma.submission.findUnique({
    where: { id: link.submissionId },
    include: {
      partner: true,
      comments: {
        where: { internal: false },
        include: { author: { select: { name: true, email: true, role: true } } },
        orderBy: { createdAt: "asc" },
      },
      versions: {
        orderBy: { versionNo: "asc" },
        include: {
          findings: { include: { rule: true } },
          reviews: { include: { reviewer: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 1 },
        },
      },
    },
  });
  if (!submission) notFound();

  const latest = submission.versions[submission.versions.length - 1];
  // Dismissed findings were judged not to be problems. Showing them would be
  // asking the partner for work the reviewer already decided is unnecessary.
  const findings = latest.findings
    .filter((f) => f.status !== "DISMISSED")
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  const blocking = findings.filter((f) => ["BLOCKER", "HIGH"].includes(f.severity));
  const review = latest.reviews[0];
  const approved = submission.status === "APPROVED";
  const awaitingThem = ["CHANGES_REQUESTED", "REJECTED"].includes(submission.status);

  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      <div className="mb-6 flex items-center gap-2 text-xs text-slate-400">
        <span className="flex h-5 w-5 items-center justify-center rounded bg-slate-900 text-[9px] font-bold text-white">
          CP
        </span>
        ClearPath Financial · Marketing compliance
      </div>

      {/* ── Status banner ── */}
      <div
        className={`rounded-xl border px-5 py-4 ${
          approved
            ? "border-emerald-200 bg-emerald-50"
            : awaitingThem
              ? "border-amber-200 bg-amber-50"
              : "border-slate-200 bg-white"
        }`}
      >
        <h1 className="text-base font-semibold text-slate-900">
          {approved
            ? "Approved — you're clear to run this ad"
            : awaitingThem
              ? blocking.length
                ? `${blocking.length} ${blocking.length === 1 ? "thing needs" : "things need"} changing before this ad can run`
                : "A few changes before this ad can run"
              : "We're reviewing this now"}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {approved
            ? "Nothing more to do."
            : awaitingThem
              ? "Work down the list on the left and edit the ad on the right. Nothing is sent until you press the button."
              : "Nothing needed from you yet — we'll be in touch if anything has to change."}
        </p>
        <p className="mt-2 text-xs text-slate-400">
          {submission.title} · {PRODUCT_LABEL[submission.productType]} · {CHANNEL_LABEL[submission.channel]} ·
          submitted {relativeTime(submission.createdAt)}
          {submission.versions.length > 1 ? ` · you have sent ${submission.versions.length - 1} revision(s)` : ""}
        </p>
      </div>

      {review?.notes ? (
        <div className="mt-4 rounded-lg border border-slate-200 bg-white px-4 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Note from {review.reviewer.name ?? "the compliance team"}
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-700">{review.notes}</p>
        </div>
      ) : null}

      {/* ── Two columns: checklist | editor ── */}
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,480px)] lg:items-start">
        {/* Left: what to change */}
        <div>
          <h2 className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            What to change {findings.length ? `· ${findings.length}` : ""}
          </h2>
          {findings.length === 0 ? (
            <p className="rounded-lg border border-slate-200 bg-white px-4 py-6 text-center text-sm text-emerald-700">
              Nothing flagged on this version.
            </p>
          ) : (
            <ol className="space-y-3">
              {findings.map((f, i) => {
                const sev = PARTNER_SEVERITY[f.severity];
                return (
                  <li key={f.id} className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
                    <div className="flex items-baseline gap-2">
                      <span className="text-xs font-semibold text-slate-300">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded px-1.5 py-px text-[10px] font-semibold ${sev.chip}`}>
                            {sev.label}
                          </span>
                          <span className="text-sm font-medium text-slate-900">{f.title}</span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-400">{sev.consequence}</p>

                        <p className="mt-2 text-sm leading-relaxed text-slate-600">{f.detail}</p>

                        {f.excerpt ? (
                          <p className="mt-2 border-l-2 border-amber-300 bg-amber-50/60 px-2.5 py-1.5 text-xs text-slate-700">
                            &ldquo;{f.excerpt}&rdquo;
                          </p>
                        ) : null}

                        {f.suggestion ? (
                          <div className="mt-2 rounded-md bg-emerald-50 px-3 py-2">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                              How to fix it
                            </p>
                            <p className="mt-0.5 text-xs leading-relaxed text-emerald-900">{f.suggestion}</p>
                          </div>
                        ) : null}

                        {/* The rule, shown rather than hidden. A partner who
                            understands why stops making the same mistake. */}
                        {f.rule ? (
                          <div className="mt-2 rounded-md border border-slate-100 bg-slate-50 px-3 py-2">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                              Why this rule exists
                            </p>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">{f.rule.guidance}</p>
                            <p className="mt-1 font-mono text-[10px] text-slate-400">{f.rule.citation}</p>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          {/* ── Conversation ── */}
          <h2 className="mb-2 mt-7 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Conversation
          </h2>
          <div className="rounded-lg border border-slate-200 bg-white">
            {submission.comments.length === 0 ? (
              <p className="px-4 py-4 text-xs text-slate-400">
                Nothing yet. If something here is wrong, or you cannot make a change, say so below — a reviewer
                will see it.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {submission.comments.map((c) => {
                  const fromUs = c.author.role !== "PARTNER";
                  return (
                    <li key={c.id} className={`px-4 py-3 ${fromUs ? "bg-slate-50/60" : ""}`}>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-medium text-slate-700">
                          {fromUs ? (c.author.name ?? "ClearPath compliance") : "You"}
                        </span>
                        <span className="text-slate-400">{relativeTime(c.createdAt)}</span>
                      </div>
                      <p className="mt-0.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-600">{c.body}</p>
                    </li>
                  );
                })}
              </ul>
            )}
            <form action={commentViaLink.bind(null, token)} className="border-t border-slate-100 p-3">
              <textarea
                name="body"
                rows={2}
                required
                placeholder="Reply — e.g. “Fixed the APR, but we can't drop the countdown; it's a real campaign end date.”"
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-900"
              />
              <button
                type="submit"
                className="mt-2 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Send reply
              </button>
            </form>
          </div>
        </div>

        {/* Right: the ad, sticky so the checklist scrolls past it */}
        <div className="lg:sticky lg:top-6">
          <h2 className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            {awaitingThem ? "Your ad — edit it here" : "Your ad"}
          </h2>
          {awaitingThem ? (
            <form action={reviseViaLink.bind(null, token)} className="space-y-3 rounded-lg border border-slate-200 bg-white px-4 py-4">
              <label className="block">
                <span className="text-xs font-medium text-slate-600">Headline</span>
                <input
                  name="headline"
                  defaultValue={latest.headline ?? ""}
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-900"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-slate-600">Main text</span>
                <textarea
                  name="bodyCopy"
                  required
                  rows={7}
                  defaultValue={latest.bodyCopy}
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm leading-relaxed outline-none focus:border-slate-900"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-slate-600">Small print</span>
                <span className="block text-[11px] text-slate-400">
                  Rates, terms and required wording. Most of the list on the left is fixed here.
                </span>
                <textarea
                  name="disclosure"
                  rows={7}
                  defaultValue={latest.disclosure ?? ""}
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-xs leading-relaxed outline-none focus:border-slate-900"
                />
              </label>
              <button
                type="submit"
                className="w-full rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-800"
              >
                Send back for review
              </button>
              <p className="text-center text-[11px] leading-snug text-slate-400">
                The same checks run again as soon as you send, so this page will show straight away whether
                anything on the list is still outstanding.
              </p>
            </form>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-4">
              {latest.headline ? <p className="text-sm font-medium text-slate-900">{latest.headline}</p> : null}
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{latest.bodyCopy}</p>
              {latest.disclosure ? (
                <p className="mt-3 whitespace-pre-wrap border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-500">
                  {latest.disclosure}
                </p>
              ) : null}
            </div>
          )}
        </div>
      </div>

      <p className="mt-10 text-center text-[11px] text-slate-400">
        This link is private to {submission.partner.name} and to this one ad.
      </p>
    </div>
  );
}

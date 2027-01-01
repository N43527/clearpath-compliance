import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { recordUse, resolveShareLink } from "@/lib/shareLinks";
import { commentViaLink, reviseViaLink } from "@/lib/actions";
import { CHANNEL_LABEL, PRODUCT_LABEL, relativeTime } from "@/lib/format";
import { PartnerEditor } from "@/components/PartnerEditor";
import { PartnerFinding } from "@/components/PartnerFinding";
import { SubmitButton } from "@/components/SubmitButton";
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
        where: { internal: false, findingId: null },
        include: { author: { select: { name: true, email: true, role: true } } },
        orderBy: { createdAt: "asc" },
      },
      versions: {
        orderBy: { versionNo: "asc" },
        include: {
          findings: {
            include: {
              rule: true,
              comments: {
                where: { internal: false },
                include: { author: { select: { name: true, role: true } } },
                orderBy: { createdAt: "asc" },
              },
            },
          },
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
  const sentBack = ["CHANGES_REQUESTED", "REJECTED"].includes(submission.status);

  // A revision that still trips the screens is already known to need work.
  // Making the partner wait for a human to relay what the machine found is a
  // round trip this product exists to remove, so the page stays editable and
  // says plainly that these are automated checks, not a reviewer's verdict.
  //
  // The distinction that matters is blocking versus not, and the message has
  // to track the finding count rather than only the blocking count. An earlier
  // version said "nothing flagged" whenever nothing was blocking, which was
  // printed directly above a finding — true of blockers, plainly false to
  // anyone reading the page.
  /**
   * Whose move is it?
   *
   * Keyed on what is outstanding, not on how the submission got here. An
   * earlier version gated this on versionNo > 1, so a *first* submission
   * carrying two must-fix findings was locked read-only under the words
   * "nothing needed from you yet" — a page listing problems and refusing to
   * let anyone solve them.
   *
   * The principle: if something is flagged and the ad is not settled, the
   * partner can act on it now. Waiting for a human to relay what the machine
   * already said is the round trip this product exists to remove.
   */
  const settled = approved || submission.status === "WITHDRAWN";
  const revised = latest.versionNo > 1;
  const stillBlocking = !settled && blocking.length > 0;
  // Only claim these came from a machine when none of them came from a person.
  // A reviewer-written finding sitting under "these came from automated
  // checks rather than a reviewer" contradicts the page it is printed on.
  const fromReviewer = findings.some((f) => f.source === "REVIEWER");
  const optional = findings.length - blocking.length;
  const suggestionsOnly = !settled && blocking.length === 0 && findings.length > 0;
  const clean = !settled && findings.length === 0;
  const awaitingThem = sentBack || stillBlocking;
  const canStillEdit = !settled;
  const awaitingUs = !settled && findings.length === 0;

  // Desktop is a two-pane app shell rather than one long scrolling page.
  // Sticky was the obvious first choice and it is subtly wrong here: a sticky
  // element travels only within its containing block, so at the bottom of the
  // page it runs out of room and gets pushed up — and then expanding anything
  // on the left makes the block taller and the editor visibly jumps back down.
  // Giving each pane its own scroll removes the coupling entirely: the
  // checklist can grow by any amount and the editor does not move. Below lg it
  // collapses back to a normal page.
  return (
    <div className="mx-auto flex max-w-6xl flex-col px-5 py-8 lg:h-screen lg:overflow-hidden">
      <div className="mb-6 flex shrink-0 flex-wrap items-center gap-2 text-xs text-slate-400">
        <span className="flex h-5 w-5 items-center justify-center rounded bg-slate-900 text-[9px] font-bold text-white">
          CP
        </span>
        ClearPath Financial · Marketing compliance
        <span className="ml-auto flex items-center gap-1.5">
          <span className="text-slate-400">Reference</span>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700">
            {submission.reference}
          </span>
        </span>
      </div>

      {/* ── Status banner ── */}
      <div
        className={`shrink-0 rounded-xl border px-5 py-4 ${
          approved
            ? "border-emerald-200 bg-emerald-50"
            : awaitingThem
              ? "border-amber-200 bg-amber-50"
              : suggestionsOnly
                ? "border-sky-200 bg-sky-50"
                : "border-slate-200 bg-white"
        }`}
      >
        <h1 className="text-base font-semibold text-slate-900">
          {approved
            ? "Approved — you're clear to run this ad"
            : stillBlocking
              ? `${blocking.length} ${blocking.length === 1 ? "thing needs" : "things need"} changing before this ad can run${
                  optional ? `, plus ${optional} optional` : ""
                }`
              : suggestionsOnly
                ? `Nothing blocking — ${findings.length} ${findings.length === 1 ? "suggestion" : "suggestions"}`
                : clean && revised
                  ? "Changes received — nothing flagged"
                  : "We're reviewing this now"}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {approved
            ? "Nothing more to do."
            : stillBlocking
              ? `${
                  fromReviewer
                    ? "Some of these are from a reviewer and some from automated checks."
                    : "These came from automated checks rather than a reviewer."
                } You can fix them now instead of waiting for us to come back to you. Your edits are only sent when you press the button; replies post straight away.`
              : suggestionsOnly
                ? "Nothing here stops the ad running. A reviewer will look either way — act on the suggestions first if you want to, or leave them."
                : clean && revised
                  ? "The automated checks found nothing this time. A reviewer will confirm and we'll email you."
                  : "Nothing needed from you yet — we'll be in touch if anything has to change."}
        </p>
        <p className="mt-2 text-xs text-slate-400">
          <span className="font-mono text-slate-500">{submission.reference}</span> · {submission.title} ·{" "}
          {PRODUCT_LABEL[submission.productType]} · {CHANNEL_LABEL[submission.channel]} ·
          submitted {relativeTime(submission.createdAt)}
          {submission.versions.length > 1 ? ` · you have sent ${submission.versions.length - 1} revision(s)` : ""}
        </p>
      </div>

      {review?.notes ? (
        <div className="mt-4 shrink-0 rounded-lg border border-slate-200 bg-white px-4 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Note from {review.reviewer.name ?? "the compliance team"}
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-700">{review.notes}</p>
        </div>
      ) : null}

      {/* ── Two columns: checklist | editor ── */}
      {/* No `items-start` here. A sticky child needs room to travel inside its
          containing block, and `align-items: start` shrinks each column's box to
          its own content height — which gives sticky zero travel, so the column
          silently scrolls away instead of pinning. The columns stretch to the
          row height and the sticky element lives one level in. */}
      <div className="mt-6 grid gap-6 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,480px)]">
        {/* Left: what to change */}
        <div className="lg:min-h-0 lg:overflow-y-auto lg:pr-2 lg:[scrollbar-gutter:stable]">
          {/* An approved ad has nothing to change, so the heading goes too.
              Leaving "What to change — nothing flagged" on a settled page asks
              the reader to process a section that exists only to say it is
              empty. */}
          <h2 className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            {approved ? "Review notes" : `What to change${findings.length ? ` · ${findings.length}` : ""}`}
          </h2>
          {findings.length === 0 ? (
            <p className="rounded-lg border border-slate-200 bg-white px-4 py-6 text-center text-sm text-emerald-700">
              {approved ? "Cleared with no outstanding issues." : "Nothing flagged on this version."}
            </p>
          ) : (
            <ol className="space-y-2.5">
              {findings.map((f, i) => (
                <PartnerFinding key={f.id} index={i + 1} finding={f} token={token} />
              ))}
            </ol>
          )}
          {/* The conversation closes the checklist rather than sitting in the
              editor pane. In the editor pane it fell below that pane's own fold —
              invisible from the opening view — and it forced the editor itself to
              scroll, which is wrong for the one thing that should always be fully
              on screen. */}
          <h2 className="mb-2 mt-5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Anything else?
          </h2>
          <div className="rounded-lg border border-slate-200 bg-white">
            {submission.comments.length === 0 ? (
              <p className="px-4 py-4 text-xs text-slate-400">
                For something specific, use the Reply link on that item. Use this for anything else.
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
              <input type="hidden" name="requestId" value={crypto.randomUUID()} />
              <textarea
                name="body"
                rows={2}
                required
                placeholder="A question or a general note. For a specific item, reply on that item instead."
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

        {/* Right: the ad. The pane scrolls only when the form genuinely does
            not fit — without the overflow it spilled past the clipped shell
            and sat on top of the footer. The fields are sized so that on a
            normal laptop it fits and no scrollbar appears at all.

            scrollbar-gutter:stable reserves the scrollbar's width whether or
            not one is showing. Without it, resizing a field across the
            fits/does-not-fit boundary makes the scrollbar appear or vanish,
            the pane gains or loses ~15px, and the whole card visibly jumps
            sideways under the cursor that caused it. */}
        <div className="lg:min-h-0 lg:overflow-y-auto lg:pr-1 lg:[scrollbar-gutter:stable]">
          <div>
          <h2 className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            {canStillEdit ? "Your ad — edit it here" : awaitingUs ? "Your ad — with us for review" : "Your ad"}
          </h2>
          {canStillEdit ? (
            <form action={reviseViaLink.bind(null, token)} className="space-y-3 rounded-lg border border-slate-200 bg-white px-4 py-4">
              {/* Keyed on the version: once a revision lands, the left-hand
                  findings are the authoritative answer and a draft panel from
                  the previous round is stale by definition. Remounting clears
                  it rather than leaving two sources of truth on screen. */}
              <PartnerEditor
                key={latest.versionNo}
                token={token}
                headline={latest.headline ?? ""}
                bodyCopy={latest.bodyCopy}
                disclosure={latest.disclosure ?? ""}
              />
              <SubmitButton pendingLabel="Sending…" className="w-full">
                Send back for review
              </SubmitButton>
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
      </div>

      {/* Deliberately no link back to the partner's intake page.
          This token authorises one ad; the intake link authorises submitting
          as the partner and reading everything they have ever sent. Linking
          one to the other would turn any forwarded submission link — to
          outside counsel, to an agency contractor — into partner-level access
          nobody granted. So the route back is told, not given. */}
      <p className="mt-6 shrink-0 text-center text-[11px] leading-relaxed text-slate-400">
        This link is private to {submission.partner.name} and to this one ad.
        <br />
        To send us a different ad, use the intake link your ClearPath contact gave you — we keep the two
        separate so forwarding this page never hands over more than this one ad.
        <br />
        <a href="/rules" className="underline underline-offset-2 hover:text-slate-600">
          Read the full rule library
        </a>{" "}
        — every check we run, with the regulation behind it.
      </p>
    </div>
  );
}

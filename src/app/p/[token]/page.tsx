import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { recordUse, resolveShareLink } from "@/lib/shareLinks";
import { reviseViaLink } from "@/lib/actions";
import { CHANNEL_LABEL, PRODUCT_LABEL, SEVERITY_CLASS, relativeTime } from "@/lib/format";
import { SEVERITY_ORDER } from "@/lib/rules";

export const dynamic = "force-dynamic";

/**
 * The partner surface.
 *
 * Deliberately not the same product the compliance team uses. A partner opens
 * this once, maybe twice, after an email telling them something needs fixing.
 * They do not need a queue, analytics, or anyone else's submissions — they need
 * to know what is wrong, why, and how to fix it, and then to send the fix back.
 *
 * So: no login, no navigation, no account. One page, one submission, scoped to
 * a capability link. Everything is phrased as "what you need to do", not as a
 * compliance record. Severity labels become plain language, because a partner
 * does not know what BLOCKER means but does understand "must fix before this
 * can run".
 */

const SEVERITY_COPY: Record<string, { label: string; help: string }> = {
  BLOCKER: { label: "Must fix", help: "This cannot run until it is changed." },
  HIGH: { label: "Must fix", help: "This cannot run until it is changed." },
  MEDIUM: { label: "Should fix", help: "Likely to be sent back if left." },
  LOW: { label: "Worth a look", help: "Minor, but it improves the ad." },
  INFO: { label: "Note", help: "Context, no change required." },
};

export default async function PartnerView({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await resolveShareLink(token);

  if (!link.ok) {
    return (
      <div className="mx-auto mt-16 max-w-md text-center">
        <h1 className="text-lg font-semibold text-slate-900">
          {link.reason === "expired" ? "This link has expired" : "This link is no longer valid"}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          {link.reason === "expired"
            ? "Links are valid for 30 days. Reply to the email you received and the compliance team will send a new one."
            : "It may have been replaced by a newer link. Check for a more recent email, or reply to ask for a new one."}
        </p>
      </div>
    );
  }

  await recordUse(link.linkId);

  const submission = await prisma.submission.findUnique({
    where: { id: link.submissionId },
    include: {
      partner: true,
      versions: {
        orderBy: { versionNo: "asc" },
        include: {
          findings: { include: { rule: true } },
          reviews: { orderBy: { createdAt: "desc" }, take: 1 },
        },
      },
    },
  });
  if (!submission) notFound();

  const latest = submission.versions[submission.versions.length - 1];
  // A partner sees what they must act on. Dismissed findings were judged not to
  // be problems, so showing them would be asking for work that is not needed.
  const findings = latest.findings
    .filter((f) => f.status !== "DISMISSED")
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  const mustFix = findings.filter((f) => ["BLOCKER", "HIGH"].includes(f.severity));
  const review = latest.reviews[0];
  const approved = submission.status === "APPROVED";
  const awaitingThem = ["CHANGES_REQUESTED", "REJECTED"].includes(submission.status);

  return (
    <div className="mx-auto max-w-2xl px-5 py-10">
      {/* Who this is from — a partner needs to know this is legitimate. */}
      <div className="mb-8 flex items-center gap-2 text-xs text-slate-400">
        <span className="flex h-5 w-5 items-center justify-center rounded bg-slate-900 text-[9px] font-bold text-white">
          CP
        </span>
        ClearPath Financial · Marketing compliance
      </div>

      {/* ── The one thing they need to know ── */}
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
            ? "Approved — you're clear to run this"
            : awaitingThem
              ? mustFix.length
                ? `${mustFix.length} ${mustFix.length === 1 ? "change is" : "changes are"} needed before this can run`
                : "A few changes are needed before this can run"
              : "We're reviewing this now"}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {approved
            ? "No further action needed."
            : awaitingThem
              ? "Everything below tells you what to change and why. Make the edits at the bottom of this page and we'll re-check it straight away."
              : "No action needed from you yet. We'll email you if anything needs changing."}
        </p>
      </div>

      <div className="mt-2 text-xs text-slate-400">
        {submission.title} · {PRODUCT_LABEL[submission.productType]} ·{" "}
        {CHANNEL_LABEL[submission.channel]} · submitted {relativeTime(submission.createdAt)}
        {submission.versions.length > 1 ? ` · revision ${latest.versionNo - 1}` : ""}
      </div>

      {/* ── What the reviewer said ── */}
      {review?.notes ? (
        <div className="mt-6 rounded-lg border border-slate-200 bg-white px-4 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            From the compliance team
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-700">{review.notes}</p>
        </div>
      ) : null}

      {/* ── What to change ── */}
      {findings.length > 0 ? (
        <div className="mt-6">
          <h2 className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            What to change
          </h2>
          <ol className="space-y-3">
            {findings.map((f, i) => {
              const copy = SEVERITY_COPY[f.severity];
              return (
                <li key={f.id} className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
                  <div className="flex items-baseline gap-2">
                    <span className="text-xs font-semibold text-slate-400">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-slate-900">{f.title}</span>
                        <span
                          className={`rounded px-1.5 py-px text-[10px] font-semibold ${SEVERITY_CLASS[f.severity]}`}
                        >
                          {copy.label}
                        </span>
                      </div>

                      <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{f.detail}</p>

                      {f.excerpt ? (
                        <p className="mt-2 border-l-2 border-amber-300 bg-amber-50/60 px-2.5 py-1.5 text-xs text-slate-700">
                          “{f.excerpt}”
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

                      {f.rule ? (
                        <details className="mt-2">
                          <summary className="cursor-pointer list-none text-[11px] text-slate-400 hover:text-slate-700">
                            Why this rule exists ›
                          </summary>
                          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                            {f.rule.guidance}{" "}
                            <span className="font-mono text-slate-400">({f.rule.citation})</span>
                          </p>
                        </details>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      ) : null}

      {/* ── Their copy, and the edit form ── */}
      {awaitingThem ? (
        <form action={reviseViaLink.bind(null, token)} className="mt-8">
          <h2 className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Make your changes
          </h2>
          <div className="space-y-3 rounded-lg border border-slate-200 bg-white px-4 py-4">
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Headline</span>
              <input
                name="headline"
                defaultValue={latest.headline ?? ""}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Body copy</span>
              <textarea
                name="bodyCopy"
                required
                rows={6}
                defaultValue={latest.bodyCopy}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm leading-relaxed outline-none focus:border-slate-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Disclosure</span>
              <span className="block text-[11px] text-slate-400">
                The fine print. Most required wording lives here.
              </span>
              <textarea
                name="disclosure"
                rows={5}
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
            <p className="text-center text-[11px] text-slate-400">
              We re-check it automatically the moment you send it, so you&rsquo;ll know within seconds if
              anything is still outstanding.
            </p>
          </div>
        </form>
      ) : (
        <div className="mt-8 rounded-lg border border-slate-200 bg-white px-4 py-4">
          <h2 className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            What you submitted
          </h2>
          {latest.headline ? (
            <p className="text-sm font-medium text-slate-900">{latest.headline}</p>
          ) : null}
          <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{latest.bodyCopy}</p>
          {latest.disclosure ? (
            <p className="mt-3 whitespace-pre-wrap border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-500">
              {latest.disclosure}
            </p>
          ) : null}
        </div>
      )}

      <p className="mt-8 text-center text-[11px] text-slate-400">
        This link is private to {submission.partner.name} and this one submission.
        <br />
        Questions? Reply to the email you received.
      </p>
    </div>
  );
}

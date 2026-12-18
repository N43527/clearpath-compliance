import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { resolveIntakeLink } from "@/lib/intakeLinks";
import { IntakeForm } from "@/components/IntakeForm";
import { openOwnSubmission } from "@/lib/actions";
import { CHANNEL_LABEL, PRODUCT_LABEL, STATUS_CLASS, STATUS_LABEL, relativeTime } from "@/lib/format";

export const dynamic = "force-dynamic";

/**
 * Partner intake.
 *
 * This is how an ad first enters the system. Before it existed the only route
 * in was a ClearPath employee retyping an affiliate's copy out of an email,
 * which is the step the product is meant to delete — and the capability links
 * everywhere else could not help, because they are scoped to a submission that
 * does not exist yet.
 *
 * It also lists what the partner has already sent. "Where is the thing I
 * submitted" is otherwise a question they can only answer by emailing someone,
 * and answering it here costs nothing.
 */
export default async function IntakePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await resolveIntakeLink(token);

  if (!link.ok) {
    return (
      <div className="mx-auto mt-20 max-w-md px-5 text-center">
        <h1 className="text-lg font-semibold text-slate-900">
          {link.reason === "expired" ? "This link has expired" : "This link is no longer valid"}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Get in touch with your ClearPath contact and they will send you a new one.
        </p>
      </div>
    );
  }

  const partner = await prisma.partner.findUnique({
    where: { id: link.partnerId },
    include: {
      submissions: {
        orderBy: { createdAt: "desc" },
        take: 8,
        include: {
          versions: {
            orderBy: { versionNo: "desc" },
            take: 1,
            include: { findings: { where: { status: { in: ["OPEN", "ACCEPTED"] } } } },
          },
        },
      },
    },
  });
  if (!partner) notFound();

  const awaitingThem = partner.submissions.filter((s) =>
    ["CHANGES_REQUESTED", "REJECTED"].includes(s.status),
  ).length;

  return (
    <div className="mx-auto max-w-5xl px-5 py-8">
      <div className="mb-6 flex flex-wrap items-center gap-2 text-xs text-slate-400">
        <span className="flex h-5 w-5 items-center justify-center rounded bg-slate-900 text-[9px] font-bold text-white">
          CP
        </span>
        ClearPath Financial · Marketing compliance
        <span className="ml-auto text-slate-500">{partner.name}</span>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
        <h1 className="text-base font-semibold text-slate-900">Send us an ad to review</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">
          Everything you run about a ClearPath product has to clear compliance first. Paste the copy below and
          check it before you send — most things we send back are fixable in thirty seconds if you catch them
          here. You can also{" "}
          <a href="/rules" className="underline underline-offset-2 hover:text-slate-900">
            read every rule we check
          </a>
          , with the regulation behind each one.
        </p>
        {awaitingThem > 0 ? (
          <p className="mt-2 text-sm text-amber-700">
            You have {awaitingThem} ad{awaitingThem > 1 ? "s" : ""} waiting on changes from you — see below.
          </p>
        ) : null}
      </div>

      <div className="mt-6">
        <IntakeForm token={token} />
      </div>

      {partner.submissions.length > 0 ? (
        <div className="mt-10">
          <h2 className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            What you have sent us
          </h2>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            {partner.submissions.map((s) => {
              // "3 to fix" beside "Approved" is a contradiction: once an ad is
              // settled nothing is outstanding, whatever findings the record
              // still carries. The count only means something while the ad is
              // live.
              const settled = ["APPROVED", "REJECTED", "WITHDRAWN"].includes(s.status);
              const open = settled ? 0 : (s.versions[0]?.findings.length ?? 0);
              const row = (
                <span className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 text-left">
                  <span className="font-mono text-[11px] text-slate-400">{s.reference}</span>
                  <span className="min-w-0 flex-1 truncate text-sm text-slate-800">{s.title}</span>
                  <span className="text-[11px] text-slate-400">
                    {PRODUCT_LABEL[s.productType]} · {CHANNEL_LABEL[s.channel]}
                  </span>
                  {open > 0 ? (
                    <span className="text-[11px] text-amber-700">
                      {open} to fix
                    </span>
                  ) : null}
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium ring-1 ring-inset ${STATUS_CLASS[s.status]}`}
                  >
                    {STATUS_LABEL[s.status]}
                  </span>
                  <span className="w-16 shrink-0 text-right text-[11px] text-slate-400">
                    {relativeTime(s.createdAt)}
                  </span>
                </span>
              );
              return (
                <li key={s.id}>
                  {/* Every row opens. A link is minted on demand if one does
                      not already exist, because the intake token is already
                      proof that this partner owns the ad. */}
                  <form action={openOwnSubmission.bind(null, token, s.id)}>
                    <button type="submit" className="block w-full transition hover:bg-slate-50">
                      {row}
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-[11px] text-slate-400">
            Click any ad to see where it got to. Nothing here is visible to other partners.
          </p>
        </div>
      ) : null}

      <p className="mt-10 text-center text-[11px] leading-relaxed text-slate-400">
        This link is private to {partner.name}. No account needed — bookmark it and use it for every ad you
        send us.
        <br />
        Links we email you about a specific ad are different: those cover that one ad only.
      </p>
    </div>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Badge, EmptyState } from "@/components/ui";
import { relativeTime } from "@/lib/format";
import { markAllRead } from "@/lib/actions";

export const dynamic = "force-dynamic";

/**
 * Two things on one page, deliberately.
 *
 * The top is the staff member's own in-app feed — what happened in the queue
 * while they were elsewhere.
 *
 * The bottom is the outbound email log. That is not a debugging view: a
 * compliance team gets asked "when did you tell the partner, and what exactly
 * did you say?", and the answer needs to be in the product rather than in a
 * third-party dashboard nobody has a login for. It also makes a failed send
 * visible instead of silent.
 */
export default async function Notifications() {
  const session = await auth();
  if (!session?.user) redirect("/signin");
  if (session.user.role === "PARTNER") redirect("/submissions");

  const [mine, emails] = await Promise.all([
    prisma.notification.findMany({
      where: { channel: "IN_APP", toUserId: session.user.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { submission: { select: { reference: true } } },
    }),
    prisma.notification.findMany({
      where: { channel: "EMAIL" },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: { submission: { select: { id: true, reference: true } } },
    }),
  ]);

  const unread = mine.filter((n) => !n.readAt).length;

  /**
   * Collapse repeats of the same event on the same submission.
   *
   * Three "partner sent a revision" rows for one submission is three
   * interruptions for one piece of work, and the first two are obsolete the
   * moment the third arrives. A feed that repeats itself stops being read, and
   * an ignored feed is worse than none because people stop trusting it.
   *
   * Grouping is by submission plus event kind, keyed off the subject after the
   * reference. The newest row represents the group and carries a count.
   */
  type Row = (typeof mine)[number];
  const groups: { head: Row; count: number; unread: number }[] = [];
  const seen = new Map<string, number>();
  for (const n of mine) {
    const kind = n.subject.replace(/^CP-\d+\s*[—-]\s*/, "");
    const key = `${n.submissionId ?? n.id}:${kind}`;
    const at = seen.get(key);
    if (at === undefined) {
      seen.set(key, groups.length);
      groups.push({ head: n, count: 1, unread: n.readAt ? 0 : 1 });
    } else {
      groups[at].count += 1;
      if (!n.readAt) groups[at].unread += 1;
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Notifications</h1>
          <p className="text-xs text-slate-500">
            {unread ? `${unread} unread` : "Nothing unread"} · outbound email is logged below
          </p>
        </div>
        {unread > 0 ? (
          <form action={markAllRead}>
            <button className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50">
              Mark all read
            </button>
          </form>
        ) : null}
      </div>

      <section className="rounded-lg border border-slate-200 bg-white">
        <h2 className="border-b border-slate-200 px-5 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
          For you
        </h2>
        {groups.length === 0 ? (
          <EmptyState title="Nothing yet" body="Submissions, revisions and partner replies will appear here." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {groups.map(({ head, count, unread: u }) => (
              <li key={head.id} className={u ? "bg-sky-50/40" : ""}>
                <Link href={head.actionUrl ?? "/queue"} className="block px-5 py-3 transition hover:bg-slate-50">
                  <div className="flex items-baseline gap-2">
                    {u ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500" /> : null}
                    <span className="text-sm font-medium text-slate-800">{head.subject}</span>
                    {count > 1 ? (
                      <span className="shrink-0 rounded bg-slate-200 px-1.5 text-[10px] font-semibold text-slate-600">
                        ×{count}
                      </span>
                    ) : null}
                    <span className="ml-auto shrink-0 text-[11px] text-slate-400">
                      {count > 1 ? "latest " : ""}
                      {relativeTime(head.createdAt)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{head.body}</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-lg border border-slate-200 bg-white">
        <h2 className="border-b border-slate-200 px-5 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Email sent to partners
        </h2>
        {emails.length === 0 ? (
          <EmptyState title="No email yet" body="Deciding on a submission emails the partner who sent it." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {emails.map((n) => (
              <li key={n.id} className="px-5 py-3">
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-baseline gap-2">
                    <StatusDot status={n.status} />
                    <span className="min-w-0 flex-1 truncate text-sm text-slate-800">{n.subject}</span>
                    <span className="shrink-0 text-[11px] text-slate-400">{relativeTime(n.createdAt)}</span>
                    <span className="shrink-0 text-slate-300 transition group-open:rotate-90">›</span>
                  </summary>
                  <div className="mt-2 space-y-2 pl-4">
                    <p className="text-[11px] text-slate-500">
                      To <span className="font-medium text-slate-700">{n.toEmail}</span>
                      {n.submission ? (
                        <>
                          {" · "}
                          <Link href={`/submissions/${n.submission.id}`} className="underline underline-offset-2">
                            {n.submission.reference}
                          </Link>
                        </>
                      ) : null}
                      {n.providerId ? ` · ${n.providerId}` : ""}
                    </p>
                    {n.error ? (
                      <p className="rounded bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">{n.error}</p>
                    ) : null}
                    <pre className="overflow-x-auto whitespace-pre-wrap rounded bg-slate-50 px-3 py-2 font-sans text-[11px] leading-relaxed text-slate-600">
                      {n.body}
                    </pre>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function StatusDot({ status }: { status: string }) {
  const map: Record<string, { cls: string; label: string }> = {
    SENT: { cls: "bg-emerald-50 text-emerald-700 ring-emerald-200", label: "sent" },
    FAILED: { cls: "bg-rose-50 text-rose-700 ring-rose-200", label: "failed" },
    SKIPPED: { cls: "bg-amber-50 text-amber-800 ring-amber-200", label: "not sent" },
    PENDING: { cls: "bg-slate-100 text-slate-600 ring-slate-200", label: "pending" },
  };
  const s = map[status] ?? map.PENDING;
  return <Badge className={`${s.cls} shrink-0`}>{s.label}</Badge>;
}

import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Button, Card, CardHeader, Field, inputClass, selectClass } from "@/components/ui";
import { CHANNEL_LABEL, PRIORITY_LABEL, PRODUCT_LABEL } from "@/lib/format";
import { submitCreative } from "@/lib/actions";

export const dynamic = "force-dynamic";

/**
 * Structured intake.
 *
 * This form is the first half of the throughput argument. In the email process,
 * a reviewer receives a creative as a paragraph, an attachment, or a screenshot,
 * and the first thing they do is work out what product and channel it is for —
 * because the applicable rules depend entirely on those two facts. Asking the
 * submitter instead costs them ten seconds and saves the reviewer a lookup on
 * every single submission.
 *
 * Disclosure text is a separate field rather than part of the body for the same
 * reason: most violations live in the fine print, and a reviewer should not have
 * to guess where the body stops and the disclosure starts.
 */
export default async function NewSubmission({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/signin");
  const { error } = await searchParams;
  const isStaff = session.user.role !== "PARTNER";
  const partners = isStaff ? await prisma.partner.findMany({ orderBy: { name: "asc" } }) : [];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">New submission</h1>
        <p className="mt-0.5 text-sm text-slate-500">
          The automated pre-screen runs the moment you submit, so findings are waiting before a reviewer opens it.
        </p>
      </div>

      {error ? (
        <p className="rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-inset ring-rose-200">{error}</p>
      ) : null}

      <Card>
        <CardHeader title="Creative details" />
        <form action={submitCreative} className="space-y-4 px-5 py-5">
          <Field label="Title" hint="How this campaign is referred to internally" required>
            <input name="title" required className={inputClass} placeholder="Q1 personal loan — paid search" />
          </Field>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Product" required>
              <select name="productType" required defaultValue="PERSONAL_LOAN" className={selectClass}>
                {Object.entries(PRODUCT_LABEL).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </Field>
            <Field label="Channel" required>
              <select name="channel" required defaultValue="PAID_SEARCH" className={selectClass}>
                {Object.entries(CHANNEL_LABEL).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </Field>
            <Field label="Priority">
              <select name="priority" defaultValue="2" className={selectClass}>
                {Object.entries(PRIORITY_LABEL).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </Field>
          </div>

          {isStaff ? (
            <Field label="Submitting on behalf of" hint="Which partner owns this creative">
              <select name="partnerId" className={selectClass}>
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </Field>
          ) : null}

          <Field label="Headline">
            <input name="headline" className={inputClass} placeholder="Personal loans from 8.99% APR" />
          </Field>

          <Field label="Body copy" hint="The promotional text a consumer reads" required>
            <textarea name="bodyCopy" rows={6} required className={inputClass} />
          </Field>

          <Field
            label="Disclosure"
            hint="The fine print, kept separate — most findings live here"
          >
            <textarea name="disclosure" rows={5} className={inputClass} />
          </Field>

          <Field label="Landing page URL">
            <input name="landingUrl" type="url" className={inputClass} placeholder="https://..." />
          </Field>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <Button type="submit">Submit for review</Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

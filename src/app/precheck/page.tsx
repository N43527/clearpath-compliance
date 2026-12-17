import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { Badge, Button, Card, CardHeader, Field, RiskBar, inputClass } from "@/components/ui";
import { CHANNEL_LABEL, PRODUCT_LABEL, SEVERITY_CLASS } from "@/lib/format";
import { Explainer } from "@/components/Explainer";
import { precheck } from "@/lib/actions";

export const dynamic = "force-dynamic";

/**
 * Self-service pre-check.
 *
 * This is the feature I would argue hardest for. Everything else in the product
 * makes a review faster; this one removes reviews from the queue entirely.
 *
 * A partner pastes their copy, gets the findings in under a second with the
 * citation and a suggested rewrite, fixes it, and submits something clean. No
 * submission record is created, no reviewer is assigned, no SLA clock starts.
 * The highest-leverage review is the one that never happens.
 *
 * It runs the exact same engine as the real screen — not an approximation —
 * so a partner cannot be told one thing here and another at review.
 */
export default async function Precheck({
  searchParams,
}: {
  searchParams: Promise<{
    productType?: string;
    channel?: string;
    headline?: string;
    bodyCopy?: string;
    disclosure?: string;
  }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/signin");
  const sp = await searchParams;

  const hasInput = Boolean(sp.bodyCopy && sp.bodyCopy.trim().length >= 10);
  const result = hasInput
    ? await precheck({
        productType: (sp.productType as "PERSONAL_LOAN") ?? "PERSONAL_LOAN",
        channel: (sp.channel as "PAID_SEARCH") ?? "PAID_SEARCH",
        headline: sp.headline ?? "",
        bodyCopy: sp.bodyCopy ?? "",
        disclosure: sp.disclosure ?? "",
      })
    : null;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Pre-check</h1>
        <p className="mt-0.5 max-w-2xl text-sm text-slate-500">
          Run the same checks a reviewer will run, before you submit. Nothing is saved and no reviewer is notified —
          fix what comes back and your submission goes through first time.
        </p>
      </div>

      <Explainer title="Try it with your own copy">
        Paste any ad text on the left and press Check it. The objective rules run instantly and for free, and you
        get the same findings a reviewer would see &mdash; citation, the exact offending phrase, and a suggested
        rewrite. Nothing is saved and no reviewer is notified.{" "}
        <span className="font-medium">Something to try:</span> write &ldquo;Guaranteed approval, no credit check,
        rates from 5.99%&rdquo; and watch three separate regulations fire at once.
      </Explainer>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Your creative" />
          {/* A GET form keeps the result shareable and the page stateless. */}
          <form method="GET" className="space-y-3.5 px-5 py-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Product">
                <select name="productType" defaultValue={sp.productType ?? "PERSONAL_LOAN"} className={inputClass}>
                  {Object.entries(PRODUCT_LABEL).map(([v, l]) => (
                    <option key={v} value={v}>{l}</option>
                  ))}
                </select>
              </Field>
              <Field label="Channel">
                <select name="channel" defaultValue={sp.channel ?? "PAID_SEARCH"} className={inputClass}>
                  {Object.entries(CHANNEL_LABEL).map(([v, l]) => (
                    <option key={v} value={v}>{l}</option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Headline">
              <input name="headline" defaultValue={sp.headline ?? ""} className={inputClass} />
            </Field>
            <Field label="Body copy" required>
              <textarea name="bodyCopy" rows={7} required defaultValue={sp.bodyCopy ?? ""} className={inputClass} />
            </Field>
            <Field label="Disclosure">
              <textarea name="disclosure" rows={5} defaultValue={sp.disclosure ?? ""} className={inputClass} />
            </Field>
            <Button type="submit" className="w-full">Check it</Button>
          </form>
        </Card>

        <Card>
          <CardHeader
            title="Findings"
            subtitle={
              result
                ? `${result.findings.length} finding(s) · ${result.blockers} blocker(s)`
                : "Paste your copy and run the check"
            }
            action={result ? <RiskBar score={result.riskScore} /> : undefined}
          />
          {!result ? (
            <div className="px-5 py-12 text-center text-sm text-slate-500">
              Results appear here. Deterministic rules run instantly and free.
            </div>
          ) : result.findings.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-sm font-medium text-emerald-700">No issues found.</p>
              <p className="mx-auto mt-1 max-w-xs text-xs text-slate-500">
                This copy satisfies every rule that applies to {PRODUCT_LABEL[result.productType]} on{" "}
                {CHANNEL_LABEL[result.channel]}. A reviewer still makes the final call.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {result.findings.map((f, i) => (
                <li key={i} className="px-5 py-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge className={`${SEVERITY_CLASS[f.severity]} ring-transparent`}>{f.severity}</Badge>
                    <span className="text-sm font-medium text-slate-900">{f.title}</span>
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-slate-500">
                    {f.ruleCode} · {f.citation}
                  </p>
                  <p className="mt-1.5 text-sm text-slate-700">{f.detail}</p>
                  {f.excerpt ? (
                    <blockquote className="mt-1.5 border-l-2 border-amber-300 bg-amber-50/60 px-3 py-1.5 text-xs text-slate-700">
                      {f.excerpt}
                    </blockquote>
                  ) : null}
                  {f.suggestion ? (
                    <p className="mt-1.5 rounded bg-slate-50 px-3 py-1.5 text-xs text-slate-600">
                      <span className="font-medium text-slate-700">Fix: </span>
                      {f.suggestion}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

import { redirect } from "next/navigation";
import { auth, signIn } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Button, Field, inputClass } from "@/components/ui";

/**
 * Sign-in, which doubles as the orientation page.
 *
 * Two audiences arrive here and they want opposite things. Someone who already
 * has an account wants a box to type into. Someone opening the product for the
 * first time does not know what a marketing compliance reviewer does, and a
 * list of demo emails with no explanation asks them to guess.
 *
 * Earlier the page served the second audience at the first one's expense: four
 * paragraphs of context above the fold and the form pushed into a sidebar. Now
 * the form leads, the demo accounts sit directly under it — which account you
 * pick completely changes what the product looks like, and that difference IS
 * the product — and the background folds away underneath for whoever wants it.
 *
 * The counts come from the database. They were written as prose, went stale
 * twice as rules and findings were added, and a page that misstates the size
 * of its own rule library is a bad first impression for a compliance tool.
 */

export const dynamic = "force-dynamic";

const ROLES = [
  {
    email: "manager@clearpath.test",
    name: "Dana Whitfield",
    title: "Compliance manager",
    sees: "The whole queue, partner trust scores and throughput analytics.",
    recommended: true,
  },
  {
    email: "reviewer@clearpath.test",
    name: "Marcus Reyes",
    title: "Compliance reviewer",
    sees: "The review queue — triage findings, approve, or send an ad back.",
  },
  {
    email: process.env.DEMO_PARTNER_INBOX
      ? process.env.DEMO_PARTNER_INBOX.replace("@", "+fastcash@")
      : "nivedh+fastcash@gmail.com",
    name: "Casey Lund",
    title: "Affiliate partner",
    // Deliberately the thinnest of the three. A partner account can reach the
    // rule library and nothing else — their own work arrives through a private
    // link that needs no account at all, which is the access model rather than
    // an omission. Signing in as one is worth doing precisely to see how
    // little it grants.
    sees: "Nothing but the rule library — the partner's real surface is a private link, no account.",
  },
];

export default async function SignIn({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await auth();
  if (session?.user) redirect("/");
  const { error } = await searchParams;
  const googleEnabled = Boolean(process.env.AUTH_GOOGLE_ID);

  const [ruleCount, showcase, journey] = await Promise.all([
    prisma.rule.count(),
    prisma.submission.findFirst({
      where: { reference: "CP-2002" },
      select: {
        versions: {
          orderBy: { versionNo: "desc" },
          take: 1,
          select: { findings: { select: { severity: true } } },
        },
      },
    }),
    prisma.submission.findFirst({
      where: { reference: "CP-2008" },
      select: {
        versions: { orderBy: { versionNo: "asc" }, select: { aiRiskScore: true } },
      },
    }),
  ]);
  const showcaseFindings = showcase?.versions[0]?.findings ?? [];
  const showcaseBlockers = showcaseFindings.filter((f) => f.severity === "BLOCKER").length;
  const journeyVersions = journey?.versions ?? [];
  const journeyFrom = journeyVersions[0]?.aiRiskScore ?? null;
  const journeyTo = journeyVersions[journeyVersions.length - 1]?.aiRiskScore ?? null;

  async function demoSignIn(formData: FormData) {
    "use server";
    await signIn("credentials", {
      email: formData.get("email"),
      password: "clearpath2026",
      redirectTo: "/",
    });
  }

  return (
    <div className="mx-auto w-full max-w-md pb-16">
      <div className="mb-7 text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-sm font-bold text-white">
          CP
        </div>
        <h1 className="text-xl font-semibold text-slate-900">ClearPath Compliance</h1>
        <p className="mt-1.5 text-sm text-slate-500">
          Every ad reviewed and approved before it runs.
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {error ? (
          <p className="mb-4 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-inset ring-rose-200">
            That email and password combination was not recognised.
          </p>
        ) : null}

        {googleEnabled ? (
          <>
            <form
              action={async () => {
                "use server";
                await signIn("google", { redirectTo: "/" });
              }}
            >
              <Button type="submit" variant="secondary" className="w-full">
                Continue with Google
              </Button>
            </form>
            <div className="my-4 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-200" />
              <span className="text-[11px] uppercase tracking-wide text-slate-400">or</span>
              <div className="h-px flex-1 bg-slate-200" />
            </div>
          </>
        ) : null}

        <form
          className="space-y-3"
          action={async (formData: FormData) => {
            "use server";
            try {
              await signIn("credentials", {
                email: formData.get("email"),
                password: formData.get("password"),
                redirectTo: "/",
              });
            } catch (err) {
              if ((err as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw err;
              redirect("/signin?error=1");
            }
          }}
        >
          <Field label="Email" required>
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              className={inputClass}
              placeholder="you@clearpath.test"
            />
          </Field>
          <Field label="Password" required>
            <input
              name="password"
              type="password"
              required
              minLength={8}
              autoComplete="current-password"
              className={inputClass}
            />
          </Field>
          <Button type="submit" className="w-full">
            Sign in
          </Button>
        </form>
      </div>

      {/* The demo accounts are the actual way in for anyone evaluating this,
          so they sit directly under the form rather than beside it. Each is a
          single click — asking someone to copy an address and a shared
          password into the box above is friction for no security. */}
      <div className="mt-6">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          Or open a demo account — each role sees a different product
        </p>
        <div className="space-y-2">
          {ROLES.map((r) => (
            <form key={r.email} action={demoSignIn}>
              <input type="hidden" name="email" value={r.email} />
              <button
                type="submit"
                className="flex w-full items-center gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-left transition hover:border-slate-400 hover:bg-slate-50"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm font-medium text-slate-900">{r.title}</span>
                    <span className="text-[11px] text-slate-400">{r.name}</span>
                    {r.recommended ? (
                      <span className="rounded bg-slate-900 px-1.5 py-px text-[10px] font-medium text-white">
                        start here
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{r.sees}</p>
                </div>
                <span className="shrink-0 text-xs text-slate-300">&rarr;</span>
              </button>
            </form>
          ))}
        </div>
        <p className="mt-2 text-center text-[11px] text-slate-400">
          Password for every demo account is <code className="text-slate-600">clearpath2026</code>
        </p>
      </div>

      {/* Folded away because it is long and only the first-time reader needs
          it. Open by default would put the form below the fold again, which
          is the problem this layout exists to fix. */}
      <details className="group mt-6 rounded-lg border border-slate-200 bg-white px-4 py-3">
        <summary className="cursor-pointer list-none text-xs font-medium text-slate-600 hover:text-slate-900">
          <span className="mr-1.5 inline-block transition group-open:rotate-90">&rsaquo;</span>
          What is this, and what should I look at?
        </summary>

        <div className="mt-3 space-y-2.5 border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-600">
          <p>
            <span className="font-medium text-slate-800">ClearPath Financial is a lender.</span> It also pays
            affiliate partners — comparison sites like RateScout and LendingCompare — to advertise its loans and
            credit cards on their own websites. When an affiliate writes something misleading about a ClearPath
            product, <span className="font-medium text-slate-800">the regulator fines ClearPath</span>, not the
            affiliate.
          </p>
          <p>
            So every ad is reviewed and approved before it runs. Today that happens in Excel and email, across
            hundreds of submissions and endless revision round-trips, and it is the thing slowing marketing
            down.
          </p>
          <p className="text-slate-500">
            This replaces that: structured intake, an automated screen against {ruleCount} published rules that
            runs before a human opens anything, versioned revisions, and a decision trail an examiner could
            read.
          </p>

          <p className="pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Worth a look once you are in
          </p>
          <ul className="space-y-1.5">
            <li>
              <span className="font-medium text-slate-800">CP-2008</span> — the whole loop in one
              record: an ad arrives, goes back for changes, and is approved on version{" "}
              {journeyVersions.length || 4}
              {journeyFrom !== null && journeyTo !== null
                ? `, its risk score falling ${journeyFrom} to ${journeyTo} along the way`
                : ""}
              . Every revision keeps its change note, so the decision trail reads end to end.
            </li>
            <li>
              <span className="font-medium text-slate-800">CP-2002</span> — the affiliate nightmare. Guaranteed
              approval, no credit check, fake urgency.
              {showcaseFindings.length > 0
                ? ` ${showcaseFindings.length} findings, ${showcaseBlockers} of them blocking.`
                : ""}
            </li>
            <li>
              <span className="font-medium text-slate-800">CP-2007</span> — reads perfectly clean and passes
              every objective rule. Only the judgment screen and a reviewer catch it.
            </li>
            <li>
              <span className="font-medium text-slate-800">The partner side</span> — open a submission as a
              reviewer, create a partner link, and view it in a private window. No account needed.
            </li>
            <li>
              <a href="/rules" className="underline underline-offset-2 hover:text-slate-900">
                The rule library
              </a>{" "}
              — public, no sign-in, every check with the regulation behind it.
            </li>
          </ul>
        </div>
      </details>
    </div>
  );
}

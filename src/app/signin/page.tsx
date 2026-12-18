import { redirect } from "next/navigation";
import { auth, signIn } from "@/auth";
import { Card, Button, Field, inputClass } from "@/components/ui";

/**
 * Sign-in doubles as the orientation page.
 *
 * Someone opening this for the first time does not know what a marketing
 * compliance reviewer does, and a list of demo emails with no explanation asks
 * them to guess. So the roles are presented as "what you will see", one click
 * each, because which account you pick completely changes what the product
 * looks like — and that difference IS the product.
 */

const ROLES = [
  {
    email: "manager@clearpath.test",
    name: "Dana Whitfield",
    title: "Compliance manager",
    sees: "The full queue, partner trust scores, and throughput analytics. Start here.",
  },
  {
    email: "reviewer@clearpath.test",
    name: "Marcus Reyes",
    title: "Compliance reviewer",
    sees: "The review queue. Triage findings, approve, or send creative back.",
  },
  {
    email: process.env.DEMO_PARTNER_INBOX
      ? process.env.DEMO_PARTNER_INBOX.replace("@", "+fastcash@")
      : "nivedh+fastcash@gmail.com",
    name: "Casey Lund",
    title: "Affiliate partner",
    sees: "Only their own submissions, plus the pre-check tool and rule library.",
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

  async function demoSignIn(formData: FormData) {
    "use server";
    await signIn("credentials", {
      email: formData.get("email"),
      password: "clearpath2026",
      redirectTo: "/",
    });
  }

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-8 text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-sm font-bold text-white">
          CP
        </div>
        <h1 className="text-xl font-semibold text-slate-900">ClearPath Compliance</h1>
        <p className="mx-auto mt-2 max-w-2xl text-sm text-slate-600">
          <span className="font-medium text-slate-800">ClearPath Financial is a lender.</span> It also pays
          affiliate partners — comparison sites like RateScout and LendingCompare — to advertise its loans and
          credit cards on their own websites. When an affiliate writes something misleading about a ClearPath
          product, <span className="font-medium text-slate-800">the regulator fines ClearPath</span>, not the
          affiliate.
        </p>
        <p className="mx-auto mt-2 max-w-2xl text-sm text-slate-600">
          So every ad is reviewed and approved before it runs. Today that happens in Excel and email, across
          hundreds of submissions and endless revision round-trips, and it is the thing slowing marketing down.
        </p>
        <p className="mx-auto mt-2 max-w-2xl text-sm text-slate-500">
          This replaces that: structured intake, an automated screen against 20 published rules that runs before
          a human opens anything, versioned revisions, and a decision trail an examiner could read.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Sign in as — each role sees a different product
          </p>
          <div className="space-y-2.5">
            {ROLES.map((r) => (
              <form key={r.email} action={demoSignIn}>
                <input type="hidden" name="email" value={r.email} />
                <button
                  type="submit"
                  className="flex w-full items-center gap-4 rounded-lg border border-slate-200 bg-white px-4 py-3 text-left transition hover:border-slate-400 hover:bg-slate-50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="text-sm font-semibold text-slate-900">{r.title}</span>
                      <span className="text-xs text-slate-500">{r.name}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">{r.sees}</p>
                  </div>
                  <span className="shrink-0 text-xs font-medium text-slate-400">Enter →</span>
                </button>
              </form>
            ))}
          </div>

          <div className="mt-5 rounded-lg border border-slate-200 bg-white px-4 py-3">
            <p className="text-xs font-semibold text-slate-700">Worth a look once you are in</p>
            <ul className="mt-1.5 space-y-1 text-xs text-slate-600">
              <li>
                <span className="font-medium text-slate-800">CP-2002</span> — the affiliate nightmare. Guaranteed
                approval, no credit check, fake urgency. Six findings, three that block shipping.
              </li>
              <li>
                <span className="font-medium text-slate-800">CP-2007</span> — reads perfectly clean and passes every
                objective rule. Only the AI screen catches it.
              </li>
              <li>
                <span className="font-medium text-slate-800">The partner side</span> — open a submission as a
                reviewer, create a partner link, and view it in a private window. No account needed.
              </li>
            </ul>
          </div>
        </div>

        <div className="space-y-4">
          <Card className="p-5">
            {error ? (
              <p className="mb-3 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-inset ring-rose-200">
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
                <input name="email" type="email" required className={inputClass} placeholder="you@clearpath.test" />
              </Field>
              <Field label="Password" required>
                <input name="password" type="password" required minLength={8} className={inputClass} />
              </Field>
              <Button type="submit" className="w-full">Sign in</Button>
            </form>
            <p className="mt-3 text-[11px] text-slate-500">
              Demo password for every account: <code className="text-slate-700">clearpath2026</code>
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}

import { redirect } from "next/navigation";
import { auth, signIn } from "@/auth";
import { Card, Button, Field, inputClass } from "@/components/ui";

export default async function SignIn({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await auth();
  if (session?.user) redirect("/");
  const { error } = await searchParams;
  const googleEnabled = Boolean(process.env.AUTH_GOOGLE_ID);

  return (
    <div className="mx-auto mt-10 max-w-sm">
      <div className="mb-6 text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-sm font-bold text-white">
          CP
        </div>
        <h1 className="text-lg font-semibold text-slate-900">ClearPath Compliance</h1>
        <p className="mt-1 text-sm text-slate-500">Marketing compliance review</p>
      </div>

      <Card className="p-5">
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
              // next-auth throws a redirect on success; only a real auth failure
              // should land the user back here with an error.
              if (err instanceof Error && err.message === "NEXT_REDIRECT") throw err;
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
          <Button type="submit" className="w-full">
            Sign in
          </Button>
        </form>
      </Card>

      <Card className="mt-4 p-4">
        <p className="mb-2 text-xs font-semibold text-slate-700">Demo accounts</p>
        <ul className="space-y-1 text-[11px] text-slate-600">
          <li><code className="text-slate-800">manager@clearpath.test</code> — compliance manager</li>
          <li><code className="text-slate-800">reviewer@clearpath.test</code> — reviewer</li>
          <li><code className="text-slate-800">partner@ratescout.test</code> — affiliate partner</li>
          <li><code className="text-slate-800">partner@fastcash.test</code> — affiliate partner</li>
        </ul>
        <p className="mt-2 text-[11px] text-slate-500">Password for all: <code className="text-slate-800">clearpath2026</code></p>
      </Card>
    </div>
  );
}

import { redirect } from "next/navigation";
import { auth } from "@/auth";

export default async function Home() {
  const session = await auth();
  if (!session?.user) redirect("/signin");
  // Partners reach their work through capability links rather than an account,
  // so a signed-in partner has nowhere of their own to land. The rule library
  // is the one thing in here that is genuinely for them.
  redirect(session.user.role === "PARTNER" ? "/rules" : "/queue");
}

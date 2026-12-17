import { redirect } from "next/navigation";
import { auth } from "@/auth";

export default async function Home() {
  const session = await auth();
  if (!session?.user) redirect("/signin");
  // Partners have no queue to triage — their home is their own submissions.
  redirect(session.user.role === "PARTNER" ? "/submissions" : "/queue");
}

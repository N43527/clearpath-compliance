/** Probe what this Resend key is actually allowed to send to. */
import { Resend } from "resend";
async function main() {
  const key = process.env.RESEND_API_KEY;
  if (!key) return console.log("no key");
  const resend = new Resend(key);
  const targets = [
    process.env.NOTIFY_TEST_TO || "nivedh@gmail.com",
    "nivedh+ratescout@gmail.com",
  ];
  for (const to of targets) {
    const res = await resend.emails.send({
      from: process.env.NOTIFY_FROM || "ClearPath Compliance <onboarding@resend.dev>",
      to,
      subject: `ClearPath deliverability probe → ${to}`,
      text: "If you are reading this, this address is deliverable with the current Resend configuration.",
    });
    console.log(`${to}: ${res.error ? "REJECTED — " + res.error.message : "accepted id=" + res.data?.id}`);
  }
}
main();

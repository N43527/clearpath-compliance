/** Send a decision email with the deployed URL so the link is real. */
import { PrismaClient } from "@prisma/client";
import { createShareLink } from "../src/lib/shareLinks";
import { sendEmail, decisionEmail, appUrl } from "../src/lib/notify";

async function main() {
  const p = new PrismaClient();
  const ref = process.argv[2] ?? "CP-2008";
  const sub = await p.submission.findUnique({
    where: { reference: ref },
    include: {
      submittedBy: true,
      versions: {
        orderBy: { versionNo: "desc" },
        take: 1,
        include: { findings: { where: { status: { not: "DISMISSED" } }, orderBy: { severity: "asc" } } },
      },
    },
  });
  if (!sub) throw new Error(`${ref} not found`);
  const v = sub.versions[0];

  const link = await createShareLink(sub.id, sub.submittedById);
  const url = appUrl(`/p/${link.token}`);

  const mail = decisionEmail({
    decision: "REQUEST_CHANGES",
    reference: sub.reference,
    title: sub.title,
    reviewerName: "Marcus Reyes",
    notes:
      "This one is about tone rather than a missing disclosure. The copy leads with debt collectors and eviction, which reads as targeting people in distress. Please rewrite the opening around what the product does, not what the reader is afraid of.",
    findings: v.findings.map((f) => ({ severity: f.severity, title: f.title, suggestion: f.suggestion })),
    linkUrl: url,
  });

  await sendEmail({
    dedupeKey: `prodtest:${sub.id}:${Date.now()}`,
    to: sub.submittedBy.email,
    subject: mail.subject,
    body: mail.text,
    html: mail.html,
    submissionId: sub.id,
    actionUrl: url,
  });

  const rec = await p.notification.findFirst({ orderBy: { createdAt: "desc" } });
  console.log(`subject   : ${rec?.subject}`);
  console.log(`addressed : ${rec?.toEmail}`);
  console.log(`delivered : ${process.env.NOTIFY_REDIRECT_TO}`);
  console.log(`status    : ${rec?.status}  ${rec?.error ?? ""}`);
  console.log(`provider  : ${rec?.providerId}`);
  console.log(`link      : ${url}`);
  await p.$disconnect();
}
main();

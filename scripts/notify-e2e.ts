/** Exercise the real decision→email path against a live submission. */
import { PrismaClient } from "@prisma/client";
import { createShareLink } from "../src/lib/shareLinks";
import { sendEmail, decisionEmail, appUrl } from "../src/lib/notify";

async function main() {
  const p = new PrismaClient();
  const sub = await p.submission.findUnique({
    where: { reference: "CP-2002" },
    include: {
      submittedBy: true,
      versions: {
        orderBy: { versionNo: "desc" },
        take: 1,
        include: { findings: { where: { status: { not: "DISMISSED" } }, orderBy: { severity: "asc" } } },
      },
    },
  });
  if (!sub) throw new Error("CP-2002 missing");
  const v = sub.versions[0];

  const link = await createShareLink(sub.id, sub.submittedById);
  const mail = decisionEmail({
    decision: "REQUEST_CHANGES",
    reference: sub.reference,
    title: sub.title,
    reviewerName: "Marcus Reyes",
    notes:
      "We cannot run this as written. Guaranteed approval and no-credit-check are prohibited claims regardless of accuracy, and the 5.99% has to be stated as an APR.",
    findings: v.findings.map((f) => ({ severity: f.severity, title: f.title, suggestion: f.suggestion })),
    linkUrl: appUrl(`/p/${link.token}`),
  });

  await sendEmail({
    dedupeKey: `e2e:${Date.now()}`,
    to: sub.submittedBy.email,
    subject: mail.subject,
    body: mail.text,
    html: mail.html,
    submissionId: sub.id,
    actionUrl: appUrl(`/p/${link.token}`),
  });

  const rec = await p.notification.findFirst({ orderBy: { createdAt: "desc" } });
  console.log(`addressed to : ${rec?.toEmail}`);
  console.log(`status       : ${rec?.status}`);
  console.log(`provider id  : ${rec?.providerId ?? "—"}`);
  console.log(`error        : ${rec?.error ?? "none"}`);
  console.log(`findings sent: ${v.findings.length}`);
  console.log(`link         : ${appUrl(`/p/${link.token}`)}`);
  await p.$disconnect();
}
main();

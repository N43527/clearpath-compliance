/**
 * Run a real decision, the way the app does it: record the review, move the
 * status, audit it, then email. The previous script emailed without deciding,
 * which produced a partner page that said "we're reviewing this" alongside an
 * email saying changes were needed — the two disagreeing is exactly what
 * putting both in one code path prevents.
 */
import { PrismaClient } from "@prisma/client";
import { createShareLink } from "../src/lib/shareLinks";
import { sendEmail, decisionEmail, appUrl } from "../src/lib/notify";

async function main() {
  const p = new PrismaClient();
  const ref = process.argv[2] ?? "CP-2008";
  const notes = process.argv[3] ??
    "This one is about tone rather than a missing disclosure. The copy leads with debt collectors and eviction, which reads as targeting people in distress. Please rewrite the opening around what the product does, not what the reader is afraid of.";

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
  const reviewer = await p.user.findUnique({ where: { email: "reviewer@clearpath.test" } });
  if (!reviewer) throw new Error("reviewer missing");

  await p.review.create({
    data: { versionId: v.id, reviewerId: reviewer.id, decision: "REQUEST_CHANGES", notes },
  });
  await p.submission.update({
    where: { id: sub.id },
    data: { status: "CHANGES_REQUESTED", assignedToId: reviewer.id, decidedAt: null },
  });
  await p.auditEvent.create({
    data: {
      submissionId: sub.id,
      actorId: reviewer.id,
      action: "REQUEST_CHANGES",
      summary: `v${v.versionNo} — changes requested.`,
    },
  });

  const link = await createShareLink(sub.id, sub.submittedById);
  const url = appUrl(`/p/${link.token}`);
  const mail = decisionEmail({
    decision: "REQUEST_CHANGES",
    reference: sub.reference,
    title: sub.title,
    reviewerName: reviewer.name ?? "Marcus Reyes",
    notes,
    findings: v.findings.map((f) => ({ severity: f.severity, title: f.title, suggestion: f.suggestion })),
    linkUrl: url,
  });
  await sendEmail({
    dedupeKey: `decide:${v.id}:REQUEST_CHANGES:${Date.now()}`,
    to: sub.submittedBy.email,
    subject: mail.subject,
    body: mail.text,
    html: mail.html,
    submissionId: sub.id,
    actionUrl: url,
  });

  const after = await p.submission.findUnique({ where: { id: sub.id }, select: { status: true } });
  console.log(`status  : ${after?.status}`);
  console.log(`editable: ${after?.status === "CHANGES_REQUESTED"}`);
  console.log(`link    : ${url}`);
  await p.$disconnect();
}
main();

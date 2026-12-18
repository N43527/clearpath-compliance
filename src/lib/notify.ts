/**
 * Notifications.
 *
 * Two audiences, two channels, for a reason:
 *
 *   Partners get email. They are outside the system and may never log in, so
 *   email is their only reliable channel — and it is what carries the
 *   capability link back into the product.
 *
 *   Compliance staff get in-app. They are already in the queue all day, and
 *   emailing them would rebuild the inbox sprawl this product exists to
 *   replace.
 *
 * Every notification is written to the database before any delivery is
 * attempted. The row is the audit trail, the retry source and what a resend
 * button would act on; the provider is transport on top of it.
 */

import { Resend } from "resend";
import { prisma } from "./prisma";
import type { Decision, Severity } from "@prisma/client";

const FROM = process.env.NOTIFY_FROM || "ClearPath Compliance <onboarding@resend.dev>";

/**
 * Staging safeguard. Resend will not deliver to arbitrary addresses until a
 * domain is verified, so a deployment can route everything to one inbox while
 * still recording the true recipient. Unset in production and mail goes where
 * it is addressed.
 */
const REDIRECT_TO = process.env.NOTIFY_REDIRECT_TO;

export function appUrl(path = ""): string {
  const base =
    process.env.AUTH_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "http://localhost:3000");
  return `${base.replace(/\/$/, "")}${path}`;
}

type EmailInput = {
  dedupeKey: string;
  to: string;
  subject: string;
  body: string;
  html?: string;
  submissionId?: string;
  actionUrl?: string;
};

/**
 * Queue an email and attempt delivery.
 *
 * Returns quietly when the dedupe key has already been used: a double-clicked
 * Approve must not email the partner twice, and the unique constraint is a
 * more reliable guard than remembering to check first.
 */
export async function sendEmail(input: EmailInput): Promise<void> {
  let row;
  try {
    row = await prisma.notification.create({
      data: {
        channel: "EMAIL",
        dedupeKey: input.dedupeKey,
        toEmail: input.to,
        subject: input.subject,
        body: input.body,
        html: input.html,
        actionUrl: input.actionUrl,
        submissionId: input.submissionId,
      },
    });
  } catch {
    return; // already queued for this exact event
  }

  const key = process.env.RESEND_API_KEY;
  if (!key) {
    await prisma.notification.update({
      where: { id: row.id },
      data: { status: "SKIPPED", error: "No RESEND_API_KEY configured" },
    });
    return;
  }

  const deliverTo = REDIRECT_TO || input.to;
  const redirected = Boolean(REDIRECT_TO && REDIRECT_TO !== input.to);

  try {
    const resend = new Resend(key);
    const res = await resend.emails.send({
      from: FROM,
      to: deliverTo,
      subject: redirected ? `[→ ${input.to}] ${input.subject}` : input.subject,
      text: redirected ? `(Routed here from ${input.to} by NOTIFY_REDIRECT_TO)\n\n${input.body}` : input.body,
      html: input.html
        ? redirected
          ? `<p style="background:#fef3c7;padding:8px 12px;border-radius:6px;font:13px system-ui">Routed here from <b>${input.to}</b> by NOTIFY_REDIRECT_TO.</p>${input.html}`
          : input.html
        : undefined,
    });

    if (res.error) throw new Error(res.error.message);

    await prisma.notification.update({
      where: { id: row.id },
      data: { status: "SENT", sentAt: new Date(), providerId: res.data?.id },
    });
  } catch (err) {
    // A failed email must never fail the review action that triggered it. The
    // decision is already recorded; the notification can be retried.
    await prisma.notification.update({
      where: { id: row.id },
      data: { status: "FAILED", error: err instanceof Error ? err.message : "Unknown error" },
    });
  }
}

/** In-app notification for staff. No transport, so it is SENT on creation. */
export async function notifyStaff(input: {
  dedupeKey: string;
  toUserId: string;
  subject: string;
  body: string;
  actionUrl?: string;
  submissionId?: string;
}): Promise<void> {
  try {
    await prisma.notification.create({
      data: {
        channel: "IN_APP",
        status: "SENT",
        sentAt: new Date(),
        dedupeKey: input.dedupeKey,
        toUserId: input.toUserId,
        subject: input.subject,
        body: input.body,
        actionUrl: input.actionUrl,
        submissionId: input.submissionId,
      },
    });
  } catch {
    /* already notified for this event */
  }
}

/** Everyone who should hear about queue-level activity. */
export async function staffRecipients(excludeUserId?: string) {
  return prisma.user.findMany({
    where: { role: { in: ["REVIEWER", "MANAGER", "ADMIN"] }, id: { not: excludeUserId } },
    select: { id: true },
  });
}

// ---------------------------------------------------------------- templates

const SEVERITY_WORD: Record<Severity, string> = {
  BLOCKER: "Blocks launch",
  HIGH: "Must fix",
  MEDIUM: "Should fix",
  LOW: "Optional",
  INFO: "Note",
};

export type DecisionEmailInput = {
  decision: Decision;
  reference: string;
  title: string;
  reviewerName: string;
  notes?: string | null;
  findings: { severity: Severity; title: string; suggestion: string | null }[];
  linkUrl: string;
};

/**
 * The decision email.
 *
 * It carries the findings inline rather than only linking to them. A partner
 * who never clicks still learns what to change, and one who does click arrives
 * at a page that already matches what they read.
 */
export function decisionEmail(i: DecisionEmailInput): { subject: string; text: string; html: string } {
  const subject =
    i.decision === "APPROVE"
      ? `Approved: ${i.title} (${i.reference})`
      : i.decision === "REJECT"
        ? `Not approved: ${i.title} (${i.reference})`
        : `Changes needed: ${i.title} (${i.reference})`;

  const lead =
    i.decision === "APPROVE"
      ? "You're clear to run this ad. No further action needed."
      : i.decision === "REJECT"
        ? "We can't run this one as written, and the changes needed go beyond editing the copy."
        : `${i.findings.length} ${i.findings.length === 1 ? "thing needs" : "things need"} changing before this ad can run.`;

  const lines: string[] = [`${i.reference} — ${i.title}`, "", lead, ""];
  if (i.notes) lines.push(`From ${i.reviewerName}:`, i.notes, "");
  if (i.decision !== "APPROVE" && i.findings.length) {
    lines.push("What to change:");
    i.findings.forEach((f, n) =>
      lines.push(`  ${n + 1}. [${SEVERITY_WORD[f.severity]}] ${f.title}`, `     ${f.suggestion ?? ""}`.trimEnd()),
    );
    lines.push("");
  }
  lines.push(
    i.decision === "APPROVE" ? `View it: ${i.linkUrl}` : `Make the changes here: ${i.linkUrl}`,
    "",
    "This link is private to you and to this one ad. No account needed.",
  );

  const colour = i.decision === "APPROVE" ? "#059669" : i.decision === "REJECT" ? "#e11d48" : "#d97706";
  const findingHtml =
    i.decision !== "APPROVE" && i.findings.length
      ? `<table role="presentation" width="100%" style="border-collapse:collapse;margin:16px 0">${i.findings
          .map(
            (f) => `<tr><td style="padding:10px 12px;border:1px solid #e2e8f0;border-radius:6px">
              <div style="font:600 12px system-ui;color:${f.severity === "BLOCKER" ? "#e11d48" : "#d97706"}">${SEVERITY_WORD[f.severity]}</div>
              <div style="font:600 14px system-ui;color:#0f172a;margin-top:2px">${escapeHtml(f.title)}</div>
              ${f.suggestion ? `<div style="font:14px system-ui;color:#475569;margin-top:4px">${escapeHtml(f.suggestion)}</div>` : ""}
            </td></tr><tr><td style="height:8px"></td></tr>`,
          )
          .join("")}</table>`
      : "";

  const html = `<div style="max-width:560px;margin:0 auto;font:14px/1.6 system-ui,-apple-system,sans-serif;color:#0f172a">
  <div style="font:12px system-ui;color:#94a3b8;margin-bottom:16px">ClearPath Financial · Marketing compliance</div>
  <div style="border-left:3px solid ${colour};padding-left:12px;margin-bottom:16px">
    <div style="font:600 17px system-ui">${escapeHtml(lead)}</div>
    <div style="font:13px system-ui;color:#64748b;margin-top:2px">${escapeHtml(i.reference)} — ${escapeHtml(i.title)}</div>
  </div>
  ${i.notes ? `<div style="background:#f8fafc;border-radius:8px;padding:12px 14px;margin-bottom:8px"><div style="font:600 11px system-ui;color:#94a3b8;text-transform:uppercase;letter-spacing:.04em">Note from ${escapeHtml(i.reviewerName)}</div><div style="margin-top:4px;color:#334155">${escapeHtml(i.notes)}</div></div>` : ""}
  ${findingHtml}
  <a href="${i.linkUrl}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;padding:11px 18px;border-radius:8px;font:600 14px system-ui">${i.decision === "APPROVE" ? "View the ad" : "Make the changes"}</a>
  <div style="font:12px system-ui;color:#94a3b8;margin-top:20px">This link is private to you and to this one ad. No account needed.</div>
</div>`;

  return { subject, text: lines.join("\n"), html };
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
}

import type { Channel, Decision, FindingSource, ProductType, Severity, SubmissionStatus } from "@prisma/client";

export const PRODUCT_LABEL: Record<ProductType, string> = {
  PERSONAL_LOAN: "Personal loan",
  CREDIT_CARD: "Credit card",
  MORTGAGE_PREQUAL: "Mortgage prequal",
};

export const CHANNEL_LABEL: Record<Channel, string> = {
  PAID_SEARCH: "Paid search",
  PAID_SOCIAL: "Paid social",
  DISPLAY: "Display",
  EMAIL: "Email",
  SMS: "SMS",
  AFFILIATE_LANDING_PAGE: "Affiliate page",
};

export const STATUS_LABEL: Record<SubmissionStatus, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  SCREENING: "Screening",
  IN_REVIEW: "In review",
  CHANGES_REQUESTED: "Changes requested",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  WITHDRAWN: "Withdrawn",
};

export const STATUS_CLASS: Record<SubmissionStatus, string> = {
  DRAFT: "bg-slate-100 text-slate-700 ring-slate-200",
  SUBMITTED: "bg-sky-50 text-sky-700 ring-sky-200",
  SCREENING: "bg-violet-50 text-violet-700 ring-violet-200",
  IN_REVIEW: "bg-amber-50 text-amber-800 ring-amber-200",
  CHANGES_REQUESTED: "bg-orange-50 text-orange-800 ring-orange-200",
  APPROVED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  REJECTED: "bg-rose-50 text-rose-700 ring-rose-200",
  WITHDRAWN: "bg-slate-100 text-slate-500 ring-slate-200",
};

export const SEVERITY_CLASS: Record<Severity, string> = {
  BLOCKER: "bg-rose-600 text-white",
  HIGH: "bg-orange-500 text-white",
  MEDIUM: "bg-amber-400 text-amber-950",
  LOW: "bg-slate-300 text-slate-800",
  INFO: "bg-slate-200 text-slate-700",
};

export const SOURCE_LABEL: Record<FindingSource, string> = {
  RULE: "Rule",
  AI: "AI",
  REVIEWER: "Reviewer",
};

export const DECISION_LABEL: Record<Decision, string> = {
  APPROVE: "Approved",
  REQUEST_CHANGES: "Changes requested",
  REJECT: "Rejected",
};

export const PRIORITY_LABEL: Record<number, string> = {
  1: "Expedite (4h)",
  2: "Standard (24h)",
  3: "Low (72h)",
};

export function relativeTime(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  const diff = Date.now() - d.getTime();
  const abs = Math.abs(diff);
  const mins = Math.round(abs / 60_000);
  const hours = Math.round(abs / 3_600_000);
  const days = Math.round(abs / 86_400_000);
  const unit = mins < 60 ? `${mins}m` : hours < 48 ? `${hours}h` : `${days}d`;
  return diff >= 0 ? `${unit} ago` : `in ${unit}`;
}

export function durationHours(from: Date | null, to: Date | null): number | null {
  if (!from || !to) return null;
  return (to.getTime() - from.getTime()) / 3_600_000;
}

export function isOverdue(dueAt: Date | null, status: SubmissionStatus): boolean {
  if (!dueAt) return false;
  if (["APPROVED", "REJECTED", "WITHDRAWN"].includes(status)) return false;
  return dueAt.getTime() < Date.now();
}


/**
 * Severity, as a partner reads it.
 *
 * "Must fix" rendered in two different colours for BLOCKER and HIGH told the
 * reader nothing — same words, different colour, no explanation. Each level now
 * has its own label and its own consequence, so the colour is reinforcement
 * rather than the only signal.
 */
export const PARTNER_SEVERITY: Record<
  Severity,
  { label: string; consequence: string; chip: string }
> = {
  BLOCKER: {
    label: "Blocks launch",
    consequence: "This ad cannot run until this is changed.",
    chip: "bg-rose-600 text-white",
  },
  HIGH: {
    label: "Must fix",
    consequence: "We will send this back if it is left as is.",
    chip: "bg-orange-500 text-white",
  },
  MEDIUM: {
    label: "Should fix",
    consequence: "Not a blocker, but it is likely to come up.",
    chip: "bg-amber-400 text-amber-950",
  },
  LOW: {
    label: "Optional",
    consequence: "A small improvement, your call.",
    chip: "bg-slate-200 text-slate-700",
  },
  INFO: {
    label: "For information",
    consequence: "No change needed.",
    chip: "bg-slate-100 text-slate-600",
  },
};

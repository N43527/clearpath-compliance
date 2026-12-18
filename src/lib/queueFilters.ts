/**
 * Queue filtering.
 *
 * Kept out of the page component because the rules are fiddly and worth
 * testing: multi-select within a facet is OR, across facets is AND, and text
 * search spans reference, title and partner so one box covers the three things
 * people actually paste in.
 */

import type { Channel, ProductType, Severity, SubmissionStatus } from "@prisma/client";

/**
 * The three places work can be.
 *
 * Status alone did not answer "where do I go to see what is done" — a reviewer
 * had to know which of eight statuses counted as finished. These group them
 * into the only three questions anyone actually asks: what have we not started,
 * what is moving, and what is settled.
 *
 * CHANGES_REQUESTED sits in Active rather than Done on purpose. The work is not
 * finished, it is parked with the partner, and a submission that sits there for
 * a week is a throughput problem that Done would hide.
 */
export const STAGES = {
  backlog: {
    label: "Backlog",
    hint: "Submitted, nobody has picked it up",
    statuses: ["SUBMITTED", "SCREENING"] as const,
  },
  active: {
    label: "In progress",
    hint: "Being reviewed, or back with the partner",
    statuses: ["IN_REVIEW", "CHANGES_REQUESTED"] as const,
  },
  done: {
    label: "Done",
    hint: "Approved, rejected or withdrawn",
    statuses: ["APPROVED", "REJECTED", "WITHDRAWN"] as const,
  },
  // Not a stage so much as an escape hatch. Any link that cannot know which
  // stage its target is in — "see this partner's ads", a pasted reference —
  // has to land somewhere that is never empty for the wrong reason.
  all: {
    label: "All",
    hint: "Every submission, whatever state it is in",
    statuses: [
      "DRAFT",
      "SUBMITTED",
      "SCREENING",
      "IN_REVIEW",
      "CHANGES_REQUESTED",
      "APPROVED",
      "REJECTED",
      "WITHDRAWN",
    ] as const,
  },
} as const;

export type Stage = keyof typeof STAGES;
export const STAGE_ORDER: Stage[] = ["backlog", "active", "done", "all"];

export function isStage(v: string | undefined): v is Stage {
  return v === "backlog" || v === "active" || v === "done" || v === "all";
}

export type QueueQuery = {
  stage: Stage;
  q?: string;
  status: SubmissionStatus[];
  product: ProductType[];
  channel: Channel[];
  partner: string[];
  owner?: string;      // user id, "me", or "none"
  severity?: Severity; // minimum severity present
  overdue?: boolean;
  sort: Sort;
  dir: Dir;
};

export type Sort = "due" | "risk" | "findings" | "created" | "ref";
export type Dir = "asc" | "desc";

const SORTS: Sort[] = ["due", "risk", "findings", "created", "ref"];
const SEVERITIES: Severity[] = ["BLOCKER", "HIGH", "MEDIUM", "LOW", "INFO"];

/** Repeated params arrive as "a,b"; a single value is just "a". */
function list(v: string | undefined): string[] {
  return v ? v.split(",").filter(Boolean) : [];
}

export function parseQuery(sp: Record<string, string | undefined>): QueueQuery {
  return {
    // Default to the work in flight: a reviewer opening the queue wants what is
    // moving, not the archive.
    stage: isStage(sp.stage) ? sp.stage : "active",
    q: sp.q?.trim() || undefined,
    status: list(sp.status) as SubmissionStatus[],
    product: list(sp.product) as ProductType[],
    channel: list(sp.channel) as Channel[],
    partner: list(sp.partner),
    owner: sp.owner || undefined,
    severity: SEVERITIES.includes(sp.severity as Severity) ? (sp.severity as Severity) : undefined,
    overdue: sp.overdue === "1",
    sort: SORTS.includes(sp.sort as Sort) ? (sp.sort as Sort) : "due",
    dir: sp.dir === "desc" ? "desc" : "asc",
  };
}

/** Build a URL with one facet toggled on or off, preserving everything else. */
export function toggleUrl(q: QueueQuery, facet: keyof QueueQuery, value: string): string {
  const next: Record<string, string> = serialize(q);
  const current = list(next[facet as string]);
  const has = current.includes(value);
  const updated = has ? current.filter((v) => v !== value) : [...current, value];
  if (updated.length) next[facet as string] = updated.join(",");
  else delete next[facet as string];
  return `/queue?${new URLSearchParams(next).toString()}`;
}

export function setUrl(q: QueueQuery, patch: Record<string, string | undefined>): string {
  const next = serialize(q);
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || v === "") delete next[k];
    else next[k] = v;
  }
  return `/queue?${new URLSearchParams(next).toString()}`;
}

function serialize(q: QueueQuery): Record<string, string> {
  const out: Record<string, string> = {};
  if (q.stage !== "active") out.stage = q.stage;
  if (q.q) out.q = q.q;
  if (q.status.length) out.status = q.status.join(",");
  if (q.product.length) out.product = q.product.join(",");
  if (q.channel.length) out.channel = q.channel.join(",");
  if (q.partner.length) out.partner = q.partner.join(",");
  if (q.owner) out.owner = q.owner;
  if (q.severity) out.severity = q.severity;
  if (q.overdue) out.overdue = "1";
  if (q.sort !== "due") out.sort = q.sort;
  if (q.dir !== "asc") out.dir = q.dir;
  return out;
}

export function activeCount(q: QueueQuery): number {
  return (
    (q.q ? 1 : 0) +
    q.status.length +
    q.product.length +
    q.channel.length +
    q.partner.length +
    (q.owner ? 1 : 0) +
    (q.severity ? 1 : 0) +
    (q.overdue ? 1 : 0)
  );
}

/**
 * Saved views. These are the questions a compliance team actually asks every
 * morning, and making each one a single click is most of the value of having
 * filters at all.
 */
export const SAVED_VIEWS: { label: string; href: string; hint: string }[] = [
  { label: "Needs triage", href: "/queue?stage=backlog&owner=none", hint: "Submitted and unassigned" },
  { label: "My work", href: "/queue?owner=me", hint: "In progress and assigned to you" },
  { label: "Blockers", href: "/queue?severity=BLOCKER", hint: "Cannot ship as written" },
  { label: "Overdue", href: "/queue?overdue=1", hint: "Past the SLA deadline" },
  { label: "Affiliates", href: "/queue?channel=AFFILIATE_LANDING_PAGE,PAID_SOCIAL", hint: "Third-party creative" },
  { label: "Awaiting partner", href: "/queue?status=CHANGES_REQUESTED", hint: "Sent back, not yet revised" },
  { label: "Recently approved", href: "/queue?stage=done&status=APPROVED&sort=created&dir=desc", hint: "Cleared to run" },
];

export function matchesText(
  q: string | undefined,
  row: { reference: string; title: string; partnerName: string },
): boolean {
  if (!q) return true;
  const needle = q.toLowerCase();
  return (
    row.reference.toLowerCase().includes(needle) ||
    row.title.toLowerCase().includes(needle) ||
    row.partnerName.toLowerCase().includes(needle)
  );
}

/**
 * Queue filtering.
 *
 * Kept out of the page component because the rules are fiddly and worth
 * testing: multi-select within a facet is OR, across facets is AND, and text
 * search spans reference, title and partner so one box covers the three things
 * people actually paste in.
 */

import type { Channel, ProductType, Severity, SubmissionStatus } from "@prisma/client";

export type QueueQuery = {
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
  { label: "Needs triage", href: "/queue?owner=none", hint: "Unassigned and still open" },
  { label: "My work", href: "/queue?owner=me", hint: "Assigned to you" },
  { label: "Blockers", href: "/queue?severity=BLOCKER&dir=asc", hint: "Cannot ship as written" },
  { label: "Overdue", href: "/queue?overdue=1", hint: "Past the SLA deadline" },
  { label: "Affiliates", href: "/queue?channel=AFFILIATE_LANDING_PAGE,PAID_SOCIAL", hint: "Third-party creative" },
  { label: "Awaiting partner", href: "/queue?status=CHANGES_REQUESTED", hint: "Sent back, not yet revised" },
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

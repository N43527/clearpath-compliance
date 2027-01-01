import { z } from "zod";

/**
 * Input validation at the trust boundary.
 *
 * Every Server Action is a publicly POST-able endpoint. The form that renders
 * the fields is not a guard: a `<select>` with three options does not stop a
 * fourth value arriving, and the UI hiding a control does not stop the action
 * being called. So the action validates its own input, in the action, before
 * anything is read from the database or written to it.
 *
 * Two concrete things this fixes, both of which were real:
 *
 *   1. `severity` and `decision` arrived as `String(formData.get(...))` and
 *      were then *asserted* into their enum types with `as`. That is a lie to
 *      the type checker. A value Prisma does not recognise reached the
 *      database and came back as an opaque enum error, surfaced to the user as
 *      a 500 on a form they filled in correctly.
 *   2. No field had a length bound, so body copy was only bounded by what the
 *      request body would carry. The text is forwarded to a paid model call,
 *      so an unbounded field is also an unbounded bill.
 *
 * Bounds are set with roughly 10x headroom over the longest value the system
 * has actually held (longest body copy on record: 297 characters), so they
 * reject abuse without ever rejecting real work.
 */

/** Prisma cuid: 25 lowercase alphanumerics. Bounded here so a malformed id
 *  fails with a clear message instead of as a foreign-key error later. */
const ID_RE = /^[a-z0-9]{20,32}$/;

/** `crypto.randomUUID()`, as minted by the idempotency hidden input. */
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Required text. Trimmed first, then bounded, so "   " is empty, not valid. */
const required = (label: string, max: number, min = 1) =>
  z
    .string({ error: `${label} is required.` })
    .trim()
    .min(min, `${label} is required.`)
    .max(max, `${label} is too long (limit ${max} characters).`);

/** Optional text. Absent, empty and whitespace-only all collapse to undefined,
 *  which is what the Prisma calls already expect for "leave this unset". */
const optional = (label: string, max: number) =>
  z
    .string()
    .max(max, `${label} is too long (limit ${max} characters).`)
    .optional()
    .transform((s) => s?.trim() || undefined);

/** An optional foreign key. Empty collapses to null, not undefined, because
 *  these are passed straight to Prisma where null means "no relation". */
const optionalRef = (label: string) =>
  z
    .string()
    .optional()
    .transform((s) => s?.trim() || null)
    .refine((s) => s === null || ID_RE.test(s), `Malformed ${label}.`);

/** The per-render idempotency key. A malformed one is rejected rather than
 *  silently dropped: a replay guard that quietly stops guarding is worse than
 *  no guard, because nothing reports it. */
const requestId = z
  .string()
  .optional()
  .transform((s) => s?.trim() || null)
  .refine((s) => s === null || UUID_RE.test(s), "Malformed request id.");

export const SEVERITIES = ["BLOCKER", "HIGH", "MEDIUM", "LOW", "INFO"] as const;
export const DECISIONS = ["APPROVE", "REQUEST_CHANGES", "REJECT"] as const;

const severity = z.enum(SEVERITIES, { error: "Unknown severity." });

/** A checkbox is "on" when ticked and absent otherwise. It is never "false". */
const checkbox = z
  .string()
  .optional()
  .transform((s) => s === "on");

export const reviseSchema = z.object({
  bodyCopy: required("Body copy", 20_000, 10),
  headline: optional("Headline", 300),
  disclosure: optional("Disclosure", 5_000),
  landingUrl: optional("Landing URL", 2_000),
  changeNote: optional("Change note", 1_000),
});

export const decideSchema = z.object({
  decision: z.enum(DECISIONS, { error: "Pick a decision." }),
  notes: optional("Notes", 5_000),
});

export const addFindingSchema = z.object({
  title: required("A finding title", 200),
  severity: severity.default("MEDIUM"),
  detail: z.string().max(5_000, "Detail is too long.").optional().transform((s) => s?.trim() ?? ""),
  suggestion: optional("Suggestion", 2_000),
  requestId,
});

export const updateFindingSchema = z.object({
  title: required("A finding title", 200),
  detail: z.string().max(5_000, "Detail is too long.").optional().transform((s) => s?.trim() ?? ""),
  suggestion: z.string().max(2_000, "Suggestion is too long.").optional().transform((s) => s?.trim() ?? ""),
  excerpt: z.string().max(2_000, "Excerpt is too long.").optional().transform((s) => s?.trim() ?? ""),
  severity: severity.optional(),
});

/**
 * Comment bodies are bounded but not required.
 *
 * An empty comment box is a no-op, not an error. Throwing from a Server Action
 * renders an error page, so requiring a body here would mean that pressing
 * send with nothing typed shows a crash instead of doing nothing. The existing
 * `if (!body) return` is the right behaviour and is preserved; this only adds
 * the upper bound that was missing.
 */
const commentBody = z
  .string()
  .max(10_000, "That comment is too long (limit 10000 characters).")
  .optional()
  .transform((s) => s?.trim() ?? "");

export const addCommentSchema = z.object({
  body: commentBody,
  internal: checkbox,
  findingId: optionalRef("finding id"),
  requestId,
});

export const commentViaLinkSchema = z.object({
  body: commentBody,
  findingId: optionalRef("finding id"),
  requestId,
});

/**
 * Run a schema over a FormData and return typed, trimmed values.
 *
 * Throws a single joined message rather than a Zod error object, because the
 * caller is a Server Action whose thrown message is what the user sees. Field
 * names are included so a rejected form says which field was wrong.
 */
export function parseForm<T extends z.ZodType>(
  schema: T,
  formData: FormData,
): z.infer<T> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const message = parsed.error.issues
      .map((i) => {
        const field = i.path.join(".");
        return field ? `${field}: ${i.message}` : i.message;
      })
      .join(" ");
    throw new Error(message || "That input was not valid.");
  }
  return parsed.data;
}

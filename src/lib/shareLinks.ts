import { randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "./prisma";

/**
 * Capability links for partners.
 *
 * Security posture, stated plainly because a link that grants access without a
 * password deserves it:
 *
 *  - 256 bits of entropy. Not guessable, not enumerable.
 *  - Scoped to exactly one submission. The token is not a session; holding it
 *    grants nothing anywhere else in the product.
 *  - Expires, and can be revoked. A link forwarded to the wrong person is
 *    recoverable.
 *  - Read and revise only. No approving, no seeing internal notes, no other
 *    partners' work.
 *  - Every use is recorded, so "who saw this" has an answer.
 *
 * What it deliberately does NOT do is authenticate a person. It authenticates
 * a request to act on one submission, which is all the partner workflow needs.
 */

const TTL_DAYS = 30;

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export async function createShareLink(submissionId: string, createdById: string) {
  // One live link per submission: re-issuing replaces the old one rather than
  // accumulating valid tokens nobody is tracking.
  await prisma.shareLink.updateMany({
    where: { submissionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  return prisma.shareLink.create({
    data: {
      token: newToken(),
      submissionId,
      createdById,
      expiresAt: new Date(Date.now() + TTL_DAYS * 86_400_000),
    },
  });
}

export type ResolvedLink =
  | { ok: true; submissionId: string; linkId: string }
  | { ok: false; reason: "unknown" | "revoked" | "expired" };

export async function resolveShareLink(token: string): Promise<ResolvedLink> {
  if (!token || token.length < 20) return { ok: false, reason: "unknown" };

  const link = await prisma.shareLink.findUnique({ where: { token } });
  if (!link) return { ok: false, reason: "unknown" };

  // Constant-time compare on the fetched value. The unique lookup already
  // matched, so this is belt and braces against a future change that moves to
  // a non-unique index.
  const a = Buffer.from(link.token);
  const b = Buffer.from(token);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: "unknown" };

  if (link.revokedAt) return { ok: false, reason: "revoked" };
  if (link.expiresAt < new Date()) return { ok: false, reason: "expired" };

  return { ok: true, submissionId: link.submissionId, linkId: link.id };
}

export async function recordUse(linkId: string) {
  await prisma.shareLink.update({
    where: { id: linkId },
    data: { lastUsedAt: new Date(), useCount: { increment: 1 } },
  });
}

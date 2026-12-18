import { randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "./prisma";

/**
 * Partner intake links.
 *
 * Same capability model as ShareLink, different scope: this one authorises
 * "create a submission for this partner" rather than "read and revise this one
 * ad". Keeping them as separate types rather than one nullable field means a
 * token can never accidentally carry the wrong authority.
 *
 * A year, not thirty days, because an affiliate relationship is ongoing — and
 * an intake link that expires silently means a partner emails their ad instead,
 * which is the failure this exists to prevent.
 */
const TTL_DAYS = 365;

export async function createIntakeLink(partnerId: string, createdById: string) {
  await prisma.intakeLink.updateMany({
    where: { partnerId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return prisma.intakeLink.create({
    data: {
      token: randomBytes(32).toString("base64url"),
      partnerId,
      createdById,
      expiresAt: new Date(Date.now() + TTL_DAYS * 86_400_000),
    },
  });
}

export type ResolvedIntake =
  | { ok: true; partnerId: string; linkId: string }
  | { ok: false; reason: "unknown" | "revoked" | "expired" };

export async function resolveIntakeLink(token: string): Promise<ResolvedIntake> {
  if (!token || token.length < 20) return { ok: false, reason: "unknown" };
  const link = await prisma.intakeLink.findUnique({ where: { token } });
  if (!link) return { ok: false, reason: "unknown" };

  const a = Buffer.from(link.token);
  const b = Buffer.from(token);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: "unknown" };
  if (link.revokedAt) return { ok: false, reason: "revoked" };
  if (link.expiresAt < new Date()) return { ok: false, reason: "expired" };

  return { ok: true, partnerId: link.partnerId, linkId: link.id };
}

export async function recordIntakeUse(linkId: string) {
  await prisma.intakeLink.update({
    where: { id: linkId },
    data: { lastUsedAt: new Date(), useCount: { increment: 1 } },
  });
}

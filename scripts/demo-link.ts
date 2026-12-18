/** Issue a partner link for a submission that is awaiting changes, so the
 *  magic-link flow can be walked end to end. */
import { PrismaClient } from "@prisma/client";
import { createShareLink } from "../src/lib/shareLinks";

async function main() {
  const p = new PrismaClient();
  const reviewer = await p.user.findUnique({ where: { email: "reviewer@clearpath.test" } });

  // Send CP-2002 back so there is something a partner must act on.
  const sub = await p.submission.findUnique({
    where: { reference: "CP-2002" },
    include: { versions: { orderBy: { versionNo: "desc" }, take: 1 } },
  });
  if (!sub || !reviewer) throw new Error("missing fixtures");

  if (sub.status !== "CHANGES_REQUESTED") {
    await p.review.create({
      data: {
        versionId: sub.versions[0].id,
        reviewerId: reviewer.id,
        decision: "REQUEST_CHANGES",
        notes:
          "We cannot run this as written. Guaranteed approval and no-credit-check are both prohibited claims regardless of accuracy, the 5.99% has to be stated as an APR, and the countdown needs a real deadline or it has to go. Happy to look at a rewrite today if you turn it round quickly.",
      },
    });
    await p.submission.update({
      where: { id: sub.id },
      data: { status: "CHANGES_REQUESTED", assignedToId: reviewer.id },
    });
  }

  const link = await createShareLink(sub.id, reviewer.id);
  console.log(`CP-2002 partner link:\n  /p/${link.token}`);
  await p.$disconnect();
}
main();

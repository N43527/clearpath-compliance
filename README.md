# ClearPath Compliance

Marketing compliance review for a consumer lender. Replaces an Excel-and-email
review process that bottlenecks marketing throughput.

**Live:** https://clearpath-compliance-omega.vercel.app · **Stack:** Next.js 16, Postgres (Neon), Prisma, Auth.js, Tailwind, Claude Haiku

---

## The problem, as I read it

ClearPath markets personal loans, credit cards and mortgage prequalification
online and through affiliate partners. Every outbound creative has to be
reviewed against advertising regulation — Reg Z disclosure requirements, UDAAP
deception standards, the MAP Rule for mortgage, FCRA for prescreened offers,
CAN-SPAM and TCPA by channel. Today that review happens in Excel and email, and
it is the constraint on growth.

Affiliates are the sharp edge of it. Partners publish on their own sites, volume
is high, copy quality is low, and **the lender carries the liability for what
the partner says**. That is where review time actually goes.

So I asked what a reviewer's hour is spent on:

1. **Finding the submission** — which thread, which attachment, which version.
2. **Re-checking objective requirements by eye** — is there an APR, is there an
   unsubscribe link, is the NMLS ID present.
3. **Writing the same feedback they wrote last week.**

Only the third needs a human, and only sometimes. The product follows from that.

## What it does

**Structured intake.** Product type and channel are captured at submission,
because the applicable rules depend entirely on those two facts. Disclosure text
is a separate field from body copy — most violations live in the fine print, and
a reviewer should not have to guess where one ends and the other begins.

**Automated pre-screen, before a human opens it.** Two layers:

- **18 deterministic rules** with citations. Objectively present or absent —
  "does the copy state an APR anywhere" has one right answer. Free, instant,
  identical on every run.
- **An AI judgment screen** for net impression: whether a creative that passes
  every literal requirement still leaves a consumer with the wrong idea. No
  regex settles that.

**Findings carry the feedback already written** — the citation, the offending
excerpt, and a concrete suggested rewrite. The reviewer accepts, dismisses, or
adds. That is a judgment task, not a clerical one.

**Blockers cannot be approved away silently.** An open BLOCKER finding disables
approval. The reviewer must dismiss it with a reason or request changes. This is
the control that makes the audit trail mean anything.

**Versioning and an append-only audit trail.** Decisions attach to a version,
never to the case, so a resubmission never rewrites the history of what was
previously approved. Every state change is an immutable event.

**The rule library is published to partners.** Most rejected affiliate creative
is not malicious — the partner did not know an advertised rate has to be an APR.
Publishing the rules with citations moves work left: the partner fixes it before
submitting and the reviewer never sees it. That is throughput that costs zero
reviewer time.

**Self-service pre-check.** A partner pastes their copy and gets the findings in
under a second — citation, offending excerpt, suggested rewrite — with no
submission record created, no reviewer assigned and no SLA clock started. This
is the feature I would argue hardest for: everything else makes a review faster,
this one removes reviews from the queue entirely. The highest-leverage review is
the one that never happens. It runs the identical engine, not an approximation,
so a partner cannot be told one thing here and another at review.

**Partner trust scores, derived from outcomes.** Scrutiny should not be uniform.
A partner whose last twenty submissions were clean does not need the same
attention as one shipping guaranteed-approval copy. Computed from history, not
maintained by hand. Approvals earn trust slowly, rejections cost it quickly —
asymmetric on purpose, because a compliance failure is more informative than a
success.

**Throughput analytics.** Queue latency and review time are reported
**separately**. They have different fixes — latency is staffing and routing,
review time is tooling — and a single combined cycle-time number hides which one
you have. Also tracked: pre-screen **precision** (the share of machine findings
a reviewer did not dismiss) and first-pass approval rate.

## Decisions worth defending

**Why a rules engine *and* a model, not just a model.** A reviewer who sees two
false positives stops reading the flags, and the entire throughput gain
disappears. Objective requirements must be checked by something that is right
every time and can explain itself by citation. The model is scoped to the
judgment calls it is actually better at, and it is given the published rule
library and cannot cite a rule outside it — it does not get to invent
regulation at review time.

**Why the AI screen is best-effort.** If the key is missing, the budget is
spent, or the model errors, the submission still moves and the reviewer is told
the screen was partial. A compliance queue that stalls because a vendor is down
is worse than one with fewer hints.

**Why pre-check is deterministic-only.** It is a surface a partner can hit
repeatedly while iterating on copy, and billing a model call per fix cycle is the
wrong trade. The rules are the part a partner can act on anyway — a
net-impression judgment needs a reviewer.

**Why there is a hard call budget.** A demo click-loop cannot produce a surprise
bill. Results are cached per version, so re-opening a submission never re-bills
and two reviewers looking at the same creative see identical findings —
inconsistent AI output between reviewers destroys trust faster than no AI.

**Why the queue defaults to deadline order, with severity as a filter.** My
first version sorted by machine-assessed risk. That was wrong: a queue that
silently reorders around a model's opinion makes "why is this one first?"
unanswerable, which is a version of the problem the Excel process already had.
The deadline is a commitment the business made, so it is the honest default.
A reviewer who wants to clear blockers first says so explicitly with the
**Blockers only** filter and can see exactly what they are looking at. Every
column is sortable, and filters compose.

**Why `cacheComponents` is off.** Every page reads the live queue. A reviewer
seeing a cached queue would claim work someone else already took.

**What I deliberately did not build.** File/image upload and OCR (the hard part
is the rules, not the storage); a real notification system (email is the thing
being replaced, so adding email back needed more thought than a day allowed);
SSO/SCIM; a rule authoring UI — rules live in version-controlled code with their
tests, which for regulatory logic I think is correct, and the library page reads
from the database so an authoring UI is additive rather than a rewrite.

## Tests

12 tests on the rule engine. They exist because the expensive failure mode is
not a crash — it is a rule that quietly flags the wrong thing. Each case is one
I got wrong while building:

- `2% cash back` must **not** flag as a missing-APR violation — it is money the
  consumer earns, not a rate of finance charge.
- But `0% intro rate` sitting next to that cash-back language **must** still
  flag. Fixing the first bug too bluntly let reward language suppress a real
  violation, which is the more expensive mistake of the two.
- `NMLS ID #1884420` must satisfy the NMLS rule in all its written forms.
- Rules must not fire outside their product or channel scope.

```bash
npm test
```

## Running locally

```bash
npm install
cp .env.example .env     # fill in DATABASE_URL, AUTH_SECRET, optional keys
npm run db:push
npm run db:seed
npm run dev
```

### Demo accounts

Password for all: `clearpath2026`

| Email | Role |
|---|---|
| `manager@clearpath.test` | Compliance manager — queue, assignment, analytics |
| `reviewer@clearpath.test` | Reviewer — triage and decide |
| `partner@ratescout.test` | Affiliate partner — submit and revise |
| `partner@fastcash.test` | Affiliate partner with a poor trust score |

Google sign-in is wired and activates when `AUTH_GOOGLE_ID` is set.

### What to look at

- **CP-2002** — the affiliate nightmare: guaranteed approval, no credit check,
  manufactured urgency, a rate with no APR. Four findings, three blockers.
- **CP-2004** — credit card email missing rates-and-fees, the FCRA prescreen
  opt-out, and CAN-SPAM requirements, plus a `0% intro rate` with no APR.
- **CP-2009** — passes clean. Its `2% cash back` is correctly *not* flagged.
- **CP-2010** — passes clean with a complete mortgage disclosure block.
- **CP-2007 / CP-2008** — literally accurate, pass every deterministic rule.
  These are the AI screen's job: an unsubstantiated savings claim, and copy
  that targets financial distress.

## Schema

`Submission` is the long-lived case. `SubmissionVersion` is an immutable
snapshot of the creative. `Finding`, `Review` attach to a **version**.
`AuditEvent` is append-only. `Rule` is the published library. `Partner` carries
the trust score.

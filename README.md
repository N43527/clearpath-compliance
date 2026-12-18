# ClearPath Compliance

Marketing compliance review for a consumer lender. Replaces an Excel-and-email
process that bottlenecks marketing throughput.

**Live:** https://clearpath-compliance-omega.vercel.app
**Stack:** Next.js 16 · Postgres (Neon) · Prisma · Auth.js · Tailwind · Claude Haiku · Resend

Password for every demo account is `clearpath2026`.

| Account | Role | What they see |
|---|---|---|
| `manager@clearpath.test` | Compliance manager | Queue, partners, analytics. **Start here.** |
| `reviewer@clearpath.test` | Reviewer | The queue — triage and decide |

Partners do not work through an account. There is a partner login on the
sign-in page, but it is deliberately almost empty — it reaches the rule library
and nothing else. To see their actual side, open a submission as a reviewer and
create a **Partner link**, or go to **Partners** and create an **intake link**
— then open either in a private window.

The [rule library](https://clearpath-compliance-omega.vercel.app/rules) is
public and needs no sign-in.

---

## The problem, as I read it

ClearPath Financial is a **lender**. It also pays **affiliate partners** —
comparison sites like RateScout and LendingCompare — to advertise its loans and
credit cards on their own websites.

When an affiliate writes something misleading about a ClearPath product, **the
regulator fines ClearPath, not the affiliate.** That single fact is why this
product exists. So every ad is reviewed and approved *before* it runs — a gate,
not a monitor. By the time you find a live violation, the exposure already
happened.

Today that gate is Excel and email. I asked what a reviewer's hour goes on:

1. **Finding the submission** — which thread, which attachment, which version.
2. **Re-checking objective requirements by eye** — is there an APR, an
   unsubscribe link, an NMLS ID.
3. **Writing the same feedback they wrote last week.**
4. **Round trips.** The affiliate fixes one thing, resubmits, and the reviewer
   re-reads the whole ad from scratch to find what moved.

Only (3) needs a human, and only sometimes. (4) is where the volume goes.
Everything here follows from that.

---

## The loop

```
partner opens their intake link  (no account)
   │
   ├─ writes copy, presses Check — rules + AI run, nothing is saved
   ├─ fixes what came back, checks again
   │
   └─ Send ──▶ screened on arrival ──▶ lands in the Backlog
                                          │
                     reviewer takes it ───┤
                                          │
         findings already written, cited, with a suggested fix
         reviewer confirms / dismisses / rewrites / adds
                                          │
                 ┌────────────────────────┴───────────────┐
            Approve                                Request changes
                 │                                        │
          email to partner                     email with findings inline
                                                          │
                                        partner edits via their link,
                                        checks until clean, resends
                                                          │
                                    reviewer sees a word diff and a
                                    delta: risk −13, 1 fixed, 1 new
```

---

## What it does

**Structured intake.** Product type and channel are captured up front, because
the applicable rules depend entirely on those two facts. Disclosure text is its
own field — most violations live in the fine print.

**A pre-screen before a human opens anything.** Two layers:

- **16 deterministic rules** with citations — Reg Z, UDAAP, FCRA, the MAP Rule,
  SAFE Act, CAN-SPAM, TCPA, FTC affiliate disclosure. Objectively present or
  absent. Free, instant, identical every run.
- **An AI judgment screen** for net impression: whether an ad that satisfies
  every literal requirement still leaves a consumer with the wrong idea. It is
  constrained to **4 published judgment rules** rather than asked for a free
  opinion, so what it raises is something a partner could have read in advance.

That is 20 published rules in total, all of them on `/rules` with the
regulation behind each.

**Findings arrive with the feedback already written** — citation, offending
excerpt, suggested rewrite. The reviewer confirms, dismisses, **rewrites**, or
adds. That is judgment work, not clerical work.

**Blockers cannot be approved away silently.** An open BLOCKER disables
approval; it must be dismissed with a reason or sent back.

**Versions work like commits on a PR.** Each is an immutable snapshot with its
own findings and decision. A revision shows a **word-level diff** and a delta
strip — *risk 15 (−13) · 1 fixed · 0 still open · 1 new* — matched by regulation
so a re-worded finding is not counted twice.

**Partners get links, not accounts.** An **intake link** (one per partner,
standing) to send new ads; a **submission link** (one per ad) to see findings
and revise. Both carry the check-before-you-send loop.

**Notifications split by audience.** Partners get email with findings inline
and a working link. Staff get in-app, because emailing them would rebuild the
inbox sprawl this replaces.

**Queue in four tabs** — Backlog, In progress, Done, All — with saved views,
multi-select filters, search and sortable columns, all in the URL.

**Partners page** with derived trust scores, quality metrics, and intake link
management.

**Analytics** — covered below.

---

## Decisions worth defending

### A rules engine *and* a model, not just a model

A reviewer who sees two false positives stops reading the flags, and the
throughput gain evaporates. Objective requirements need something that is right
every time and can cite itself. The model is scoped to judgment calls.

It is **constrained by the published library**: it may only cite rules that
exist, duplicates are collapsed, its severity is **capped at the rule's declared
level**, and it is **told what the rules already found** so it cannot restate
them. That last one was a real bug — the prompt said "don't repeat the
deterministic checks" without passing the list, so the model was asked to avoid
duplicating something it could not see.

### The deterministic score is a floor the model cannot talk down

Early on the AI's score *replaced* the deterministic one. Four blockers scored
72; zero blockers also scored 72; one blocker scored 15. Since the queue sorts
by risk, triage was silently inverted — the exact failure the product claims to
fix.

### Partners get a link, not an account

Borrowed from Plain's asymmetry: the professional gets a real app, the outsider
gets a zero-friction channel. A large affiliate will hold an account; a
two-person site running ClearPath as one of forty offers will not create one to
submit a banner — they will email it, and the old process survives in that gap.

256-bit tokens, scoped, expiring, revocable, every use recorded, re-issuing
revokes the previous link. Not sessions. Every action re-resolves the token
server-side, because a server action is a public endpoint and the page having
checked it proves nothing about the request.

**The two link types are deliberately not connected.** A submission page does
not link to the intake page, because that would escalate "read and revise one
ad" into "submit as this partner and read everything they have sent" — and
submission links get forwarded to outside counsel and agency contractors. The
route back is explained in words instead.

### The queue defaults to deadline order, with severity as a filter

My first version sorted by machine-assessed risk. A queue that silently
reorders around a model's opinion makes *"why is this one first?"*
unanswerable — a version of the problem Excel already had. The deadline is a
commitment the business made.

### Screening prepares a review; it does not start one

Submissions stay in the Backlog until a human takes one. The first version
flipped everything to IN_REVIEW on arrival, so nothing ever sat in SUBMITTED and
the queue could not distinguish unclaimed work from work in progress.

### Notifications are recorded before they are sent

The row is the design, not a fallback. *"When did you tell the partner, and
what exactly did you say"* is a question compliance teams get asked, and the
answer should not live in a vendor dashboard nobody has a login for.
A `dedupeKey` makes delivery idempotent; a failed send never fails the review
action that triggered it.

### Trust is three signals, shrunk toward neutral

Outcomes (45%), findings density with blockers double-weighted (35%), and
rework (20%) — then `confidence = n / (n + 5)`. The first version divided
approvals by rejections, so one approval produced 100/100 and the partner with
the worst findings-per-ad in the product topped the list. Two quality signals
on one row contradicting each other makes both useless. The page shows its
inputs, because a number a manager cannot interrogate is one they will not act
on.

### Every chart answers a decision

A manager can hire, re-prioritise, fix a rule at source, or call a partner.
A chart that informs none of those is decoration.

- **Intake vs output** — is the backlog growing? *(the hiring question)*
- **Waiting vs working** — latency is staffing, review time is tooling. One
  cycle-time number hides which you have.
- **Rounds to a decision** — every revision is a round trip that did not have
  to happen.
- **Findings per ad, by partner** — a conversation, not a queue to work harder.
- **Where findings come from** — the system marking its own homework. Anything
  a reviewer raised by hand is something both screens missed.
- **Pre-screen precision** — the share of machine findings a reviewer did not
  throw out. If it falls, reviewers stop trusting the screen.

**No pie charts.** Nothing here is naturally part-of-a-whole and people compare
angles worse than lengths. **No charting library** — each is a few dozen lines
of SVG. And **reviewer load has no bar at all**: scaled to the busiest
reviewer, two open items rendered full-width, which reads as an emergency.
Sometimes the right chart is no chart.

### `cacheComponents` is off

Every page reads the live queue. A reviewer seeing a cached queue would claim
work someone else already took.

---

## What I deliberately did not build

**Dual-write back to Excel.** The most tempting and the most harmful. Import
removes the old system; dual-write preserves it. If the spreadsheet stays
authoritative nobody fully moves, and now there are two places a submission can
be wrong. Every "we'll keep both in sync during the transition" I have seen
became permanent.

**Inbound email parsing.** The right long-term answer — partners already email,
and ingesting that meets them where they are. It needs receiving-domain
infrastructure, parsing, attachments and spoofing checks that were not a good
use of the hours. The intake link is the smaller version of the same idea.

**CSV import of the existing backlog.** A real adoption blocker and the thing I
would build next. Lower value here because it is a one-time migration, not the
daily path.

**Rule authoring in the UI.** Rules live in version-controlled code with their
tests, which for regulatory logic I think is correct: a rule change is a change
in what the company asserts is lawful, and that deserves review and history.
The library already reads from the database, so authoring is additive. Rule
*metadata* — severity, scope, active — is what I would make editable first.

**Notification preferences and digests.** Related: the in-app feed collapses
repeats, because a feed that repeats itself stops being read.

**File upload with OCR.** The hard part here is the rules, not the storage.

**SSO/SCIM, Slack and Teams delivery.**

### And two things I removed after building them

**A standalone pre-check page.** Its purpose was letting partners catch issues
before submitting, and that now lives in the intake form and the revision
editor, where the check sits beside the copy and the result leads somewhere.
Detached from a submission it produced findings about text that existed
nowhere. It had also drifted out of step — deterministic-only, while both real
check surfaces run rules *and* the judgment screen.

**A submissions list.** A worse `/queue` for staff once the queue had stages
and an All tab, and unreachable for partners once they moved to links.

---

## Known limitations

**Resend will not deliver to arbitrary addresses until a domain is verified**,
so `NOTIFY_REDIRECT_TO` routes mail to one inbox while recording and displaying
the true recipient, with a banner saying so. Unset it in production.

**Seeded partner addresses use plus-addressing on a real inbox.** The obvious
choice — `partner@ratescout.test` — can never receive mail from anyone: RFC 2606
reserves the TLD and it has no mail servers.

**An intake link is an organisation-level credential.** Anyone at the partner
with the URL can submit as them, and a leaked link exposes that partner's own
submission history. Intentional — named accounts are the friction that sends
people back to email — but in production I would add an email-code step on
first use per device.

**Vercel Skew Protection is not enabled.** Server Action ids are hashed per
build, so a tab open across a deploy posts an id that no longer exists. The app
detects this and says to reload rather than failing blankly; the platform fix
is a dashboard toggle.

**AI draft-checks are rationed** — 25 per submission link, 50 per intake link.
A paid model call behind an unauthenticated URL. Past the allowance the rules
keep running and the page says the judgment check did not run.

---

## Tests

```bash
npm test                        # 20 unit tests
npx tsx scripts/e2e/flows.ts    # staff journeys in a real browser
npx tsx scripts/e2e/partner.ts  # the partner journey, end to end
```

The unit tests exist because the expensive failure is not a crash — it is a
rule that quietly flags the wrong thing. Each case is one I got wrong:

- `2% cash back` must **not** flag as a missing-APR violation; it is money the
  consumer earns, not a rate of finance charge.
- But `0% intro rate` beside that cash-back language **must** still flag.
  Fixing the first bug too bluntly let reward language suppress a real
  violation — the more expensive mistake.
- `NMLS ID #1884420` must satisfy the NMLS rule in all its written forms.
- Rules must not fire outside their product or channel scope.
- A garbage `sort=; DROP TABLE` falls back to the default rather than filtering
  everything out. A filter that silently drops rows reads as an empty queue.

The browser suites exist because **every real bug found during this build lived
in a sequence, not on a page**. They sign in, walk the journeys, and assert
things a screenshot cannot: that no row shows a settled status beside an
outstanding count, that nothing overflows its container, that no link has an
empty target, that stale check results are labelled rather than hidden.

---

## A bug class worth naming

Six separate bugs in this build had the same shape: **a value computed from one
source, rendered beside a value computed from another, with no check that the
two could disagree.**

- A risk score from the model, beside a blocker count from the rules.
- "Nothing flagged", beside a finding that was not a blocker.
- A sort control labelled "Due date", in the tab whose column is "Decided".
- "These came from automated checks", beside a finding a reviewer wrote.
- An editable affordance gated on version number, beside findings that needed
  fixing on version one.
- "3 to fix", beside "Approved".

Each fix was trivial. Noticing was the work, and all six were found by using
the product in sequence rather than testing pages in isolation — which is why
the browser suites assert on exactly this pattern now.

Two further bugs came out of the browser suites themselves, and neither was
reachable from an HTTP-level test:

**The intake form never navigated after a successful submit.** The handler
wrapped the server action in `startTransition` with a try/catch that re-threw
the redirect, and a thrown redirect inside a transition callback is not
something React can route — it surfaced as error #441 and the navigation
silently never happened. The POST succeeded every time, so every request-level
check passed; from the partner's side the button simply did nothing.

**References were generated from a row count** — `2000 + count + 1`. Deleting
a submission lowers the count, so the next reference duplicates one already
issued and the insert fails; and two partners submitting at the same moment
read the same count and race for the same value. It is a Postgres sequence
now. An identifier must never be derived from a count.

---

## Running locally

```bash
npm install
cp .env.example .env     # DATABASE_URL and AUTH_SECRET are the only required values
npm run db:push
npm run db:seed
npm run dev
```

Without `ANTHROPIC_API_KEY` the judgment screen is skipped and the app says so.
Without `RESEND_API_KEY` notifications are recorded and marked `not sent`. Both
degrade rather than break.

---

## What to look at

| | |
|---|---|
| **CP-2008** | **Start here.** A full round trip across four versions, risk falling 78 → 15. Step the tabs for the diff and delta |
| **Queue → All** | 32 submissions over a fortnight, four stages |
| **CP-2002** | The affiliate nightmare: guaranteed approval, no credit check, manufactured urgency, a rate with no APR. All three finding sources at once |
| **CP-2009** | Passes clean. Its `2% cash back` is correctly *not* flagged |
| **CP-2007** | Literally accurate, passes every deterministic rule. Only the judgment screen and a reviewer catch it |
| **Analytics** | Manager only |
| **Partners** | Trust scores with their inputs, and intake links |
| **/rules** | Public. Filter by product and channel |

---

## Schema

`Submission` is the long-lived case. `SubmissionVersion` is an immutable
snapshot. `Finding`, `Review` and per-item `Comment` threads attach to a
**version**, never the case — so a resubmission never rewrites the history of
what was previously approved. `AuditEvent` and `Notification` are append-only.
`Rule` is the published library. `ShareLink` and `IntakeLink` are the two
capability tokens, kept as separate types rather than one nullable field so a
token can never carry the wrong authority. `Partner` carries the derived trust
score.

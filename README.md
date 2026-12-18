# ClearPath Compliance

Marketing compliance review for a consumer lender. Replaces an Excel-and-email
process that bottlenecks marketing throughput.

**Live:** https://clearpath-compliance-omega.vercel.app
**Stack:** Next.js 16 · Postgres (Neon) · Prisma · Auth.js · Tailwind · Claude Haiku · Resend

Password for every demo account is `clearpath2026`.

| Account | Role | What they see |
|---|---|---|
| `manager@clearpath.test` | Compliance manager | Full queue, partner trust, analytics. **Start here.** |
| `reviewer@clearpath.test` | Reviewer | The queue — triage and decide |
| `nivedh+fastcash@gmail.com` | Affiliate partner | Only their own submissions |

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

Today that gate is Excel and email. I asked what a reviewer's hour actually goes
on:

1. **Finding the submission** — which thread, which attachment, which version.
2. **Re-checking objective requirements by eye** — is there an APR, is there an
   unsubscribe link, is the NMLS ID present.
3. **Writing the same feedback they wrote last week.**
4. **Round trips.** The affiliate fixes one thing, resubmits, and the reviewer
   re-reads the whole ad from scratch to find what moved.

Only (3) needs a human, and only sometimes. (4) is where the volume actually
goes. The product follows from that.

---

## What it does

**Structured intake.** Product type and channel are captured at submission,
because the applicable rules depend entirely on those two facts. Disclosure text
is its own field — most violations live in the fine print, and a reviewer should
not have to guess where the body ends.

**A pre-screen that runs before a human opens anything.** Two layers:

- **21 deterministic rules** with citations — Reg Z, UDAAP, FCRA, the MAP Rule,
  SAFE Act, CAN-SPAM, TCPA, FTC affiliate disclosure. Objectively present or
  absent. Free, instant, identical every run.
- **An AI judgment screen** for net impression: whether an ad that satisfies
  every literal requirement still leaves a consumer with the wrong idea. No
  regex settles that.

**Findings arrive with the feedback already written** — the citation, the
offending excerpt, and a concrete suggested rewrite. The reviewer accepts,
dismisses, edits, or adds. That is judgment work, not clerical work.

**Reviewers can rewrite any finding before it reaches the partner.** The screens
produce a draft, not a verdict. Fixing a half-right suggestion takes ten seconds
and saves a whole round trip. The machine's original wording is preserved so the
edit is auditable and pre-screen precision is still measured against what the
model actually wrote.

**Blockers cannot be approved away silently.** An open BLOCKER disables
approval; the reviewer must dismiss it with a reason or request changes. This is
the control that makes the audit trail mean something.

**Versions work like commits on a pull request.** Each is an immutable snapshot
with its own findings and its own decision. A revision shows a **word-level
diff** and a delta strip — *risk 15 (−13) · 1 fixed · 0 still open · 1 new* —
matched by regulation so a re-worded finding is not counted twice. Re-review
costs the change, not the whole ad.

**Partners get a link, not an account.** One page, no login, scoped to one ad:
what to change, why, how to fix it, a per-finding reply thread, and an editor
that keeps the original for comparison.

**Partners can check a draft before sending it.** The loop a code-review bot
gives you: fix, re-ask, fix, re-ask, involve a human once the machine is
satisfied — or once you have decided its remaining nits are not worth acting on.
Nothing is persisted: no version, no notification, no SLA clock.

**Notifications, split by audience.** Partners get email with the findings
inline and a working link. Staff get in-app, because emailing them would rebuild
the inbox sprawl this product replaces.

**Queue in three stages** — Backlog, In progress, Done — with saved views,
multi-select filters, text search and sortable columns, all held in the URL so
any view is shareable.

**Published rule library.** Partners can read every rule with its citation.
Most rejected affiliate creative is not malicious; the partner did not know that
an advertised rate has to be stated as an APR. Publishing the rules moves work
left, and that is throughput costing zero reviewer time.

---

## Decisions worth defending

### A rules engine *and* a model, not just a model

A reviewer who sees two false positives stops reading the flags, and the whole
throughput gain evaporates. Objective requirements have to be checked by
something that is right every time and can explain itself with a citation. The
model is scoped to the judgment calls it is genuinely better at.

It is also **constrained by the published library**: it may only cite rules that
already exist, duplicates are collapsed, and its severity is **capped at the
rule's declared level**. A judgment call must not be able to become a BLOCKER
and gate approval on a model's opinion alone.

### The deterministic score is a floor the model cannot talk down

Early on the AI's score *replaced* the deterministic one. A submission with four
blockers scored 72, one with none also scored 72, and one with a blocker scored
15. Since the queue sorts by risk, triage was silently inverted — the exact
failure the product claims to fix. Deterministic findings now set a floor.

### Partners get a link, not an account

Borrowed from Plain's asymmetry: the professional gets a real app, the outsider
gets a zero-friction channel. A large affiliate with a compliance team will hold
an account; a two-person site running ClearPath as one of forty offers will not
create one to submit a banner — they will email it, and the old process survives
in that gap.

So: a 256-bit capability token, scoped to one submission, 30-day expiry,
revocable, every use recorded, and **re-issuing revokes the previous link**. It
is not a session — holding it grants nothing anywhere else. `reviseViaLink`
re-resolves the token server-side on every request, because a server action is a
public endpoint and the page having checked the token proves nothing about the
request.

### The queue defaults to deadline order, with severity as a filter

My first version sorted by machine-assessed risk. That was wrong: a queue that
silently reorders around a model's opinion makes *"why is this one first?"*
unanswerable, which is a version of the problem Excel already had. The deadline
is a commitment the business made. A reviewer who wants to clear blockers first
says so explicitly with one filter and can see exactly what they are looking at.

### Screening prepares a review; it does not start one

Submissions stay in the backlog until a human takes one. The first version
flipped everything to IN_REVIEW on arrival, so nothing ever sat in SUBMITTED and
the queue could not tell work nobody had picked up from work someone was
actually doing — which made "Backlog" a label rather than a state.

### Notifications are recorded before they are sent

The `Notification` row is not a fallback for when email is unavailable — it is
the design. *"When did you tell the partner, and what exactly did you say"* is a
question compliance teams get asked, and the answer should not live in a vendor
dashboard nobody has a login for. It is also the retry source and what a resend
button would act on. A `dedupeKey` makes delivery idempotent, so a double-clicked
Approve cannot email twice, and a failed send never fails the review action that
triggered it.

### Every chart answers a decision

A compliance manager can hire, re-prioritise, fix a rule at source, or call a
partner. A chart that does not inform one of those is decoration, and decoration
on an analytics page dilutes the parts that matter.

- **Intake vs output** — is the backlog growing? *(the hiring question)*
- **Waiting vs working** — latency is a routing and staffing problem, review
  time is a tooling problem. A single cycle-time number hides which you have.
- **Rounds to a decision** — every revision is a round trip that did not have to
  happen.
- **Findings per ad, by partner** — one bad affiliate costs more reviewer time
  than a dozen clean ones. That is a conversation, not a queue to work harder.
- **Where findings come from** — reviewer-raised findings are the screens' blind
  spots. If that share grows, the rule library needs work.
- **Pre-screen precision** — the share of machine findings a reviewer did not
  throw out. If it falls, reviewers stop trusting the screen and the gain goes
  with it.

**No pie charts.** Nothing here is naturally part-of-a-whole, and people compare
angles far worse than lengths. The one candidate — finding source — is clearer
as a single stacked bar.

### `cacheComponents` is off

Every page reads the live queue. A reviewer seeing a cached queue would claim
work someone else already took.

---

## What I deliberately did not build

**Dual-write back to Excel.** The most tempting and the most harmful. Import
removes the old system; dual-write preserves it. If the spreadsheet stays
authoritative nobody fully moves, and you have added a sync problem on top of
the workflow problem — now there are two places a submission can be wrong. Every
"we'll keep both in sync during the transition" I have seen became permanent.

**Inbound email parsing.** Genuinely the right long-term answer: partners
already email, and ingesting that meets them where they are while landing
structured on the compliance side. It needs inbound mail infrastructure —
receiving domain, parsing, attachments, spoofing checks — that was not a good
use of the remaining hours. The capability link is the smaller version of the
same idea.

**CSV import of the existing backlog.** A real adoption blocker — *"what about
my 180 spreadsheet rows?"* — and the thing I would build next. Lower value here
than the partner loop because it is a one-time migration rather than the daily
path.

**Rule authoring in the UI.** Rules live in version-controlled code with their
tests, which for regulatory logic I think is correct: a rule change is a change
in what the company asserts is lawful, and that deserves review and history. The
library page already reads from the database, so an authoring UI is additive
rather than a rewrite. Rule *metadata* — severity, scope, active — is the part I
would make editable first.

**Notification preferences and digests.** Real need, wrong hour. Related: the
in-app feed collapses repeats of the same event, because a feed that repeats
itself stops being read, and an ignored feed is worse than none.

**File and image upload with OCR.** The hard part of this product is the rules,
not the storage.

**SSO/SCIM, Slack and Teams delivery.**

---

## Known limitations

**Resend will not deliver to arbitrary addresses until a domain is verified**, so
`NOTIFY_REDIRECT_TO` routes every email to one inbox while recording and
displaying the true recipient, with a banner saying so. Standard staging
practice; unset it in production and mail goes where it is addressed.

**Seeded partner addresses use plus-addressing on a real inbox.** The obvious
choice — `partner@ratescout.test` — can never receive mail from anyone: RFC 2606
reserves the TLD and it has no mail servers.

**Vercel Skew Protection is not enabled.** Server Action ids are hashed per
build, so a tab left open across a deploy posts an id that no longer exists. The
app detects this and tells the user to reload rather than failing blankly, but
the platform-level fix is a dashboard toggle.

**The AI draft-check is rationed to 25 per link.** It is a paid model call behind
an unauthenticated URL. Past the allowance the deterministic rules keep running,
and the page says the judgment check did not run.

---

## Tests

```bash
npm test     # 20 tests
```

They exist because the expensive failure here is not a crash — it is a rule that
quietly flags the wrong thing. Each case is one I got wrong while building:

- `2% cash back` must **not** flag as a missing-APR violation. It is money the
  consumer earns, not a rate of finance charge.
- But `0% intro rate` sitting beside that cash-back language **must** still flag.
  Fixing the first bug too bluntly let reward language suppress a real violation
  — the more expensive mistake of the two.
- `NMLS ID #1884420` must satisfy the NMLS rule in all its written forms.
- Rules must not fire outside their product or channel scope.
- Filter semantics: OR within a facet, AND across facets, and a garbage
  `sort=; DROP TABLE` falls back to the default rather than filtering everything
  out. A filter that silently drops rows reads as an empty queue.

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
| **CP-2002** | The affiliate nightmare: guaranteed approval, no credit check, manufactured urgency, a rate with no APR. Seven findings. |
| **CP-2008** | A full round trip across four versions. Step through the version tabs for the diff and the delta strip. |
| **CP-2009** | Passes clean. Its `2% cash back` is correctly *not* flagged. |
| **CP-2007** | Literally accurate, passes every deterministic rule. Only the AI screen catches it. |
| **Pre-check** | Paste your own copy. Try *"Guaranteed approval, no credit check, rates from 5.99%"* and watch three regulations fire at once. |
| **Analytics** | Manager account only. |

To see the partner side, open a submission as a reviewer, create a **Partner
link**, and open it in a private window.

---

## Schema

`Submission` is the long-lived case. `SubmissionVersion` is an immutable
snapshot. `Finding`, `Review` and per-item `Comment` threads attach to a
**version**, never to the case — so a resubmission never rewrites the history of
what was previously approved. `AuditEvent` and `Notification` are append-only.
`Rule` is the published library. `ShareLink` is the partner capability token.
`Partner` carries the trust score, derived from outcomes rather than maintained
by hand — approvals earn trust slowly, rejections cost it quickly, because a
compliance failure is more informative than a success.

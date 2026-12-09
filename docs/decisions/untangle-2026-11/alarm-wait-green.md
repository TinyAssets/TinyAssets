# alarm-wait-green as built (2026-12-09)

`untangle/alarm-wait-green`, found while building `untangle/canary-upstream-wait` (#5996) and
fixed on discovery in its own PR (Fact 17). Read at main 4990d3d19 (#5988).

## The defect

`platform/deploy/alarm.ts` closed an open `platform-down` issue, "GREEN, recovered", on any
run with no failed check. Its header says green is every check passed, and the canary's rule
is that a waiting check is not a pass (`canary.ts`, `canary-vendor-wait.md`). A run whose
checks wait (a vendor's stated reset, a control record admitting no owner, an off-account copy
not yet configured) exits 0 and proves nothing, yet closed a red's issue as recovered. Once
`untangle/canary-upstream-wait` lands, an upstream vendor wait can do this within its day.

## The rule

- **Green, every check passed:** the open issue is closed, with a comment. Unchanged.
- **Waiting, none failed and one waits:** nothing is proven, so the run neither opens, closes
  nor pages. While the issue is open it comments `WAITING: <run>` and each waiting check's
  line, as every red comments its failed lines; with none open it changes nothing.
- **Red:** unchanged. A red's lines still name only its failed checks.

## Why

- **Not closed:** the issue says the platform is down until a run proves otherwise. A wait
  proves nothing (Fact 8), so the issue stays until a run whose every check passed.
- **Never opened, never paged:** `canary-vendor-wait.md` decided a wait neither pages nor
  counts as the first red, so a fixture's limit pages no one. That stands.
- **A comment:** without one, an open issue's last word is the last red's, and reads as still
  red. The comment says reds stopped and what is unproven. It follows the red's cadence (one a
  run) rather than one per change, which would read the comments for the last state: a second
  state for the same answer.
- **Codes only:** the comment copies the canary's waiting lines, which `canary-codes-only.md`
  holds to codes, counts and times for this public issue as for the failed ones.

## Consequences

- A wait that stands (the off-account copy not configured, the control record closed to all)
  keeps an open issue open, a comment a run, until a run passes every check or the founder
  closes the issue. That is the honest state: those checks are unproven.
- **A red after a wait starts the ladder again** (review of b543882ea): `pageDue` reads only
  the comments after the issue's last `WAITING:` comment, so it pages from the first rung, and
  a founder's answer before the wait no longer silences it. On main a wait closed the issue,
  which ended its ladder; held open, an answered issue would have paged no one for a later,
  separate outage. With no wait between, an answer still stops the ladder.
  - The `WAITING:` comment already records the wait, so the ladder reads its one state, the
    comments, with one constant (`WAITING`) for the writer and the reader, as `[PAGED` is.
  - Rejected: opening a new issue for a red after a wait. The old one would have to close
    unproven (the defect), or two would be open at once.
  - **The price: a flapping run pages at every red.** With the issue open and answered, red,
    wait, red, wait pages from the first rung at each red, at emergency priority, and no
    answer stops it; a green or closing the issue does. That is the rule working, not a bug:
    each red after a wait is read as a new outage.
- **Only the alarm's own marks and a writer's answer count** (review of bb41b19cb). The issue
  is public, so `pageDue` reads `WAITING:` and `[PAGED` only from the workflow's login, and an
  answer only from a comment whose author can write to the repository: GitHub states the
  author's repository permission (`GET /collaborators/{login}/permission`) as `admin` or
  `write`. Before, any login's `WAITING:` restarted the ladder (a stranger could force a page
  at every red), and any login's comment or `[PAGED` silenced or delayed it; the last was on
  main too, and is fixed here (Fact 17).
  - Rejected: the comment's `author_association` (review of 8965b6efd). It is not "can write":
    `MEMBER` is any member of the owning organization, read-only too, and a member whose
    membership is private can read as `CONTRIBUTOR` to the workflow's token, so the founder's
    own answer could be lost.
  - A permission GitHub will not state (any refusal but 404, its word for no collaborator) is
    no answer, so the ladder pages on, and the run's line says how many and GitHub's status:
    loud, never silent, and it never costs a page.
  - It asks only about those who commented after the last page (since the last wait), the
    newest first, and stops at the first writer (review of 1061b21ff): the only comments
    `pageDue` reads as an answer. That bounds the asks to those commenters; a crowd that
    comments after the founder's answer is still asked first, and past the token's rate limit
    can cost the answer to a refusal: an extra page with the unread line, never a missed one.
- A waiting run between two reds breaks the row (`previousRed` reads the workflow's
  conclusion, and a wait exits 0): nothing it ran failed. Unchanged.

## Rejected

- **A wait counts as red:** it would page for a fixture's limit, reversing
  `canary-vendor-wait.md`.
- **A wait closes the issue (main):** the defect.
- **No comment:** the open issue would still read as red after the reds stopped.

## Corrected in place

- `canary-vendor-wait.md` "How the deploy kit and the alarm take it": the alarm read failed
  checks alone, so a wait closed an open issue.

# canary-upstream-wait as built (2026-12-09)

`untangle/canary-upstream-wait`, part 3 of `vendor-limit-reset.md` part 7
(`untangle/vendor-limit-class`), owed there. The research (`vendor-upstream.research.md` §3
"What the canary should do" and §5 step 3, the coordinator's, not in the repo) read main
86bcfd3da; this reads main 1cb1a5dd0 (#5984, part 1, which gave the owner's probe
`ProbedRun.limit`). No key, and nothing called on stage, production or a vendor. Part 2 (the
gateway sending the class) is built beside it, in other files; until it serves the stage,
every refused call's class is `unknown`, so no full run waits on this rule until then.

## Why

Stage's full runs end `vendor_limit`, `refused=429x4 reset=none`, most likely an upstream
provider's busy pool rather than the canary key's own limit (`vendor-limit-reset.md` part 7). A
free key's upstream refusal says nothing of the platform: placement, the sandbox, the engine,
the egress door, the gateway and the sealed key all reached the vendor. Yet each such run read
red (exit 13), and an armed canary pages on the second red. OpenRouter names the limiter in its
refused body, and once part 2 serves, the gateway reads it from the vendor's own field and the
owner keeps it per run.

## The outcome

- **The run's line names whose limit refused it:** `run: refused=429x4 reset=none
  limit=upstream`. `limit=` prints the owner's `RunLimit` (`account`, `upstream`, `unknown`),
  `none` where none of its calls was refused, and `?` for anything that is no code, never a
  value (`canary-codes-only.md`).
- **An upstream refusal waits** (exit 0): a full run that ended `vendor_limit` whose probe reads
  `limit: "upstream"`, with no reset stated, is `waiting`, never `passed`. Its line reads `the
  full run waits, the answer path unproven for +Ns: its vendor's providers refused every model
  the canary owner's key may use (upstream), no limit of the key's; the next canary runs it
  again, and one so refused fails from +Ms, a day unproven: <the run's line>`.
- **Within a day of the record's `unproven_since`:** the full run's record gains
  `unproven_since`, the `at` of the first full run since the last that passed. A run carries it
  from the record it ran over where that failed (a red, a reset's wait or an upstream wait),
  else it is its own `at`; a pass records none. Once `now` reaches `unproven_since` plus a day,
  a run so refused fails, exit 13: no proven answer path for a day is red, whatever the cause.
- **It holds nothing:** an upstream wait states no time, so its record holds no canary; the next
  one, a deploy's `--full` or the clock's once it dispatches, runs one again. A red past the
  day holds its day, as any red.
- **`unknown`, or no class, fails**, exit 13, as before: nothing says whose limit it was.
  `account` with a stated reset still waits to it (`canary-vendor-wait.md`), and `account` with
  none still fails.
- **A stated reset comes first:** a run with a reset its vendor stated, after it settled, waits
  for that reset whatever its class, as before; the upstream wait is for a run that states none.

## Decided past the research

1. **The line's order is the research's**, `reset=… limit=…`, as its §5 live line prints it;
   the owed line's `limit=account reset=+Ns` named the fields, not their order.
2. **Every failed record carries `unproven_since`**, not only an upstream one: the research
   counts from the first run since the last pass, and a red or a reset's wait before an
   upstream refusal leaves the answer path as unproven as one more refusal does.
3. **A record the canary cannot use carries nothing:** one from the future, of the wrong shape,
   or unread under `--full` (its line says so, `canary-vendor-wait.md`): the run's record counts
   from its own `at`. But where `--full` ran over a record it could not read, or one of the
   wrong shape, nothing bounds an upstream wait, and counting from now would restart the only
   bound: an upstream refusal then fails, exit 13 (`the full run failed, never waiting: nothing
   bounds an upstream wait, …`), never waits (#5996's review). The next canary's bound starts
   from that red. A record from the future, and none at all, keep counting from now.
4. **The record's shape requires `unproven_since`:** null on a pass, an instant at or before its
   `at` on a red. A record written before this change is of the wrong shape: the deploy's
   `--full` writes over it, as `canary-held-record.md` did, and any other canary fails it with
   the fixed line until then. Production is dark and every stage canary runs `--full`, so that
   costs one run over an old reset's wait at most.
5. **The day's edge is the reset's** (`canary-vendor-wait.md` decision 5): a run waits while
   `now` is before the day's end when its line is written, and its record is an upstream wait
   while that end falls after its `at`. A record whose day ended before it is a red, held its
   day; one whose day ends between its `at` and its line fails and holds nothing, so the next
   canary runs one, which fails.
6. **`stateOf` keeps every `ProbedRun` field by the contract's type** (`keyof ProbedRun`, each
   required, `-?`), so a field the contract adds, optional or not, fails the types until the
   record keeps it (below).

## Problems found (untangle step 2)

- **A hidden link:** `stateOf` copied the probe's run field by field, so `ProbedRun.limit`
  (#5984) was dropped from the record, and the line could not print it, with nothing to say
  so. Its kept fields are now typed by `keyof ProbedRun`, each required (`-?`): adding
  `tries: number`, or `tries?: number` (#5996's review), to `ProbedRun` fails `tsc` at `stateOf`
  (TS2322).
- **The hold had no input on the record's history:** `heldOrRan` read the held record and `ran`
  wrote the next, so carrying anything across meant a second read. `ran` now takes the one
  value it carries, `unproven`.
- **The hold's condition** names each record that does not hold, one rule: one from the future,
  an upstream wait, and under `--full` anything but a reset's wait.

## Left

- **Once the clock is armed, an upstream wait runs a full run every ten minutes**, up to a day
  (the research's "No hold"): each a sandbox and up to four vendor calls. On a free key the
  daily limit then refuses as the account's, with its reset, which holds to that reset. The
  clock does not dispatch yet (`canary-vendor-wait.md`, "once it dispatches"), and every stage
  canary is a deploy's.
- **The alarm reads a run with a wait as green** (`alarm.ts`: `failed.length === 0`), though
  its header says green is "every check passed": a waiting run closes an open `platform-down`
  issue, commenting "GREEN, recovered". That was so for every wait before this (a reset's, the
  off-account copy's), and is not this PR's file; whether a wait closes the issue changes every
  waiting check, so it needs its own research (Fact 14). Owed below.

## Owed

- [x] `untangle/alarm-wait-green`: research, then build, whether a canary run with a waiting
  check and no failed one closes an open `platform-down` issue (`alarm.ts` "Green"), now that a
  full run's upstream wait can follow a red within its day.
  Done there (#5997, `alarm-wait-green.md`).

## The tests that fail first

`deploy/guards/canary.test.ts`, each failing on main 1cb1a5dd0:

- "names how its vendor refused a failed full run's calls, by status and count, the reset it
  stated and whose limit refused them …": `limit=account`, `limit=unknown`, `limit=none` and
  `limit=?`; on main the line ends at `reset=`.
- "waits, never passes, on a full run its vendor's upstream provider refused, holding nothing
  …": fresh, the next canary and `--full` each run one and wait, unproven since the first; at a
  day a run so refused fails, exit 13, and its red holds its day. On main the first is exit 13.
- "counts a day unproven from the first run since the last pass, a red's too, and a pass starts
  it again; whose limit is unknown, or none named, fails, as before": on main the record has no
  `unproven_since`.
- "holds no record whose unproven_since is missing, no instant, after its at, set on a pass or
  none on a red …": on main each is held.

The vendor-wait and held-record tests' lines and records gain `limit=` and `unproven_since`.

From #5996's review (of e0145a5d8), failing there: "fails, never waits, an upstream refusal a
deploy's full run meets over a held record it cannot read or of the wrong shape …": at
e0145a5d8 both waited, exit 0, the unread one counting from now.

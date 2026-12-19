# untangle/archive-mail-read-bytes as built (2026-12-13)

No line named this branch. It answers a failure on main seen in #6098's CI (job 151267643278,
"platform-tests (owner 2/2)"): `test/archive-mail.test.ts:162 > a message's counted bytes`,
`expected 1347 to be greater than 1347`, at `expect(read).toBeGreaterThan(posted)`. Built from
the research (Fact 14, 2026-12-13, read against `main` at `a3d5259b9`), summed up below.

## The cause

The owner keeps times in seconds, `Date.now() / 1000` (`owner/src/clock.ts`), and a message's
segment record is its rows as JSON lines (`mailRecord`, `rowLine`), so a time prints in the
fewest digits [ES1]: `1700000000.123` is 14 characters, a whole second `1700000001` is 10. A read
sets the recipient row's state from `queued` to `read` (2 bytes fewer), its `read_at` from
`null` to the read time and its `changed_at` to the read time: in all,
`2 * len(read time) - len(post time) - 6` bytes. A read on a whole second of mail posted at a
millisecond adds 0. The count was exact; the record was the same size. The test held no clock,
so about one run in a thousand read on a whole second.

## Decisions

- **The test was wrong, not the code.** The ledger promises that a message's counted bytes are
  its record's exactly (`Ledger.#restate`, `mailLineBytes`), never that a read grows it. The read
  writes its state and times (`Ledger.read`) and counts the record again; `ledger.test.ts` pins
  the read time itself. No code changes.
- **The clock is held** (`atClock`, `owner/test/support.ts`) for the posts and the read, and the
  test runs both cases on purpose: one message posted at a millisecond, its record the same size
  after a read on a whole second (CI's case), and one posted at a half second, whose record the
  read changes, so a read that counted nothing again fails `exact`. The "greater than" claim is
  gone, its reason in the test.

## How it was proved

- The old test with the clock held (post at `1_700_000_000.123`, read at `1_700_000_001`) failed
  with `expected 1347 to be greater than 1347`, CI's numbers; with the read at
  `1_700_000_001.5` the record grew by 4, as the count above says.
- The new test passes. Each mutation was applied with `sed`, run, and restored with `sed`:

| Mutation | Failed |
|---|---|
| `Ledger.read` updates its row without `#restate` | the counted-bytes test, at `later` |

## Untangle check

- Found: the test read the wall clock and claimed what only most read times give. Fixed: the
  clock held; the claim is the exact count, in the case that failed and one that grows.
- Searched (Fact 17): the owner tests for a size or count asserted to grow across a time change,
  and for literal byte counts. None shares the cause: `archive-read.test.ts` compares segment
  counts, `place-unattended.test.ts` due times set 599 seconds apart. No open PR touches these
  files or adds the pattern.
- The diff adds no shim, alias, copy of a value, one-caller parameter, test-only hook, optional
  binding or special case.

## Owed

Nothing.

## Sources (read 2026-12-13)

- [ES1] https://tc39.es/ecma262/multipage/ecmascript-data-types-and-values.html
  (6.1.6.1.20 Number::toString, step 5: "k is as small as possible")
- https://developers.cloudflare.com/workers/reference/security-model/ (`Date.now()` is the time
  of the last I/O)
- https://vitest.dev/api/vi.html (`vi.useFakeTimers`, `vi.setSystemTime`)

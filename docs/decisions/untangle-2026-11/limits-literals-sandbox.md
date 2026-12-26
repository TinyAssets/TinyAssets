# limits-literals-sandbox as built (2026-12-20)

The sandbox's slice of the literal caps (`limits-literals.md`, the open
`untangle/limits-literals-sandbox` line #6163 split out): every literal cap the limits guard's
net (`ci/guards/limits.test.ts` `literalCaps`) finds in the sandbox Worker's and runner's nine
files. Read at main 33580e163 (#6153), with #6163's line ticked and its branch out of
`LITERALS`: 21 findings in the nine files, each below; none left at this branch's 89e9ccb5a.

## Untangle check

- Hidden links fixed, each now one name:
  - a chunk read's most: the runner's sync paged a large file's chunks by 2, a copy of the
    owner's `BATCH_CHUNKS` (`BATCH_BYTES / CHUNK_BYTES`), past which its `chunks` door refuses
    a read (`owner/src/files.ts`, `many > BATCH_CHUNKS`), itself a copy of the files plane's
    `GET_READS` (`contract/src/files.ts`, the same quotient); the door, its test and the sync
    read `GET_READS`, and `BATCH_CHUNKS` is removed (review 6173);
  - a carry's budget: its digits' `{1,9}` stood in for the most a timer waits, unsaid. A
    10-digit budget, once taken, fired the carry's sync agent's stop at once (Node's
    `setTimeout` fires a delay past 2^31 - 1 ms at once): `withinOf` now holds a budget to
    `contract/src/deadline.ts` `TIMER_MOST_MS`, whose row names it;
  - the ustar header's fields, spelled as offsets three times (the checksum walk, its field,
    the reads), and its block, spelled by the header read, the unpack and the padding: one
    record each (`USTAR`, `TAR_BLOCK`).
- Surplus removed: E2B's running count's width, which no fact bounds, and the octal field's
  `{1,12}`, a copy of the field's own width (`text` never reads past it).
- Special cases: none added. A stray doc comment fixed (`ownerTag`'s sat above
  `MOVE_TAG_METADATA`'s).
- A check no test held: the decide command's arity; a test now refuses an argument past its
  mode.
- Left, owed below: the net reads a clamp's figure but not a loop's step (`first += 2`
  survived alone, its clamp caught); and the image (the recipe moved), a build of its own.
- The diff adds none of the four kinds.

## Research (Fact 14)

Each finding, what bounds it, and the decision. Each claim about our code is at 33580e163.

| Site | Figure | What bounds it | Decision |
|---|---|---|---|
| `runner/core/decide.ts` `decideCommand` | `args.length > 2` | the command's own form, `decide <door> [check]`: a list's arity | written with no figure: what follows the two is refused |
| `runner/core/guards.ts` `envScanReach` | `parts.length <= 2` | how deep a CLI looks for its env and settings files: a dot entry, or one dot folder down (the function's own doc); a shape | written with no figure, a pattern of that shape |
| `runner/core/install.ts` `headerOf` | 156, 265, 500, 100, 136, 108, `{1,12}` | the ustar header's fields (POSIX.1-2017 `pax`, "ustar Interchange Format": a 512-byte block; `name` 100 bytes at 0, `mode` 8 at 100, `size` 12 at 124, `chksum` 8 at 148, `typeflag` at 156, `magic` and `version` 8 at 257, `prefix` 155 at 345); an octal field's digits are its field's bytes | a layout: `USTAR`, the fields read, by name; the octal pattern's `{1,12}` written with no figure, since `text` is never wider than its field |
| `runner/core/install.ts` `headerOf` | `segments.length < 2` | a file's name is its package's top folder and a path below it; a folder's may be the top folder alone | written with no figure: the top part and the parts below it |
| `runner/core/install.ts` the unpack | `512` (`header.byteLength`) | the same block, spelled again by the unpack and the padding | layout: `TAR_BLOCK` |
| `runner/core/install.ts` the verify refusal | `slice(0, 300)` | how much of a failed check's output its refusal shows | shown: `VERIFY_SHOWN` |
| `runner/core/pid-lock.ts` `LSTART` | `{1,2}`, a day of the month | C's `%e`; `lstartBegan` writes the date back (`cDate`) and refuses any text that is not that, so the width checks nothing the round trip does not | written with no figure (`[0-9]+`) |
| `runner/core/sync.ts` `fetchInto` | `Math.min(2, …)`, `first += 2` | a hidden link: the owner's `chunks` door refuses a read of more than `BATCH_CHUNKS` (`owner/src/files.ts`, `many > BATCH_CHUNKS`), a copy of `contract/src/files.ts` `GET_READS`; the runner held a third | one name: `GET_READS`, `BATCH_CHUNKS` removed |
| `runner/egress-probe.ts` `dnsAnswered` | `message.length >= 2` | a DNS message's ID, its first 16 bits (RFC 1035 §4.1.1) | layout: `DNS_ID_BYTES` |
| `runner/runner.ts` `prepare` | `[0-9]{1,3}` twice | an IPv4 address's octets, which the pattern spelled loosely (`256.1.1.1` passed); the resolvers are the platform's pins (`contract/src/egress.ts` `DNS_SERVERS`) | removed: `node:net` `isIPv4`, the runtime's own dotted-decimal parser, no figure; it refuses an octet past 255, which a resolver cannot have |
| `runner/runner.ts` `withinOf` | `{1,9}` | a carry's budget in ms, which the Worker sends (`sandbox/src/control.ts` `budget`), and which `atUntil` waits on with `setTimeout`: Node fires a delay past 2^31 - 1 ms at once (https://nodejs.org/api/timers.html) | its reason named: `TIMER_MOST_MS`, the contract's (a technical ceiling with its row); the digits' width goes |
| `runner/runner.ts` `tooLarge` | `slice(0, 3)` | how many of a refused carry's largest parts its refusal names | shown: `LARGEST_SHOWN` |
| `src/control.ts` `ownerTag` | `slice(0, 32)` | the owner's tag in each sandbox's E2B metadata, which the erasure lists strays by: a minted id's width, held by every sandbox already made with it | layout: `OWNER_TAG_HEX` |
| `src/e2b.ts` `running` | `{1,9}` | E2B's `X-Total-Running` count, advisory (its doc comment); E2B documents no width, and no fact of ours bounds its digits | removed (Fact 15): a count of any width is read |

No name in the contract is the same thing as any of these but `contract/src/files.ts`
`GET_READS` and `contract/src/deadline.ts` `TIMER_MOST_MS`; no other site spells a ustar
field, a DNS id or an owner tag.

## Decisions

1. **The ustar layout is one record.** `USTAR` names each field `headerOf` reads as its
   first byte and the byte past its last, and `TAR_BLOCK` the block; the checksum walk reads
   `USTAR.checksum`, so the field the sum blanks and the field it compares are one. Both are
   layout Not caps (the audit's `install.ts` line).
2. **A chunk read's most is the files plane's `GET_READS`.** `contract/src/files.ts`
   `GET_READS` (`BATCH_BYTES / CHUNK_BYTES`, a `getChunks` call's most reads) is the fact;
   the owner's `BATCH_CHUNKS` was its copy, and the runner's sync a copy of that. The owner's
   door (`owner/src/files.ts`, `many > GET_READS` refused) and its test, and the runner's sync,
   read `GET_READS`; `BATCH_CHUNKS` and its Not caps line are removed. This PR does the owner's
   part too, so no `BATCH_CHUNKS` is left whatever #6173 (the owner's slice, landing after)
   does. `contract/src/files.ts` imports only the checks, limits, ids and refusal modules, so
   the runner takes it. This reverses `limits-literals.md`, which kept `BATCH_CHUNKS` out of
   `contract/src/limits.ts` so the runner's bundle and the image stayed unchanged: the
   runner's sync held a copied 2 meanwhile, and the image moves in this PR anyway (decision 7).
   That line is corrected in place (review 6173).
3. **A carry's budget is held to the timer's most.** The `{1,9}` (999,999,999 ms) kept every
   budget a timer could wait on, unsaid; `withinOf` now refuses a budget past
   `TIMER_MOST_MS` and takes any whole count of ms up to it. `TIMER_MOST_MS`' row names it.
4. **Removed, a test failing first** (Fact 15): E2B's count's width. The IPv4 resolvers are
   checked by `isIPv4`: stricter, a test failing first.
5. **Written with no figure**, no behaviour change: the decide command's arity, the env
   scan's reach, the octal field's digits, `ps`' day of the month, a tar name's parts.
6. **Shown**: `VERIFY_SHOWN` (install), `LARGEST_SHOWN` (runner). **Layout**:
   `DNS_ID_BYTES`, `OWNER_TAG_HEX`.
7. **The image moves.** The engines' install bundle, which the image bakes in, carries
   `install.ts`: `sandbox/guards/template.test.ts` `RECIPE` moves from main's `1f104491…`
   (#6153's) to `4daeeb97…` (`4fb459ab…` at 89e9ccb5a, before review 6173's `GET_READS`
   change moved the contract again). No template is built or pinned here:
   the build `limits-literals-rest.md` owed ran on `1f104491…` (run 50580121913, #6165's
   pin), so this recipe owes a build of its own (below). #6167 (`untangle/image-limits-link`)
   also changes the `RECIPE` line: whichever of the two merges second recomputes it. #6167
   merged first (its `2076ea02…`), so the merge of main recomputes it: `6252a614…`.

## Mutations

The tests failed first, before the build: E2B's count read at 11 digits (`started: true`, the
count unread), a carry budget of 2^31 - 1 ms (refused, then at 10 digits its sync agent
stopped at once), and `prepare` with `256.1.1.1` (taken, exit 0). Then each mutation on the
built tree, alone, restored from git after.

| Mutation | Result |
|---|---|
| E2B's count's `{1,9}` put back | fails: "reads E2B's count of running sandboxes however many digits it has" |
| `withinOf` without `ms > TIMER_MOST_MS` | fails: "takes a budget of any count of ms a timer waits, and refuses one that is none" (`TIMER_MOST_MS + 1` taken) |
| `withinOf`'s `{1,9}` put back | fails: the same test, `2147483647` refused |
| `prepare`'s `{1,3}` octets put back | fails: "refuses a resolver that is no IPv4 address, pinning none" (`256.1.1.1` taken) |
| the decide command's arity check dropped | fails: "refuses a command line with an argument past its mode" (new) |
| a file's "a path below the top folder" check dropped | fails: "holding a name with no folder is refused" |
| `TAR_BLOCK` 256 | fails: "installs its folders, a file whose pax header …" |
| `USTAR.name`, `.checksum`, `.type`, `.magic` one byte later | fails: 4, 15, 13 and 29 of `install.test.ts`' 33 |
| `USTAR.mode`, `.size`, `.prefix` one byte earlier | fails: 29, 29 and 7 of 33 |
| `USTAR.mode`, `.size`, `.prefix` one byte later | passes, as it should: a ustar octal field is zero-padded, so a shifted read of a well-formed archive drops a leading zero, and the prefix's first byte is the top folder's, which an install drops |
| on #6163's tree with this line ticked: each of the 7 new Not caps lines taken out (`BATCH_CHUNKS` one of them, removed since), in one run of the limits guard | fails, a finding each (`USTAR` one per field): `… is <figure>, in no row of the limits audit and not listed as no cap` |
| the sync's clamp spelling 2 again, on that tree | fails: `platform/sandbox/runner/core/sync.ts:733: 2 clamps (Math.min)` (again at 929203000, reading `GET_READS`: line 734) |
| the owner's door taking `GET_READS + 1` (929203000) | fails: "reads at most GET_READS chunks a door call, of a file with more" |
| the sync's step spelling `+= 2` again, alone | passes: the net reads no loop step (owed below) |

The rewrites with no figure were compared with the code they replaced (as #6153's were):
`envScanReach` on 819 paths of one to three parts (dot entries, `..`, empty parts), and
`lstartBegan` on 99 starts (days of one to four digits, one to three spaces): all equal.

## Gates

At 89e9ccb5a, and again at 929203000 (review 6173's `GET_READS`): `tsc --noEmit` clean;
`npm run test -w ci` 563 passed, 1 failed, the guard's "finds no literal cap" (below;
at 929203000 the cutover guard timed out at load 16, and passed, 19 of 19, rerun alone);
contract 816 passed; owner workerd 2035 passed, its guards 456, `test:memory` ok; sandbox
workerd 126, guards 68, root 574 (its 25 large ones filtered, as `test:root` does).
Until #6163, that failing test named this branch's nine files as held on main's
`untangle/limits-literals-rest` line though they held no cap. Merged with main d7f5de1df
(#6163), this branch ticks its `untangle/limits-literals-sandbox` line and takes the branch out
of `LITERALS`; on the merge the limits guard passes 15 of 15 (no file owed on two lines),
`npm run test -w ci` 565 passed, `tsc --noEmit` clean, contract 816, sandbox workerd 126,
guards 68, root 591, owner workerd 2049, its guards 456; the recipe check passes at
`4daeeb97…`, and at `6252a614…` once merged with #6167.

## Owed

- [x] ~~`untangle/limits-guard-step`: the limits guard's net reads a compound assignment's figure
  (a loop's step, `first += 2`), as it reads a clamp's; a step spelling a page's figure
  survived alone here.~~
  Done on `untangle/limits-guard-values` (#6185, `limits-guard-values.md` decision 4): a
  running value's step is read where its running value bounds, whatever declares it; its
  start stays no cap.
- [x] ~~`land/template-pin-limits-literals-sandbox`: `sandbox-template.yml mode=build` on `main`
  after this PR merges, at its recipe (`6252a614…`) or a later one, then that run's
  `passed-json` artifact as `template/passed.json`'s new entry, the `sandbox/wrangler.jsonc`
  pin and the next `deploy/platform.json` `forward.changes` entry naming the sandbox, in a
  section of `template-pin.md`. The build `limits-literals-rest.md` owed ran on `1f104491…`
  (run 50580121913, pinned by #6165), before this recipe, so it does not cover this one. One
  build covers #6167's recipe move too (`untangle/image-limits-link`, which also moves
  `RECIPE`) when both are on `main` before it. The build is the coordinator's to run.~~
  Done: run 52011888511 on main aee3cf818, both #6167 and this PR on it, built
  `tinyassets-sandbox:s164a77ef7646403d`, pinned in `template-pin.md`'s "The pin to
  s164a77ef7646403d".

## Sources

- POSIX.1-2017, `pax`, "ustar Interchange Format":
  https://pubs.opengroup.org/onlinepubs/9699919799/utilities/pax.html#tag_20_92_13_06.
- RFC 1035 §4.1.1, the DNS header's ID: https://www.rfc-editor.org/rfc/rfc1035#section-4.1.1.
- Node.js, `net.isIPv4`: https://nodejs.org/api/net.html#netisipv4input; timers' most delay:
  https://nodejs.org/api/timers.html#settimeoutcallback-delay-args.

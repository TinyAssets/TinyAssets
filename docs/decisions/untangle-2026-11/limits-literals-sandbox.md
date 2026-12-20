# limits-literals-sandbox as built (2026-12-20)

The sandbox's slice of the literal caps (`limits-literals.md`, the open
`untangle/limits-literals-sandbox` line #6163 split out): every literal cap the limits guard's
net (`ci/guards/limits.test.ts` `literalCaps`) finds in the sandbox Worker's and runner's nine
files. Read at main 33580e163 (#6153), with #6163's line ticked and its branch out of
`LITERALS`: 21 findings in the nine files, each below.

## Research (Fact 14)

Each finding, what bounds it, and the decision. Each claim about our code is at 33580e163.

| Site | Figure | What bounds it | Decision |
|---|---|---|---|
| `runner/core/decide.ts` `decideCommand` | `args.length > 2` | the command's own form, `decide <door> [check]`: a list's arity | written with no figure: what follows the two is refused |
| `runner/core/guards.ts` `envScanReach` | `parts.length <= 2` | how deep a CLI looks for its env and settings files: a dot entry, or one dot folder down (the function's own doc); a shape | written with no figure, a pattern of that shape |
| `runner/core/install.ts` `headerOf` | 156, 265, 500, 100, 136, 108, `{1,12}` | the ustar header's fields (POSIX.1-2017 `pax`, "ustar Interchange Format": a 512-byte block; `name` 100 bytes at 0, `mode` 8 at 100, `size` 12 at 124, `chksum` 8 at 148, `typeflag` at 156, `magic` and `version` 8 at 257, `prefix` 155 at 345); an octal field's digits are its field's bytes | a layout: `USTAR`, the fields read, by name; the octal pattern's `{1,12}` written with no figure, since `text(from, to)` is never wider than its field |
| `runner/core/install.ts` the unpack | `512` (`header.byteLength`) | the same block, spelled again by the unpack and the padding | layout: `TAR_BLOCK`, one name for the header's checksum walk, the unpack and the padding |
| `runner/core/install.ts` the verify refusal | `slice(0, 300)` | how much of the verify command's output its refusal shows | shown: `VERIFY_SHOWN` |
| `runner/core/pid-lock.ts` `LSTART` | `{1,2}`, a day of the month | C's `%e`; `lstartBegan` writes the date back (`cDate`) and refuses any text that is not that, so the width checks nothing the round trip does not | written with no figure (`[0-9]+`) |
| `runner/core/sync.ts` `fetchInto` | `first += 2`, `Math.min(2, …)` | a hidden link: the owner's `chunks` door takes at most `BATCH_CHUNKS` (`owner/src/files.ts`, `BATCH_BYTES / CHUNK_BYTES`, 2), refusing more; the runner held a copy | one name: `BATCH_CHUNKS` moves to `contract/src/limits.ts` beside `BATCH_BYTES`, read by the owner and the runner |
| `runner/egress-probe.ts` `dnsAnswered` | `message.length >= 2` | a DNS message's ID, its first 16 bits (RFC 1035 §4.1.1) | layout: `DNS_ID_BYTES` |
| `runner/runner.ts` `prepare` | `[0-9]{1,3}` twice | an IPv4 address's octets, which the pattern spelled loosely (`999.1.1.1` passed); the resolvers are the platform's pins (`contract/src/egress.ts` `DNS_SERVERS`) | removed: `node:net` `isIPv4`, the runtime's own dotted-decimal parser, no figure; it refuses an octet past 255, which `/etc/resolv.conf` could not use |
| `runner/runner.ts` `withinOf` | `{1,9}` | a carry's budget in ms, which the Worker sends (`sandbox/src/control.ts` `budget`); no fact bounds its digits | removed (Fact 15): any whole count of ms the runtime holds exactly (`Number.isSafeInteger`) |
| `runner/runner.ts` `tooLarge` | `slice(0, 3)` | how many of a refused carry's largest parts its refusal names | shown: `LARGEST_SHOWN` |
| `src/control.ts` `ownerTag` | `slice(0, 32)` | the owner's tag in each sandbox's E2B metadata, which the erasure lists strays by: a minted id's width, held by every sandbox already made with it | layout: `OWNER_TAG_HEX` |
| `src/e2b.ts` `running` | `{1,9}` | E2B's `X-Total-Running` count, advisory (its doc comment); E2B documents no width, and no fact of ours bounds its digits | removed (Fact 15): a count of any width is read |

No name in `contract/src/limits.ts` is the same thing as any of these but `BATCH_CHUNKS`, which
the owner held; no other site spells a ustar field, a DNS id or an owner tag.

## Decisions

1. **The ustar layout is one record.** `USTAR` names each field `headerOf` reads as its
   `[first, past last]` bytes, and `TAR_BLOCK` the block; the checksum walk reads
   `USTAR.checksum`, so the field the sum blanks and the field it compares are one. Each is a
   layout Not cap (the audit's `install.ts` line).
2. **A chunk read's most is the contract's.** `BATCH_CHUNKS` moves from `owner/src/files.ts`
   to `contract/src/limits.ts`; the owner's door and its test read it there, and the runner's
   sync pages a large file's chunks by it. Its Not caps line moves with it (page).
3. **Removed, a test failing first** (Fact 15): the carry budget's digits and E2B's count's
   digits. The IPv4 resolvers are checked by `isIPv4`: stricter, a test failing first.
4. **Written with no figure**, no behaviour change: the decide command's arity, the env
   scan's reach, the octal field's digits, `ps`' day of the month.
5. **Shown**: `VERIFY_SHOWN` (install), `LARGEST_SHOWN` (runner).
6. A stray comment fixed on the way: `ownerTag`'s doc sat above `MOVE_TAG_METADATA`'s.

## Sources

- POSIX.1-2017, `pax`, "ustar Interchange Format":
  https://pubs.opengroup.org/onlinepubs/9699919799/utilities/pax.html#tag_20_92_13_06.
- RFC 1035 §4.1.1, the DNS header's ID: https://www.rfc-editor.org/rfc/rfc1035#section-4.1.1.
- Node.js, `net.isIPv4`: https://nodejs.org/api/net.html#netisipv4input.

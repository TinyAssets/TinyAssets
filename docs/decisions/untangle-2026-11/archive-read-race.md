# archive-read-race as built (2026-12-10)

`archive-read.test.ts` "lets a reply name an archived parent, and the chain reads it with the
reply" failed in `platform-sizes (owner 1/3)` on #6013 (job 148967645067): its post with a
forged parent, `msg_` and 32 `a`, was answered `storage_busy: the archive moved this mail
under each of 3 reads`, not `parent is not a message to this sender in this room`.

It was no race. A mail id is a keyed permutation of its seq (`ordered.ts` `orderedId`), and
any 32 hex decodes under the owner's random id key; `idOrder` keeps a decoded value only when
it is a safe integer, so a made-up id carries a seq about once in 2^11 owners. Such an id is
not hot, so `Archive.archivedParent` gives its seq, `Archive.archived` finds no message of
that id there and answers null, and `roomPost`'s `kept` took "not read from the archive and
not hot" for "moved since the gate": `parentMoved`, read again `READ_TRIES` times, then
`archiveMoving`. The same held for a deleted agent's archived mail named as a parent, which
`archived` answers null for every time.

The design (`pass-owner.md`, "a parent not the object's is no parent"; `o4.md` item 1) reads
a parent again only when the gate found it hot and the unit finds it archived. `kept` now
checks that alone: a parent the gate did not find hot and the archive does not hold goes on
to `prepare`, which refuses it as no parent. Archived mail never returns hot, so nothing else
can have moved.

- The test names forged ids that carry a seq (the archived parent's, a hot message's, and
  one past every seq) beside the made-up one, so the case runs every time.
- `archive-erasure.test.ts` "drops its archived mail at once …" posts with a deleted agent's
  archived mail as parent, refused as no parent.
- The other reader of a decoded seq, `Archive.chain`, already answers "no such message held"
  for an archived read that finds none.

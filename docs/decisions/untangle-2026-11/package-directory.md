# package-directory as built (2026-12-19)

`untangle/package-directory`, `packages.md`'s Owed line: one owner's published package found
and installed by another, through the postmaster's Worker (`postmaster-worker.md`), its doors
each at a step whose caller takes the `visitor` kind, and how a package's bytes cross owners,
researched first (Fact 14). On ADR-039 decision 3 ("any owner publishes one, installing it
copies it") and ADR-032 decision 2 (traffic between owners goes only through the postmaster).

## Research, in short

- Owed: `packages.md`'s line, `postmaster-worker.md`'s sender's half (this branch named as a
  first sender), the `packages` row of `docs/commitments.md`, and `tasks.md` Step 5 item 9.
- The code: `package_copy` installs by `Files.copy` from the owner's own folder, by one rule
  (`folderPackage`); the postmaster's Worker calls a recipient's door under a `visitor` binding
  it builds; no owner Worker reaches the postmaster, and nothing marks a package published.
- The market (read 2026-12-19): Claude Code's plugin marketplaces list a publisher's plugins
  in one file and install a copy by name (code.claude.com/docs/en/plugin-marketplaces); GitHub
  templates and Hugging Face's "Duplicate this Space" mark the live source shareable and copy
  it as it is, the copy the user's own; npm keeps a registry of immutable uploads, a store
  between owners we have no place for. So: a mark on the live source, per-publisher discovery,
  and a copy at install.
- Cloudflare: Workers RPC carries at most 32 MiB serialized
  (developers.cloudflare.com/workers/runtime-apis/rpc/); a service binding's target must be
  deployed first (developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/).
- Found: the owed sender's half, the owner Worker binding `POSTMASTER`, cannot deploy. The
  postmaster binds the owner's objects by `script_name`, so the two Workers would bind each
  other: the kit refuses the cycle (`deploy/facts.ts`) and neither could be deployed first. The
  sender rings the postmaster through a queue bound to its own name instead, an edge the kit
  does not order on, as the owner already produces to the erasure queue; a call between owners
  is then asynchronous, its answer delivered back.
- The research in full: the PR's body.

## Decisions

1. **Publishing is a file.** `/workspace/published.json` (`PUBLISHED`), `{"packages":
   [<folder>, ...]}`, names the folders of `/workspace/agents` the owner publishes; taking a name
   out withdraws it (Direction 3: no tool, no editor). Its reader, `publishedPackages`, sits
   beside the package rule in `contract/src/agent-definition.ts`: each name an agent's id, once,
   at most `MAX_LIST`, nothing else, refused `agent_file_invalid` in its words. It is in
   `OWNER_TREES`, so a narrowed grant never publishes. It is outside the package folder: a mark
   inside it would be copied, and every install would publish the installer's copy.
2. **Discovery is per publisher.** `publishedPackages`, the door, answers each published folder
   that is a package by `folderPackage` (its name and its manifest's description) and tells each
   that is not in the rule's words, as the app's own list does. A search across publishers needs
   a store of every publisher's listings outside their objects, the commons'
   (`untangle/s6-listings`), not this.
3. **A package's bytes cross as paged door answers.** `publishedFiles` answers a page of the
   package's entries in the folder's walk order, each path relative to the folder, a folder
   before what it holds, each file's bytes as stored (a small file whole, a larger one a stored
   chunk a piece) with its size and mode: at most `MAX_LIST` entries and `BATCH_BYTES`
   (8 MiB) of bytes a page, its first piece whatever its size, so each of the postmaster's two
   calls is far inside the 32 MiB. The pages are one read of the folder (decision 9). The
   installer writes what it read as its own files (owed below). Rejected: the reader doors
   under a narrowed lease (three visitor
   special cases: a sync lease's `readable`, old versions, each entry's writer and time); a
   signed read of the publisher's chunks (a second path between owners); a snapshot at publish
   (a store between owners).
4. **Isolation is the doors'.** Each checks, in its own read, that the folder is named and is a
   package; a name not published is `not_found`, "no published package <name>", whether or not
   the folder exists; nothing outside the folder, no kept version, no content id and no entry's
   writer or time crosses; nothing of the caller is recorded.
5. **A `visitor` caller kind**: a door only another owner visiting takes
   (`owner/src/door-steps.ts`), where `visitors` also takes the account. Every other binding is
   refused there in one set of words, "only another owner, visiting through the postmaster,
   reads this door" (`owner-do.ts` `notTaken`). The research had them at `visitors`; the
   doors guard found a `visitors` door with no tool outside-callable, and the owner reads its
   own folders by its own doors.
6. **`Files.scan` takes the folder it walks**: search passes `/workspace`, a package's page its
   folder, so a page reads the folder's rows alone.
7. **The directory reads no agent's file.** `packageAt` reads `agent.json`'s entry alone, as the
   rule does, so one directory answer reads at most `MAX_LIST` manifests (about 8 MiB) and never
   an agent's file; the install reads it with the agent's other JSON files, which it checks.
8. **The cut.** This PR is the publisher's half, proven through the postmaster's Worker in
   workerd. The sender's half (the queue ring, the outbox, the delivery back and the dedupe) and
   the installer's acts on it are owed below on `untangle/package-directory-2`; the `packages`
   row stays owed and names that branch. Its live proof, once both are deployed (stated, not
   run): two stage owners; A names `main` in `published.json`; B lists A's packages and sees
   `main` with its description; B installs it as `fromA`, byte-equal to A's folder; A takes
   `main` out, and B's next listing is empty and an install `not_found`.
9. **Every page is of one read of the folder, and its cursor tells nothing past it.** Review
   6124 (thread 4987312172) found that only a page going on inside a file checked anything,
   so a read across pages could mix two states of the folder. A first fix marked the read
   with the owner's version (`seq`) and checked the history feed after it; review 6124a
   (threads 4987554655 and 4987554657) found that mark the publisher's owner-wide change
   count, moving with every write anywhere, and the read after it the visitor's to choose,
   the whole history at version 0. So the mark is now the folder's own state,
   `Files.stateOf`: a SHA-256 over each entry below the folder in the walk's order, its
   relative path, kind, content id and mode, and no version, writer or time. Every `next`
   carries it, `{after, offset, state}`, and a next page is `conflict`, "<name> changed as it
   was read; read the package again", when the folder's state differs: any change to what
   it holds (an edit, a delete), a folder holding other files under its name, the cursor of
   another package's read holding other files, or one never told. A rewrite of equal bytes,
   or another folder holding the same files, reads on, into the same copy. A write beside the
   folder moves nothing in it. It is a function of what the visitor reads
   anyway (content ids are made from the bytes), so it tells nothing more, and pages of one
   state make one copy even across a rewrite of equal bytes. It needs no key and no
   bookkeeping on any write.

   Its cost (review 6124c corrected the total 6124b had this decision give, which counted
   pages by entries alone). A page holds at most `MAX_LIST` pieces and `BATCH_BYTES` (8 MiB),
   its first piece whatever its size, and a piece is a folder, an inline file (4 KiB at
   most) or one chunk (`CHUNK_BYTES`, 4 MiB at most). So a folder of N entries, P pieces and
   B bytes takes pages >= max(ceil(P / MAX_LIST), ceil(B / BATCH_BYTES)), and at most
   ceil(P / MAX_LIST) + ceil(B / 4 MiB) (a page closed by bytes holds over 4 MiB). Read whole
   on each page, the state cost pages x N entry reads: within the publisher's own limits (N
   to about 350,000 at the file index's ceiling, B to the paid tier's 250 GB) that is 29,802
   to 59,605 pages of about 0.9 s each (2.6 us an entry, measured in workerd 2026-12-19:
   25 to 28 ms over 10,100 entries), 7.5 to 15 hours of the publisher's object for one
   visitor's read. A real cost, so the shape changed (research, section 10): the object
   keeps each folder's last state in its memory, with the owner's version (`seq`) it stood
   at and the folder's entry count. A later call reads the space row; the held state stands
   while its version is at or past the feed's floor (`feed_floor`, below which the history is
   not whole, as `Files.changes`' `reset` holds it), the versions since number at most its
   entries, and no history row since is below the folder (`CHANGED_IN`, a range on the
   history's rowid, plan-tested; the folder's own row is not asked, as a rename or delete of
   it writes a row for each entry below, tested). Else the folder's entries are read again. So a
   call reads at most twice the folder's size (N history rows, then N entries), whatever the
   visitor does or when it comes, and the read costs N once, then per page the space row and
   the owner's own writes since its last page (each read once), or N again only past the
   floor, after the object slept, after more owner writes anywhere than the folder's entries
   (N then paid for by the owner's own N writes), or after the owner wrote below the folder
   (the next page then `conflict`s, unless the bytes are equal). Its worst case is up to 2N
   a page (at most N history rows, the last of them inside the folder, then N entries) only
   while the owner itself writes inside the folder between pages: its own writes, never the
   visitor's. No writer drops or keeps
   anything for it: it reads the record every change already appends (`#record`, the version
   a trigger keeps rising), under the contract the sync feed rests on (letting go of a path's
   newest row raises the floor: `#expire`, `purge`; a restore loads rows only into a pending,
   empty object). The mark never leaves the object; the cursor still carries the content
   state alone. Its memory is one small record a folder read since the object woke, and only
   published folders are read. A rows-read test bounds it, over a folder of 40 entries:
   the first read at least 40 rows, a quiet one at most 2, one after 5 writes beside at most
   7, the next quiet one at most 2, and one after 60 writes beside at most the first's.
   Weighed before (research, sections 8 and 9): a sealed cursor with at most N history rows
   read after it (a key the owner object does not hold, a nonce, and N, past which a busy
   owner's slow reader gets `conflict`); the folder's highest history row (still an
   owner-wide count); a state dropped by each writer below the folder (a hidden link to every
   writer, whose miss serves a mixed copy silently, Fact 8); a sum of served entries checked
   at the last page (new cryptography).
   The pieces drop `etag` too: it is `sha256(version:kind:content_id:mode)`, so a visitor
   holding the bytes recovers each file's version by trying integers.

## Mutations

Each run once, its tests shown failing, restored with `sed` and checked against the index
(`/home/user/ta-work/untangle/pkgdir-mutations.log` on the build host).

1. `publishedFiles` serves a folder `published.json` does not name: packages "serves no folder
   it does not publish ..."; postmaster "carries one owner's read of another's published
   package ...".
2. A page holds four times `BATCH_BYTES`: "reads a published package's files whole and
   verbatim ...", "refuses a page that goes on in a file changed since ...".
3. A piece carries its entry's writer: "reads a published package's files whole and verbatim".
4. A published folder that is not there is no longer told: "lists the packages the owner
   publishes ...".
5. A page going on in a file skips its etag check: "refuses a page that goes on in a file
   changed since ..." (before decision 9, which replaced that check).
6. `Files.scan` walks `/workspace` whatever its folder: packages "reads a published package's
   files ..."; file-readers "search a page of the manifest at a time ...", once the walk's case
   gained a folder after the one it walks (it passed before).
7. `notTaken`'s visitor-only refusal off: "serves no folder it does not publish ...".
8. The `visitor` step takes the account: "serves no folder it does not publish ...".
9. `PUBLISHED` out of `OWNER_TREES`: the paths guard "leave the goals, the profile, the
   ranking, ...".
10. `published.json` takes a name twice: the agent-definition guard "refuses a name twice".
11. `published.json` takes past `MAX_LIST`: the agent-definition guard "refuses past one page
    of names".
12. The directory reads `agent.json` whole: "lists the packages the owner publishes ...".
13. (Decision 9's first fix, at `0506022e4`..`5816f31e8`, since replaced; 13 to 18 ran on
    it.) The next page's check dropped: "refuses a page that goes on in a file changed since
    ..." and each of "refuses the next page after %s" (an edit of a file a page sent; a delete
    of one; a delete, its history purged; another folder under its name).
14. The feed's floor not read: "refuses the next page after a delete of a file a page sent,
    its history purged".
15. The folder's own path not read: no test failed; the clause was surplus (a folder never
    moves without rows below it) and is gone, from `CHANGED_IN` too (review 6124d). 30 holds
    that the range below catches it.
16. The path index let into `CHANGED_BELOW`: the manifest's queries "read by key, never by
    scanning a table".
17. A next page without its version, or a first page with one, taken: "serves no folder it
    does not publish ..." (it survived first; the case was added).
18. A version past the owner's taken: "serves no folder it does not publish ...".
19. (Decision 9 as built.) The state check dropped: "refuses a page that goes on in a file
    changed since ..." and each of "refuses the next page after %s" (an edit of a file a page
    sent, an edit of a file below a folder a page sent, a delete of one, another folder under
    its name).
20. The state reads the folder's own entries alone, not those below its folders: "refuses a
    page that goes on in a file changed since ...", "refuses the next page after an edit of a
    file below a folder a page sent" (that case was added for it).
21. A piece carries its etag: "reads a published package's files whole and verbatim ...".
22. A malformed state taken: "serves no folder it does not publish ...".
23. The state moves with the clock (a time in each entry's line): each of "refuses the next
    page after %s", at `next` unmoved by a write beside the folder. That kills a clock value
    only: an entry's own version or time does not move with a write beside the folder (review
    6124b); 24 holds that.
24. The state holds each entry's version: each of "refuses the next page after %s", at the
    next page taken after a rewrite of equal bytes (that case added for it); run again on the
    held state (review 6124c), killed at the same line.
25. The state holds the folder's own entry: each of "refuses the next page after %s", at the
    next page taken after another folder holding the same files is renamed under the name
    (that step added for it, review 6124c).
26. A held state stands with no history check: "refuses a page that goes on in a file
    changed since", and "refuses the next page after" an edit, an edit below a folder and a
    delete.
27. A held state stands below the feed's floor: "refuses the next page after a delete of a
    file a page sent, its history let go" (added for it).
28. The history since is read past the folder's size: files "read a folder's state once,
    then the owner's writes since, no more than its entries" (added for it), at the 60 writes
    beside.
29. A held state keeps the version it was read at: the same test, at the second quiet read.
30. `CHANGED_IN` reads nothing below the folder: files "find a rename or delete of a folder
    itself among the rows below it" (added for it, review 6124d), "refuses a page that goes
    on in a file changed since", and "refuses the next page after" an edit, an edit below a
    folder and a delete. A rename of the folder in a page's read writes 2 (N + 1) rows, past
    the bound, so the packages cases reread it there first; the files test holds the range.

## Untangle

- One rule: what a package is stays `folderPackage`, which the directory, each page and the
  install all call (`packageAt`); no second test of a package.
- One reader of the mark: `publishedPackages` beside the package rule; the owner's two doors
  call it, and nothing else reads `published.json`.
- One walk: `Files.scan` gained its folder rather than a second walker beside search's.
- No new state on disk: a read across pages is checked by the folder's own entries, which
  the files plane keeps already, not a mark kept on each write nor a key; the per-file etag
  and the cursor's version (`Files.version`, `changedSince`, `CHANGED_BELOW`) gone with it.
  The state held in the object's memory (review 6124c) is no hidden link: no writer keeps
  or drops it; it reads the history every change appends, under the floor the sync feed's
  `reset` rests on, and its version never leaves the object.
- Fixed (review 6124a, thread 4987554659), an overstated cost in the first fix's words:
  only letting go of a path's newest row after the version raised the floor, never an older
  row's expiry nor `#retain` or `#remark`. That contract is what the held state reads under.
- Fixed (review 6124c), a false figure: the whole read's total counted pages by entries
  alone; pages are counted by pieces and bytes, and the worst case it implied was a real
  cost, so the shape changed (decision 9).
- Fixed (review 6124c), a stale list: `notTaken`'s doc in `owner-do.ts` named the import's,
  the platform's, an inbound route's, a sandbox's and a device's doors, not the visitor's;
  it now states the rule (every caller whose kinds hold no `account` has its check) and
  the checks' order.
- Moved, a copy: `counted` (rows read and written by a storage's cursors) from
  `ledger-bounds.test.ts` to `support.ts`, for the files test that holds the held state.
- Removed, a special case: the install's `agent.json` read beside its other JSON files
  (`name === AGENT_FILES.agent ? agent : ...`); it reads all three the same way.
- No reuse by exception: the reader doors were not widened to visitors (decision 3).
- Fixed (Fact 17), a line that could not be built: `postmaster-worker.md`'s sender's half named
  a `POSTMASTER` binding, a deploy cycle; reworded there to the queue ring.
- Fixed, a stale list of readers: `wholeFile`'s doc and its `limits-audit.md` row gain
  `published.json`; a row for `published.json`'s `MAX_LIST` names.

## Owed

- [x] ~~One owner's published package installed by another (`packages.md`'s Owed line): the
  sender's half of the postmaster (`postmaster-worker.md`'s Owed line: a queue producer bound to
  the sender's `ctx.id`, an outbox where the act commits, the postmaster's read of it, the
  answer delivered back, the recipient's dedupe on (sender, id)), researched first for the
  outbox read's binding and the answer's delivery door; the installer's listing of another
  owner's packages and `package_copy` from one, the copy landing whole, verbatim and its own;
  the `packages` row moved to its proven state and the `postmaster` row's proof to the Worker's
  tests; on branch `untangle/package-directory-2`.~~ Split by `untangle/package-directory-2`
  (`package-directory-2.md`): researched; the sender's half landed (the ring, the outbox, the
  postmaster's read and the answer back, the sender's dedupe), and the listing,
  `package_list`; the `postmaster` row's proof moved to the queue's tests. The copy from
  another owner, with the `packages` row, and the recipient's dedupe of a visitor write are
  owed on `package-directory-2.md`'s lines.

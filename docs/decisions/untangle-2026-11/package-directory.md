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
   chunk a piece) with its size, mode and etag: at most `MAX_LIST` entries and `BATCH_BYTES`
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
9. **Every page is of one read of the folder** (review 6124, thread 4987312172: only a page
   going on inside a file checked anything, by that file's etag, so a read across pages could
   mix two states of the folder, an edit, a delete or another folder under the name between
   them). The first page marks the read with the owner's version, `Files.version()` (the
   files plane's `seq`, which every change stamps), and every `next` carries it; a next page
   is `conflict`, "<name> changed as it was read; read the package again", once
   `Files.changedSince` finds a change below the folder after it. That is the history feed
   sync already reads (`Files.changes`), narrowed to the folder, with no new bookkeeping on
   any write: every change appends a row at each path it moves, a rename or delete of the
   folder or of one holding it a row at each path below it, and a path's newest row is let go
   only by the history's expiry or a purge, each of which raises the feed's floor, so a
   version under the floor is refused too (it cannot tell). A change beside the folder moves
   nothing. The read is of the rows after the version, by their key (`CHANGED_BELOW`, its plan
   held by the manifest's plan test), never the folder's kept history. Weighed: the highest
   entry version under the folder (a delete leaves no entry to raise it), a count beside it
   (one more scan of the folder a page), a folder token kept on each write (new bookkeeping
   on every write). It replaces the per-file etag in the cursor, so the answer's shape is the
   one `untangle/package-directory-2` builds on: `next` is `{after, offset, version}`.
   Housekeeping's expiry of any row after the version refuses a read whose folder did not
   change: loud, and read again.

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
13. (Decision 9.) The next page's check dropped: "refuses a page that goes on in a file
    changed since ..." and each of "refuses the next page after %s" (an edit of a file a page
    sent; a delete of one; a delete, its history purged; another folder under its name).
14. The feed's floor not read: "refuses the next page after a delete of a file a page sent,
    its history purged".
15. The folder's own path not read: no test failed; the clause was surplus (a folder never
    moves without rows below it) and is gone.
16. The path index let into `CHANGED_BELOW`: the manifest's queries "read by key, never by
    scanning a table".
17. A next page without its version, or a first page with one, taken: "serves no folder it
    does not publish ..." (it survived first; the case was added).
18. A version past the owner's taken: "serves no folder it does not publish ...".

## Untangle

- One rule: what a package is stays `folderPackage`, which the directory, each page and the
  install all call (`packageAt`); no second test of a package.
- One reader of the mark: `publishedPackages` beside the package rule; the owner's two doors
  call it, and nothing else reads `published.json`.
- One walk: `Files.scan` gained its folder rather than a second walker beside search's.
- One change record: a read across pages is checked by the history feed sync reads, not a
  mark of its own kept on each write; and one check, the per-file etag gone with it.
- Removed, a special case: the install's `agent.json` read beside its other JSON files
  (`name === AGENT_FILES.agent ? agent : ...`); it reads all three the same way.
- No reuse by exception: the reader doors were not widened to visitors (decision 3).
- Fixed (Fact 17), a line that could not be built: `postmaster-worker.md`'s sender's half named
  a `POSTMASTER` binding, a deploy cycle; reworded there to the queue ring.
- Fixed, a stale list of readers: `wholeFile`'s doc and its `limits-audit.md` row gain
  `published.json`; a row for `published.json`'s `MAX_LIST` names.

## Owed

- [ ] One owner's published package installed by another (`packages.md`'s Owed line): the
  sender's half of the postmaster (`postmaster-worker.md`'s Owed line: a queue producer bound to
  the sender's `ctx.id`, an outbox where the act commits, the postmaster's read of it, the
  answer delivered back, the recipient's dedupe on (sender, id)), researched first for the
  outbox read's binding and the answer's delivery door; the installer's listing of another
  owner's packages and `package_copy` from one, the copy landing whole, verbatim and its own;
  the `packages` row moved to its proven state and the `postmaster` row's proof to the Worker's
  tests; on branch `untangle/package-directory-2`.

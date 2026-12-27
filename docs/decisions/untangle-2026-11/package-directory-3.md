# package-directory-3 as built (2026-12-20)

`untangle/package-directory-3`, owed by `package-directory-2.md` (Found 4), `packages.md` and
`tasks.md` Step 5 item 9's copy: `package_copy` from another owner, the installer paging
through the publisher's `publishedFiles` through the outbox and landing the copy whole,
verbatim and its own; then the commitments table's `packages` row proven by test.

## Research first (Fact 14)

Each read 2026-12-20.
- S3's multipart upload is the shape for many parts landing as one object: each part is put
  under an upload id and is no object until one complete call assembles them, and an
  incomplete upload's parts are billed until it is completed or stopped, a lifecycle rule
  stopping the ones left (docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html).
  Restic and git land many objects the same way: bytes first, then one index or ref write
  that names them all (the files plane already writes an upload in restic's order,
  `files.ts`).
- A Durable Object's SQLite holds a string, BLOB or row of at most 8 MB, a statement of at most
  100 KB, and an unlimited number of rows a table; a request's CPU is 30 s by default
  (developers.cloudflare.com/durable-objects/platform/limits/). The files plane's `copy`
  already lands a whole folder in one unit.
- A Durable Object's method runs to completion when its call is canceled, and its pending I/O
  belongs to the object, not the call
  (developers.cloudflare.com/workers/runtime-apis/rpc/lifecycle/). So an install that outlasts
  its caller's wait (`CLIENT_WAIT_MS`, the MCP SDK's 60 s) still lands or fails whole; the
  caller asking again meets `exists` once it landed.
- The files Worker checks each put chunk's bytes against its hash and R2 verifies them in
  transit (`files/src/index.ts` `putChunks`), so bytes put under a hash are that hash's.
- The repo: `Files.begin` takes a file's whole chunk list before any byte is put (every object
  in the bucket has a row first), a chunk is put only under an open upload, and at most
  `MAX_OPEN_INTENTS` (64) are open. An upload holds its chunks (`holds`, and its writer's scope
  references) and is never exported, so a restore never reads it. A row that names a content
  (an entry, a history row, a placed body) counts on it, and a restore rebuilds and checks
  that count from the exported rows: a row that named content and was not exported would make
  a generation that fails its check. The outbox carries a door and no request
  (`Posted`), and the postmaster calls a door with its binding alone.

## Found

1. A page names a chunked file's bytes a piece at a time, and its hashes nowhere: the installer
   cannot begin its upload at the file's first piece.
2. Nothing holds a finished file's bytes between pages but its open upload: 64 of them is a
   package of 64 files past one chunk, and committing each as it ends shows a half copy.
3. The outbox cannot carry a request, so a next page (its cursor) cannot be asked for.

## Decisions

1. **A page names a chunked file's chunk list at its first piece** (`publishedFiles`,
   `chunks` beside `offset` 0): the hashes of the bytes the pages send, nothing else of the
   publisher's. The installer checks each piece it is sent against its hash before anything
   is put, so the copy is the bytes sent, whatever the list says.
2. **A stage** (owner migration 60, `file_staged`; `Files.stage`, `land`, `unstage`): the
   files plane's multipart upload for a folder. A staged row is one entry of the copy, at its
   path in the target: a folder, a small file's bytes, or a chunked file's chunk list, which
   it holds as an upload does (`holds`, its writer's scope references), taken over from the
   file's upload in the unit that ends it, so at most one upload is open for an install at a
   time. A row names no content, so no restore counts on it; it is never exported (a copy in
   flight is no part of the owner's data). Its bytes are charged to the file index as an
   entry's are (`STAGED_BYTES`), so the index's ceiling bounds a stage, and its chunks to the
   owner's storage from their upload's begin, as S3 bills a part. `land` makes the target and
   every staged entry in one unit, never over anything (`exists`), its contents made as an
   upload's commit makes them, and ends the stage; `unstage` ends one unlanded. A stage lives
   while its install runs: the install ends it whatever came of it, and the object's start
   ends every stage an earlier instance left (no install of this instance holds it).
3. **The outbox carries a request** (migration 60, `outbox.request`; `Posted.request`), the
   door's request as the act gives it, which the postmaster hands the recipient's door as the
   doors' `callDoor` does (`requestFor`, `takesRequest`). Its width is a frozen bound,
   `POST_REQUEST_BYTES` (UTF-8 bytes, so its rows cost what the check says): a page's request,
   its cursor a path at JSON's widest escape.
4. **`package_copy` takes `owner`**: with it, `package` is the name the publisher publishes it
   under (`package_list`), and the copy comes through the outbox: the first page, then each
   `next`, each piece staged as it comes (a folder, a small file, or a chunked file's pieces
   put under its upload, staged at its last piece), every piece's path checked to stay below
   the copy, in order and once. The agent's definition files are read from the pages and
   checked as the local install checks them (`folderPackage`, `checkDefinitionFile`), then the
   stage lands as the caller's write in the owner's trees (`ownersTree`), in the unit that
   checks it. A refusal at any page, the publisher's or the postmaster's, fails the install
   loudly with nothing written (Fact 8).
5. Checked against Directions 2, 3 and 8, ADR-032 d2 (only the postmaster names two owners),
   Fact 9 (the copy is the bytes sent, each checked against its hash) and Fact 15: the new
   bound is `POST_REQUEST_BYTES`, a technical ceiling with its audit row; a stage is held to
   the file index's ceiling and the owner's storage, which bound everything the files plane
   holds; an open upload's ceiling (64) is met once an install at most.

## Found while building

4. A restore loads each chunk's `holds` as it stood at E (`file_chunks` is exported), and what
   held one then (an open upload, and now a stage) is never exported: a chunk an upload held at
   E stayed `uploading`, held by nothing, never garbage, counted in the owner's storage for
   good. Fixed here, since a stage holds as an upload does: the restore's last unit lets every
   hold go (`Files.restored`), and a chunk no content names goes to garbage by its trigger.

## Found in review (#6162)

5. The outbox's message grew a name (`request`), and a reader of its old shape refuses the new
   one: the postmaster's version before reads a message as its id, recipient and door alone.
   Fixed both ways: `posted` reads a missing request as none, so this postmaster reads an
   owner Worker from before; and a forward change names the postmaster (`platform.json`
   `forward`), so a rollback stops there. The owner needs none: its migration 60 already holds
   it forward, and the door the postmaster hands a request, `publishedFiles`, took one before.
6. A definition file's first piece sent past its offset 0 met no entry to record its bytes in,
   and threw before the place check: an internal error, not `invalid`. Its bytes are now
   recorded only where its entry is, so the place check refuses it in every piece's words.
7. An agent already at the copy's path was refused only as the stage landed, after every page
   was fetched and uploaded. The first unit now refuses it beside `ownersTree` (`Files.vacant`);
   `land` keeps its check for an agent made while the copy ran.

## As built

- `owner/src/files.ts`: `stage`, `land`, `unstage`, `unstageAll`; `#letGo` is the one release of
  what an upload or a staged file held, `#sentAll` the one check that an upload sent all it
  declared (a commit's and a stage's).
- `owner/src/packages.ts`: `publishedFiles` names a larger file's chunks at its first piece;
  `packageCopy` with `owner` runs `copiedFrom`. A piece's path is held below the copy by
  `storedPath` alone (no empty, `.` or `..` component), so no second check repeats it.
- `owner/src/outbox.ts`: `post` takes the door's request; `read` hands it out.
- `postmaster/src/index.ts`: a carried door gets its message's request, as `requestFor` hands
  any caller's.
- `owner/src/owner-do.ts`: the start unit ends every stage (`unstageAll`).
- Tests failing on main: the postmaster's "copies another owner's published package whole,
  verbatim and its own, as that owner visiting" (main refuses `owner`, `invalid`), and the
  owner suite's new "another owner's package, copied", "the files plane's stage" and the
  restore's "lets go of a chunk an open upload held at E, which no restored row holds".
- Recorders (`Recorders-Differ: tools, wire, rpc, rv`): `package_copy`'s `owner` alone moves
  tools (its input and description) and wire (its fields name `owner`; `fill0` asks an owner
  the platform has not admitted, `not_found`); rpc and rv move by an export's schema, 60.
- Tests failing at 078f21860 (Found 5 to 7): the postmaster's "reads an outbox from an owner
  before requests: ..." and, at its withdrawn package, the second copy's `exists`; the owner's
  "writes nothing for a definition file's first piece out of its place" and, in "writes
  nothing for a publisher's refusal ...", no page asked before `exists`.

## Mutations

Each applied alone, its tests run once, restored from git (`mutate.py` on the build host):

| # | Mutation | Killed by |
|---|---|---|
| 1 | The installer takes a piece without its hash check | owner "writes nothing for a piece that is not its hash's bytes" |
| 2 | `land` lands over a folder there | owner "holds a staged file's chunks as its upload did, ..." (first survived: it put a file in the way, which `#mkdir` refuses anyway; it now puts a folder there) |
| 3 | A stage's end keeps its holds | owner "the files plane's stage", both tests |
| 4 | `stage` takes an upload that did not send its bytes | owner "holds a staged file's chunks as its upload did, ..." |
| 5 | The object's start leaves earlier stages | owner "lets go of a stage unlanded, and of every stage an earlier instance left ..." |
| 6 | A failed install leaves its stage | owner "writes nothing for a piece out of its place" |
| 7 | The postmaster hands no request | postmaster "hands a door the request its act gave, ...", "copies another owner's published package ..." |
| 8 | The outbox keeps no request | outbox "carries the request its act gave, and none for an act that gives none" |
| 9 | A page names no chunks | owner "reads a published package's files whole and verbatim, ..." |
| 10 | A restore keeps the holds at E | restore "lets go of a chunk an open upload held at E, which no restored row holds" |
| 11 | The installer checks no definition file | owner "writes nothing for a publisher's refusal at any page, or a package that does not read" |
| 12 | `posted` requires a request (078f21860) | postmaster "reads an outbox from an owner before requests: ..." |
| 13 | The first unit leaves an agent there to `land` (078f21860) | postmaster "copies another owner's published package ..."; owner "writes nothing for a publisher's refusal ..." |
| 14 | A definition file's bytes recorded with no entry (078f21860) | owner "writes nothing for a definition file's first piece out of its place" |

## Untangle

- One release: `#letGo` lets go of what an upload or a staged file held; `#release` and a
  stage's end both call it, so the two never drift.
- One check: `#sentAll` is a commit's and a stage's check that an upload sent all it declared.
- One request path: the postmaster hands a carried door its request through `requestFor`, as
  the doors' `callDoor` does, so a field sent to a door that takes none is refused there too.
- Removed, a second check: a piece's path below the copy is `storedPath`'s alone (no empty,
  `.` or `..` component), so the installer repeats no `within`.
- Fixed, a hidden link: a restore loaded holds nothing held (Found 4).
- One refusal of a taken target: `Files.vacant`, which a local copy, a stage's landing and the
  installer's first unit call (Found 7), where `copy` and `land` each spelled it before.
- The diff adds no shim, alias, copy of a value, one-caller parameter, test-only hook, optional
  binding or special case.

## Owed

- [ ] live: at the dark redeploy, one owner's published package past one page installed by
  another through the deployed postmaster, landing whole, verbatim and the installer's own.

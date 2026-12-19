# custom-source-app as built (2026-12-13)

The app's half of founder call 5, owed by `custom-source.md`: the owner app lists the owner's
own source records beside the platform's, and its key form sends `origin`, which the owner
confirms. Also review 6319001491 on #6067: a key to an owner's record showed as an MCP server's
key.

## Research first

- **The app saw no owner record.** `sources` (`doors/src/app.ts` `sourceList`) served the
  platform's catalog alone, and the key form posted `{source, key}`, never `origin`.
- **The record was read in one door only.** `keyRecord` (`doors/src/connect.ts`) parsed the
  owner's file and ran `ownerRecord` inline; nothing else could ask what the owner's records
  are.
- **Reading the folder.** `fileList` (`owner/src/files.ts` `listed`) names the folder's files a
  page a call; its `head_chars` would answer each small file's text too, but decoded by the
  owner's own `textOf`, a second bytes-to-text step beside the key door's (review 6319378177).
- **What a connection is, it says itself.** An MCP server's key is prepared with provider
  `SERVICE_PROVIDER` (`"service"`), held to a service's scope by the owner object
  (`owner/src/connections.ts`); a key to an owner's record is provider `custom`, runnable with
  its file gone (`#runnable`). `modelKeys` (`doors/app/app.js`) classed by the listed records
  instead, so a key to an owner's record fell among the servers' keys.
- **A record past 4,096 bytes was refused** (review 6319618394, thread 4903882986). The key
  door read the record from `fileRead`'s `inline` alone, which the object answers only for a
  file of `INLINE_BYTES` (4,096) or less; past it, `chunks` instead, read by `fileReadChunks`
  (one or two chunks of a pinned version, `CHUNK_BYTES` each). So a valid gateway record of 25
  models, about 5 KB, was "not JSON text within one chunk". The app's `files/read` had the same
  read, and said "larger than one chunk" of any text file past 4,096 bytes.
- **Market leaders** (read 2026-12-13): VS Code's Custom Endpoint and Zed's OpenAI-compatible
  provider keep the endpoint in a file and take the key in a form
  (code.visualstudio.com/docs/agent-customization/model-providers,
  zed.dev/docs/ai/use-api-access). Claude Code's CVE-2026-21852 is the failure decision 4
  guards against: a project's settings file chose the base URL, and the key went there "before
  users confirmed trust" (advisories.gitlab.com/npm/@anthropic-ai/claude-code/CVE-2026-21852).

## Decisions

1. **One read of an owner's record**, `ownerSource` (`doors/src/connect.ts`): its file read
   whole, its bytes made a record by `ownerRecordBytes` (`sources/src/catalog.ts`: strict
   UTF-8, a byte-order mark dropped, JSON, `ownerRecord`); not there is `not_found`, a misfit
   `invalid` with the check's words. The key door and the list both call it, so a file reads
   the same at both, bytes to record (review 6319378177). **A whole file is read by one
   function**, `wholeFile` (`doors/src/file-bytes.ts`, review 6319618394): inline, else its one
   chunk by `fileReadChunks`, its version pinned, so at most two reads of the object; past its
   reader's most (one chunk at the widest) it answers no bytes, never reading them. The app's
   `files/read` reads to one chunk (`CHUNK_BYTES`, the most the app writes as one file's
   text), so its "larger than one chunk" is now true. Refusing past `INLINE_BYTES` with true
   words was weighed and dropped: it would refuse a gateway's ordinary record.
   **A record file is read to `SOURCE_RECORD_MAX`** (256 KiB, `sources/src/catalog.ts`;
   review 6319762180): `ownerRecordFits` (`catalog.ts`), the one check of a record file's size,
   refuses past it, naming the limit, before the bytes are read: the key door after the
   entry's one read, the list from the listing's own `size` with no read at all. What grows
   with a gateway, a record's models and endpoints, is sealed with the key as one blob of at
   most `CONNECTION_BLOB_MAX` (64 KiB) characters (`gateway/src/keyring.ts`): under 48 KiB of
   compact JSON in any record that connects. The first reason given, twice a record's models
   at 64 x `MODEL_RECORD_MAX` (2,048 bytes each, 128 KiB) with endpoints within
   `EGRESS_JSON_MAX`, was false (review 6320097429): those bound the owner object's compact
   copies, not the file, and the blob binds first (64 models of 16 tiers are refused at the
   seal). The largest measured, 24 models of 16 price tiers filling the blob, is a 48 KB file
   compact, 121 KB at indent 4 and 223 KB at indent 10, the most `JSON.stringify` writes, and
   connects at indent 10 (`connect.test.ts`, its blob within `MODEL_RECORD_MAX` of the
   ceiling). The fields not sealed are each bounded by the check: its name 128 characters,
   every URL and cited page `URL_MAX` (2,048, the gateway's one constant, now exported;
   review 6320294474 found `help_url` and the cited pages unbounded, so a small sealed record
   could carry a 300 KB `help_url`), `not_interactive` and `credit.free` 16 patterns of 200
   each, `credit` (statuses, `none_when` tests), `listing`, `routers` (8 of 32 patterns),
   `fallbacks`, `limit_reset`, `limit_class`, `suggested`, its id (64 characters), `connect`
   and `curated` (fixed in an owner's record: `ownerRecord` refuses `oauth`, a connect entry
   or a block, which review 6320721869 found refused only by the mix-up rule, and only while
   a catalog record speaks the key exchange, with `oauth.scope` unbounded; an id that is no
   source id, which threw a `TypeError` there and left the check to its callers, is now
   refused as another file's id is), and `engines` empty (no CLI record runs on a custom key). At their widest, every model pattern and limit
   value of `"` and a backslash (two characters each in JSON), distinct as its index written
   in the two, the name of 128 lone surrogates (six each, `\ud800`, which `TEXT` admits),
   the fallbacks' `said` of 512 the same (`REASON`'s most; limits-guard's records' schema
   added it),
   each `at_most` of 25 characters (the most `Number::toString` writes) and the `fallbacks`
   path Anthropic Messages lists (a canonical URL is ASCII and percent-encodes `"`, so it
   never escapes), they are 163,039 bytes compact (routers 119,905, the name 770, the `said`
   3,072), and the whole record beside the blob-filling models is 211,100 (207,998 before
   the `said` and `read`).
   `sources/guards/sources-attacks.test.ts` takes it and refuses one more of each count and
   length (reviews 6320507946, 6320640198 and 6320721869 found the earlier counts, about
   100 KB, then 158,358, then 158,741 with each pattern starting with an ASCII tag and
   `at_most` short of 25 characters, short of the widest), so any record that connects is
   under 256 KiB written compact. A file past 256 KiB, escaped character by character, padded
   or indented deeper, is refused naming the limit; the fix is to write it compact.
   1 MiB was weighed: it would take only such files, at four times a full draw's
   bytes (1,000 MiB against 250 MiB) and about 2.3 times its CPU as measured (3.5 s against
   1.5 s, the read of a 1 MiB record 3.5 ms), so 256 KiB stays. At one chunk a record, one
   draw could read 1,000 x 4 MiB; at this ceiling it reads at most 250 MiB, about 1.5 s of CPU
   as measured (decode and parse 1.0 ms, the record check 0.5 ms, a record at the ceiling).
   The largest bundled record is 20,251 bytes. Capping a draw's total bytes was the
   other shape: it would tell good records as unread behind one large file, where the ceiling
   tells only the large file. Both technical ceilings are in `limits-audit.md`.
2. **`sources` lists the owner's records beside the platform's.** One `fileList` page names
   the `*.json` files of `SOURCES_DIR`, and `ownerSource` reads each, answered with the same
   public facts plus
   `origin`, the one origin it names (`null` on a platform record). A file there that does not
   fit is in `refused`, `{path, why}` (Fact 8: told, never a silent gap), and `owner_dir` says
   where the owner writes them, so the app holds no copy of the path. Which faults are the
   owner's, told in `refused` beside the platform's records: the folder a plain file
   (`not_directory`, review 6319378177), a file that is no record (`invalid`). No folder
   (`not_found`) is no records, and a file removed between the listing and its read is skipped.
   Every other fault, the store's or the request's, refuses the route as it came.
   **One page, its rest told** (review 6319520689): the list reads one page (`MAX_LIST`
   names, cut to one answer), and a non-null `next`, which the doors now read (`doors.json`
   drops it from `unread`), is told in `refused`: "/workspace/sources holds more files than one
   listing reads: those after <name> are not read". Each record file is at most two reads of
   the object (`wholeFile`), each a subrequest of the doors' invocation (10,000 by default), so
   the page keeps the list at most 2 x `MAX_LIST` + 1 (2,001) owner-object reads, beside the
   route's own fixed few (its session's binding and the gate's `ownerRead`), and at most
   `MAX_LIST` x `SOURCE_RECORD_MAX` (250 MiB) of records (decision 1), so no folder makes it
   throw; a technical ceiling in `limits-audit.md`. The
   other shape weighed, one new owner door reading and checking the folder inside the object
   in one reply, still needs a bound (a reply is one answer, `RESULT_CHARS`, about a dozen
   whole records or a few hundred listed ones) and adds a door, its row, its handler and its
   release order, for a folder an owner writes by hand. Each record is checked with the
   platform's records alone (`ownerRecord`'s `catalogOf` of theirs and it), not with the
   owner's other records: every owner record is provider `custom`, and `checkedTogether` holds
   a provider's records to the same vendor fields, so checking them together would refuse two
   owner endpoints that differ.
3. **The owner's tick sends the origin.** An owner's record's card, under API keys, "Your own
   endpoints", says where its file sends the key and holds an unticked "Send my key to
   <origin>". The post names `origin` only when ticked; unticked, the door refuses in its own
   words. A file changed after the screen was drawn is refused at the door, its origin no
   longer the one shown. Typing the origin was the other way the owed line allowed: the tick
   names the same origin with nothing to mistype, and the door refuses any other.
4. **A model key is every connection but a service's** (review 6319001491). `connections/list`
   (`doors/src/connect.ts` `list`) marks each connection `model_key`, by its own provider:
   false for an MCP server's key (`SERVICE_PROVIDER`), true for every other. `modelKeys`
   (`app.js`) reads that mark, not the records, so a key to an owner's record is a model key and
   a pin choice whether its file is listed, refused or gone. The mark is made where the
   contract's constant is, so the app holds no copy of `"service"`.

**Against the intent.** Direction 3: the record stays a file the owner edits; the screen lists
and connects, and links to the folder. Direction 4: any source connects from the app, the
owner's own endpoint among them. Direction 2: the card is the record's data. ADR-040 decision 2:
the owner's records sit among the keys, after the plans; ranking and places are unchanged.

**Rejected.** The app reading the folder with `tools/file_list` and parsing records itself (a
second record check, in the browser); a second route for the owner's records (two lists where
the screen wants one); the origin pre-filled into the post (decision 4 of `custom-source.md`).

## Untangle

Fixed in scope: the record read written once, now shared by the door and the list, bytes to
record; `modelKeys`'
hidden link to the listed records, now the connection's own provider, marked by the doors;
`fileList`'s `next`, answered by the owner and now read; the whole-file read, which the key
door and `files/read` each wrote over `inline` alone, now `wholeFile`, read past inline; a
record file's size, held in one check (`ownerRecordFits`) for both doors, so the list reads no
more than the key door would. Its ceiling sits with the records (`catalog.ts`), not in
`contract/src/limits.ts`: the sandbox image's engine install bundles that module's
constants, so a record's ceiling there moved the template's recipe, which it has no part in. The
diff adds no shim, alias, copied value or special case.

## Owed

Nothing new. A run on an owner's record stays `custom-source.md`'s open line
(`untangle/custom-source-run`).

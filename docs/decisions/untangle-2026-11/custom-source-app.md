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
- **One call reads them all.** `fileList` with `head_chars` (`owner/src/files.ts` `listed`)
  answers each small file's text; at `INLINE_BYTES` that is every file the key door can read,
  whole, a page a call.
- **What a connection is, it says itself.** An MCP server's key is prepared with provider
  `SERVICE_PROVIDER` (`"service"`), held to a service's scope by the owner object
  (`owner/src/connections.ts`); a key to an owner's record is provider `custom`, runnable with
  its file gone (`#runnable`). `modelKeys` (`doors/app/app.js`) classed by the listed records
  instead, so a key to an owner's record fell among the servers' keys.
- **Market leaders** (read 2026-12-13): VS Code's Custom Endpoint and Zed's OpenAI-compatible
  provider keep the endpoint in a file and take the key in a form
  (code.visualstudio.com/docs/agent-customization/model-providers,
  zed.dev/docs/ai/use-api-access). Claude Code's CVE-2026-21852 is the failure decision 4
  guards against: a project's settings file chose the base URL, and the key went there "before
  users confirmed trust" (advisories.gitlab.com/npm/@anthropic-ai/claude-code/CVE-2026-21852).

## Decisions

1. **One reader of an owner's record**, `ownerRecordText` (`sources/src/catalog.ts`): the
   file's text parsed and held by `ownerRecord`, a `SourceRecordError` saying why. The key door
   and the list both call it.
2. **`sources` lists the owner's records beside the platform's.** Each `*.json` file of
   `SOURCES_DIR`, read by `fileList` (`head_chars: INLINE_BYTES`, paged by `next`, which the
   doors now read: `doors.json` drops it from `unread`), answered with the same public facts
   plus `origin`, the one origin it names (`null` on a platform record). A file there that does
   not fit is in `refused`, `{path, why}` (Fact 8: told, never a silent gap), and `owner_dir`
   says where the owner writes them, so the app holds no copy of the path. No folder is no
   records.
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

Fixed in scope: the record read written once, now shared by the door and the list; `modelKeys`'
hidden link to the listed records, now the connection's own provider, marked by the doors;
`fileList`'s `next`, answered by the owner and now read. The diff adds no shim, alias, copied
value or special case.

## Owed

Nothing new. A run on an owner's record stays `custom-source.md`'s open line
(`untangle/custom-source-run`).

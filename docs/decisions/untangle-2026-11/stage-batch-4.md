# stage-batch-4 as built (2026-11-28)

The founder's stage test, 2026-11-28: a claude.ai chat with the stage as a custom connector
registered an agent, and the founder approved it. `agents_list`, `mailbox_read` and `room_post`
worked. `inbox_digest` did not: the chat's tool list dated from 2026-11-23, before #5822 made
cursors opaque, when `after` was a required integer, "0 at first". `after: 0` was refused
("after is a string"), `after: "0"` was refused `cursor_invalid` ("This refusal is final"), and
only `after` left out worked. The model then fell back to code mode, whose every call claude.ai
asks the user to approve. The founder's words: "users shouldnt have to do code mode or anything
for those bassic steps and shouldnt need to do the always allow thing". Research first (Fact 14),
read 2026-11-28.

## 1. Clients holding a stale tool list

### Research

- **claude.ai.** Anthropic documents no refresh rule. The reports agree that a tool list is held
  past a server's change: on web, a new conversation reads it afresh; the desktop and mobile apps
  keep the list read when the connector was added until it is removed and added again
  ([claude-code#38324](https://github.com/anthropics/claude-code/issues/38324), closed by a bot as
  not Claude Code's); and one report says a server's added tool stayed unseen even after
  reconnecting ([claude-ai-mcp#137](https://github.com/anthropics/claude-ai-mcp/issues/137)).
  The founder's chat is the first case: a conversation from 2026-11-23 held that day's list on
  2026-11-28. The stated workaround, from Zapier's and Webflow's help pages, is to restart or
  reload ([Zapier](https://help.zapier.com/hc/en-us/articles/45645709953677-Tools-are-missing-in-your-AI-client-when-using-Zapier-MCP),
  [Webflow](https://status.webflow.com/incidents/t9yh9t59zks4)). No report says claude.ai opens
  a stream on which `notifications/tools/list_changed` could reach it.
- **ChatGPT.** Its developer-mode guide says the list is refreshed from the app's details page
  ("refresh apps to pull new tools, descriptions, and server instructions"), and only there; a
  workspace admin refreshes a custom server for the workspace
  ([developer mode](https://developers.openai.com/api/docs/guides/developer-mode)). OpenAI's
  forum asks for an API to refresh, since there is none, and no documented event tells a server
  what a conversation holds
  ([forum](https://community.openai.com/t/feature-request-public-api-for-refreshing-a-developer-mcp-apps-actions-in-chatgpt/1395374)).
- **Claude Code.** It reads the list at each session's connection, and a notification mid-session
  is reported both handled (since 2.1.0, secondary sources) and ignored
  (issues 13646, 15667, 62058). A new session reads afresh either way.
- **Can the doors send `tools/list_changed`?** Not to any of these clients. The doors are
  stateless (`doors/src/mcp.ts`): 2025-11-25's server-to-client stream is a GET, which they
  answer `405`, and 2026-07-28 replaces it with `subscriptions/listen`, a long-lived POST stream a
  client opts into ([changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog),
  major change 4). No change to the doors is an event the stateless Worker sees: a deploy
  replaces it. Every stream would also need the Worker to hold it open, and the clients that cache
  longest open none. 2026-07-28 adds `ttlMs` to `tools/list` results (minor change 5), a
  freshness hint that the clients above do not document honouring either.
- **What the leading servers do.** No leading server documents a fix on its side: the guidance
  found is to make changes additive and defaultable, a breaking one under a new name, judging
  compatibility "from the perspective of existing agents and prompts" (secondary sources), and
  Zapier's and Webflow's help pages tell users to restart or reload.

### What the stage did, found by probing main in workerd

The doors' `/mcp` checked a tool's arguments twice. The MCP SDK (`fromJsonSchema`, given no
validator) holds every call to the schema it serves now, on both revisions, and refuses first in
its own words: `{after: 0}` was answered "Input validation error: Invalid arguments for tool
inbox_digest: #/after: Instance type "number" is invalid. Expected "string"", with no line on
whether to call again, before the owner saw it. The owner holds every call's fields again
(`contract/src/doors.ts` `requestFields`), from `/api` and code mode too, which reach it
unchecked; its "invalid ledger request: after is a string" is the text the founder saw.
`mcp.ts`'s header already said "the handler is deliberately validation-free".

### Chosen

A tool's inputs stay taken in every shape a list the doors served could still hold, and one
check holds them, the owner's, in words that say what to send. A client's cache is the client's;
no notification reaches it; so the server is what must accept the old shape.

- **One check.** `/mcp` gives the SDK a validator that takes every input (`doors/src/mcp.ts`
  `OWNER_CHECKS`), so the owner's fields step is the one check on every surface, and the served
  schema is what a client is told, never a second gate. A door that takes no request (`"args":
  "none"`, `file_usage`) has no fields step: the doors and the object handed it nothing and
  dropped what was sent, which the SDK alone had refused, so `file_usage` given a path would
  have answered the whole account's usage as if it were that path's (review of `8a76cdc4b`).
  Every path that hands a door its request now reads it through `requestFor` (the doors'
  `callDoor`, the object's own call, which code mode's goes through), which refuses a field sent
  to such a door as `fields` does: "invalid request: path is not one of its fields; it takes no
  fields".
- **One rule for every cursor** (`contract/src/doors.ts` `Args.cursors`, `CURSOR_NONE`): a door's
  row lists the fields that take a cursor an answer gave: `inbox_digest`, `board_digest` and
  `collection_list`'s `after`, `collection_history`'s `before`, `agents_list`'s `after` and
  `search`'s `cursor`. In each, `0`, `"0"`, `""` and null read from the start, as the field left
  out: none of them is a cursor any answer gives, `0` is what a list from before #5822 sent first,
  and the others are what a model sends for none. Any other value but a string is refused
  `cursor_invalid`, as is a string no answer of that feed gave, by each door's own parser (a
  collection's `cursorsOf`, the agents list's `agentsPage`, a search's `cursorPath`), all with
  one text (`contract/src/refusal.ts` `cursorInvalid`): "after is not a cursor an answer gave.
  Leave after out to read from the start, then pass back, as it was, the cursor the last answer
  gave". Not cursors: `file_list`'s `after` is a name and `file_history`'s `before` a version.
  The schema served stays the string alone, so no new client is offered a number.
- **A field refusal names its field** (`fields`): the field missing, the field the call does
  not take, or the field sent as undefined, then the fields it takes; a field of the wrong type
  names itself and the types it takes ("limit is an integer"), as it did. A list from before #5822
  paged `collection_history` by `before_revision`: it is told "before_revision is not one of
  its fields; its fields are collection, row_id, …", `before` among them. A revision is no place in a
  history now (#5822's hidden stamps), so reading it as anything would be a silent wrong answer
  (Fact 8).
- **No refusal says it is final** (`contract/src/refusal.ts` `callAgain`, the doors' spec): a
  model told so stops, as the founder's did, though another value of the same field gets the
  call through. A malformed call's line is "Correct the call as this says, then make it again:
  the same call is refused again."; any other refusal that is not for the moment says "The same
  call is refused again until what this names changes."
- **Kept from cursor-numbers.md:** a cursor stays opaque, a number other than none is refused, and
  a cursor from before a restore is refused by a pull and a history. What changed is that none in
  an old shape reads as none.

## 2. Approvals

### Research

- **claude.ai.** A connector's tools are grouped "read-only tools, write/delete tools", each set
  to Always allow, Needs approval or Blocked, by the user or an organization's owner
  ([support](https://support.claude.com/en/articles/11176164)). The connector review criteria:
  "Every tool must include a `title` and the applicable hint: `readOnlyHint: true` for read-only
  tools, and `destructiveHint: true` for tools that modify or delete data. Claude can use these
  hints to decide when to ask the user for confirmation. Read-only tools can run without
  per-call confirmation, and destructive tools can require it. Whether they do can depend on the
  user's settings, the organization's settings, and the conversation's permission setting"
  ([review criteria](https://claude.com/docs/connectors/building/review-criteria)). The
  founder's chat matched it: the read tools ran unasked, and `room_post` and `code` asked.
- **ChatGPT.** "Write actions by default require confirmation", and "Tools without this hint
  [`readOnlyHint`] are treated as write actions"; a user may remember the choice for a tool
  "for a conversation", and "new conversations will prompt for confirmation again"
  ([developer mode](https://developers.openai.com/api/docs/guides/developer-mode)). The Apps SDK:
  the hints "only influence how ChatGPT or Codex frames the tool call to the user";
  `destructiveHint` is for a tool that "may delete or overwrite user data"; `openWorldHint` is
  not set "just because it's externally hosted" when a tool is confined to a bounded private
  account ([reference](https://developers.openai.com/apps-sdk/reference)).
- **MCP** ([tool annotations](https://blog.modelcontextprotocol.io/posts/2026-03-16-tool-annotations/)):
  a read-only tool "might be auto-approved", a destructive one gets a confirmation step, and
  hints from a server a client does not trust are not acted on.

### The audit (`contract/doors.json`, held by `contract/guards/tools.test.ts`)

- **Reads** (every `read_*` capability's tool, and `agents_list` and `run_status`): read-only,
  not destructive, idempotent, as they were. `mailbox_read` and `inbox_digest` record a read time
  on the mail they return (`read_at`); for an outside agent that is the read itself, recorded
  (a receipt), which no lane acts on (`DUE` is the owner's own agents' mail, whose runs read no
  mailbox), so read-only is the truth.
- **Idempotent, now:** `room_post` and `converse` (a resend with the same `client_message_id` is
  the same message while it is held hot, at least until its recipient acks; with the same
  `client_send_id` the same run while its record is kept, `RUNS_KEPT`), and every write held to
  an etag: `collection_write`, `collection_delete`, `file_write`, `file_edit`, `file_remove`,
  `file_rename`, `file_restore` (a second is a conflict, which changes nothing), and
  `collection_clear` (a second clears nothing more). Unchanged: `mailbox_ack`, `file_mkdir`,
  `run_cancel` idempotent; `file_append`, `agent_register`, `policy_propose`, `run_graph` and
  `code` not.
- **Destructive, kept:** `room_post` and `converse`. A post is additive in itself, but mail to
  one of the owner's own agents starts its run, as `converse` does, and a run's shell may change
  any of the owner's files through its sandbox's sync, which no hint of this call describes:
  MCP's hint is "may perform destructive updates". `file_write` and its siblings: the owner's
  retention can let the version a write replaces go in the same write (`keep_versions` 1 alone,
  `owner/src/files.ts` `bands`), though by default every version is kept and `file_restore`
  brings one back. So no write is marked otherwise than what it may do (Fact 8), and none is
  marked read-only to be let through.
- **Open world:** none. A run reaches only its model providers and the owner's own connected
  services (`owner/src/egress.ts`), a bounded private account by OpenAI's rule.

### What the clients still ask for, with every hint right

Every write. claude.ai asks for each tool its settings hold at Needs approval, which by its
grouping is every tool not read-only, unless the user or the organization sets it to Always
allow; ChatGPT asks for every write action, rememberable for one conversation at a time.
`destructiveHint` decides neither, as documented. So `agent_register`, `room_post` and
`mailbox_ack` ask until the user allows them; that is the client's choice, not ours, and no
server field changes it. The leaders' connectors are held to the same rules (the review criteria
above apply to every directory connector), and no documented hint or field of any server lets a
write run unasked. What a server can do is not need code mode for a basic step, which this
change does: with the stale list's `after` taken, `inbox_digest` reads without a `code` call,
whose every run claude.ai asks for.

## 3. `inbox_digest`'s mail cursor

#5866 (merged, `stage-batch-3.md` section 10) dropped `cursor` from every mailbox page: it was
the reader's acknowledged seq, no paging cursor, and nothing read it. This lane relies on it, and
adds nothing of its own to the mail page.

## 4. Phone sign-in offered only "Continue with Google"

The doors' authorize URL to WorkOS (`contract/src/signin.ts` `authorizeUrl`) carries
`provider=authkit` (the deploy kit's `authorize_params`, `deploy/deploy.ts`) and `max_age=0`, and
never `screen_hint`, `login_hint`, `domain_hint` or `prompt`. `provider=authkit` is the hosted
page that offers every enabled method; `max_age=0` "forces re-authentication", "only supported
for AuthKit flows" ([authorization URL](https://workos.com/docs/reference/authkit/authentication/get-authorization-url)).
AuthKit's re-authentication: "AuthKit selects the re-authentication method for you based on the
factors the user has", sending SSO users "back through their identity provider"
([reauthentication](https://workos.com/docs/authkit/reauthentication)). AuthKit also badges the
last-used method ([changelog](https://workos.com/changelog/last-used-login-method-in-authkit)),
which marks a method and hides none.

So the likely cause is ours in part: the phone's browser held an AuthKit session from an earlier
sign-in with Google, and `max_age=0` asked AuthKit to re-authenticate that session's user, which
it does with the factor that user has, Google, offering no email; the computer held no AuthKit
session, so it showed the full page. If so, the phone can sign in only as that Google account,
which matters on the stage, whose gate admits only its canary accounts (#5866's
`CANARY_ONLY`). `max_age=0` stays: it is how the doors know the sign-in is fresh (the callback
takes one at most 600 s old). Not changed: WorkOS's settings. Checked live, owed below.

## Problems found (untangle step 2), with the fix above each

- **One check of a tool's fields, the owner's.**
  - `doors/src/mcp.ts` gave `fromJsonSchema` no validator, so the SDK refused, in words of its own
    and without the line on calling again, what the owner would have taken or refused better; and
    `/mcp` alone was held to the schema served now.
- **One rule for a cursor's none, in the table.**
  - `owner/src/collections.ts` `cursorsOf().from`, `owner/src/pages.ts` `agentsPage` and
    `owner/src/files.ts` `cursorPath` each worded their refusal of a cursor apart, the latter
    two as `invalid`; `owner/src/ledger.ts` `agentsListed` checked `after`'s type a second time
    after the fields step.
- **A refusal says what to send.**
  - `fields` refused every field fault with the row's words alone ("invalid ledger request").
  - `callAgain` called a refusal "final" when another value got the call through.
- **Hints as the door does.**
  - Etag-held writes and the two resends with a client's id were marked not idempotent;
    `contract/guards/tools.test.ts`'s lists repeated the old values, and are the audited ones now.
- **Tests.** The tests that pinned a bare field refusal (`toBe("invalid ledger request")`) now
  hold the field it names, each still refused: among them a registration applied with no digest
  (`doors/test/app-routes.test.ts`), a connection's commit with an unknown or undefined field and
  an OAuth prepare with no `revocable` (`owner/test/connections.test.ts`, whose other callers of
  `fields` are the connection doors' own), and an export request with a field it does not take
  (`owner/test/export.test.ts`; an outside client and a call without the session are refused as
  before). A number refused by both digests and by a pull and a history is
  now 0 read from the start and 7 refused; the refusal-line tests hold the new lines.
  `doors/test/stale-tools.test.ts` is the founder's path end to end over `/mcp`.

## Left, with reasons

- **The doorbell's numeric mailbox `cursor`** (MCP Events): #5866 owes it to
  `untangle/old-names`.
- **The tool texts** keep saying "left out at first": the start rule is for old shapes, never
  offered.
- **Overlap with #5866**, merged first: its hunks in the files both edit merged cleanly, and its
  new `mcp.test.ts` case for names a place cannot hold reads the new line after a malformed
  call.

## Owed

- [ ] live: after the next deploy of the doors and the owner, a claude.ai chat begun before it
  (its tool list cached) calls `inbox_digest` with `after: 0` and reads from the start, with no
  code call; a call with a made-up cursor is told what to send, and never that it is final.
- [ ] live: the stage's sign-in on the founder's phone, signed out of TinyAssets, in a private
  tab (no AuthKit session): the page offers the email field as on the computer. Then in a normal
  tab after a Google sign-in: if only "Continue with Google" shows, it is AuthKit's
  re-authentication of that session under `max_age=0`, and the page's own "sign out" or "use
  another account", if it offers one, is the way to another account.

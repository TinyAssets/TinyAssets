# wake-copilot-agent as built (2026-12-13)

`untangle/wake-copilot-agent`, the first half of PL8 of ADR-040's placement block (`tasks.md`
Step 5; ADR-040 decision 4): the Copilot cloud agent as a push main place. `place-unattended.md`
built main places and the hand-off; this file holds the vendor research (Fact 14), the record
chosen from it, and what is owed.

## Research, in short

Read 2026-12-13 from GitHub's own pages (each a citation of the record):

- **The push.** `POST /agents/repos/{owner}/{repo}/tasks`, body `{"prompt": ...}`, answers `201`
  and starts a new task; it takes only user-to-server tokens (`ghp_`, `github_pat_`, `gho_`,
  `ghu_`), never an installation token; a fine-grained token needs "Agent tasks" read and write
  on the repository. A GitHub App's user access token (`ghu_`) expires after eight hours by
  default, and only its app holds the refresh token (GitHub's token prefixes and its page on
  refreshing user access tokens, read 2026-12-13). Every request names a `User-Agent`; the
  version header is `2026-03-10`.
- **The plan.** Public preview. The REST reference says Copilot Business or Enterprise; the
  changelog of 2026-06-04 says Pro, Pro+ and Max too. Only a live task settles it. The
  record cites the changelog at its canonical, dated URL; the 2026-05-13 slug ADR-040 [17]
  cites serves the same page, dated 2026-06-04.
- **The way back.** The task reaches TinyAssets through the repository's MCP settings: a remote
  `http` server whose headers name `COPILOT_MCP_` Agents secrets. Tools only, never resources
  or prompts, and no remote server that signs in by OAuth, so it carries an owner-minted key.
  No API writes those settings; the owner enters them by hand. A session stops at 59 minutes.
- **The leaders.** GitHub's own integrations (Linear, Slack, Jira) start sessions as GitHub's
  first-party App. A third party without its own App takes the documented path: a user's token
  on the tasks API, the same shape as Claude's `/fire` and Grok's webhook, which TinyAssets
  already takes pasted and sealed.

## Decisions

1. **One record, `copilot_agent_task`** (`contract/wake-kinds.json`), delivery method
   `task_start`, `callback: "owner"`: the owner pastes the repository's tasks URL and a token
   into the wake-up form, as for Claude and Grok, and the gateway seals it. The URL is held to
   `api.github.com` and `^/agents/repos/<owner>/<repo>/tasks$`; the secret to the three
   user-to-server prefixes that last (`ghp_`, `github_pat_`, `gho_`). A `ghu_` token is
   refused at paste, as an installation token is: pasted, its wakes would die within the
   day (review 6319581966). The refusal is the paste's one `invalid callback secret`; the
   record's notes say why. The wake's line is the task's prompt and nothing else is set, so the
   vendor's defaults stand. `token_dead` is `401` alone: GitHub also answers a rate limit with
   `403`, and the docs give `403` ("Insufficient permissions") for a token without the
   permission too, so such a token, or a plan the API refuses, fails each wake with no
   `doorbell_token_refused` notice. As for Grok's record, the live check records the status
   it gets and settles `token_dead` (review 6319401723); the record's notes say so. `can` is
   `tinyassets`, `shell`, `repo` and `browse`, not `long_runs` (the 59-minute stop). No
   sender code changed: the owner's `doorbellRequest` and the gateway's `ringDoorbell` read
   the record.
2. **Owner migration 51** remakes `outside_agents` with `task_start` in its `delivery_method`
   CHECK, as migration 44 did: the triggers and the index that name the table are dropped
   first (a rename would rewrite their references), the table is made again and copied, then
   each is made again with its text unchanged. Its `FORWARD` entry is a reason
   (`METHODS_ADMITTED`), since the table is exported though a generation's lines do not change.
   The frozen-bounds guard already holds the CHECK equal to `admittedMethods()`, which is what
   forced it.
3. **The method was first `agent_task`.** The tools guard reads any `agent_`-prefixed word in a
   description as a tool's name, so it is `task_start`.
4. **Stale copies corrected (Fact 17).** `agent_register`'s `delivery_method` description said
   "pull or mcp_event" while the records already pushed by `routine_fire` and `webhook`. It
   now spells `{DELIVERY_METHODS}`, which the doors fill where the tools are served
   (`doors.ts` `spelled`, as each `{LIMIT}` is) from `methodsSaid()` in `wake-records.ts`:
   `pull`, then each pushing record's method with its vendor, from `admittedMethods()`. So no
   list is written by hand, and a record added or removed changes what `tools/list` serves.
   The first cut wrote the list by hand under a guard that read only words holding `_`, so a
   stale `webhook` would have passed (review 6319401723); that list, guard and filter are
   gone, and a guard holds the served description equal to `methodsSaid()`. The owner's
   `ledger.ts` docstring said "delivery is `pull` or `mcp_event`"; it now says `pull` or a
   method a wake record pushes (`admittedMethods`). Beyond the frozen migrations' SQL, no
   other copy of the list is in `platform/` (`git grep`, review 6319581966).
   `wake-records.ts` no longer counts or lists its records.
5. **Rejected.** A TinyAssets GitHub App or OAuth App: registering one is an outward-facing act
   and holds an app secret, and the paste takes every token the API takes. Writing the Agents
   secret by API: it needs a broad classic token, and the MCP settings are still entered by
   hand. Polling the task for its result: the reply at the door is every main place's result.
6. **The commitments row.** `place-copilot` stays `owed`, now naming the connect steps'
   branch and the live check; its proof cell names the two tests of what this branch built.
   The table's counts are unchanged (46: 1, 34, 11).

## Owed

- [x] The connect steps: an entry naming the Copilot cloud agent's connect (mint a key, add it
  as a `COPILOT_MCP_` Agents secret, the MCP settings naming the door and that header, one task
  to `agent_register` with `task_start`, then the tasks URL and a fine-grained token pasted
  into the wake-up). `apps.json` knows only apps that sign in (`contract/src/apps.ts`
  `registration`) and counts an app connected only by a live MCP grant (`owner/src/grants.ts`),
  so a key-connected app would read "not connected"; that is this line's design question
  (`untangle/wake-copilot-connect`, research first). Done there: `registration: "key"`, a key
  minted for the app it connects, and Copilot's entry (`wake-copilot-connect.md`).
- [x] ~~Live: a Copilot Pro or Pro+ token starts a task (the plan question above), and that task,
  reaching TinyAssets by the key in its Agents secret, reads its hand-off and replies, so
  `place-copilot` is proven; and the status a fine-grained token without "Agent tasks" gets
  is recorded, settling the record's `token_dead` (`untangle/wake-copilot-connect`; the
  founder or the coordinator, a host act).~~ Moved, as the founder's test step, to
  `wake-copilot-connect.md`'s Owed, `untangle/wake-copilot-live`.

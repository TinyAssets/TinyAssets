# wake-copilot-connect as built (2026-12-19)

`untangle/wake-copilot-connect`, the connect half of PL8b of ADR-040's placement block
(`tasks.md` Step 5; ADR-040 decision 4): how an owner connects the Copilot cloud agent, which
`wake-copilot-agent.md` made a push main place and owed its connect steps to. This file holds
the research in short (Fact 14), the design chosen from it, and what is owed.

## Research, in short

Read 2026-12-19 from GitHub's own pages (the entry's `source`) and Atlassian's:

- **The repository's MCP settings.** Settings, Copilot, MCP servers: a JSON configuration whose
  remote server takes `type` `http`, `url`, `headers` and `tools` (`["*"]` for all). A header
  value may be a `$COPILOT_MCP_...` reference to an Agents secret (Settings, Secrets and
  variables, Agents); GitHub's one remote example with a credential holds the whole header
  value in the secret (`Basic` and the token). Such secrets reach only the MCP servers, are
  masked in the session's logs, and serve both a GitHub Actions session and a cloud sandbox.
  No remote server that signs in by OAuth: a key in a header is the way in.
- **The wake-up token.** A fine-grained token for one repository with "Agent tasks" read and
  write; GitHub's pre-filled token links have no query name for that permission, so the steps
  name it in words. The agent tasks API pages are unchanged since 2026-12-13, the plan
  question (Business or Enterprise, or Pro and Pro+ too) still open.
- **The leaders.** GitHub's own examples (Sentry, Notion, Atlassian) and Atlassian's page give
  an MCP client that cannot sign in a key made for it, sent in a header: a key for one
  client, as ADR-028's "one key per outside agent".
- **Our code.** An app counted as connected only by a live MCP grant naming it as its vendor
  (`grants.ts` `apps`), and a key's grant never named one, so an app that connects by a key
  (this one, and Muse's key path) read "not connected" forever. `apps.json` knew only apps
  that sign in (`registration` `cimd` or `dcr`).

## Decisions

1. **`registration: "key"`** (`contract/apps.json`, checked by `apps.ts`): an app whose client
   never signs in and reaches the door by an API key the owner makes for it. Its `match` is
   empty, held by the check, since no sign-in of it is matched; it is never offered dynamic
   registration, as no app but a `dcr` one is. No code reads the value but the check.
2. **A key names the app it is for.** The owner's `keyMint` takes an optional `app`, one of
   `apps.json`'s ids (the door table's optional field), and the key's grant records it as its
   `vendor`, unverified, written with the grant's first row as a sign-in's is
   (`Grants.set`). The one check that a vendor is an app is `grants.ts` `appId`, which the
   sign-in's `admit` and the set both call; a set naming an app for a row already there is
   refused, never dropped (Fact 8). `Grants.apps()` counts an app connected while any live
   grant names it, a sign-in's or a key's; "Other apps" stays the signed-in (MCP) clients no
   listed app matched, since a key for no app, or for an app no longer listed, is the
   owner's own. So Muse's key path files under Muse too, and a run handed to Copilot's agent
   names its app (`launch.ts`). No migration: the column was any app's id already
   (migration 4).
3. **The doors** pass the body's `app` on to the mint as sent; the object's door table refuses
   one that is not text and `appId` one that is no app's (a doors-side type check was built,
   survived its mutation, and was removed). `keys.ts`'s own copy of the mint's request type
   is gone: the handler reads the generated `DoorRequests["keyMint"]`.
4. **The app's words.** The API keys screen asks "For": no app (the default), or one of the
   owner's AI apps; each key in the list says which app it is for. The Model sources screen
   already shows each app connected, or its connect link.
5. **Copilot's entry** (`id` `copilot`, "GitHub Copilot", for the Copilot cloud agent): make a
   key for GitHub Copilot; add the Agents secret `COPILOT_MCP_TINYASSETS_AUTH`, whose value is
   `Bearer`, a space and the key (GitHub's whole-value form, which the doors' bearer check
   reads); paste the configuration under Copilot, MCP servers; start a task with the sentence
   (call `agent_register` with `delivery_method` `task_start`, give back the approve link) and
   approve its agent; then a fine-grained token with Agent tasks for the wake-up, under
   Connected apps, with the repository's tasks address. A guard holds the configuration to
   this host's door, its header to a `COPILOT_MCP_` secret, and that secret to the one a step
   names.
6. **Rejected.** The key's app on its key-store row (`owner_keys`): which app a client is is
   the grant row's `vendor` for every client, and every reader reads it there. Matching a key
   to an app by its name: a hidden link. A Copilot-only flag or screen (Direction 2). Counting
   a key app connected by its registration or its wake-up: the key is what connects it.
   Listing TinyAssets among GitHub's Copilot connectors: GitHub's listing, an outward act,
   and for sandbox sessions only. A pre-filled token link: no documented name for the
   permission.
7. **Stale copies corrected (Fact 17).** `ConnectedApp`'s doc (`owner/src/authority.ts`) and
   `Grants.apps()`'s said an app is connected by a live MCP grant; `admit`'s comment said an
   API key's row never names a vendor.
8. **The commitments row.** `place-copilot` stays `owed`, on the live check alone, now
   `untangle/wake-copilot-live`; its proof cell adds the tests of what this branch built. The
   table's counts are unchanged.

## The founder's test step

With their own Copilot Pro or Pro+ account and a repository of their own:

1. Follow the connect page's GitHub Copilot steps, one to five.
2. See GitHub Copilot read "connected" under Model sources, and its agent under Connected apps.
3. Post the agent a message in its room, which wakes it: a Copilot task starts in the
   repository, reads its hand-off through the TinyAssets tools, and replies at the door, its
   reply the run's result.
4. Replace the wake-up's token with a fine-grained token without Agent tasks, post again, and
   write down the status GitHub answered (the run's or the notice's words): it settles the
   record's `token_dead`.

## Owed

- [ ] Live: the founder's test step above, on a Copilot Pro or Pro+ account (the plan
  question), so `place-copilot` is proven, with the status a token without Agent tasks gets
  recorded and the record's `token_dead` settled by it (`untangle/wake-copilot-live`; the
  founder's own account, a host act).

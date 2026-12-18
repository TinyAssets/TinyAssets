# place-app-2 as built (2026-12-13)

`untangle/place-app-2`, PL9's next cut after `place-app.md`: the steer before a run opens the
sandbox (ADR-040 decision 5) and the connects (decision 2), the window's rows. ADR-040 holds the
decisions; this file holds what the research found (Fact 14), the design chosen from it, the
words, and what is owed.

## Research on main 0d1b4ad22

- **Every choice is already a policy write.** The owner policy document's `places` table holds
  the orders, an agent's `places`, `default_places`, pins (`sources.<name>`) and the fallbacks
  (`metered`) (`contract/src/policy-document.ts` `PlacesPolicy`), written whole by `policyWrite`
  in the owner's session (`policy/write`). The key-only question's yes is `metered.fallback` on
  (decision 2); a no stores nothing. No door was missing.
- **Admission does not wait for the app.** `agentSubmit` admits the run whole (`Runs.admit`):
  the rule's pick (`#pick`) and, in the same unit, the sandbox's lease opened or joined. The
  app sees the run only once placed.
- **The rule's own preview is there first.** `agentModel` runs `#pick` itself, telling nothing,
  and the agent page already shows it. It asked with an empty input, and the input decides a
  place: a vendor's own agent takes only a run whose hand-off fits one inline body
  (`PLACE_BYTES`), so a long message it previewed at the AI app went to the computer or the
  sandbox. The conversation it leaves out orders places only within a kind (`warm_first`).
- **Its wait dropped its code**, `KEY_OFFERED` among them: no plan the owner holds can take that
  agent's run now, and a key could.
- **The sources screen** listed every record as one "Connect" list, each card offering its key
  first, then OAuth (OpenRouter's key exchange), then the plan's sign-in; the AI apps were
  connected only from Connected apps.
- **Market leaders** (read 2026-12-13): Claude Code lists the subscription first and API-based
  billing second, and asks once about a key it finds, "prompted once to approve or decline the
  key, and your choice is remembered", a toggle in `/config` changing it later
  (code.claude.com/docs/en/authentication.md). Codex: "Sign in with ChatGPT for subscription
  access" first, "Sign in with an API key for usage-based access" second, billed "at standard
  API rates" (learn.chatgpt.com/docs/auth). VS Code pins per item: a custom agent's `model`
  list, held strictly with `model-policy: required`
  (code.visualstudio.com/docs/agents/reference/custom-agent-file-reference).

## Decided

1. **`agentModel` previews the run's own input** (`message`, optional, checked as a submit's):
   `Runs.preview` passes it to `#pick` as the admission does. Its wait carries its code
   (`ModelPreview`'s `code`).
2. **The steer lives in the app, at Send** (`app.js` `steered`): it reads the preview of that
   message, and only when its attended place is `sandbox` it offers the same work without one
   before anything is submitted: each connected AI app ("Copy it for <app>", the message on the
   clipboard), or "Connect your AI app"; "Pair your computer", or "Turn on your computer" when
   one is paired and none is on; the work that needs no model, under Files, Rooms and board or
   the AI app's tools; and "Run it in my TinyAssets sandbox", the owner's yes, which submits and
   holds for that conversation in that tab. The run is placed once, at its admission (decision
   1); the app decides nothing about places, it reads the rule's answer.
3. **Model sources in decision 2's order** (`app.js` `sources`): "Your plans" first (each AI
   app's own connect, and each plan's sign-in, in the sandbox here and on the computer through
   Your computers), then "API keys" (what is connected, each key record's connect, and the
   fallback switch on its own, "Use your key whenever no plan can, for every agent"), then an
   MCP server's key. Connected apps keeps a link to it in place of its own copy of the AI
   apps' list.
4. **The key-only question** (`app.js` `askKeyOnly`), after a key connects and on the way back
   from an OAuth connect (`connected.html`'s link, `#sources/connected`): asked when no
   `metered.fallback` is on and any live agent's preview waits `key_offered`, the rule's own
   reading of "no plan you hold can, and a key could". Yes writes `metered.fallback` on; Not now
   writes nothing.
5. **A pin shown apart** (`app.js` `sourceChoices`, on the agent's page, "Which source it runs
   on"): "Always use this key for this agent: <key>" or "Always use your <plan> plan for this
   agent" (`places.sources.<name>`), or no pin; beside it, saved on its own, "Use my key
   whenever no plan can, for <agent>" (`places.metered.fallback_agents`). Every write is
   `writePlaces`, one read of the policy and one whole write, the waiting run's offer's too.

**Against the intent.** The sandbox stays the last place, and now the app says so before it
opens: the owner's own AI app and computer are offered first, and the sandbox only on their
word. A key still runs only by the owner's choice, each of the three made apart, in their
session; connecting one asks the one question only when nothing they hold can run their agents.

**Rejected.**

- **The steer at admission** (a submit field asking it to refuse a pick of the sandbox): it
  would close the moment between the preview and the submit, but the owner surface answers a
  refusal with its message alone, so the app could tell the steer only by its text, and
  `agentSubmit` is also MCP's `converse`, whose every caller would see the field. A steer
  missed in that moment opens a sandbox the owner's order allows, as before.
- **"Wait for my computer" for one run**: a waiting run is admitted again whole at its turn
  with nothing kept (`place-app.md` Rejected), so the choice would be lost at its next turn;
  its standing form is an agent's `places`, the overrides lane.
- **The app working out whether the owner holds a plan** from sign-ins, computers and AI apps:
  a copy of the rule's `allows`; the rule's `key_offered` is the one reading.
- **The question remembered per browser** (`localStorage`): decision 2 asks it at the connect,
  and the standing answer is the switch, as Claude Code's toggle is.

## The words

| What | Words |
|---|---|
| the steer | This would run in your TinyAssets sandbox, which costs. The same work without it: |
| a connected AI app | Copy it for <app> |
| copy | Copied. Paste it in <app>: its TinyAssets connector reaches your agents' files and tools. |
| none connected | Connect your AI app: its own agent runs this on your plan. |
| no computer paired | Pair your computer: it runs this while it is on. |
| paired, none on | Turn on your computer, then send it again: it runs there. |
| no model needed | If it needs no model (reading or changing your files, the board or mail), do |
| (more) | it under Files below or Rooms and board, or with your AI app's TinyAssets tools. |
| the owner's yes | Run it in my TinyAssets sandbox |
| the key question | Use this key when no plan can? Yes / Not now |
| the switch | Use your key whenever no plan can, for every agent |
| a pin to a key | Always use this key for this agent: <key> |
| a pin to a plan | Always use your <plan> plan for this agent |
| no pin | No pin: your strongest plan, and a key only when you let it |
| an agent's fallback | Use my key whenever no plan can, for <agent> |

## Untangle

Fixed in scope: the preview, which left out the input its place depends on, and dropped its
wait's code; the AI apps' connect list drawn twice (Connected apps and now Model sources), one
place now; the waiting run's fallback write, now the one `writePlaces` every places choice
uses. The diff adds no shim, alias, copied value or special case: the steer and the question
read the rule, and every choice is one policy write.

Found on the way and fixed here (fact 17): the memory legs' `WORKERD` was the `workerd`
package's node launcher, which runs the binary as its own child, so every leg's end left the
binary serving, orphaned, holding its ports and the leg's output pipe (`npm test -w owner |
tail` never ended). It is now the binary the package names (`ci/own-workerd.mjs`), proven by
`ci/guards/own-workerd.test.ts` "runs workerd itself", which failed first on the launcher.

Found in review 6318789759 and fixed here: an MCP server's key (`connections/connector`) is an
active `api_key` connection whose source is the server's host. The pin offered it as "Always
use this key for this agent", and a pin to it rules out every plan for a source that serves
no model, so the agent's every run waits. Model sources listed it among the API keys too. Both
now read `modelKeys` (a connection whose source is a model source's record), and the server's
keys are listed, and disconnected, under "An MCP server's key". The rest reads no connection
as a key. The fallback switch is a policy flag. The key-only question reads the rule's
`key_offered`, and the rule offers a key only per model it serves (`owner/src/auto.ts` `keys`).
A service's key has none (`gateway/src/forward.ts` `verify`). The policy check
(`contract/src/policy-document.ts`) stays a check of the document's shape. It runs on every
read too, with no source records, so refusing there would make a policy unreadable once a
record goes. A pin to a source no longer connected is the owner's own on purpose, shown as
"not connected now". The app's offer is the one place.

## Owed

- [x] The overrides UI: an agent's `places`, `default_places` and the owner's orders as the
  owner's policy keyed by the agent's name (decision 3), each a `policy/write`
  (`untangle/place-app-overrides`, before the window). Done in `place-app-overrides.md`.
- [x] ~~The app naming which AI app a run is on or moves to, and its hand-off's state: the run's
  answer carrying its main place's app and whether its hand-off was read
  (`untangle/place-app-overrides`, or `untangle/place-app-names` if it grows; before the
  window).~~ Cut from `untangle/place-app-overrides`, an owner change apart from its app-only
  one; done in part in `place-app-names.md`: the AI app a run is on and whether its hand-off
  was read; naming the app a move hands a run to is owed anew there (`untangle/place-app-moves`).

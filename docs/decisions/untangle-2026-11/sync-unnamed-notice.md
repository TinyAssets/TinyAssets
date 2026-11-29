# sync-unnamed-notice as built (2026-11-29)

Since `owner-notice-bounds.md`, `sync_unnamed` is re-dated at each batch that finds such names,
with words dated to the finding; where this log says a later batch adds none, read that.

`fix/sync-unnamed-notice`, owed by `record-instructions.md` (#5878): the sync's `sync_unnamed`
owner notice was added once a frame and carried the VM's own escaped paths. The sandbox VM is
untrusted (round 8, R8-1), so a VM could put its own text before the owner under the object's
words (a path matching `/workspace/` and printable ASCII is any sentence), and could flood the
owner's notices, `NOTICES_KEPT` (1,000), with one notice a frame: a batch of
`EVENT_FRAMES_MAX` (64) frames, each with its own count or paths, added 64. The rule #5878's
reviews settled: the owner never repeats a VM-supplied string it cannot derive from data, and
every notice is bounded by data, not by frame or run.

## Research (read 2026-11-29)

- **What the VM controls.** The runner runs in the VM, so a `ta.sync_unnamed` frame is
  whatever the VM posts: its `count`, its `paths` (the honest sync agent lists at most
  `LISTED` escaped paths, `sandbox/runner/core/sync.ts`), any other field, how many frames a
  batch holds (`EVENT_FRAMES_MAX`, 64, `contract/src/run-events.ts`), how many batches a run
  posts, and, through `run_graph` and a full grant's `agent.json` writes, how many runs and
  agents there are.
- **What the owner derives from data.** The run's agent is the run's own row (`runs.agent`,
  `AGENT_ID`: 128 characters of `[A-Za-z0-9._-]`), never the frame's. Enabled agents are at
  most `LEDGER_LIMITS.maxAgents` (1,000, `owner/src/ledger.ts`).
- **What bounds a notice.** `Notices.once` (`owner/src/notices.ts`) keeps a type and detail
  once while it is kept; `Notices.add` keeps one each call. `NOTICES_KEPT` drops the oldest.
  `MODEL_CHOSEN` (`runs.ts`) is already told once an agent this way; #5878's `run_refused`
  is keyed on the agent and a code of a closed set.
- **Where the paths are the run's own.** The run's events are relayed whole, and the app
  shows each (`frameLine`, in `doors/app/app.js` before this PR, through `view.js`
  `eventShown`): the shown object's JSON as one text node, cut at 600. The app's
  words for `ta.sync_unnamed` put the paths inside its own sentence, unfiltered, and so did
  its words for `ta.refused` (the path, a credential helper's command, a variable's name) and
  `ta.scratch_cleared` (the agents' names): the same hole in the app, found here.

## Decided

1. **The notice is keyed on the run's agent alone** (`owner/src/runs.ts` `unnamedNotice`,
   told with `noticeOnce`): `<agent>: files or folders in its sandbox have names that are not
   UTF-8, so they do not sync to your files. The run that found them names them in its
   events; rename them to sync them.` Nothing of the event but its type reaches it: no count,
   no path. So it is one an agent while it is kept, whatever the frames, batches or runs. A
   `ta.sync_unnamed` frame of any shape tells it: the shape check bounded nothing, since the
   VM can post a frame of any shape, and the honest runner sends one only when a name is
   unnamed. `Runs`' host `notice` now says only `vendor_limit`, its one caller.
2. **The paths stay the run's own data, shown after the app's words and apart from them,
   never inside them** (`doors/app/view.js`). `eventShown` gives each event the app's
   `words` (null for an event it has none for) and its `facts`, the run's own data: the event
   as it came, or what of it the words point at. The app's `ta.sync_unnamed` words say the
   count and point at the event's `paths`, each once and at most five (`UNNAMED_SHOWN`, as
   before), and never embed them; an event with no count of at least 1 or no path is shown as
   it came. One rule for every runner event the app words: `ta.refused`'s `code`,
   `path`/`paths`, `helper` and `sets`, `ta.scratch_cleared`'s `evicted`, `ta.sync_refused`'s
   and `ta.sync_skipped`'s paths and `ta.cli_refused`'s `text` are facts. The VM's numbers
   (`count`, `bytes`, `max_bytes`, a disk's bytes) are read as safe integers, so they stay in
   the words.
3. **How a line shows them** (`view.js` `frameLine`, the one place every frame's line is
   drawn, so it holds for every event): its kind, then the app's words whole and first, then
   each fact in its own `<bdi>` element, with every format character (the bidi controls among
   them, `\p{Cf}`), control and line separator written out as text (`\u202e`), all the facts
   cut together at `FACTS_SHOWN` (600) characters and the words never cut. Before, the line
   was the shown object's JSON as one text node cut at 600, the VM's fields first: JSON does
   not escape U+202E, so a forged override flipped the app's words after it, and one long
   path filled the cut so none of the words showed (review 6102611401). `test/app.e2e.mjs`
   checks what the owner is shown: a forged U+202E path and paths of over 600 characters leave
   the words whole and first, the override written out, the facts cut. Each fact also clips
   what overflows its box (`app.css` `.fact`: `overflow: hidden`), so combining marks stacked
   on one letter (U+0336, U+030D) paint inside it, never over the lines around (review
   6102655392's nit); the app's test checks every fact's box stays inside its line.
4. **An event's facts must be of their shape for its words** (review 6102655392's nit):
   `ta.sync_refused` needs a string `path`, `ta.sync_skipped` a whole `files` and a string
   `path` on each skipped file, as `ta.sync_unnamed` needs a count of at least 1 and a path;
   anything else is shown as it came.
5. **A run's error is drawn as a fact** (`app.js` `runWhy`, review 6102655392's pre-existing
   finding, fixed here by Fact 17). The run's state line and its said bubble put the run's
   `error` inside the app's sentence "Run failed on <engine> (<model>): <error>", and that
   error can be the engine's text, which the VM writes (`runs.ts` `batch`, `read.error`, cut
   at `ERROR_BYTES`). Now the app's words come whole and first, and the error follows as one
   `factsShown` part (`view.js`, the same drawing as a frame's facts: its own clipped
   `bdi.fact`, format characters written out, cut at `FACTS_SHOWN`). A code's plain words
   (`inWords`) stay the app's. The app's test posts an engine error that reads as a platform
   sentence with a U+202E in it, and checks the line and the bubble show the words, then the
   error apart, the override written out.

6. **A run's model is a model id** (`contract/src/agent-definition.ts` `agentFile`, review
   6102695165). A run on a pinned engine's vendor sign-in takes `agent.json`'s `model` as it
   is (`runs.ts`, `file.model ?? record.cli.login.model.id`), and the file held it only to 1
   to 256 printable characters, so a full grant's run could write a sentence, or
   right-to-left text, that the app showed inside "Run waiting on claude (<model>)" and
   `modelLine`. The file's `model` is now held to `MODEL_ID` (1 to 200 printable ASCII
   characters, no space: `contract/src/model-record.ts`, the rule a connection's listing and
   the gateway already hold every model id to), refused `agent_file_invalid` naming the field
   otherwise. So every model the app shows is ASCII with no space wherever it is drawn: the
   file's (this rule), a key's (its listing, `MODEL_ID`), a plan's (its record). No vendor id
   seen fails it: Anthropic's, OpenAI's, Google's (`models/...`), OpenRouter's and
   Fireworks' (`accounts/.../models/...`) ids have no space or non-ASCII character. A
   space-free string can still spell words, but no space, sentence break or right-to-left
   text: the same bound every key's model already has. An `agent.json` that held a model with
   a space is refused until it is corrected, saying why; the stage's starter files name no
   model.

7. **A refusal's message is drawn as a fact** (`app.js` `report`, review 6102770839). Every
   failure a door answers reaches `report`, which showed its message as one span of the
   app's words. An `agent_file_invalid` quotes the agent's own files (`agentMcp`'s
   `server "<name>"`, `agentHooks`' event), and `JSON.stringify` escapes neither letters nor
   U+202E, so a forged `mcp.json` server name reached the app's words when the owner pressed
   Send. Now the app's words ("That did not go through:", or the maintenance sentence on a
   503) come whole and first, and the message follows as one fact. The refused-agent app test
   forges that server name and presses Send.
8. **The app draws text safe by default** (`doors/app/view.js`, review 6102827297). Rounds 1
   to 5 each found one more place the VM's text reached the app's words: frames, the run's
   error, the run's model, a refusal's message. Then round 5 found four ways past the
   allow-list guard built in round 4: a `concat`, helpers it did not follow, a mislabelled
   entry, and a fixed file list. Patching one rule five times is a bad shape (Fact 14), so it
   was researched again and reshaped.
   - **Research** (read 2026-11-29).
     - Trusted Types makes the DOM's HTML sinks refuse a plain string; only a policy's
       output passes.
     - lit's `html` tagged template treats each `${...}` as text, never markup. Only
       `unsafeHTML`, named for what it does, opts out.
     - React draws every string child as a text node by default; `dangerouslySetInnerHTML`
       is the named exception.
     - i18n systems (ICU MessageFormat, Fluent) keep a product's words in message keys. The
       values are arguments, and Fluent isolates each with FSI/PDI marks so a value's
       direction cannot reorder the message.
     - All four make the safe path the default one: a value is data unless something marked
       and searchable says otherwise. The allow-list did the opposite. Every value was trusted
       unless a reviewer found it, and every finding added a row.
   - **Chosen**: lit's and Fluent's shape, in the app's own two helpers.
     - **Every string or number the app draws is data**, whoever made it, by any path (a
       `concat`, a helper, an alias). `view.js`'s `append` draws it as a chip of its own: a
       `bdi.data`, framed, monospace and clipped (`app.css`, which no drawn text can reach),
       cut at `SHOWN` (600) with a `…`. Its format characters, controls and line separators
       are written out; tabs and line breaks stay, for a file's text.
       - A `bdi` isolates direction only. It is the chip that marks a value as not the
         app's own, so a device named `laptop. Your sign-in expired: ...` reads as a framed
         name inside "Paired [name]. It connects in a few seconds." and never as part of the
         sentence (review 6102899828).
       - Data is not a fact. A fact (`factsShown`, 5 and 7) is what a run or its VM writes
         beside the app's words: the same chip, muted, after the words.
       - An empty string draws nothing.
       - Nothing in it paints outside its box. The chip is an inline block clipped to
         itself (`overflow: hidden`), and past four combining marks on one letter
         (`MARKS_KEPT`) each mark is written out too, so a name of stacked marks is never
         even painted tall (review 6103030196). Inside a link, button, label or summary
         the chip stays inline, since an inline block there splits the control's accessible
         name ("Open Claude 's sign-in page"); the mark bound alone keeps it short there.
     - **The app's own words are only `w`'s literal parts**: `` w`Saved ${path}.` `` draws
       "Saved " and "." as words and the path as data. Its `${...}` values are data as lit's
       are. A word is a frozen record kept in a module-private `WeakSet`, so no code outside
       `view.js` can mint one. `` w`x`[0].constructor `` is `Object`, and what it makes is
       data.
     - **Where no element can isolate**, data is wrapped in FSI and PDI (U+2068, U+2069),
       as Fluent wraps its arguments, as well as written out and cut. That covers an
       attribute, and an `option`, `textarea` or `title`, whose text shows as plain text.
     - **Every attribute is drawn as text**, except a closed list that holds no text a person
       reads (`NOT_TEXT`: `href`, `type`, `id`, `rel`, `target`, `autocomplete`, `spellcheck`,
       `aria-current`, `role`, `for`, `name`, `src`). So `aria-valuetext`, `download` or any
       new attribute is text by default.
     - **An input's `value` is not escaped**: it is the content the owner edits (a file's
       text in the editor), shown as the field's content, never as the app's words.
       Escaping it would change the file on save.
   - **The guard has two closed jobs** (`doors/guards/app-text.test.ts`, over every `*.js` in
     `doors/app/`, read from the directory):
     - `w` is used only as a template tag: never called, aliased, renamed or passed. A tag's
       literal parts are literals by the language. One binding is allowed beside an import
       of it by name: a classic script's `const { w } = await import("/app/static/view.js")`.
     - Outside `view.js`, no code reaches a raw text sink of the DOM.
       - It refuses setting or adding to `textContent`, `innerText`, `outerText`,
         `innerHTML`, `outerHTML`, `nodeValue`, `data`, `text`, `title` (`document.title`
         among them), `placeholder`, `alt`, `label`, `ariaLabel`, `ariaDescription`,
         `ariaValueText`, `ariaRoleDescription` and `ariaPlaceholder`.
       - It refuses setting any property by a computed name.
       - It refuses calling `insertAdjacentText`, `insertAdjacentHTML`,
         `insertAdjacentElement`, `createTextNode`, `write`, `writeln`, `setAttribute`,
         `setAttributeNS`, `append`, `prepend`, `before`, `after`, `replaceWith`,
         `replaceChildren`, `appendChild`, `insertBefore` and `replaceChild`.
       - It refuses the window's `alert`, `confirm` and `prompt`, and `new Option`, `Text`
         and `Audio`.

     The app appends through `view.js`'s `add`.
   - **The return pages stay classic scripts** (`signed-in.js`, `connected.js`). Each is its
     page's first script, ahead of the `<meta>`, so it runs while the page parses and clears
     the sign-in's code and state, or the connection's fragment, from the address bar and
     the history entry before anything else loads. `app-pages.test.ts` pins this, and
     `pages.ts` says it. A module is deferred until the page is parsed and its imports are
     fetched; making them modules failed that test on CI and was reverted.
     - Each clears the address bar first, then draws through `view.js` with `await import`.
     - If that import fails (a network drop, a deploy's 5xx), the page shows its own static
       "could not load" line (`#failed`), not nothing.
   - **The guard's tests** run each bypass shape through the real drawing calls under a
     minimal DOM:
     - A `concat` joined into a string, a helper's parameter, nested arrays, a number, an
       object and a forged U+202E are each drawn as a `bdi.data` with the override written
       out.
     - 700 characters are cut to 600 and a `…`.
     - Ten marks on one letter keep four and write out six.
     - A word's record cannot mint words.
     - An `option`'s data is FSI/PDI-isolated.
     - A read attribute, and any attribute outside `NOT_TEXT`, is isolated and written out;
       a `value` is not.
     - `w` called as a function throws.
     - Each sink shape, dialog, constructor and misuse of `w` is refused outside `view.js`.

     The app's e2e pairs a computer named like a platform sentence. It checks the notice is
     "Paired [name]. It connects in a few seconds." with the name a framed monospace chip. It
     also pairs one named `laptop` and 74 stacked U+0359 marks, and checks its chip is clipped,
     inside its line, with four marks drawn and seventy written out.

   - **Mutations**:
     - `append` drawing a string raw fails the guard's drawing tests and the app's first
       test.
     - An `append` outside `view.js` fails the guard.
     - A `w(path)` call fails the guard.
   - The round-4 table (`DRAWN`) and its reasons are gone: nothing is drawn raw, so nothing
     needs one. Every literal the app draws as words is `w`'s, by two codemods: one over the
     drawing calls (`h`, `fill`, `add`, `paint`, `say`, `confirmed`, `action`, `field`, the
     read attributes), and one over the word tables, labels, headers and helpers' returned
     words. A literal either missed is drawn as a chip and shows as one, so it is visible,
     not unsafe.

**Every string in `doors/app/` from a run, an agent, a room, the board or a file** is now
drawn as data, so none can reach the app's words. These keep a narrower bound as well:

- A run's or a frame's text beside the words (the run's `error`, a refusal's message, a
  frame's facts, `modelLine`'s refusal, the file view's paths) is a fact (5, 7).
- A run's model is a model id (6).

What this closes:

- **`fix/app-vm-text`**: a run's result, room bodies, board rows, and file and folder names
  in listings are drawn as data.
- **`fix/app-outside-names`**: outside apps' registration fields, client and device names
  sit in the app's sentences only as framed, cut chips of data, which no reader can take for
  the sentence (review 6102899828). `signed-in.js` shows the doors' text only for a sign-in
  this tab began (its state), and as a chip too.
- **The app side of `fix/owner-notice-agent-text`**: a notice's detail is drawn as data. What
  is left there is the owner's side: `mcp_server_dropped`'s and `definition_command_dropped`'s
  detail still names text from an agent's own files, which the owner keeps and other surfaces
  (a main agent's `inbox_digest`) may show. That stays owed.

**What a run's VM can put before the owner through `ta.sync_unnamed`, and its bound.**

| Input the VM controls | Where it can reach | Bound |
|---|---|---|
| `paths` | the run's events only, which the app shows as the event's `paths` fact | never the notice; in the app each once, at most five, after the words in their own isolated element, format characters written out, cut at `FACTS_SHOWN`, never in the words; the frame itself is the run's, within `FRAME_UNITS_MAX` |
| `count` | the run's events only | never the notice; in the app a safe integer, else the event is shown as it came |
| any other field (`message`, ...) | the run's events only, shown as it came only when the event is not of its shape | never the notice, never the app's words |
| frames in a batch, batches in a run, their timing | the notice | told by `noticeOnce`: a retried frame (`seq <= last_seq`) is none, and the rest add none while one for the agent is kept |
| runs started (`run_graph`), and their count | the notice | keyed on the agent alone: one an agent while kept, whatever the runs |
| the agent | the notice | the run's own row, never the frame's. A full grant's runs may make agents (Direction 3) up to `LEDGER_LIMITS.maxAgents` (1,000) enabled at once, so the notices are bounded at one for each agent the owner can see, which can reach `NOTICES_KEPT`'s 1,000. Accepted: making agents is the grant's own power, and each notice names a real agent, as `MODEL_CHOSEN` already does once an agent |

So the `sync_unnamed` notices are at most one for each agent the owner has, none of them
carrying text the VM wrote.

## Rejected

- **An allow-list of the values the app may draw** (round 4's `DRAWN` table). It trusted
  every value unless a row was missing, so each new value, helper or alias was a hole a
  reviewer had to find (review 6102827297 found four). Safe by default needs no list.
- **Keeping a filtered path in the notice.** Any path pattern the VM can match carries its
  sentence (#5878's review 6102467494 found the same of env paths), and a path is not derived
  from data the owner holds: the sync's names are the VM's.
- **Once a run.** A full grant's `run_graph` starts runs at will, each joining its sandbox;
  #5878's review 6102506664 found the same of `run_refused`.
- **The count in the notice.** A count the VM chose would make each count a new notice under
  `once`, and it is the VM's number about the VM's names; the run's event keeps it.

## Owed

- [x] #5878's `record-instructions.md`, whichever lands second: tick its owed `sync_unnamed`
  line, and correct its VM-input table's agent row as review 6102536928's nit asks (a full
  grant makes up to 1,000 agents, so `run_refused` is four for each agent the owner can see,
  which can pass `NOTICES_KEPT`; accepted as above) (`fix/sync-unnamed-notice` if #5878
  merges first, else `untangle/record-instructions`). Done (#5880): #5878 merged first.
- [x] The app draws every VM-writable string it shows as its own data (a run's result, room
  bodies, board rows, file and folder names in listings) through
  one isolating drawing, its format characters written out (`fix/app-vm-text`). Done (#5880): every string the app draws is data (8).
- [x] The app puts no outside app's, device's or link's text inside its own words: a main
  agent's registration fields, an outside client's and a device's name, and `signed-in.js`'s
  `error` and `error_description`, each held to a shape at write or drawn as a fact
  (`fix/app-outside-names`). Done (#5880): drawn as framed, cut chips of data (8).
- [x] The owner's `mcp_server_dropped` and `definition_command_dropped` notices name no text
  from an agent's own files the owner cannot derive from data, and are bounded by data
  (`fix/owner-notice-agent-text`). Done (#5884): keyed on the agent and closed data
  (`owner-notice-agent-text.md`).

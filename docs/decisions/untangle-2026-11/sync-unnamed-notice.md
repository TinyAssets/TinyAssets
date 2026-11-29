# sync-unnamed-notice as built (2026-11-29)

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
8. **A guard holds it** (`doors/guards/app-text.test.ts`). The four variants above were found
   by hand, so the guard parses every file of `doors/app/` with TypeScript's parser and finds
   each value a drawing call takes as text: `h`'s and `fill`'s children; `say`'s text and
   extras; `confirmed`'s, `action`'s and `field`'s words; `append`; `textContent`;
   `placeholder`, `title`, `aria-label` and `alt`; and every `${...}` of every template.
   A literal needs no reason, nor a template or sum of literals, a branch of one, an element,
   or what `factsShown` or `frameLine` draw. Any other value must be in the guard's one table
   (`DRAWN`), by file, function and source text, under one of its named reasons (`WHY`):
   - not drawn (a URL, a request);
   - a helper's own parameter, checked at its calls;
   - an element;
   - a fact;
   - a number or date;
   - a closed set;
   - an object-made id;
   - a model id;
   - record data;
   - the owner's own;
   - the doors' own words;
   - one of the three owed branches.

   A table entry the files no longer hold fails as stale. Reverting `report` fails the guard
   and the app test, and a new `say(path)` fails the guard.

**Every string in `doors/app/` from a run, an agent, a room, the board or a file that the
app interpolates into its own words** (searched 2026-11-29, every `${...}` and text child in
`app.js`, `view.js`, `api.js`, `connected.js` and `signed-in.js`). The guard (8) now holds
this table's rows, each as a `DRAWN` entry, so a row added in code without a reason fails CI:

| Where | String | Source | Bound |
|---|---|---|---|
| every failure's notice (`report`) | a refusal's or an error's `message` | the doors' and the app's, which can quote an agent's files | drawn as a fact (7) |
| file editor's heading | the file's path | a file's | drawn as a fact (this PR) |
| Home's notices (`linked`) | a notice's `detail` | the object's notices, two of which name an agent file's text | the object's words; those two owed (`fix/owner-notice-agent-text`) |
| state line, said bubble (`runWhy`) | a run's `error` | the engine's error text, the VM's | drawn as a fact (5) |
| state line, `modelLine` | a run's or preview's `engine` | a record id | closed set (`RECORD`) |
| state line, `modelLine` | a run's or preview's `model` | the agent file, a key's listing, a plan's record | ASCII model id, held at write (6) |
| state line, said bubble, history | a run's `state`, `code` | the object | closed sets |
| `modelLine` | a preview's `refused` | the object's refusal, which can name an agent's file | drawn as a fact (this PR) |
| `modelLine` | a preview's `source` | a connection's display name | the owner's own, or its vendor's at connect: not a run's |
| file view | `Not shown here, <why>:` and the file's path | `why` the doors'; the path a file's, which the sync can bring | the path drawn as a fact (this PR) |
| save and version confirmations (`say`, `confirmed`) | the file's path | a file's | drawn as a fact (this PR) |
| `Files in <dir>` | the folder | a file's, or the hash | drawn as a fact (this PR) |
| `You and <agent>`, the agents list and its links, the history's agent | an agent id | `AGENT_ID`, ASCII | held at write |
| history line `<when>: <op> by <writer>` | a version's `op`, `writer` | the object (a closed op, a principal id) | the object's |
| board `by <writer>`, room `from <sender>` | a writer's, a sender's id | the object (principal ids) | the object's |
| a held call's card (`Act:`, `At:`, `In conversation:`) | `act`, `door`, `conversation` | the object's held request (an act and door of its closed sets, its id) | the object's |
| `Allowed once: its run resumes (<run>)` | a run id | the object | the object's |
| sign-in panel | the vendor's URL host, the code | the runner's `ta.signin`, rebuilt from the record's `signinShape` (`signins.ts`) | held to the record |
| apps screen, held registration cards (`Applied:`, `Declined:`, `Saved.`, `Turned off`, `Delete`, `Deleted`), and the card's `Gets its mail by:`, `Recipe:`, `Space:` | a main agent's `display_name`, `recipe_id`, `delivery_method`, `command_center_id` | an outside app's registration, applied by the owner | printable, any script: owed (`fix/app-outside-names`) |
| apps and devices screens (`Disconnected`, `may connect again`, `Turned off`, `Paired`, `Refused`, `Remove`, `Removed`, `started by`) | an outside client's name, a device's name | the outside app, the device | printable, any script: owed (`fix/app-outside-names`) |
| `signed-in.js` (`The sign-in was not finished (<error>)`, a reason sentence) | the redirect's `error` and `error_description` | the link's query, anyone's | owed (`fix/app-outside-names`) |

None of the owed rows' strings is a run's or its VM's. Their writers are outside apps the
owner connected, devices the owner pairs, and a link's query. Their fields are held only to
printable text at write, so each needs its own research (Fact 14) to choose between holding
it to a shape at write, as the model now is, and drawing it as a fact. They are on the apps,
devices and sign-in screens, not the run surfaces this PR changes.

**Drawn as their own data, beside the app's words but not isolated** (owed,
`fix/app-vm-text`):

- a run's result, in its own said bubble: the agent's reply, in its own block, which bidi
  cannot cross;
- a room message's `body` and a board row's `collection`, `row_id` and `head`, which an agent
  writes through its tools, each inline beside the app's small "from" or "by" words;
- file and folder names in the listings, which the sync can bring from the VM.

One fix covers them all: one shared drawing (`factsShown`'s isolation without its cut) at
every such site.

**Owner notices naming an agent's own files' text** (`launch.ts` `mcp_server_dropped`'s
server name and host, `definition_command_dropped`'s command): written in `mcp.json` and
`hooks.json` by the owner or a full-grant agent, so VM-writable. Owed
(`fix/owner-notice-agent-text`).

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
- [ ] The app draws every VM-writable string it shows as its own data (a run's result, room
  bodies, board rows, file and folder names in listings) through
  one isolating drawing, its format characters written out (`fix/app-vm-text`).
- [ ] The app puts no outside app's, device's or link's text inside its own words: a main
  agent's registration fields, an outside client's and a device's name, and `signed-in.js`'s
  `error` and `error_description`, each held to a shape at write or drawn as a fact
  (`fix/app-outside-names`).
- [ ] The owner's `mcp_server_dropped` and `definition_command_dropped` notices name no text
  from an agent's own files the owner cannot derive from data, and are bounded by data
  (`fix/owner-notice-agent-text`).

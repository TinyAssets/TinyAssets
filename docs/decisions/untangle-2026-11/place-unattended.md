# place-unattended as built (2026-12-01)

`untangle/place-unattended`, PL7 of ADR-040's placement block (`tasks.md` Step 5): the vendors'
own agents take runs. ADR-040 and `placement.md` hold the decisions; `place-rule.md` built the
rule with no main place in it. This file holds the vendor research (Fact 14), the design
chosen from it, and what is owed.

## 1. Research: can each vendor's unattended feature call the owner's custom connector?

Read 2026-12-01, from each vendor's own pages (Markdown twins where served), and the one
issue tracker the probe depends on.

| Vendor feature | What its own page says | Verdict for a hand-off |
|---|---|---|
| Claude cloud scheduled tasks (formerly routines) [1] | "Scheduled tasks run autonomously as full Claude Code cloud sessions. The session … calls any connectors you include." "All of your connected MCP connectors are included by default." Connectors are "the claude.ai integrations on your account". And under run status: "Succeeded: … missing connector tools … appear in the transcript rather than on the row". | Documented yes, but see #106037 |
| claude-code #106037 [2] | Open (opened 2026-10-29; `stale` label 2026-11-28; no maintainer reply): "When a scheduled task fires, the tools of my custom connector (a remote MCP server added at claude.ai/settings/connectors) are missing for the whole run. The built-in connectors in the same run load normally." Three other users report the same through 2026-11-08. | A known vendor bug: while it stands, a run handed to Claude stays unread and is offered on at its hand-off's due. Settled only live |
| Claude Desktop scheduled tasks, local [3] | "Tasks only run while the desktop app is running and your computer is awake. If your computer sleeps through a scheduled time, the run is skipped." "Desktop starts exactly one catch-up run for the most recently missed time and discards anything older." | The model for a device-only schedule (below) |
| ChatGPT scheduled tasks on the web [4] | "Scheduled tasks on the web can use uploaded files, connected tools, skills, and plugins available to that chat." | Yes |
| ChatGPT scheduled and event-triggered tasks, help center [5] (updated 2026-12-01) | "Scheduled tasks can use supported apps … when those apps are available for your account or workspace." "Actions that require approval may pause the task." | Yes; a write that asks approval pauses it (live) |
| ChatGPT MCP Events [6] | "available in Work chats on ChatGPT web, in Work chats in the desktop app with Cloud selected, and with dots." | The push door, built (`chatgpt_mcp_events`) |
| Grok Bot routines [7][8] | A test run "can navigate websites, change files, and call connected tools"; "A Bot can also add an MCP server that isn't in the catalog, by URL". | Yes |
| Meta Muse recurring tasks | `wake-pages.md`: VS only, no push. | Pull; reaches the door at its own pass |

So the hand-off mechanism is the same for every vendor (mail at the door, read and answered
there), and what differs is data. Whether a vendor's woken run actually reaches the door is a
fact that can change under us (Claude's #106037 today; TinyAssets moving from a custom to a
directory connector later), so the design does not encode it: every hand-off has a due, and
one still unread by then is offered on, whatever the reason.

## 2. The design chosen

1. **Each wake record says what its woken run `can` do** (`contract/wake-kinds.json` `can`,
   from `CAN`, now its own module `contract/src/can.ts` so the gateway's closure of the
   records holds it, checked by `wake-records.ts`). Claude's is `tinyassets`, `shell`, `repo`,
   `browse` and `long_runs`, and its limits line names #106037 as the known bug the due's
   fallback covers (the founder, 2026-12-01: the bug will be fixed, and TinyAssets will be a
   directory connector, so it is a live check, not a rule). ChatGPT's and Grok's are
   `tinyassets` and `browse`; Muse's `tinyassets`. A `pull` agent, whose vendor no record
   names, can only what every record without a push can (`canOf`).
2. **A main place is one of the owner's outside agents that is the agent the run is of**: an
   enabled outside agent whose client's grant is `full` and names that agent
   (`grants.ts` `agent`, `main` by default). Its place is `main:<agent_id>`; its kind is
   `main_push` when its delivery method's record pushes and a subscription to ring stands
   (the place is "online"), else `main_pull`. It takes only the owner's own runs (a client's
   stays in its sandbox), never a key, and no run of an agent the owner pinned to a source.
   It takes a run when its `can` meets the work's `needs` and reaches the door, since the
   hand-off is mail there. Its room is the vendor's: the doorbell honours `429`.
3. **The hand-off is mail held until it acks.** Admission writes the run `queued` at
   `main:<agent_id>`, its grant row as any run's (so cancel, settle and the answer are one
   path), and in the same unit posts the run's input as the agent's mail to that outside agent
   in their pair room, under a client message id of the run's own (`hand-off:<run>`; the
   run's answer is posted under the run's id alone). The
   post opens the outside agent's wake, so a push agent is rung by its own door. The mail is
   held in the ledger until that agent acks it, as all mail is.
4. **Its reply is the run's result.** A reply to the hand-off, from that agent, lands as mail
   to the owner's agent; the runs lane reads it before it would start a run (`#deliver`): it
   settles the run `succeeded` with the reply as its result, and the run's answer is posted as
   any run's (the mail's sender, or the owner's room for a schedule). A reply to a hand-off is
   never a new run's input, whatever its run's state: it is taken, and it settles the run only
   while the run is live and handed to that sender, so a reply after a Stop, a second reply, or
   a reply to a withdrawn hand-off settles nothing (after review 6142286084). A hand-off is
   known by its client message id (`hand-off:<run>`, the owner's agent's own), or, once acked
   and archived, by its live run's offer.
5. **`due`** is a schedule's (`due_s`, seconds after each fire, or after a launch now; an
   optional `run_graph` argument), kept for its run in `run_offers`. A run with a due takes
   the `unattended_due` order; once past its due, no main place is offered it. **Every
   hand-off has a due** (the founder, 2026-12-01): the work's own, or sooner `HANDOFF_S`
   (15 minutes) after the hand-off: a push agent starts in about a minute, so that is many of
   its starts, and a run whose agent never reads it waits little. A pull agent therefore takes
   a run only when its own pass comes within that window.
6. **An unread delivery is offered on at its `due`.** At a live main run's due, the lane asks
   the ledger to withdraw the hand-off if its recipient row is still unread (the mailbox's own
   `read_at`, never an elapsed window): failed (`due_passed`), no longer held, and skipped by
   the mailbox's read. The run goes back to `waiting`, unplaced, its input kept, and its next
   turn places it past its due: the device, then the sandbox. A delivery read but not answered
   stays where it is.
   **An agent that leaves hand-offs unread is skipped** (the founder, 2026-12-01): one with
   `HANDOFF_MISSES` (3) hand-offs withdrawn unread since it last read any mail
   (`ledger.ts` `misses`: withdrawals newer than its newest read, by time) is no place until
   it reads its mail again; a `held_cap` row, mail its own wake cap held back, is unread too,
   so a capped agent's hand-off is withdrawn at its due, and a Stop withdraws it, so a vendor that cannot reach the door adds the window to at most three runs.
   What makes a vendor's own agent a place rings a run held for one (migration 43's
   triggers): an outside agent registered, enabled, disabled or moved; a subscription to ring
   it; its client's grant made or changed in mode or agent; and its reading mail.
7. **A waiting scheduled run is the one catch-up.** A schedule whose last run still waits
   (a device-only agent whose computer is off) fires no second run: the fire moves its next
   time on and moves the waiting run's due to the newest missed time, so when its place comes
   back it runs once, for the newest time, as Claude Desktop's own catch-up does [3].

**Rejected.** Leaving `tinyassets` out of Claude's `can` until the probe passes (built first,
then dropped on the founder's word: a vendor bug is a live check, and the due's fallback
covers it with nothing vendor-specific); a per-vendor switch in code; a separate "unattended
verdict" field on wake records; polling a main agent; replaying a delivery read but not
answered.

## 3. Shapes

- Owner migration 43: `run_schedules.due_s` (its capture triggers remade with it);
  `run_offers (run, due, handed)`, one row a run not settled that has a due or a hand-off, gone
  at its settle, not exported (a restored run is placed again with no due); and the rings
  above. `run_schedules` is exported, so the migration is held to a reason, before real data
  (`FORWARD`).
- `run_graph` gains `due_s`.
- `wake-kinds.json` records gain `can`.

## Owed

- [ ] live: does a Claude scheduled task fired by `/fire` reach the TinyAssets tools on its
  first turn (#106037): as a custom connector now, and as a directory connector once listed;
  until it does, runs handed to it are offered on at their due (the founder or the
  coordinator, a host act).
- [ ] live: a ChatGPT event-triggered task woken by `tinyassets.changed` reads the hand-off,
  replies and acks without an approval pausing it; a pause leaves the run read and unanswered
  (the founder or the coordinator).
- [ ] A hand-off whose input is longer than one inline body (`PLACE_BYTES`) places its body in
  R2 as a reply does; until then such a run goes to the next place (`untangle/place-handoff-body`).
- [ ] A delivery read but not answered at its due settles `unknown`, the owner deciding, and a
  run whose hand-off was acked with no reply settles (`untangle/place-handoff-unknown`).
- [ ] A reply to a hand-off that was acked and moved to the archive, and whose run has settled,
  is known as a hand-off's reply: the lane reads its parent from the archive as a door does
  (`untangle/place-handoff-unknown`).
- [ ] A reply to a hand-off that was withdrawn, then archived, is known as a hand-off's reply
  too, whatever its run's state (the run's offer no longer names it): the same archive read
  (`untangle/place-handoff-unknown`).
- [ ] A hand-off window per kind of main place, if pull agents' passes prove longer than
  `HANDOFF_S` (`untangle/place-handoff-window`, after the live checks above).
- [ ] Mail carries a `due` as schedules do (`untangle/place-mail-due`).
- [ ] The app shows a main place by the agent's name and the hand-off's state (`untangle/place-app`).

## Sources

1. https://code.claude.com/docs/en/routines (read 2026-12-01)
2. https://github.com/anthropics/claude-code/issues/106037 (read 2026-12-01)
3. https://code.claude.com/docs/en/desktop-scheduled-tasks (read 2026-12-01)
4. https://learn.chatgpt.com/docs/automations (read 2026-12-01)
5. https://help.openai.com/en/articles/10291617 (read 2026-12-01)
6. https://developers.openai.com/plugins/build/mcp-events (read 2026-12-01)
7. https://docs.x.ai/grok-bot/skills-routines-and-automations (read 2026-12-01)
8. https://docs.x.ai/grok-bot/computer-and-apps (read 2026-12-01)

## A handoff across loss of its Owner

On main `4e6d1ac7`, a generation omits `run_offers`. A restore experiment supplied a fresh unissued row reference solely to get past the live receipt constraint. Three local Worker cases made a real scheduled handoff to a synthetic pull agent. The handoff was unread, read or acknowledged at backup. All three retained the message's client ID and its recipient's state, read time and acknowledgment through restore. An hour beyond the original deadline the offer was absent and the receipt still said running. An owner Stop set the cancellation flag. The next hour's lane pass still left all three running.

The durable mail shows what had happened by the generation's cutoff. The expiry and Stop paths use the omitted offer to find that mail, and the lost-run heartbeat scan excludes a main place. Reconcile those paths with the decision for outcomes unknown after the cutoff before treating a restored handoff as work to place again. The row-reference experiment is local. The original paired-device restore regression is staged at `c37e304b`.

The ordinary two-generation regression at `e688338e` uses the backup writer and its extracted generation lines. The first generation contained the running receipt and unread mail. After the agent read, answered and acknowledged that message, the second generation held the same run's success and the acknowledgment. All nine ordinary handoff tests and full platform TypeScript passed. One separate Worker case on the local row-reference experiment restored the first generation after that success. It recovered the original unread mail and a running receipt. The earlier unread state alone cannot justify sending the work again.

On the current schema-43 runtime, three ordinary restore checks also passed: the floor generation through pin and wipe, refusal of an older pin, and refusal of unsupported generation headers before namespace adoption. The existing 31–35 projected trigger results describe an earlier runtime.

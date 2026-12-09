# sync-unnamed-clear as built (2026-11-29)

`fix/sync-unnamed-clear`, owed by `owner-notice-bounds.md` (#5886): `sync_unnamed` was an event,
since the sandbox's sync reported names it could not sync but never their end. Now the sync's
report counts them, zero included, and the owner's notice is a state: told when a sandbox's
count goes from none to some, let go when a report says none.

## Research (read 2026-11-29, main after #5886)

- **Where the count is made.** The sync agent (`sandbox/runner/core/sync.ts` `syncOut`) walks
  the sandbox's workspace and counts every file or folder whose name is not UTF-8
  (`walkFiles`' `unnamed` callback). Its report always holds the count, zero included
  (`SyncReport.unnamed_count`), and the first `LISTED` paths, escaped.
- **Where it was dropped.** The runner (`reportSync`, the runner core's since #5888,
  `runner/core/sync.ts`, called by the sandbox's runner and a computer's `DeviceRun.run`)
  turns the report into the run's events, and it pushed `ta.sync_unnamed` only when the count
  was above zero. So a
  sync that found none said nothing, and the owner's object (`runs.ts` `events`) could not tell
  "none now" from "no report".
- **When a report comes.** Once a run, at its sync-out, after its CLI ends (`runner.ts`: `if
  (synced)` ... `reportSync(outbox, done.report)`). No report comes when the run never synced
  in, when the sync is fenced (`ta.sync_fenced`), when it failed (`done.report` null), or from
  a device's run, which has no sandbox sync.
- **Whose files.** A sandbox's workspace is its authority's: the owner's own sandbox, shared by
  every agent of the owner's that runs there, or an outside client's, which holds only its
  part. So the state belongs to the sandbox, not to the agent whose run reported it. #5886
  keyed the notice on the agent: one agent's run finding names, and another's in the same
  sandbox finding none, would be two subjects, and the first would never be let go.
- **What reads the event.** The object (`events`), and the app's run view (`doors/app/view.js`
  `eventShown`), which words a count of one or more and shows any other shape as it came. A
  CLI's line shaped as the runner's own `ta.*` event is refused (`lineEvent`,
  `runner.test.ts`'s `RUNNER_TYPES`), so the agent's own output cannot forge it. The runner
  itself runs in the VM, which is untrusted (round 8): a VM can report any count, but that is
  the count of its own files, which it could also hide.
- **Where the runner lives, and what deploys it.** The image holds no runner
  (`sandbox/template/image.ts`): the sandbox Worker ships it (`build/bundle.mjs`, bundled as
  data) and installs it in each sandbox it starts, named by its digest. So a runner change
  moves no image tag and needs no template rebuild. It moves the pair tag (template, runner and
  probes, `template/pair.ts`), so the next deploy's `pair` job (modes `dark` and `routes`)
  checks the pinned template with the new runner before `apply` ships the sandbox Worker
  (`deploy/checklist.md` 2). Until then, live sandboxes run the old runner.

## Decided

1. **The runner reports the count at every sync-out, zero included** (the core's `reportSync`,
   so a computer's run reports it too): the event
   `ta.sync_unnamed` with `count` and `paths`, as before, and with `count: 0, paths: []` when the
   sync found none. It uses one event type, so the count's one home is the sync's report. The
   app words a zero count too (`view.js`: "This sync found no file or folder name that cannot
   sync."), so a run's events read it rather than show raw facts.
2. **The owner's notice is a state of the sandbox** (`runs.ts` `events`, `Notices.state`). Its
   subject is the run's sandbox (`row.client`): `Your sandbox:` or `<client>'s sandbox:`. Only
   a run whose place is the sandbox reads a report: a computer's run syncs its own folder and
   has no sandbox, so the report it sends (the core's `reportSync`) is left out of the notice
   until it has its own subject (owed below). The batch's last well-formed count decides it:
   one or more tells it, kept from the first such report, and zero lets it go. Its words are
   true while it holds: `<sandbox>: files or folders in it have
   names that are not UTF-8, which do not sync to your files. The runs that find them name them
   in their events; rename them to sync them.`
3. **Absence is no news (Fact 8).** A batch with no such event, or one whose count is not a
   whole number, leaves the notice as it is. That covers an older runner, which never sends
   zero, a fenced or failed sync, and a computer's run. The count is the VM's number, read only
   as none or some, and never shown in the notice.

4. **An older report changes nothing (rule (c), review 6104651444's Important).** A report
   is applied when its batch lands, not when its sync ran. Runs share one sandbox, and the
   outbox posts a refused batch again. So A's sync finding none, landing after B's later sync
   found some, would let a true notice go.
   - The runner now says when each sync started, on the VM's clock in ms (`synced_at`). All
     the runs of one sandbox share that VM.
   - The sandbox's lease keeps the newest start it applied (`sandbox_leases.unnamed_at`,
     owner migration 41; `Files.syncReported`). A report whose sync started no later changes
     nothing.
   - The mark is bounded by data: one row per sandbox, its lease's. Only the runs under that
     lease can post (`liveUnder`), so a new lease starts the mark afresh with nothing older to
     land. Its value is bounded too (review 6104833392's nit): a start later than the object's
     clock by more than `SYNC_AHEAD_MS` changes nothing, so no one report can set the mark past
     every later one. That is one lease's TTL (60 s, `LEASE_TTL_S`), the time the platform
     already lets a sandbox go unheard. A sandbox's clock is its host's, set at its start.
   - The VM's clock is untrusted. It orders only that VM's own reports of its own files, which
     it could hide anyway.
   - **Rejected: the lease's fenced commit sequence.** The report does not carry the commit
     version its sync made, and a sync that commits nothing (no change) has none.
   - Migration 41 adds a column to `sandbox_leases`, which no generation holds, so a
     schema-40 generation's exported lines are unchanged by it. But migration 40's triggers on
     that table write `runs`, an exported table, and the migrations guard refuses a null
     forward entry for a migration that reaches one. So it is held to a reason
     (`LEASE_SYNC_MARKED`), declared before the cutover, when no owner keeps a generation, as 36
     to 40 were.
   - An older runner's report says no start. Its some still tells the notice, and its none,
     which it never sends, would change nothing.

**Its bound.** One notice per sandbox: at most clients + 1 while kept. It is written only when a
sandbox's count goes from none to some, or back.

## The deploy that makes it live

The sandbox Worker's deploy, with the runner it ships. The next `dark` or `routes` run's `pair`
job checks the pinned template with this runner, and `apply` ships it. No template build is
needed (the image tag does not move). Until then, the old runner reports only counts above
zero: the notice is told but never let go, as it was an event before.

## Tests and mutations

- `owner/test/runs.test.ts`:
  - Two live runs in one sandbox: B's later sync's some, then A's earlier none, leave the
    notice; a sync started after B's that finds none lets it go.
  - One sandbox's state is written once while its syncs find some, keeping its first date. It is
    left as it is by a batch with no report, or with a count of no shape, let go by a count of
    zero, and told again when names come back. A batch's last report decides it.
  - Every agent of the owner's in its one sandbox makes one notice.
- `sandbox/runner/runner.test.ts`:
  - The run after a rename reports `count: 0, paths: []`.
  - The CLI's forged `ta.sync_unnamed` is still never posted; the runner's own zero is.
- `doors/guards/app-words.test.ts`: a count of none is said in words.

## Owed

- [x] A computer's run's `sync_unnamed`: its own subject, the device, never `Your sandbox:`,
  once a device's run syncs and reports a count (#5888's decision file owes the device sync).
  Today a run whose place is no sandbox reports none and its batch is read for none
  (`untangle/device-sync`).
  - Done there (`device-sync.md`): the device's words name it
    `Your computer <key id> (<name>):` and its TinyAssets folder, keyed so no name reaches
    another place's notice; a later-started none lets it go and an earlier one landing later
    changes nothing, by the device's own mark (`device_syncs`); a revoke lets it go.

- [x] A revoked client's sandbox's state notices are let go with its grant: `sync_unnamed`
  (`<client>'s sandbox:`), and the client-keyed placement states (`runsOf`'s `, in <client>'s
  sandbox`), `definition_command_dropped`'s and `vendor_limit`'s. No call lets them go
  cleanly today: `Notices` keeps no kind, so a revoke cannot tell a client's states from its
  events without a list of state types beside the types' callers. Found here (review
  6104651444's nit) (`fix/revoked-sandbox-notices`). Done there
  (`revoked-sandbox-notices.md`): every notice of that sandbox, states and events alike.

(Since #5888 a device's run does report `ta.sync_unnamed`: the runner core's `reportSync`,
called by `DeviceRun.run`. The object left it out of the notice by `row.place` until
`untangle/device-sync` gave the device its own subject.)

## Rejected

- **A new event type for the count** (`ta.sync_named`). That would give the one count two
  homes and two shapes for a reader to join.
- **Emitting only on a change.** The runner would need the last report's count kept across
  runs in the sandbox: state of its own, for one event a run.
- **The count in the run's end** (`runEvents`' `end`). That moves a door's request (the wire
  and rpc recorders) for what an event already carries.

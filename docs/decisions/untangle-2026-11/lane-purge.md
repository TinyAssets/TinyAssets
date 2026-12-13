# lane-purge as built (2026-12-13)

`untangle/lane-purge`, from the verifiers' smaller shape fixes (`tasks.md` Step 5,
`founder-answers.md`). The finding was `platform/owner/src/schedule.ts`'s own header: "a purged
lane comes back at the next door or wake". Direction 8 wants every surface working with no host
machine on, so a schedule lane must come back with neither. Researched at main 144f95eba,
against agents 0.34.0 (`platform/owner/package.json`), read from its published package.

## What a lane is

A lane is one kind of the owner object's timed work (`wakes`, `files`, `connections`, `runs`,
`manifest`, `sandbox`, `archive`, `starter`; `owner-do.ts`, `new Schedule`). Its durable rows
are the truth. One Lifecycle job, `owner-schedule/<lane>`, holds only when to look again. The
object's one physical alarm belongs to Lifecycle, which re-arms it from its job table
(`cf_agents_jobs`) after every queue change (`rearmAlarm`: the earliest job, or
`deleteAlarm()` when the table is empty).

## What re-derives a lane's job today

`Schedule.sync()` sets every lane's job from its rows. It runs in four places:

- every door that changes a lane's rows (`#synced`, and each module's `o.sync()`);
- the object's start (`owner-do.ts` constructor, `blockConcurrencyWhile`, `schedule.sync()`);
- the end of any lane's pass (`schedule.ts` `onJob`, `await this.sync()`);
- the first change since the last manifest (`gate.onChange`).

So a lane with no job comes back only when a door is called, the object starts, or another job
runs. The object starts only for a request, a socket or its alarm.

## What removes a lane's job

Every path that deletes a job row in agents 0.34.0 (`dist/lifecycle-*.js`), against our use:

| Path | Today |
| --- | --- |
| `cancel`, from `Schedule.#set` when the rows have no work | intended: the next door that adds work sets it |
| `applyOutcome(undefined)` after `onJob` | superseded: the pass's own `#set` pushes the row first, and the claim is no longer current |
| `onJobError`, after the retries | backed off `LANE_RETRY_S` (`#set`), kept |
| a platform failure or a code-update reset | kept, `running` cleared, for a fresh invocation |
| no dispatch for the capability | not reachable: the schedule is always installed |
| halted (erasing, wiped, restoring) | intended: the job completes. A restore's own doors call `sync` at their end (`restore.ts`), and an erased owner runs nothing again |
| **the memory-limit breaker's seal** | **deleted, and nothing brings it back** |

The breaker (`_handleMemoryLimitReset`, `_recordMemoryLimitStrike`) counts consecutive
memory-limit resets in a durable key (`cf_agents:oom_alarm_strikes`). A strike below the limit
(default 3, `maxAlarmMemoryLimitStrikes`) retimes the executing job by
`min(300, 30 × strikes)` seconds and keeps it. The strike that reaches the limit seals: the
executing job is deleted (`queue.delete(executing.id)`), the alarm is re-armed from the
remaining jobs (deleted if none), and the isolate is aborted with `retryAlarm: false`
(`abortWithoutAlarmRetry`), so the platform does not retry that alarm.

A strike is counted only while the object's storage still takes writes. The option's own docs
say an object's own memory-limit reset rejects every later storage call in that invocation.
So the seal comes from counted strikes: a pass that throws a memory-limit error from another
isolate (a sandbox or facet call that exceeded its limit and was not contained in a row), or a
reset whose storage still writes. A lane's contract keeps outside failures in its rows, so the
path needs a bug, but nothing else bounds it. An object's own reset that is not counted leaves
the job as it was, with Lifecycle's 30 s deadman alarm, so it comes back by itself already.

## The gap

After a seal, a lane whose job was the only one, or whose work is the owner's only scheduled
work (a reminder's wake, a nightly manifest, a file chunk's garbage), has no job and no alarm.
The object stays asleep until someone calls a door. With zero hosts online and no client, a
schedule stops for good. The same seal deletes any capability's job. The erasure's (`erase.ts`,
`ERASE_JOB`) resumes from its mark at the object's next start (`erase.ts` `resume`). The relay's
socket expiry (`relay.ts`, `EXPIRY_JOB`) is not re-derived at start at all: it is pushed only when
a socket connects (`#connected`) and by its own pass (`onJob`, `rescheduleAt`). So after a seal,
an expired, hibernated socket stayed open until the next socket connected.

## The design: the object's Lifecycle never seals

`maxAlarmMemoryLimitStrikes: Infinity` on the object's Lifecycle, so a strike always retimes
the struck job and never deletes it. The option is set in one place: `schedule.ts`'s
`LIFECYCLE`, which `owner-do.ts` passes to `new Lifecycle`.

Why:

- **No job on the object holds work of its own.** The seal is for recovery loops whose work
  lives only in the job. Ours are not. The lanes' rows and the erasure's mark keep the work and
  re-derive their jobs; the relay's sockets keep their own expiry times, and its job is kept by
  never sealing, not rebuilt from the sockets. A job only says when to look. Deleting it loses
  only the "when", which is exactly what Direction 8 needs kept.
- **The doomed loop the seal stops is not stopped by it here.** After a seal, the lane's rows
  still hold the work. The next door or start sets its job due at once, the pass strikes again,
  the counter (reset by the seal) climbs back to 3 and seals again. The seal changes the loop
  from Lifecycle's bounded backoff into one that waits on whoever calls a door next. Never
  sealing keeps the backoff: 30, 60, 90 s up to 300 s, then every 300 s, the same as a lane
  that fails for a bug (`LANE_RETRY_S`). What signals the loop is a log line, with no reader,
  as for a lane's bug retry (`onJobError`): Lifecycle writes, every strike, a `console.warn`
  naming the job ("Deferring job owner-schedule/<lane> to a fresh invocation after a platform
  failure") and a `console.error` with its count ("Alarm hit a Durable Object memory-limit reset
  (strike n/Infinity, will retry with backoff)"), seen in the test's run, which pins the
  error line. No alert reads them: `exceededMemory` (ADR-037) is not built, and would not see
  this loop anyway, since a counted strike is a memory-limit error thrown in from another
  isolate and the object ends by `ctx.abort`, not by its own `exceededMemory`. The alert for the
  struck-lane loop is owed (below). The
  fix for a pass that cannot fit is its lane's bound, not a dropped job.
- **The platform's retry loop stays broken.** `abortWithoutAlarmRetry` runs on every strike,
  sealed or not. The next attempt is the retimed job's own alarm.
- **One line covers every capability.** The schedule, the erasure and the relay all rely on
  their job surviving. There are no `recoveryLoop` jobs on the object, so no purge is lost.

Alternatives weighed:

- **Schedule `onMemoryLimit` re-sets the struck lane's job from its rows, held `LANE_RETRY_S`.**
  This works for lanes, but it re-does after the fact what the seal undid. It leaves the
  erasure's and the relay's jobs to the same gap (a second and third hook), and it writes in
  the phase Lifecycle asks to keep small.
- **Mark the lanes `recoveryLoop`.** Wrong way round: their jobs would back off as a pack with
  any capability's strike, and a seal would purge every lane at once.
- **A standing heartbeat job that re-syncs every lane (say, daily).** It catches any lost job,
  but it is a wake with no work for every owner, and a purged lane would wait up to its period.
  It is a special case for a path we can close at its source.

## The test

`platform/owner/test/schedule.test.ts`, "a lane's run … struck by the memory-limit breaker
past its limit keeps its job, and runs again by itself". It uses a probe (a real Lifecycle with
`LIFECYCLE` over the object's own storage, alarm writes and isolate aborts recorded). A lane's
pass throws a memory-limit reset in three fresh isolates in a row, each reset by the breaker.
After the third (the default's seal), the lane's job is still there, retimed by the breaker,
and the alarm is armed at it. A fourth fresh isolate, driven only by that alarm, runs the pass
and the lane's work is done. No door is called and no `sync` runs after the first set. Each
strike writes Lifecycle's one error line with its count, the loop's only signal. With the option
removed, the job and the alarm are deleted at the third strike, and the test fails.

## Owed

- [ ] An alert on the owner object's struck-lane loop: Lifecycle's error line each memory-limit
  strike, read from Cloudflare's Workers logs, with `tasks.md`'s open item on the canary's alerts
  for log lines (`untangle/log-line-alerts`).

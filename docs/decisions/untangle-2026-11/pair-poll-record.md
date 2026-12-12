# #6027 as built (2026-12-12)

`fix/pair-poll-record` (#6027): the desktop app e2e failed on #6025 (job 149097354439) with "the
poll after slow_down waited 9999 ms", measuring the RFC 8628 §3.5 poll's 10 s timer with two
`Date.now()` reads. Each wait the poll chooses is now said in the device's output, and the
tests hold those lines, and the doors' answers, to §3.5, never a clock. The root trials' reads
of two clocks (a 1.5 s "still pending" window; #6022's kill `>= END_MS`, `restartedAfterKill`
and `stoppedWithin`) read records instead.

## One device poll

The app's `#poll` (`desktop/app/pairing.ts`) and the helper's `#claim`
(`desktop/helper/helper.ts`) were two copies of the poll loop, and already disagreed: the
helper took an interval of 1 or more, else `PAIR_INTERVAL_S` (its `Math.max(1, …)` dead behind
its own `whole`), while the app took the doors' `interval` raw, so a 0 made it poll at once.

**What RFC 8628 §3.5 asks of the device.** Poll no more often than `interval` (§3.2: when it is
not given, 5 s). At `authorization_pending`, poll again; at `slow_down`, add 5 s to the interval
for this and every later poll; at `access_denied` or `expired_token`, stop. A connection timeout
is to slow it down, by exponential backoff (doubling). Past `expires_in`, the code is spent.

**What each caller needs.**

- The app polls on Chromium's network (`net.fetch`), each poll bounded by `POLL_TIMEOUT_S`, and
  its cancel aborts the poll in flight; it maps the answer to its window's words.
- The helper polls with its proof over the pairing's code hash, on Node's or a trial's fetch,
  with `redirect: "manual"`; a new claim or a `cancel` ends the claim under way before its next
  poll, while a poll already sent is answered as it comes (a key claimed by then is kept).

**The choice.** One loop, `devicePoll` in `contract/src/device.ts`, beside `PAIR_INTERVAL_S`,
`SLOW_DOWN_S`, `PAIR_S` and `PAIR_STATES`, which the doors' side of the same rule
(`owner/src/devices.ts` `claim`) reads: the rule's two halves live together. It takes the
asked `interval` and `expires_in`, the poll as a function (one POST, answered with its body,
throwing when no answer comes), an `AbortSignal`, and whose pairing it is: `this computer's` in
the app, `user <uid>'s` in the helper, which claims for every user on the computer into one log
(review 6314718280). It holds one interval rule: a whole number
of seconds, 1 or more, else `PAIR_INTERVAL_S`; so a 0 waits 5 s in both. It says each wait as it
chooses it (`<whose> pairing polls the doors in N s`), the device's record of its
cadence for the app's output and the helper's log alike. It answers `expired_token` itself when
`expires_in` passes, so both callers map one set of answers: a wait that would end at or past
the lapse ends at it instead (`<whose> pairing code lapses in N s`, 0 for a poll answered
past it), because the
doubling after a failed poll has no cap of its own. Checked only after a whole wait, an
offline device's 900 s code read lapsed at 1275 s, after a 640 s doubled wait (review
6314643567). It waits on the global
`setTimeout`, no Node module, so the Workers that import the contract bundle nothing more, and
the fake clock holds it (`contract/guards/device-poll.test.ts`).

- The app passes its cancel's signal to the loop and to each fetch.
- The helper's claim counter becomes an `AbortController` per claim (`User.claim`): a new claim
  or a `cancel` aborts it, which ends the loop at its next wait, as before, and now at once
  rather than after the wait under way. Its local `whole` is gone with its last caller.

Held by: the contract guard (no poll a millisecond before its wait; 5 s more at `slow_down`;
twice as long after a failed poll; the interval rule; the lapse, at it even with every poll
failing; the abort), the app e2e (the
app's said waits `[5, 10]`), and the first root trial (the helper's said waits `[1, 6]`, its
stand-in doors answering the claim's first poll `slow_down`).

## The helper's bounded stop

`helper.ts` `#stop` sends SIGKILL past `END_MS`. The root trials hold the kill's `(SIGKILL)`
record; that it comes only once `END_MS` has passed is `desktop/runner/helper-stop.test.ts`'s,
on the fake clock, as `runner/host.test.ts` holds the app's host: the helper with a fake child
and its install's proof taken as proven. The app e2e's quit held the app's runner stopping as
`ms < END_MS` from two `Date.now()` reads; it now holds the app's own record of the end
(`runner-host.ts` `#end`), `(exit 0)`, where a runner killed at `END_MS` says `exit null`.

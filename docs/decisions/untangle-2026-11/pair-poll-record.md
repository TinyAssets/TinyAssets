# #6027 as built (2026-12-10)

`fix/pair-poll-record` (#6027): the desktop app e2e failed on #6025 (job 149097354439) with "the
poll after slow_down waited 9999 ms", measuring the RFC 8628 §3.5 poll's 10 s timer with two
`Date.now()` reads. The app's `#poll` (`platform/desktop/app/pairing.ts`) now says each wait it
chooses in its output, and `test/app.e2e.mjs` holds those waits, and the doors' answers, to
§3.5. The root trial's 1.5 s "still pending" window reads two pending polls from the stand-in
doors' record instead.

## Owed

- [ ] One RFC 8628 device poll for the app and the helper: `desktop/app/pairing.ts` `#poll` and
  `desktop/helper/helper.ts` `#claim` are two copies of the loop (first wait, `slow_down` +5 s,
  doubling on a failed poll, the lapse), and only the app's says its waits. Branch
  `untangle/device-poll-one-loop`.

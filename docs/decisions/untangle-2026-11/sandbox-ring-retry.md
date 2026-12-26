# Sandbox ring retry as built (2026-12-14)

Delivering an alarm consumes the waiting line’s scheduled wake. If the queue
rejects the notification before the line sets another alarm, the waiting owner
depends on redelivery of the failed event.

Schedule the next alarm before sending when delivery consumed the alarm
or the first owner changed. Read the head again after scheduling.

When the same owner still has a pending alarm, keep it through a rejected
send and restart the interval after a successful one, as on main. A failure
one second before expiry must not cost another minute. After success the
owner needs time to act. Two notifications before readmission can clear
the wait and then remove that owner from the line. The caller still sees
a rejected send and the wake survives eviction.

Count the interval from a successful send even on handover. A slow send
can use most of the alarm set before it. The existing sequence identifies
the turn across the await. If the owner left and rejoined, a late success
cannot postpone that new turn. This does not deduplicate queued messages
or guarantee delivery before an alarm already due.

- [ ] Recheck registration deadlines on codex/wait-queue-wake-deadline
  after #6106. A new wait can separately postpone an existing head.
  Preserve changes to the runtime ceiling and the sandbox clock guard.

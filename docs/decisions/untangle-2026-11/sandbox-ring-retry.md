# Sandbox ring retry as built (2026-12-14)

Delivering an alarm consumes the waiting line’s scheduled wake. If the queue
rejects the notification before the line sets another alarm, the waiting owner
depends on redelivery of the failed event.

Schedule the next alarm before sending when delivery consumed the alarm
or the first owner changed. Read the head again after scheduling. A free
slot, returned reservation or later owner taking a turn leaves the same
first owner's alarm in place. With a second remaining, resetting that
alarm gave a failed notification another full minute. The caller still
sees the failure. The pending wake survives eviction.

- [ ] Recheck registration deadlines on codex/wait-queue-wake-deadline
  after #6106. A new wait can separately postpone an existing head.
  Preserve changes to the runtime ceiling and the sandbox clock guard.

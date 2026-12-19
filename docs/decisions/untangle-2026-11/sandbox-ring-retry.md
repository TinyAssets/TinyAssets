# Sandbox ring retry as built (2026-12-14)

Delivering an alarm consumes the waiting line’s scheduled wake. If the queue
rejects the notification before the line sets another alarm, the waiting owner
depends on redelivery of the failed event.

Schedule the line’s next alarm before sending the notification. Read the head
after scheduling, so the send uses the current owner. The sender still observes
a queue failure. The next alarm survives eviction and can notify the owner
when the queue accepts messages again.

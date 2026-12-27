# Sandbox wake during admission (2026-12-27)

A wake is a hint to retry admission. It can precede the wait reply,
including when another start shares the owner's turn. Remember the ring
across an outstanding call in the same Owner instance. If the call still
stands and returns waiting, save the input without a hold when a ring
intervened. The ordinary lane can retry after eviction. No grant, lease
or permission survives readmission.

Before giving up an apparently idle turn, observe the registration and
recheck Owner work. A fresh wait invalidates the observation even when
FIFO keeps the same sequence. Only Slots compares and removes, without
yielding in between. Eviction forgets observations safely because the row
and retry alarm remain. Erasure still removes unconditionally. Suspension
can give up a woken turn while keeping the input for later admission.

This changes only the internal service binding. No ticket goes into
storage or a queue message. Upgrade Sandbox before Owner. Old callers
cannot remove a registration without a ticket. Keep the pair together
on rollback so a new Owner never depends on an absent observation method.

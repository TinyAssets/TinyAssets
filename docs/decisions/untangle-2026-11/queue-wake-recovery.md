# Sandbox wake during admission (2026-12-27)

A wake is a hint to retry admission. It can precede the wait reply,
including when another start shares the owner's turn. Remember the ring
across an outstanding call in the same Owner instance. If the call still
stands and returns waiting, save the input without a hold when a ring
intervened. The ordinary lane retries after eviction and checks the grant
and lease anew. A concurrent joiner can keep a lease alive even though
its opener never got a sandbox. In that case retain the waiting input
under the existing room hold until a running job proves the sandbox is
available or the lease goes away. Recheck at admission.

Before giving up an apparently idle turn, observe the registration and
recheck Owner work. A fresh wait invalidates the observation even when
FIFO keeps the same sequence. Only Slots compares and removes, without
yielding in between. Eviction forgets observations safely because the row
and retry alarm remain. Erasure still removes unconditionally. Suspension
can give up a woken turn while keeping the input for later admission.

This changes only the internal service binding. No ticket goes into
storage or a queue message. Upgrade Sandbox before Owner. During the
split, an older Owner reports idle without an observation. Sandbox takes
one at receipt, the earliest it can for that caller. It still rejects
renewals after that point. Only the new Owner can also protect the time
before receipt. Never refresh an explicit ticket, even after eviction.
Roll Owner back first so it never needs an absent observation method.

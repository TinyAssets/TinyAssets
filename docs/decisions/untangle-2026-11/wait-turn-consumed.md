# Sandbox wait turn as built (2026-12-20)

A queue turn buys one running sandbox. A start can fail before launching a job
even though the provider has already allocated its sandbox. Waiting for the
next status read or for runner preparation then kept the first owner in line
while the next owner could have used spare capacity.

A confirmed allocation consumes the turn even if later setup fails. On
resume, apply the pending network policy immediately after connection,
before waiting for the line or pager. Pass the turn even if the update
fails. A held reservation, background wake or move uses no queued turn.

The line has one row per owner. A sign-in can take the turn while a run
still waits for its ring. Notify the owner before retiring that registration,
then ring the next owner. If the first send fails, move its retry behind
the other waiters and arm the new head using the alarm rules from #6106.
A reply for an old sequence cannot retire a fresh registration.

Finish the handoff when setup has a result. If the provider is busy after
allocation (for example a 503 reading the new sandbox), move the retry
behind its peers and use the line's normal back-off. Send no immediate
hint. Even a hint to the peer can come straight back when that peer has
only a failed sign-in. Both owners could then leave before the run
records its wait. A free slot can still ring the new head.

That alarm can now be the only wake for both turns. Another registration
must not move it later. Keep the earlier deadline across new arrivals
and duplicates, shorten it if the runtime ceiling falls, and start a new
interval on a change of head, a consumed alarm or a successful ring.

This covers waits already recorded at the owner. A ring racing a wait
reply, delivery lost after enqueue and unconfirmed provider allocations
remain separate recovery questions.

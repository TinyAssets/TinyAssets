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

Finish the handoff when setup has a result. If the same start needs another
turn (for example a 503 reading its new sandbox), rotate the wait behind
its peers and arm the alarm before notifying the next owner. Do not send
the retrying owner a notification before it can record its own hold.
Otherwise a delayed cleanup can discard that registration. A failed
notification to the peer leaves the alarm responsible for both turns.

This covers waits already recorded at the owner. A ring racing a wait
reply, delivery lost after enqueue and unconfirmed provider allocations
remain separate recovery questions.

# Sandbox wait turn as built (2026-12-20)

A queue turn buys one running sandbox. A start can fail before launching a job
even though the provider has already allocated its sandbox. Waiting for the
next status read or for runner preparation then kept the first owner in line
while the next owner could have used spare capacity.

Once a queued create or resume succeeds and the Worker records it, report the
turn and occupancy together before continuing setup. Keep the unprepared
sandbox for recovery. A resume on an existing reservation, a background wake
and a move consume no queued turn. A missing provider reply proves no allocation
and this change makes no decision about it.

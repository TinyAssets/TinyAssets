# Sandbox queue readmission as built (2026-12-19)

One ring names an owner. Every run still waiting on that line gets another
turn through admission, oldest first. A single waiting run cannot distinguish
that rule from restarting only the first one.

The Owner test saves three waits, evicts the object and cancels the middle
run. It checks the number released by one ring, the order and input of every
start, and both surviving runs' public status. The fake records a start before
it answers, so the calls alone cannot show that the runs started. Queue
delivery, the alarm and admission code are unchanged.

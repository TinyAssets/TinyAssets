# Sandbox tier wake as built (2026-12-20)

A tier change can give a waiting run room for another sandbox.
The existing runs_rung_by_tier trigger clears the room hold.
The old test also created a directory, which scheduled the work
even when the tier change alone left the run waiting.

Use the synced gate for tierSet so the scheduler reads the committed
rows. The runs lane still checks admission, authority and capacity.
A wait for the platform line still needs its own notification.

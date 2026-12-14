# Restore begin as built (2026-12-14)

A pending Owner accepts a restore only while it is empty. If namespace adoption
succeeds and the restore record fails to write, the namespace makes the next
begin fail that check. The Owner write gate deliberately keeps earlier writes
when a door throws.

Commit namespace adoption and the selected generation in one local transaction.
If the record write fails, the pending Owner can retry the original request.
Once both writes succeed, redelivery reads the recorded generation. A namespace
already adopted by an older build supplies no evidence of which generation was
selected, so it still requires the existing empty-target check.

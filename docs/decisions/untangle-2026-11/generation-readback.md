# Generation readback as built (2026-12-19)

The Owner test reader treated a notice and the latest start time as proof of
a replacement. After a log overflow it could return an older backup's ID,
lines and cutoff as the failed attempt's result.

Follow the writer after each write unit. A migration can begin a replacement
and lose it to overflow in one pass. Keep its last observed ID even when the
writer disappears, and use the backup lane's deadline for subsequent cleanup.

The overflow test compares the result with the ID held during the write, on
the first attempt, after a completed backup and after a migration restart.
The existing migration and lost-part tests cover a successful replacement and
cleanup. Production behavior is unchanged.

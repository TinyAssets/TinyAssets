# Generation readback as built (2026-12-19)

The Owner test reader could return another backup's ID, lines and cutoff
after log overflow. Picking the latest start could select an older backup.
Following the active writer during cleanup could select the next nightly one.

Keep the ID returned by forExport. It replaces a stale writer in that same
unit. Allow due cleanup to run without changing which result the test reads.

The overflow test compares the result with the ID held during the write
on the first attempt, after a completed backup, after a migration restart
and when the next nightly backup finishes during cleanup. Production code
and the export format are unchanged.

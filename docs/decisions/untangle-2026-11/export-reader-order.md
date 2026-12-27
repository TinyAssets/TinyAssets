# Export reader order as built (2026-12-18)

At the open-export limit, a new reader displaces the one opened first.
Two opens can share a millisecond, and wall time can move backwards.
Sorting by the raw clock could keep an older reader while invalidating a
newer reader's cursor.

Only eviction uses `owner_exports.opened_at`. In the existing quiet write,
give each new reader the later of the current time and one millisecond
after the latest surviving opening. The reader's deadline still starts at
the actual wall time. Both cursor validity and generation retention use
that deadline. No schema or export format changes. Readers already tied
before the change have no recorded order relative to one another.

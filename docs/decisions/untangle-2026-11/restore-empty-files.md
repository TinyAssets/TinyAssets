# restore-empty-files as built (2026-12-18)

A backup can predate the first file. Restore now advances the file version only when entries or history carry a higher version. The database still rejects repeated allocations, and the change feed still raises its floor to the resulting version.

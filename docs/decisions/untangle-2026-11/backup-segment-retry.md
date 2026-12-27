# Backup segment retry as built (2026-12-20)

The bucket can accept a log segment before the Owner records it. The
segment list and the log cursor must advance together. Otherwise retrying
the same upload can put the same span in the manifest twice.

The Worker regression interrupts the cursor update after Files returns
the stored segment's hash and size. It restarts the Owner and compares
the finished manifest with that receipt. It also replays the export
against the rows at cutoff. Replay alone can hide duplicate entries
because the last row for a key wins.

Keep the transaction in `Backups.#shipOne`. The test injects the failure
in local SQLite and uses the existing Files interface.

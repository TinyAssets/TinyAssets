# Exported mail after multiple archive passes as built (2026-12-19)

A merge can take several passes to archive five large messages. The export
check accepted a changed byte inside the third message because its length
and first character still matched.

Compare each body read from the export with the complete fixture for its
message ID. Recreate the expected text one message at a time. Assert the
boolean result so a failure does not print a multi-megabyte diff.

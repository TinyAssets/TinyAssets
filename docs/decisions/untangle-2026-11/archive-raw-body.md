# Archive raw body as built (2026-12-20)

Version 3 stores a raw message body after its row. Both mail writers put
null in the body column and name that column and its byte count together.
The reader used to accept an inline body too, then overwrite it with the
raw bytes. A byte count alone could also pass as a row with no body.

Check that choice once in `parseRecord`, before `recordRows` reconstructs
the exported columns. Ordinary rows carry neither marker. A raw body needs
both markers and the null placeholder. The existing byte range and newline
checks still apply. This changes no writer, schema or valid segment.

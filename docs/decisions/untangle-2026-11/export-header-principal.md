# Export header principal as built (2026-12-18)

On ebe0adc5, Files could return a name from a sealed generation that the
owner directory and signed restore request could never accept. The shared
export header reader checked only for a nonempty string. A blank, padded,
multiline or 513-character name each reached the lookup result in a local
Worker test. No evidence here says a current writer produced such a name.

Read the name with the contract's existing `principal` check. A refusal
makes the header invalid for both namespace discovery and restore. Trimming
would let a damaged header identify a different owner. Keep the exact name,
including 512 non-BMP code points, when it passes. Authorization and the
comparison with the requested owner stay with their callers.

This changes no stored bytes or version. Historical malformed names fail
at the header instead of reaching a later lookup. The Files regression
writes both the part and root through the service before locating them.

Use the contract limit for both sides of the test boundary. Increasing it
by one made the earlier test reject an input that was now valid.

- [ ] After #6105 clears the restore reader, codex/restore-strict-utf8
  should reject malformed bytes before parsing and keep an encoded
  replacement character intact. #6117 covers the Files reader only.

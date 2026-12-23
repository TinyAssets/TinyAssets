# Archive export UTF-8 as built (2026-12-20)

A message may start with U+FEFF. Its raw archive body is the text a person
sent, so export must keep that first character. The existing byte-limit test
used only single-byte control characters. It could not detect an export
reader that silently consumed the leading mark.

Use the same post, archive move, chain read and export. Start the message
with U+FEFF and use the contract's UTF-8 count to fill the remaining bytes
with control characters. This keeps the body at the cap and exercises JSON
expansion. Stripping the mark in `recordRows` now fails the full exported
text comparison after the chain read passes. The reader already preserves it.

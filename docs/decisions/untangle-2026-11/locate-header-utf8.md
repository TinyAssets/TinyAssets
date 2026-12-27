# Recovery header decoding as built (2026-12-18)

On 78e0a757 the Files lookup read two different sealed headers as the same
owner. One name contained U+FFFD and the other had an invalid UTF-8 byte
in its place. Both matched the hashes of the bytes written. The operator
uses the answer to look up directory state before deciding whether to
erase the namespace. Guessing a name here changes whose state it checks.

Decode the first line with the contract's strict UTF-8 reader. Preserve
the existing leading BOM handling. Invalid bytes take the existing invalid
header path. A real U+FFFD remains a printable character. This check
precedes JSON and principal validation, which see only decoded text.

The lookup reads no row after the header. The manifest store still returns
bytes, and the writer, stored format and operator protocol are unchanged.

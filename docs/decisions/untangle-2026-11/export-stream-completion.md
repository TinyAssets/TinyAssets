# Export stream completion as built (2026-12-19)

The restore location test drove an owner export to create a backup. Its loop
stopped on any response without a final cursor, even a JSON refusal or a header
alone. It also fell through on the last retry. Finding a stored root later
cannot show that this export reached its end.

Both Doors tests now use one reader. Each response must be a successful
newline-delimited export. The reader follows the last cursor with its export ID
and returns only at the end line. Exhausting the existing wait fails the test.
The tests still check the owner's content and the located root separately.
No production or wire change.

An end line alone also passed the location test's reader. The shared reader
now checks the first data line of the entire export with the existing header
parser. A pending response can still consist of a cursor alone. The location
test compares the header's owner and generation with the requested owner,
the restore source and the located root, so a different backup cannot stand
in for the one just read.

The first header and last end alone can also surround a restart. A pending
page separates responses but does not start another export. The reader now
rejects a header after any data and an end followed by another line, including
a cursor. A cursor before the first data page is still valid.

A final tag alone did not prove the reader reached the advertised cutoff.
An empty log ends one before the header's first sequence. Otherwise the
change log keeps the final change per key in each segment, in order.
Earlier numbers can be absent, but the final change survives. The reader
checks the end time in whole milliseconds and compares the end sequence
with the last change it received. Only a logged row or deletion advances
that sequence. This check cannot detect a missing interior change from
sequence gaps alone.

A pending response can repeat a cursor. Its export ID must still name the
same reader. The app sends that ID with every cursor and the next request
uses the final cursor. Check each ID against the request being built so a
resumed response cannot silently redirect it. Keep a real owner row in the
whole-export assertion too. A header and matching cutoff alone survived
dropping every base row.

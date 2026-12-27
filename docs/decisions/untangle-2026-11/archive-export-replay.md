# Archive export replay as built (2026-12-19)

The archive tests must reconstruct mail from the generation a reader received.
At 59329208 the shared reader asked current SQL for chunk order. The move
test did the same and opened chunks through the private store. Both could
miss a broken export while the live index was intact.

Use the existing export pager and replay the base and log through the end
line before choosing segments, room purges and ordered content links. Fetch
each named chunk with the export ID. Compare the public replay with the
digest taken at capture, then read the archived mail over it.

The regression retires a segment in the fixture after capture. Its live
links disappear while the chunks remain in grace. The old reader then
parsed an empty trailer. This is a test reader correction only. Stored
bytes, the public format and the production readers are unchanged.

A successful parse does not prove that the reply supplied the chunk named
by the export. The move test still passed with the wrong label or an extra
byte after the segment trailer. For each single-hash request, require one
matching label and use the contract digest on the decoded bytes before
joining the parts. Keep the record and body comparisons as separate checks
of the reconstructed mail.

The single-room fixture still passed with purge filtering disabled.
Move mail from two rooms into one segment and delete one room before
capture ends. Retire the live segment and clear the completed purge
after capture. A reader that ignores the captured deletion or consults
the live purge list now returns a deleted message alongside the 4,000
retained ones. This exercises the existing replay rule without changing
the export format or any production code.

The large segment test also mixed archived rows from the export with
unarchived messages from live SQL. A post after capture changed its answer
from six messages to seven. Read the unarchived IDs from the same replay
as the segment links. Keep one unread message on each side of capture so
the check requires the earlier one and excludes the later one.

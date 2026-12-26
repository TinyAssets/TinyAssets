# Restore sweep filter as built (2026-12-20)

A restore records the names of live chunks before it lists the bucket.
A missing bit in a truncated filter could make the sweep delete a live
chunk. Keep the size check in `filterOf`, shared by the next page of names
and the sweep. See [restore chunks](r-restore-chunks.md).

Exercise the check through a real restore. Pause the listing after the
names have been saved and truncate the stored filter. The restore must
report the filter error and stay at the sweep without issuing a delete.
Files must still be able to verify the chunk. This is fault injection and
makes no assumption about how a stored filter could be damaged.

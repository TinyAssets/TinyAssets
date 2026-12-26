# Export reader release as built (2026-12-20)

Two readers can share a backup. Ending either reader must leave the other
able to retrieve the bytes, even when storage pressure would otherwise
collect them. The storage test inserted a pin before writing any file and
deleted every reader directly. It could pass if ending one reader ended both.

Capture the file while it exists. Open both readers on that generation,
close one through the Owner and read the original chunk through the other
after pruning. Close the last reader and check that pruning can reclaim
space. Keep the fallback case independent of reader lifetime.

# Generation readback as built (2026-12-19)

The Owner test reader followed the latest start time after a notice. When the
change log overflowed and an earlier backup survived, the helper returned that
backup's ID, lines and cutoff as the failed attempt's result.

Remember the completed IDs before opening. If the writer disappears, follow a
writer still running or a newly finished generation. A migration can start and
finish one in the same pass. Without a replacement, keep the failed ID and let
the lane run any due cleanup. The notice is evidence of what the owner heard.
It cannot identify the generation.

The overflow test checks the interrupted ID and the absence of lines and a
cutoff both with and without an older backup. The existing migration and
lost-part tests cover replacement and cleanup. Production behavior is unchanged.

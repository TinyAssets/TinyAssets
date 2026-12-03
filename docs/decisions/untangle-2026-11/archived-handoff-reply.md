# Archived handoff replies as built (2026-12-03)

The runs lane recognizes a reply to a retained handoff even after the original
message moves into a mail archive and its run has settled. It uses the same
archive reader as the room door. That reader locates the exact message and
reads its metadata without loading the body. The original native sender and
the handoff client message ID identify the message. Only the current offer
can accept the recipient’s reply as a result.

On main `4e6d1ac7`, a recipient read and acknowledged a handoff and the owner
stopped its run. The ordinary archive lane moved the handoff. A later reply
left the original outcome unknown and created a second run. The regression
failed with two run IDs. With the archive lookup, all nine ordinary handoff
Worker cases and full platform TypeScript passed. A reply to an ordinary
archived message from the same native agent in the same room still started
one mail run linked to that exact reply.

The [historical waiting-promotion comparison](https://github.com/TinyAssets/TinyAssets/commit/c5c17b419bc397d05504b21930ad10b1ccbf4d6d)
found that the recipient can receive the same input twice under different
message IDs once the first handoff is archived. Recognizing its later reply
does not establish what the recipient executed, or what happened after a
selected backup. Old-generation forwarding, a read without a result at the
deadline, and evidence missing from both mail stores retain their existing
dispositions. A local combination with admission branch c5c17b41 passed all 14 handoff Worker cases and full platform TypeScript. The test file required both branches’ helper imports. Both runtime changes applied cleanly.

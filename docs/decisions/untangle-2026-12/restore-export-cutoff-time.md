# Restore and export cutoff time

The export end names the time and change-log sequence of the final base read. On schema-50 main `d65c2413`, the writer saves both in the Owner. Files seals the sequence and dates the root when it writes it. When the Owner adopts that root, it uses the root date as the end time for the named generation.

A Node 24 SQLite comparison exercised the production generation writer, adoption and end reader on two databases after all 50 migrations. With an in-memory object store and eight seconds between the final base read and the root write, the same generation reported an end eight seconds later after adoption, at the same sequence. It ran no sandbox command.

On schema-43 main `4e6d1ac7`, the Worker regression compared the original ordinary export end with the end object for that same generation after a complete restore. It failed on the timestamp alone, 108 ms later with sequence zero. The populated restore control passed. A separate attempted comparison through a fresh session exported a new generation, so its end cannot answer the same-generation question. One earlier historical fixture did not parse. The current-main Worker test initially stopped at the installed dependency check, before execution.

- [ ] Determine how a generation preserves the time of its final base read and what a reader can report for an older root that records only its publication time. Check existing root readers and writers before choosing a format. Even an exact cutoff time would need separate evidence to identify a launch or cancellation after that cutoff.

## What the sealed generation preserves

Two schema-50 writers began at the same time with the same fixture data, generation ID and key. Each read five base pages. A write after the first page produced one captured change. The final reads occurred four seconds apart. Both writers put the root at the same later time. Using the production Files seal and open methods with an in-memory bucket, every decoded root field matched. After decryption both parts (4,194,078 and 327,658 bytes) and the 130-byte change-log segment were byte-identical. Randomized encryption produced different ciphertext. The original ends differed by four seconds at sequence one. Adoption returned the same later time in both histories. These decoded generations provide no way to recover which final-read time the writer observed.

With a separate synthetic lost reply after the first successful root put, the production backup lane retried on its stored deadline. At both schema 43 and schema 50 the second root carried the same part and segment references and sequence. The writer still reported the original cutoff. Adopting the first root reported a time six seconds later than that cutoff. Adopting the retry's root reported another 300,001 milliseconds later. The experiment used local SQLite, the Files seal and open methods and a controlled clock.

Both versions of the Files service ignored an extra cutoff time in the arguments to the existing root write. Both accepted an independently resealed list of the current shape, refused the same list with an added cutoff field, and reopened the original root. Changing a sender alone would therefore lose the new field. Extending the sealed list in place would break these readers. No root format or older-generation policy has been chosen. The Worker regression checks the named generation's original sequence and end, allowing a future writer to preserve the cutoff independently of root publication time. The complete schema-43 platform typecheck passed.

## Worker verification on current main

The [staged regression](https://github.com/TinyAssets/TinyAssets/commit/fc6d668c12836e532b784862bd10c224881efd01) ran with the schema-50 Owner and Files Workers. After a complete restore, the selected generation had the same sequence zero and an end time 113 milliseconds later. The populated restore control and full platform TypeScript passed. A separate public-path control signed into the restored Owner, read the original file contents and exported another generation. Its header named a new ID. This control passed. The named-generation discrepancy therefore does not establish that the fresh session served a stale end.

On schema 43 the complete ordinary restore file had 55 passes, the one timestamp failure and one size case outside the filter. On main, the first locked install timed out, and the following install omitted two packages the repository checks. Restoring both from a prior install with the same lockfile hashes let the ordinary Worker entry run.

The Owner's end reader, adoption method and call that publishes the root, the two Files root methods, and the shared sealed-list parser matched main byte for byte on `3a8e8ca4`, `36712c3e`, `9eedf9f5` and `d8199fbd`. This source comparison covers the six inspected pieces only.

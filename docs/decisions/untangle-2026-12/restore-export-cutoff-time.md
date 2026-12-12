# Restore and export cutoff time

The export end names the time and change-log sequence of the final base read. On schema-50 main `d65c2413`, the writer saves both in the Owner. Files seals the sequence and dates the root when it writes it. When the Owner adopts that root, it uses the root date as the end time for the named generation.

A Node 24 SQLite comparison exercised the production generation writer, adoption and end reader on two databases after all 50 migrations. With an in-memory object store and eight seconds between the final base read and the root write, the same generation reported an end eight seconds later after adoption, at the same sequence. It ran no sandbox command.

On schema-43 main `4e6d1ac7`, the Worker regression compared the original ordinary export end with the end object for that same generation after a complete restore. It failed on the timestamp alone, 108 ms later with sequence zero. The populated restore control passed. A separate attempted comparison through a fresh session exported a new generation, so its end cannot answer the same-generation question. One earlier historical fixture did not parse. The current-main Worker test initially stopped at the installed dependency check, before execution.

- [ ] Determine how a generation preserves the time of its final base read and what a reader can report for an older root that records only its publication time. Check existing root readers and writers before choosing a format. Even an exact cutoff time would need separate evidence to identify a launch or cancellation after that cutoff.

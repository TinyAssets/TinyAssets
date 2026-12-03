# A warm restore wipe after a partial SQL read

Open on main d662e63e. The ordinary restore test at fbf3ac15 pins a real multi-page generation and immediately asks the same Owner to wipe. SQLite refuses the table drop and the Owner stays pinned. An independent eviction control on the sandbox wait branch succeeded with the same pin after reopening the Owner.

Two backup readers stop before their SQL statements finish. The base reader returns after crossing the page byte budget while its ordered query still has rows. The change log sizes the next segment and stops before crossing the part budget. Both can leave an outstanding reader on the same connection. Finishing later pages, committing the surrounding synchronous transaction, or issuing another complete query with the same start did not release the first partial base read. An uninterrupted full read allowed the schema change.

The permanent change-log regression at 73625700 uses the existing capture triggers. Two ordinary-sized input writes fit the first segment and the schema change passes. With 375 captured writes to the same input, the first segment ends early and the schema change fails with SQLITE_LOCKED. The setup checks the segment boundary before asking SQLite to drop an unrelated control table.

## Experiments

A disposable base reader selected one row at a time with the existing ordered key, exhausted each statement and kept the existing public cursor. Five Workerd reader controls and the public warm-wipe regression passed. On Node 22 and 24 every page and cursor matched the original for 30,000 small notices, 5,000 wider notices and 60 large input rows. The first wide fixture exceeded the notice schema limit and was replaced with valid 12,000-byte inputs. With prepared statements cached, SQL calls grew from 150 to 30,034, 55 to 5,034 and 6 to 66, respectively. This experiment changes the base reader alone.

A separate five-row Workerd cursor test found that disposing the JavaScript iterator or taking zero more rows still left the table locked. Draining the remaining raw rows allowed the drop. Calling the single-row assertion on multiple remaining rows also released this test's statement by raising an error. The latter is an error path and provides no general cancellation contract.

Next compare a bounded read strategy on both base and change-log readers. Preserve byte-for-byte page and segment boundaries, composite keys, overlay sequence order, retry behavior and peak memory. Include a mixed-width case and measure rows pulled past the byte boundary as well as SQL calls. Restore predicate compatibility and whether a restored waiting turn ever launched are separate open questions.

## A single base part with several change-log segments

The second public restore regression at 5b2406ea updates one 12,000-byte input while capture is active. The saved manifest has exactly one base part and more than one log segment. On main the public wipe stayed pinned with SQLITE_LOCKED. The disposable base-only correction also stayed pinned. Reading both sources in bounded batches and exhausting the last statement let the public wipe complete. The first fixture attempt read a nonexistent root field on the test helper. The committed test reads the actual saved manifest through Files before asserting the shape or requesting the wipe.

The two-reader experiment used 16 rows per SQL statement and discarded the unused tail one row at a time. Five base cursor controls, both public wipes, all 13 Workerd change-log cases (including production sizes) and full Node 22 types passed locally. On Node 22 and 24 the pages and cursors matched the original for all four synthetic data sets. For 30,000 small notices the query count was 1,908 versus 150 on main and 30,034 for one-row reads. For the deliberately mixed-width input stream, eight pages needed 14 statements versus 13 on main, but the reader fetched 60 additional rows containing 722,160 bytes of text. The first mixed fixture exceeded the queue's row limit. The final fixture used 60 valid inputs. A first counting adapter restarted its exhausted native iterator; the corrected adapter kept its exhausted state throughout. The counts above are from the corrected run.

The base and log regressions require a reader-lifetime fix. The bounded-batch proposal is still an experiment. Compare the I/O and memory envelope on production-sized rows and keep the existing export and change-log bounds intact. These tests involve synthetic data in local Workers.

## Wide connection rows in Workerd

The [device restore comparison](https://github.com/TinyAssets/TinyAssets/commit/2b10d990633a9c81b12de90de723d2f5628a95d4) combined the bounded base and log readers with two warm restore choices after 2,000 later settlements. Both completed the wipe. Loading the earlier wait still dispatched a completed command again.

A separate fixture used the connection model width from the existing large-row guard. It inserted 20 distinct connection rows, each with 655,360 quote characters in the models field and 16,384 ASCII characters of egress text. The original and bounded readers ran against the same schema and fixture in local Workerd. Hashes and cursors matched for all 20 base pages. Hashes and sequence boundaries matched for all seven change-log segments.

| Read | Original statements | Bounded statements | Extra raw rows drained | UTF-8 bytes of text in those rows | Most drained in one page or sizing pass |
| --- | ---: | ---: | ---: | ---: | ---: |
| Base connection table | 20 | 20 | 180 | 120,922,020 | 10,076,835 |
| Log segment sizing | 8 | 7 | 46 | 61,061,458 | 15,929,076 |

The counter wrapped the real SQLite cursor and counted string values returned through the remainder iterator. The original reader performed no explicit drain. Both sizing paths inspected 26 log rows in their ordinary loops, including the boundary rows. A drained row contained at most 671,789 bytes of text for the base and 1,327,423 for the log. Cumulative bytes include a row each time a later statement reads it again. They do not establish peak live heap. Mixed widths, query overhead and a measured memory bound still matter before selecting a reader.

A disposable alternative started the first statement with one row, then chose the next limit from the remaining page bytes and the widest encoded line in the previous statement, capped at 16. A Node 24 native SQLite comparison ran the original base reader, the fixed window and this estimate on three synthetic connection tables. All nine runs produced identical serialized pages and cursors within each fixture, including the final cursor.

| Base fixture | Fixed window | Width estimate |
| --- | --- | --- |
| 32 wide rows | 33 statements, 241,829,640 bytes of unused text | 33 statements, zero unused text |
| 32 mixed rows | 12 statements, 21,496,280 bytes of unused text | 16 statements, 8,061,324 bytes of unused text |
| 1,200 small rows | 76 statements, zero unused text | 76 statements, zero unused text |

For comparison the original reader used 33, 12 and five connection statements respectively. The mixed fixture switched from narrow to wide rows within a statement. A width estimate cannot guarantee a byte bound across that change. The native fixtures populated only the connection fields needed to exercise the widths. The earlier Workerd comparison used the actual schema. The disposable alternative has no release or memory verdict.

All six Workerd comparisons of the disposable estimate then passed. The same actual schema and capture triggers supplied the original reader, the staged fixed window and the estimate in each case. All three produced the same page hashes and cursors, or the same segment hashes and sequence boundaries. The base measurement ended when every connection had been read. The small fixture used 1,000 connections. The wide and mixed fixtures each used 32.

| Workerd fixture | Pages or segments | Fixed window statements / unused text bytes | Estimate statements / unused text bytes |
| --- | ---: | ---: | ---: |
| Wide base | 32 | 32 / 241,844,040 | 32 / 0 |
| Mixed base | 11 | 11 / 21,498,600 | 15 / 8,062,924 |
| Small base | 1 | 63 / 0 | 64 / 0 |
| Wide log | 11 | 11 / 124,777,762 | 31 / 0 |
| Mixed log | 4 | 5 / 15,929,076 | 12 / 9,291,961 |
| Small log | 1 | 1 / 0 | 1 / 0 |

An earlier repeat of the 20-row counts wrote its measurement files but was interrupted before exit. The first run of the estimate was interrupted as well. Passing the snapshot-update flag before the file caused unnecessary file workers to start. The six-case run above selected the single intended file. The estimate reduces repeated reads on the mixed fixtures but does not bound their bytes. Peak live memory and the decision on the production reader are still open.

## What remains live while the first page or segment is read

A local Workerd inspector comparison used the schema from main `4e6d1ac7`, the three readers in the preceding comparison, and 32 synthetic connections per database. Each combination started a fresh Workerd process and ran twice. At each checkpoint the fixture requested garbage collection and read V8's used heap plus backing storage. The figures below are the largest sampled increases above the reading just before the first base page or the first log sizing call. Base samples covered obtaining a row, appending its encoded line, draining a raw row and returning the page. Log samples covered obtaining a row, sizing its line, draining a raw row and returning the sequence boundary. They exclude allocation between checkpoints, native SQLite memory, later pages and the eventual segment upload.

| First read | Original | Fixed 16 | Width estimate |
| --- | ---: | ---: | ---: |
| Wide base | 1.94 MiB | 2.59 MiB | 1.94 MiB |
| Mixed base | 1.94 MiB | 2.59 MiB | 2.59 MiB |
| Wide log sizing | 2.54 MiB | 2.54 MiB | 2.54 MiB |
| Mixed log sizing | 1.28 MiB | 2.55 MiB | 2.55 MiB |

Both repetitions gave those figures rounded to two decimal places. Each base fixture gave the same first page hash and cursor across all three readers. Each log fixture gave the same first sequence boundary. The small-row control also matched those outputs. Its sampled increases varied between runs, ranging from about 14 KiB to 590 KiB across both paths and all readers. In 18 preliminary comparisons, wrapping the SQL iterator held an additional row while the caller was paused. The 36 runs above instead placed the checkpoints directly in the read loops and kept the native cursor.

The estimate avoided the extra retained row on the uniform wide base. On the mixed base and mixed log it still reached the fixed window's sampled footprint. The observed cumulative transfer savings therefore establish neither a peak bound nor a reason to choose the estimate for production. The Owner's complete backup build and ship holds, including transient serialization and concurrent work, still need their own measurement.

The generation burst and standalone log ship from the repository's Workerd memory leg were also run against each reader on the schema-43 combination. The focused run kept the leg's original fixtures, at-rest baseline, 32-versus-8 MiB retained-memory control, budget assertions and output-size checks. Each reader passed all nine assertions. At the leg's standard checkpoints all three measured 18.07 MiB above the floor for the generation burst and 9.35 MiB for the separate log ship. The widest segments were 4,194,247 and 4,194,229 bytes respectively on every reader. These are the production-sized fixtures already in the leg. Their matching rounded peaks do not cover the extra live row observed in the separately instrumented mixed-width read or the peak between checkpoints. Only the backup-related subset ran in this comparison.

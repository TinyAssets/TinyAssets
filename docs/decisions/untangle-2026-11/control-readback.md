# control-readback as built (2026-11-29)

`fix/control-readback` fixes the control mode's read-back, seen live on the stage in run
46222263597 (mode `control`, `--replace`): the apply job wrote the record (`putOrStop`, PUT
answered 200), read it back at once and got the record before it, and stopped with "the control
record read back is not the one written". The write had landed. The research came first
(Fact 14).

## Research

Cloudflare's KV docs, fetched 2026-11-29, each with the date its page gives (`dateModified`):

1. **KV is eventually consistent** (`kv/concepts/how-kv-works/`, 2026-04-21): "Changes may take
   up to 60 seconds or more to be visible in other global network locations", "Visibility of
   changes takes longer in locations which have recently read a previous version of a given
   key", and "Negative lookups indicating that the key does not exist are also cached". At the
   location of the change "these changes are usually immediately visible. However, this is not
   guaranteed and therefore it is not advised to rely on this behaviour." The FAQ
   (`kv/reference/faq/`, 2026-11-24): "the previous value of the key-value pair may be seen in
   a location for as long as the cache TTL".
2. **The cache's TTL** (`kv/api/read-key-value-pairs/`, 2026-11-24): `cacheTtl` "must be an
   integer greater than or equal to `30`. `60` is the default"; "writes or updates to the key
   made in other locations may take up to 60 seconds (or the duration of the `cacheTtl`) to
   display". The limits page (`kv/platform/limits/`, 2026-10-30) gives the 30 s minimum.
3. **The REST read** ("Read key-value pair", `GET .../storage/kv/namespaces/{ns}/values/{key}`,
   the API reference fetched 2026-11-29) "Returns the value stored under the specified key ...
   as raw bytes" and names no query parameter: no `cache_ttl`, no consistency option. The FAQ
   says only that the binding is faster than the REST API, nothing of their consistency.
4. **Read-your-own-write.** The write page (`kv/api/write-key-value-pairs/`, 2026-11-24) says
   "Writes are immediately visible to other requests in the same global network location, but
   can take up to 60 seconds"; the concepts page above says it is not guaranteed. Cloudflare's
   blog "Rearchitecting Workers KV for redundancy" (2025-08-08) says read-your-own-write "wasn't
   a documented property of Workers KV", that a rollout regressed it, and that a new way of
   populating and invalidating the cache restored it. [I] Run 46222263597 is a REST write whose
   read at once was served the value the same job had read just before it (`controlEdit` reads
   the live record first): over the REST API the kit cannot count on it.
5. **Writes to one key** (the write page): "Writes made to the same key within 1 second will
   cause rate limiting (`429`) errors to be thrown."

## The shape, checked against the intent

- **Read the write back until KV answers it, never write again.** `controlWritten` writes the
  control record (`putOrStop`) and reads it (`reread`, the bounded read the deployment
  read-backs use) until KV answers the bytes written. The kill switch's intent (d3 §G) is that
  the operator knows the record holds what they asked; the read-back stays, and now waits for
  KV. Past the bound it stops loudly.
- **The bound: 120 s, read every 5 s** (`KV_READ_BACK`). A stale answer is a cached copy, kept
  for the `cacheTtl`, which a REST read cannot set, so the default 60 s (research 2, 3): a copy
  cached just before the write, as the job's own read of the record was, is gone at most 60 s
  after it. Twice that covers the docs' "or more" while staying a liveness bound. 24 reads at
  most, far under the REST API's rate limit.
- **The stop says the write landed.** "the control record read back is not the one written
  120 s after Cloudflare answered its PUT 200, so the write landed: KV answers <bytes>, a write
  since or a copy KV still serves. Run the plan again, which reads the record as KV then holds
  it, before writing it again". A PUT not answered 200 stops as before, `writing <key> failed
  (<status>)`, before any read-back. So the operator never reruns blind.
- **One rule in one place.** Both writes of the control record go through `controlWritten`:
  the control mode's and a dark run's closed record. The dark run had the same assumption,
  unseen: its `control` step reads the key (absent: a cached negative lookup), writes the
  closed record, and the canary after the run reads it to choose `--closed` (`canary`). A
  stale "none" ran the canary without `--closed` against doors that read the record closed,
  a false failure on an account's first dark run. Its read-back makes the canary read it.

## Every other KV read after a write in `platform/deploy/`, checked

Each is a key the run, or a re-run attempt, reads before deciding whether to write it. Within
one run none of them is read again after its write: each record is carried in memory (`kept`,
`rolled`, `written`).

- **The kept copy** (`controlEdit`, `deploy:control:<run id>`): read, then written with the
  live record's bytes only when absent. A re-run attempt within the cache's 60 s could read a
  stale "none" and write it again, but only with `held`: when that read is stale too, it is the
  same bytes the first attempt kept; when it is fresh, the record is the one written, the run
  finds no difference and writes nothing. No copy is lost. Left as it is.
- **The rollout record** (`deploy:rollout:<run id>`) and **the route record**
  (`deploy:routes:<run id>`, `hostRecords` reading the run's own key past the listing's lag): a
  re-run attempt that read a stale "none" would write over its first attempt's. That needs the
  re-run's read within 60 s of the first attempt's read of the key, across a stop, a re-run
  and a new job. A read-back by the writer would not help: it refreshes its own location's copy
  only, and each write would wait out the negative lookup its own run cached just before it.
  Left as it is.
- **The rotation record** (`operator.ts` `rotate`) and **the restore record** (`offsite.ts`
  `recordRestore`): progress, read by later runs only. A stale rotation record is an older
  one: the sweep asks some owners again (each op is idempotent) and the retire gate reads less
  swept, so it stays closed. The restore record is read by a later `retire`'s gate; a writer's
  read-back cannot refresh another job's location. Left as they are.
- **The route record's three writes in one routes run** (research 5): the keep and the host's
  DNS record are one `makeDns` call apart. A 429 there stops the run with "run routes again,
  which reads and writes it once more", and the re-run does: loud and recoverable. Left as it
  is.
- **The handback's deletes** (`recordsEnded`) read nothing after them in the run.

## Behaviour changed on purpose

- The control mode's read-back waits up to 120 s for KV to answer the record written, and its
  stop says the PUT answered 200.
- A dark run's write of the closed record reads back the same way before the run goes on.

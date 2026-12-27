/**
 * The size and time limits more than one Worker holds a request to: each written once, here,
 * and read by every side (the owner's object, the doors, the gateway, the files Worker, the
 * sandbox Worker and the runner). Each is a technical ceiling with its reason beside it
 * (`limits-audit.md`). The lease's life and heartbeat are `lease.ts`'s.
 *
 * And, in their own section below, the bounds the owner's frozen migrations spell
 * (`owner/src/schema.ts`): frozen with that SQL text.
 */
import { SHA256_HEX } from "./ids.ts";

/**
 * A chunk's most bytes, the files plane's unit: the owner's chunker cuts files at exactly
 * this size, the files Worker stores them so, the sync carries them so, and an isolate's
 * pool counts its holds in it (`slots.ts`). Frozen: the owner's schema spells it.
 */
export const CHUNK_BYTES = 4 * 1024 * 1024;
/**
 * The most bytes one `FILES` call moves (a put or a get): two whole chunks, well under RPC's
 * 32 MiB, so no call holds much of the isolate's memory.
 */
export const BATCH_BYTES = 2 * CHUNK_BYTES;
/**
 * The most reads one `getChunks` or `checkChunks` takes: each holds a whole chunk, and a call
 * `BATCH_BYTES`. The files Worker refuses more, the owner's object asks no more a call, and
 * an export's chunk door takes no more (`doors.json` spells it).
 */
export const GET_READS = BATCH_BYTES / CHUNK_BYTES;
/** R2's most keys in one delete, and so the most chunks one alarm run deletes. */
export const DELETE_BATCH = 1000;
/**
 * The most objects one backup generation has, its base parts and its log segments together:
 * 4 MiB each, 64 GiB. Past the worst case of the stream the owner's object can hold, escaping
 * included (`owner/guards/owner-bound.test.ts`, "the nightly manifest's stream"), and its
 * lists (`PART_ENTRY` each) fit a SQLite row's 2 MB. A generation past it is never retried:
 * the owner is told (`owner/src/backup.ts`). Frozen: the owner's schema spells it.
 */
export const MANIFEST_PARTS = 16_384;

/**
 * Files this size or smaller are kept inline in the owner's object, so reading `AGENTS.md`
 * or a skill touches no bucket (a placed body's own threshold is `PLACE_BYTES`, ADR-035);
 * the sync writes a larger one through the files plane's upload.
 * Frozen: the owner's schema spells it.
 */
export const INLINE_BYTES = 4096;
/** Ops in one sync commit. */
export const MAX_SYNC_OPS = 1000;
/** The most rows one list or feed page holds. */
export const MAX_LIST = 1000;
/** An upload intent's id: this many random bytes, as hex. */
export const INTENT_ID_BYTES = 16;
/**
 * A sync door's body: two chunks' base64 (the files plane's most a call,
 * `BATCH_BYTES`), or the object's read of them, with room for the request's own fields.
 */
export const SYNC_BODY_MAX = 12 * 1024 * 1024;

/**
 * The longest one sandbox request may stream, in seconds: a day, the sandbox's own most (an
 * E2B Pro session runs at most 24 hours, `engines-replan.md` §3), since a Worker's
 * subrequest has no time limit while its client stays connected (Cloudflare's Workers
 * limits). The egress door, the owner's object and the gateway's forward all hold a stream
 * to it, so a stream the gateway never ends is still settled.
 */
export const EGRESS_DEADLINE_S = 86_400;
/**
 * The most bytes one request body a Worker reads whole: the platform's one ceiling for it,
 * the egress door's and the gateway's model call, the API's and the owner surface's tool
 * calls and an inbound event, a row's or a message's body at half of it (`BODY_BYTES_MAX`,
 * room for its JSON escapes). A technical ceiling: the egress door
 * streams a model call's body and holds none of it, and the gateway, which parses it once,
 * weighs each call by its bytes and its structural tokens in slots of its pool
 * (`gateway/src/held.ts`, measured in workerd and asserted by the memory leg), so an ASCII
 * body of 16 MiB fits the pool and one with a non-ASCII character fits to 15 MiB, a heavier
 * one refused `egress_too_large`. Providers take more (Anthropic's Messages API, 128 MB),
 * past what one pool holds.
 */
export const EGRESS_BODY_MAX = 16 * 1024 * 1024;
/**
 * The most dollars one metered call settles at, so its µ$ (the owner's counters' unit) is an
 * exact integer in a JavaScript number (2^53 µ$), as every reservation's is by a model
 * record's bounds on prices and windows (`model-record.ts`), far under it. No vendor bills a
 * call near it: a cost past it is no bill (`gateway.ts` `meteredCost`): the gateway reports
 * the call `unknown`, and the owner refuses a settle at one, so either way it keeps its hold.
 */
export const METERED_COST_MAX = 9_000_000_000;
/**
 * The most bytes a row's or a message's body takes: half of a request body's one ceiling, so
 * the body with its JSON escapes fits the tool call that carries it; two chunks. A technical
 * ceiling; a larger thing is a file, uploaded a chunk at a time.
 */
export const BODY_BYTES_MAX = EGRESS_BODY_MAX / 2;
/**
 * A request's body on the MCP door, a technical ceiling: the MCP SDK's own default
 * (`maxRequestBodySize`, 4 MiB), kept because the SDK materializes a JSON-RPC message whole,
 * so its ceiling is what the doors' isolate holds a few at a time; bodies up to
 * `BODY_BYTES_MAX` go by `/api`.
 */
export const MCP_BODY_MAX = 4 * 1024 * 1024;
/**
 * The most bytes of an agent's definition the MCP door serves a main agent (its `AGENTS.md`,
 * `SOUL.md` and skills' files, `definitionRead`), a technical ceiling: the SDK materializes
 * each answer whole, the `agent` prompt both files at once, so it is half `MCP_BODY_MAX`, an
 * answer with its JSON escapes (or a file as base64) within what the doors' isolate holds a
 * few at a time (ADR-037); the object reads it in one unit (`DEFINITION_UNITS`). Past it the
 * definition is refused, never cut.
 */
export const DEFINITION_BYTES_MAX = MCP_BODY_MAX / 2;
/** A DNS name's most characters (RFC 1035): an egress destination's host, a callback's. */
export const HOST_MAX = 253;
/** A DNS label's most characters (RFC 1035 §2.3.4: "labels 63 octets or less"). */
export const DNS_LABEL_MAX = 63;
/**
 * An MCP client's ref, its OAuth `client_id` (`binding.ts`), in characters: a registered
 * client's is 16, a client id metadata document's its https URL, which the provider bounds no
 * further. An agent's registry row and its card keep it, so it is a share of the owner's
 * database (`limits-audit.md`).
 */
export const CLIENT_REF_CHARS = 512;
/** The consent form's body: its handle and decision, a few short fields. */
export const AUTHORIZE_BODY_MAX = 4 * 1024;
/** An E2B lifecycle event's body: a few hundred bytes in practice, the metadata's included. */
export const HOOK_BODY_MAX = 64 * 1024;
/**
 * An inbound binding's owner-held proof secret, an HMAC's key, at least, in characters
 * (`owner/src/inbound.ts`): RFC 2104 §3 strongly discourages a key shorter than the hash's
 * output (32 bytes for SHA-256); this refuses only keys far below it, none a vendor mints.
 */
export const INBOUND_SECRET_LEAST = 16;

/**
 * An owner's protected session's life, in seconds: the object's session row expires so, and
 * the doors' session cookie's `Max-Age` is the same.
 */
export const SESSION_TTL_S = 28_800;

/**
 * The shortest a client is known to wait for one tool call's answer, in ms: the MCP SDK's
 * default request timeout (TypeScript's `DEFAULT_REQUEST_TIMEOUT_MSEC`, which progress
 * notifications reset only when the caller asks), Claude Code's per-request timer to a remote
 * server's first byte, and ChatGPT's connectors as reported (undocumented). Every wait a call
 * may meet answers well within it, so the caller hears "busy" or "still running" while it
 * still waits (`docs/decisions/untangle-2026-11/run-wait.md`, the sources and their dates).
 */
export const CLIENT_WAIT_MS = 60_000;

/**
 * How long a call waits for an isolate's pool units before it is refused `busy`: the queue's
 * own term, a sixth of the shortest client wait (`CLIENT_WAIT_MS`), so the refusal is told and
 * retried while the client still waits, the rest left to the call's own work. The memory leg
 * checks that a full queue turns over well within it at the measured step.
 */
export const SLOT_WAIT_MS = CLIENT_WAIT_MS / 6;

/**
 * The longest a run door (`converse`) waits for its run to settle before it answers the run
 * as it stands, in ms: half the shortest client wait (`CLIENT_WAIT_MS`), so a call that waits
 * its pool units and then its run still answers with a third of that wait to spare for the
 * doors' own path and the network (`contract/guards/doors.test.ts`). The run itself has no
 * deadline: a caller reads one still running with `run_status`. The owner serves a longer
 * `wait_ms` at this bound, and the tool's description names it (`{RUN_WAIT_MS}` in
 * `doors.json`). The platform canary's full run asks for it, its request bounded past it.
 */
export const RUN_WAIT_MS = CLIENT_WAIT_MS / 2;

/**
 * The live API keys an owner holds at most: its owner-set clients' bound
 * (`GRANT_LIMITS.maxOwnerClients`, which a test holds equal); the doors refuse a key past
 * it before they reach the owner's object.
 */
export const MAX_KEYS = 1_000;

/**
 * How old a platform canary's key is when the next one's mint retires it
 * (`owner/src/grants.ts` `probeKeyMint`): past the longest job that holds one, the deploy's
 * apply job's 50 minutes (`platform-deploy.yml`) and the canary's 20 (`platform-canary.yml`),
 * which a guard holds below it (`deploy/guards/canary.test.ts`).
 */
export const PROBE_KEY_S = 3600;

/**
 * The devices an owner has paired at once (`owner/src/devices.ts`): a technical ceiling of the
 * owner's object, whose rows the owner-bound guard counts and whose one socket a device the
 * isolate holds; a person's computers are a handful. Past it a pairing is refused, naming it.
 */
export const MAX_DEVICES = 100;
/**
 * The pairings in flight at once: a technical ceiling of the same object's rows. Past it a new
 * pairing takes the oldest one's slot, that pairing gone (`owner/src/devices.ts` `pair`).
 */
export const MAX_PAIRINGS = 16;

/** Chunks one upload intent may hold: a 40,000 MiB file, policy's highest `max_file_bytes`. */
export const MAX_INTENT_CHUNKS = 10_000;

/**
 * A pasted sign-in code, one line typed to the CLI's terminal: at most what a Linux terminal
 * line holds (`N_TTY_BUF_SIZE`, 4096 bytes, its newline among them), so a longer one is no
 * code. The owner's object refuses one past it, and the runner types no more.
 */
export const SIGNIN_PASTE_MAX = 4095;

/**
 * How long after the wipe an erasure is complete: a SQLite Durable Object can be restored
 * "to any point in the past 30 days" (Cloudflare's SQLite storage API, point-in-time
 * recovery), and that copy holds the owner's wrapped data key. So the prefix deletes are the
 * erasure, and crypto-erasure (`files/src/datakey.ts`) its backstop, complete only once the
 * wipe is older than this window. The account-erase answer says so (`owner/src/erasure.ts`
 * `erasureAnswer`), and the off-account copy keeps no deleted object past it
 * (`deploy/offsite.ts` `KEEP_DAYS`).
 */
export const RECOVERY_WINDOW_S = 30 * 86_400;

/**
 * The engines' sign-ins one report names, a sandbox runner's or a device's: past every CLI
 * record. The rows they write are one an engine whose record signs in at each place (the
 * owner's sandbox and each device), so bounded by structure.
 */
export const ENGINE_SIGNINS = 64;
/**
 * The latest reset a vendor may state for its limit, in seconds since the epoch: the latest
 * time a `Date` holds (ECMA-262, Time Values), so the owner is told each one as a time
 * (`owner/src/runs.ts` `vendorNotice`). Read from an engine's report (`run-events.ts`) and
 * from a model call's settle (`owner/src/egress.ts` `spendOutcome`); no vendor states a bound
 * of its own.
 */
export const RESET_LATEST_S = 8.64e12;

// The owner's frozen bounds. Each number below is spelled in the owner's migrations, whose
// SQL text is frozen from its first deploy (`owner/src/schema.ts`, pinned by
// `owner/migrations.json`), and each module that enforces it in code reads it from here.
// So a bound is frozen too: changing one here is a new migration that changes the SQL with
// it, never an edit of this line alone. The owner's frozen-bounds guard holds each one equal
// to every place the SQL spells it (`owner/guards/frozen-bounds.test.ts`), so one changed
// without the other fails. Each is a technical ceiling of the owner's database, its 10 GB of
// which the owner-bound guard holds the worst case under half (`limits-audit.md`). Three
// frozen numbers live elsewhere: `RUNS_CEILING`, in `control.ts`, the control record's bound
// on a tier; `SEGMENT_LEAST_BYTES`, in `owner/src/segments.ts`, which the segments' own seal
// derives; and `SHARE_BYTES`, the manifest's share charge.

/** An outside client's sealed credential blob (`connections.ts`), in characters. */
export const CONNECTION_BLOB_MAX = 64 * 1024;
/**
 * The models a connection committed before owner migration 35 kept on its row
 * (`connections.models`), as JSON, in bytes. No code writes it since: a connection's models are
 * one row a model, each within `MODEL_RECORD_MAX` (`untangle-2026-11/models-json-max.md`).
 */
export const MODELS_JSON_MAX = 640 * 1024;
/**
 * One model's record as a connection keeps it (`owner/src/connections.ts`), as JSON, in bytes:
 * twice every record of pi-ai's built-in catalogs at least (the owner's connections test scans
 * them all and holds it, at every pin). A record past it is refused as any record the checker
 * refuses.
 */
export const MODEL_RECORD_MAX = 2048;
/**
 * Where a connection's credential may be forwarded, as JSON, in bytes. A source record's
 * endpoints are a few short paths (the largest bundled one is under 1 KiB), so a scope past
 * it is refused at commit, loudly, rather than kept half.
 */
export const EGRESS_JSON_MAX = 16 * 1024;
/** A connection flow's OAuth redirect URI, in characters (`connections.ts`). */
export const REDIRECT_URI_MAX = 2048;
/** A connection's display name, the owner's, in characters (`owner/src/connections.ts`). */
export const CONNECTION_NAME_CHARS = 128;
/**
 * A connection's provider, as its record names it, in characters (`owner/src/connections.ts`
 * `PROVIDER`): the name a model call's provider goes by.
 */
export const PROVIDER_CHARS = 64;
/**
 * An agent's id, in characters (`text.ts` `AGENT_ID`): its directory's name under
 * `/workspace/agents/`, kept by its runs, conversations, schedules, receipts and vendors'
 * limits, a native agent's row and an outside client's agent.
 */
export const AGENT_ID_CHARS = 128;
/**
 * A first-party grant's id, in characters, as a socket ticket keeps it and the relay holds a
 * signed-out one (`owner/src/tickets.ts`): the OAuth provider's own, which the doors read from
 * the owner's verified token.
 */
export const GRANT_ID_CHARS = 128;
/**
 * An owner's or a caller's principal, in code points (`text.ts` `principal`): every door and
 * Worker that names an owner reads it so, and an outbox's message keeps its recipient
 * (`owner/src/outbox.ts`), a name the owner gives.
 */
export const PRINCIPAL_CHARS = 512;
/**
 * A request an owner's act posts to another owner's door, as JSON, in UTF-8 bytes
 * (`owner/src/outbox.ts` `post`): a package's next page at its widest (`packages.ts`), its
 * name (`AGENT_ID_CHARS`), its cursor (a path of `MAX_PATH_BYTES`, each byte at JSON's widest
 * escape, six), its offset and state, and their names, 24,830 in all.
 */
export const POST_REQUEST_BYTES = 25_000;
/** The longest path an egress request names, as its row keeps it: visible ASCII. */
export const EGRESS_PATH_MAX = 2048;
/** An API key's name, in code points (`owner/src/keys.ts`; the doors say the same). */
export const KEY_NAME_MAX = 80;
/** An inbound binding's owner-held proof secret, in characters (`owner/src/inbound.ts`). */
export const INBOUND_SECRET_MAX = 4096;
/**
 * An E2B sandbox's id, in characters, as `sandbox_live` keeps it: the doors take a lifecycle
 * event's sandbox no wider (`doors/src/e2b-hooks.ts` `sandboxId`), and the owner's
 * `billedEvent` holds it the same. An event's and an execution's id have no width, at the
 * doors or the owner: no column keeps either.
 */
export const SANDBOX_ID_CHARS = 128;
/** An inbound binding's directory route (`h:<64 hex>` or `i:<app>:<kind>:<64 hex>`). */
export const INBOUND_ROUTE_MAX = 160;
/** The characters a notice's detail keeps (`owner/src/notices.ts`). */
export const NOTICE_DETAIL = 1024;
/** The archive lane's last error, as the ledger's usage row keeps it (`owner/src/archive.ts`). */
export const ARCHIVE_ERROR_CHARS = 200;
/** A stored file path's UTF-8 bytes at most (`owner/src/paths.ts`), a starter receipt's too. */
export const MAX_PATH_BYTES = 4096;
/** A grant's scopes' JSON, in UTF-8 bytes, as its row keeps it (`GRANT_LIMITS`). */
export const SCOPES_JSON_MAX = 64 * 1024;
/** A held registration's request, in characters (`CARD_LIMITS`). */
export const CARD_REQUEST_MAX = 4096;
/**
 * A held call's card, in UTF-8 bytes (`owner/src/actions.ts`): its request's shown text, at
 * most `ACTION_LIMITS.shownChars` (8,000) code points of canonical JSON, each at most 4 bytes,
 * and its other fields, well inside.
 */
export const ACTION_CARD_BYTES = 64 * 1024;

/**
 * The body rule's threshold (ADR-035): a collection row's, a history entry's or a
 * message's body of more UTF-8 bytes than this is never kept in the object's SQLite but in
 * R2, through the files plane. A rowid table keeps a record of at most 4,061 bytes in place
 * (`owner/src/manifest.ts` `TABLE_KEPT`); past it the record spills onto overflow pages read
 * with every read of the row. Half of that room is the body's, the other half the row's own
 * names, ids and numbers (a collection row's collection, row id, writer, creator, etag,
 * content id and files scope take up to about 1,700 bytes at the names a caller usually
 * picks), so a row at the threshold keeps in its page. Past it a body costs an R2 put ($4.50
 * a million) and get ($0.36 a million), which its SQLite storage ($0.20 a GB-month against
 * R2's $0.015) pays for within a year at 2 KiB.
 */
export const PLACE_BYTES = 2048;
/**
 * How long a garbage chunk waits before it is deleted (the schema's trigger sets it): 30
 * days, the object's own point-in-time recovery window (Durable Objects restore "to any point
 * in the past 30 days"), so a restored object, or a manifest, never names a chunk the sweep
 * took. A garbage chunk counts in no owner's storage; once an owner's garbage in its grace
 * passes the owner's storage figure, the oldest is collected early (`files.ts` `collect`),
 * never one the newest manifest names, so what the platform keeps uncounted for an owner is
 * bounded by what it counts. What the owner is told: "Deleted files are kept up to 30 days,
 * within your storage; past that the oldest go first."
 */
export const GC_GRACE_S = 30 * 86_400;
/** A backup part's entry in its generation's list: its hash, a colon, its size, a comma. */
export const PART_ENTRY = SHA256_HEX + 1 + 7 + 1;
/** A segment's entry: its span (two seqs and a dash), a colon, its hash, size and comma. */
export const SEGMENT_ENTRY = 16 + 1 + 16 + 1 + SHA256_HEX + 1 + 7 + 1;
/**
 * An export cursor's most characters: past the widest key it can hold (a file entry's parent
 * path, at most 4 KiB, and its name), as base64url JSON.
 */
export const CURSOR_CHARS = 16_384;
/**
 * The unshipped change log the object holds at most, in bytes: a quarter of the room under
 * the owner database's half once every other table is at its worst, an equal share with
 * each slice still to land (`limits-audit.test.ts` derives it: the largest whole MiB within
 * that share). The room is there so a generation's held changes survive an R2 outage; it
 * binds only while R2 refuses puts, or when one unit changes more than it. It also bounds the
 * log a restore stages (`owner/src/restore.ts`), the last line per key, at its most at a
 * segment's end: a generation past it, which an owner writing 68 MB of distinct rows during
 * one base pass makes, cannot be restored, and the latest older one within it is kept while
 * it is the newest's only fallback (`backup.ts`).
 */
export const LOG_BYTES = 68 * 1024 * 1024;
/** A change log row's own bytes past its line, as the log counts it: its seq and record. */
export const LOG_ROW_BYTES = 64;
/**
 * The widest row image the change log takes, under a Durable Object row's 2 MB: derived from
 * the widest real row, every exported table's at its ceiling escaped at JSON's
 * worst, a connection's models list at its 640 KiB among them, rounded up to a quarter MiB
 * (the owner-bound guard holds it equal). So no change, a token refresh's included, ever
 * writes the wide mark (the capture triggers', `owner/src/schema.ts`); that mark stays the
 * backstop should a later column outgrow it before the guard catches it, failing the
 * generation, never the write.
 */
export const IMAGE_MAX = 1536 * 1024;
/** A schedule's cron expression's most characters (`owner/src/cron.ts`). */
export const CRON_MAX_CHARS = 256;
/**
 * Spend counters kept (`owner/src/egress.ts`'s): a day's or a month's per source, each period kept
 * until every charge reserved in it has settled (`owner/src/money.ts` `keptFrom`, a day and
 * a beat), so at most three days and two months at once, each at a hundred sources, past
 * which a new source's first call in a period is refused (`model_spend_full`).
 */
export const SPEND_KEPT = 500;
/**
 * Socket tickets outstanding at once, each single-use and at most `SOCKET_TICKET_S` long
 * (`socket-shape.ts`); past it a mint is refused (`socket_tickets_full`).
 */
export const SOCKET_TICKETS = 1024;
/**
 * A subscription's canonical arguments' characters at most (`wake-records.ts`, beside its
 * callback URL's and secret's): the subscriptions' share of the owner's database.
 */
export const ARGUMENTS_CHARS = 1024;
/**
 * Doorbell subscriptions one agent holds (its client's dots and Work chats, or the owner's
 * pasted tokens), and a sealed blob's characters at most (a callback's URL and secret,
 * sealed and encoded): each enabled agent's share of the owner's database (`maxAgents` times
 * this, the owner-bound guard). Per agent, so no client fills another agent's room, nor the
 * owner's own.
 */
export const SUBSCRIPTIONS_PER_AGENT = 16;
export const DOORBELL_BLOB_CHARS = 8192;

// The runs' rows (`owner/src/runs.ts`, migration 12):
// - `RESULT_BYTES`: a run's result text as its receipt keeps it; a longer one is kept to
//   this many bytes and marked cut (`result_cut`), the whole in the engine's transcript;
// - `ERROR_BYTES`: a run's first error, as its receipt keeps it, cut the same way;
// - `CONVERSATIONS_KEPT`: conversations kept, the least recently run one with no live run
//   forgotten first (its transcript stays in the owner's files; only its resume id goes);
// - `SCHEDULES_KEPT`: the `runs` lane's schedules, past which a new one is refused with its
//   way out (cancel one);
// - `INPUT_BYTES`: a schedule's stored input. A door's input is stored only while it waits
//   for its conversation (`QUEUE_ROWS`, `QUEUE_BYTES`); otherwise it goes to the sandbox
//   with the run's start, bounded by the door's own body bound;

/** `run_` and 32 hex (`ids.ts`'s `RUN_ID`). */
export const RUN_ID_CHARS = 36;
/**
 * Where a run runs, and where an engine's sign-in is kept (each one's `place`): `sandbox`,
 * `device:<id>` or `main:<agent>`, visible ASCII, past a 128-character agent id.
 */
export const PLACE_CHARS = 160;
/** `cv_` and 32 hex (`CONVERSATION_ID`). */
export const CONVERSATION_ID_CHARS = 35;
/** `sch_` and 32 hex (`SCHEDULE_ID`). */
export const SCHEDULE_ID_CHARS = 36;
/**
 * A session id an engine names, which a conversation keeps and a resume hands back to its
 * CLI (`run-events.ts` `SESSION_ID`), in characters.
 */
export const SESSION_ID_CHARS = 256;
/** A schedule's last refusal, as its row keeps it (`owner/src/runs.ts` `ran`), cut to it. */
export const SCHEDULE_ERROR_CHARS = 256;
export const RESULT_BYTES = 16384;
export const ERROR_BYTES = 1024;
export const CONVERSATIONS_KEPT = 10000;
export const SCHEDULES_KEPT = 1000;
export const INPUT_BYTES = 16384;
/**
 * Inputs waiting for their conversation's live run, kept beside it: at most this many, and
 * this many bytes of input in all, past which a new one is refused `run_inputs_full`. Sized
 * to what the owner-bound guard leaves with every proposed raise applied (a waiting run's
 * row is counted at a run's widest too); see `limits-audit.md`.
 */
export const QUEUE_ROWS = 256;
export const QUEUE_BYTES = 6_291_456;
/**
 * A sandbox's signed-in engines, comma-joined: each one a served record that signs in, so far
 * past what the records' ids join to. Frozen text alone: no row keeps it since migration 38
 * (`limits-audit.md`).
 */
export const SIGNIN_LIST_CHARS = 256;
/**
 * A sign-in's vendor URL, visible ASCII: RFC 9110 section 4.1 has senders and recipients
 * support URIs of at least 8000 octets, so a longer one is not the vendor's page.
 */
export const SIGNIN_URL_MAX = 8000;
/**
 * The longest code a sign-in shows the owner: device codes are short by design (RFC 8628
 * section 6.1 recommends 8 characters for the user to type; Codex's shape, `XXXX-XXXXX`, is
 * within 16), so a longer "code" is not the vendor's prompt.
 */
export const SIGNIN_CODE_MAX = 16;
/**
 * A run grant's connectors, as JSON (`owner/src/runs.ts`, migration 22): each a connection
 * id of the owner's, distinct, so at most the owner's live connections, whose ids' JSON the
 * owner-bound guard holds within it.
 */
export const RUN_CONNECTORS_CHARS = 2048;
/**
 * The mail that starts runs, which the schema checks without the ledger's code:
 * a ledger message's id (`msg_` and 32 hex), the ledger id of one of the owner's own agents
 * (`ta_` and 16 hex), and a message's authority as JSON (an outside client's id and family,
 * 64 hex each, its grant generation and its sign-in time, and their keys).
 */
export const MESSAGE_ID_CHARS = 36;
export const NATIVE_ID_CHARS = 19;
export const AUTHORITY_CHARS = 240;
/**
 * A model's id or a tier option's value, as a call names it and a reservation keeps it
 * (`gateway.ts` `MODEL_NAME`): a run's model, an open call's, the model that served it and a
 * kept model record's.
 */
export const MODEL_NAME_CHARS = 256;

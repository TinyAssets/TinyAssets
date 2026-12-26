/**
 * Generations: the owner export and the nightly
 * manifest are one artifact, a generation. Each is a fuzzy base copy of every exported row
 * (`export.ts` `readPage`) and the change log captured while the base was read
 * (`changelog.ts`), shipped to R2 as it goes, and consistent at its end E: read last line
 * per key wins, it is the owner at E however the owner wrote meanwhile. Nothing has to catch
 * up with the present, so a generation always settles; nothing is deleted before R2 holds
 * it and every object is immutable once recorded, so a crash anywhere repeats only what was
 * not yet acknowledged. It is the `manifest` lane of the object's one schedule
 * (`schedule.ts`): no platform cron looks at every owner.
 *
 * - **Only on change.** Every write unit of the object that changed a row, but a quiet one
 *   (this lane's own, an export's bookkeeping, a session's renewal, a migration a restore
 *   brings forward: `gate.ts`),
 *   marks each generation with no change yet changed (`mark`, `changed_at`): a generation
 *   begun since has none, and no begin clears a mark, so a given-up one leaves the newest
 *   marked. While the newest still is the owner, unmarked and loadable by a restore
 *   (`currentAt`), the lane has no job: an idle owner's object is never woken for it.
 * - **When.** Nightly, from its day's start in UTC plus the owner's own offset in the night
 *   (`MANIFEST_SPREAD_S`), the first the night after the object first serves its owner; or
 *   at once, when an export asks and none is running or reusable. One a pass did not finish
 *   goes on `MANIFEST_CONTINUE_S` later, never at once.
 * - **What.** Its base parts (`o/<ns>/m/<gen>/<n>`), whole lines cut at the chunk size, and
 *   its log segments (`o/<ns>/m/<gen>/l/<a>-<b>`), each under the owner's data key; its
 *   root (`o/<ns>/m/<gen>`), written last, names them, the log's span and the wrapped key,
 *   so a recovery needs only the files Worker's keyring and the bucket.
 * - **E.** The unit that reads the base's last page fixes E, the log's last seq then; the
 *   unit that records that page's part, after R2 holds it, keeps E and turns capture off. A
 *   crash between the two reads the last pages again and fixes E anew, capture still on;
 *   what was logged past E meanwhile is shipped as the tail (no segment spans E), so a later
 *   E finds it, and the root never names it.
 * - **Given up, never looped.** Past `MANIFEST_PARTS` objects, or when the unshipped log
 *   passed `LOG_BYTES` (an R2 outage), its row goes, its objects with the sweep, and the
 *   owner is told once. The newest still lacks the change, so the lane tries the next night
 *   after the one given up began (`began_at`), never at once. The owner's writes always land.
 * - **Kept.** The newest finished generation, the one being written, each an open export
 *   pins (`owner_exports`, `EXPORT_LIFE_S`), and the one a restore holds (`pinned`, from its
 *   pin to its end, `restore.ts`); and, while what a restore stages of the newest's log
 *   (the last line per key, at its most: `staged`, `changelog.ts`) is past `LOG_BYTES`, the
 *   latest older one a restore can load (`fallback`, `restorableAt`): its staged log within,
 *   and whole (`wholeAt`: unchanged since it
 *   began, or changed within `RESTORABLE_LIFE_S`). That is the one list, `#retained`. Every
 *   other row, the newest too once it is not whole, is deleted (`#prune`), so no row the
 *   owner deleted outlives `RESTORABLE_LIFE_S` in one. No garbage a kept one names is
 *   collected early (`protectsSince`), and plain collection reaches none a whole one names.
 *   With none a restore can load, the owner is told (`MANIFEST_UNRESTORABLE`, `lost`) and
 *   `restore.source` names none restorable.
 * - **Swept.** R2 holds a generation's objects only while the list names it. Each row the
 *   prune or a give-up deletes, and each generation a restore adopts (whose namespace holds
 *   others the object never knew), owes a sweep (`owner_backup_state.sweep`), in the unit
 *   that does it. The pass that owes it, or the next, lists the namespace's generations a
 *   page at a time and deletes every object of one the list does not name, root first
 *   (`sweepManifests`). So what a crash between a put and its record left (a part past the
 *   recorded count, a segment never acknowledged) goes too. A pass is the only writer of a
 *   generation's objects, one pass at a time (`run`), and the sweep is a step of it, so it
 *   never meets a put in flight. None sweeps while a restore holds the owner (`pinned`, read
 *   in the unit that names each page's keep), so none sweeps a wiped object, whose namespace
 *   and generations only the restore's record names, a wipe landing mid-sweep included. A
 *   sweep that fails backs off in its row (`sweep_retry`); one cut short is still owed, so an
 *   unnamed generation stands only until the lane's next pass that reaches R2.
 * - **Erasure.** The generations carry the owner's wrapped key, so the erasure's prefix
 *   delete takes them with the chunks, and the mark has already halted this lane.
 *
 * Nothing here limits the owner: a generation is the platform's recovery copy and the
 * owner's export, bounded by the object it copies (`limits-audit.md`).
 */
import { randomHex } from "../../contract/src/ids";
import { sha256 } from "../../contract/src/digest";

import {
  CHUNK_BYTES, GC_GRACE_S, LOG_BYTES, MANIFEST_PARTS, SLOT_WAIT_MS,
} from "../../contract/src/limits";
import type { ChangeLog } from "./changelog";
import { clock, clockMs, Deadline } from "./clock";
import {
  chunkLine, type Cursor, decodeCursor, encodeCursor, encodeLines, endLine, EXPORT_PAGE_BYTES,
  type Lines,
  readPage,
} from "./export";
import type { ChunkStore, ManifestRoot } from "../../contract/src/files";
import type { ChunkSpace } from "./files";
import { type OwnerStorage, unitsNow, type Write } from "./gate";
import { BURST_GATHER_BYTES, BURST_UNITS, ownerSlots, SHIP_UNITS } from "./holds";
import { MIGRATIONS, unforwardable } from "./schema";
import { isSlotBusy } from "../../contract/src/slots";

/** The hours of the night owners' manifests spread over, from the day's start in UTC. */
const MANIFEST_SPREAD_S = 4 * 3600;
/**
 * How long after a generation last finished or began the generations kept protect the
 * garbage they name from early collection (`protectsSince`, `files.ts`): two nights. An
 * owner that changes has a new one each night (one `DAY_S` after the last began, at the same
 * offset), and one more night covers a generation that failed once and ran the next night;
 * the longest generation, the worst stream (22.2 GB) at the reviewer's lowest read rate
 * (10 MB/s) and the lane's duty cycle (45 s a pass, 5 s between), is under 42 minutes,
 * inside it. Past it no generation has finished or begun, so none kept is a recovery point
 * to keep garbage for, and early collection holds the owner's figure again.
 */
export const MANIFEST_PROTECT_S = 2 * 86_400;
/** When a pass whose R2 call failed tries again. */
const MANIFEST_RETRY_S = 300;
/** When a generation a pass did not finish goes on: never at once. */
export const MANIFEST_CONTINUE_S = 5;
/**
 * The stream's bytes one burst gathers, with no outside call, before it puts them as parts:
 * two parts' worth, counted as the parts hold them (each line's UTF-8 and its newline), so
 * a burst holds at most this and its last page (`export.test.ts`, "a generation at
 * production sizes", holds a burst of three-byte characters to it), once as its pages'
 * buffers (one a page, `encodeLines`, never an array a line) and once as parts: within
 * `BURST_UNITS` of the isolate's pool, which it holds from its first page to its last part's
 * put (`holds.ts`; the memory leg's "a generation's burst" holds it there).
 */
const GATHER_BYTES = BURST_GATHER_BYTES;
/**
 * When a pass whose burst or log ship found the pool full goes on: the turnover of a full queue
 * (`SLOT_WAIT_MS`), as the archive's lane's (`ARCHIVE_BUSY_RETRY_S`). Not a failure.
 */
export const MANIFEST_BUSY_RETRY_S = SLOT_WAIT_MS / 1000;
/**
 * A generation's sizes: a base page's bytes, a part's (`CHUNK_BYTES`, the most the files
 * Worker takes), a burst's. Every lane cuts at these, a test's too, its fixtures sized from
 * them: one burst's cut within a third of the CPU limit, and linear
 * (`guards/backup-cut.test.ts`); an owner of several bursts finished and read back exactly,
 * its row under a row's 2 MB (`export.test.ts`, "a generation at production sizes").
 */
export const GENERATION_SIZES = Object.freeze({
  page: EXPORT_PAGE_BYTES, part: CHUNK_BYTES, gather: GATHER_BYTES });
/** The notice an owner is given, once, when its generation passes `MANIFEST_PARTS`. */
export const MANIFEST_CEILING = "manifest_ceiling";
/** The notice an owner is given, once, when its unshipped log passed `LOG_BYTES`. */
export const MANIFEST_LOG_OVERFLOW = "manifest_log_overflow";
/**
 * The notice an owner is given, once, when a migration ran while a generation was under way:
 * its base and log are of the old schema, so it is given up, never mixed, and
 * a fresh one is begun under the new.
 */
const MANIFEST_SCHEMA = "manifest_schema";
/**
 * The notice an owner is given, once, when one line of its stream (one row, as JSON) is
 * longer than any part may be (`CHUNK_BYTES`): the files Worker takes no such part, so the
 * generation is given up, loudly, and the lane tries again the next night.
 * Unreachable by the schema's bounds (the widest row image, `IMAGE_MAX`, is under a
 * chunk), kept so a later wider column fails loudly.
 */
export const MANIFEST_LINE = "manifest_line";
/**
 * The notice an owner is given, once until one can be restored again, when no generation can
 * be (`restorableAt`): each since the last that could was given up or written while more
 * than `LOG_BYTES` changed, and that one passed `RESTORABLE_LIFE_S` since its first change.
 * Its own mark (`lost`), apart from the give-ups' (`told`), so neither silences the other.
 */
export const MANIFEST_UNRESTORABLE = "manifest_unrestorable";
/** A generation's recorded cursor once its base is read: only its log is left. */
const ENDED = "ended";
const DAY_S = 86_400;
/**
 * How long a generation stands, from the owner's first change since it began (`changed_at`):
 * a day inside `GC_GRACE_S`. Every row and chunk it names that the owner has deleted since
 * went at that change or later, so plain collection reaches no chunk before then, and garbage
 * is never kept longer: deleted data leaves within the 30 days the owner is promised. Past it
 * the generation is not offered or pinned, nor kept, the newest included, and the lane, woken
 * at that time, prunes it; the day is the lane's nightly cadence, so even a missed wake prunes
 * it before then. No later generation can be made restorable instead: one is tried each night
 * after a change, and a generation ages out only while every one since was given up or
 * written while more than `LOG_BYTES` changed.
 */
export const RESTORABLE_LIFE_S = GC_GRACE_S - DAY_S;

/** Recover the whole milliseconds of a capture clock stored as fractional seconds. */
function captureMs(seconds: number): number {
  return Math.round(seconds * 1000);
}

/** The day `at` (seconds) falls in, UTC, as `YYYYMMDD`. */
export function manifestDay(at: number): string {
  return new Date(at * 1000).toISOString().slice(0, 10).replaceAll("-", "");
}

/** The start of `day` (`YYYYMMDD`), UTC, in seconds. */
function dayStart(day: string): number {
  return Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1,
                  Number(day.slice(6, 8))) / 1000;
}

/** The owner's own offset into the night, in seconds. */
export function spread(owner: string): number {
  return sha256(owner).readUInt32BE(0) % MANIFEST_SPREAD_S;
}

/**
 * A burst's lines (its pages' `Lines`, in order) cut into parts of whole lines, each at most
 * `part` bytes, so an export streams them as they are. A line longer than `part` is a part
 * of its own, longer than `part`: past `CHUNK_BYTES` the lane gives such a generation up
 * (`MANIFEST_LINE`), since the files Worker takes no such part. Linear: each line's end
 * is read once and each byte copied once, as slices of its page's buffer, never the part
 * so far again (`guards/backup-cut.test.ts` holds it, and its bytes to the cut it
 * replaced).
 */
export function cutParts(pages: readonly Lines[], part: number): Uint8Array[] {
  const parts: Uint8Array[] = [];
  /** The part so far: slices of its pages' buffers, and their bytes. */
  let runs: Uint8Array[] = [];
  let held = 0;
  const close = () => {
    const out = new Uint8Array(held);
    let at = 0;
    for (const run of runs) {
      out.set(run, at);
      at += run.byteLength;
    }
    parts.push(out);
    runs = [];
    held = 0;
  };
  for (const { bytes, ends } of pages) {
    // This page's run in the part so far starts at `from`; its next line at `start`.
    let from = 0;
    let start = 0;
    for (const end of ends) {
      const sofar = held + start - from;
      if (sofar > 0 && sofar + end - start > part) {
        if (start > from) {
          runs.push(bytes.subarray(from, start));
          held += start - from;
        }
        close();
        from = start;
      }
      start = end;
    }
    if (start > from) {
      runs.push(bytes.subarray(from, start));
      held += start - from;
    }
  }
  if (held > 0) {
    close();
  }
  return parts;
}

/** One generation's row. */
type GenerationRow = {
  readonly gen: string;
  readonly day: string;
  readonly state: "writing" | "done";
  readonly cursor: string | null;
  readonly parts: number;
  readonly part_list: string;
  readonly segments: number;
  readonly segment_list: string;
  readonly bytes: number;
  readonly s: number;
  readonly schema: number;
  readonly e: number | null;
  readonly ended_at: number | null;
  readonly started_at: number;
  readonly finished_at: number | null;
  readonly retry_at: number | null;
  /**
   * What a restore of it stages of its log at its most, in bytes as its segments write it
   * (`changelog.ts`, the capture's peak; a restore's own, for one it adopted). One finished
   * before migration 15 holds its segments' sizes instead, never less.
   */
  readonly staged: number;
  /** Its place in the order generations were begun or adopted (`NEXT_SEQ`). */
  readonly seq: number;
  /**
   * The owner's first change since it began (s), or null while none (`mark`): from then the
   * rows and chunks it names may be deleted from the owner, so it stands `RESTORABLE_LIFE_S`.
   */
  readonly changed_at: number | null;
};

/**
 * A generation's place, after every one kept: generations are ordered by when they were begun
 * or adopted, never by a clock. A clock that reads behind the last generation's start (another
 * machine's, one set back) would sort the new one as older, and its own finish would prune it
 * as superseded, the pinned one kept as the newest.
 */
const NEXT_SEQ = "(SELECT coalesce(max(seq), 0) + 1 FROM owner_backups)";

/** A generation's object an export reads at an index: a part, a segment, its end, or none yet. */
type GenerationObject =
  | { readonly kind: "part"; readonly part: number; readonly sha256: string }
  | { readonly kind: "segment"; readonly a: number; readonly b: number;
      readonly sha256: string }
  | { readonly kind: "end"; readonly line: string }
  | { readonly kind: "pending" };

/** The parts a part list names, in order. */
function partsOf(list: string): { sha256: string; size: number }[] {
  return list === "" ? [] : list.split(",").map((entry) => {
    const [sha256, size] = entry.split(":");
    return { sha256: sha256!, size: Number(size) };
  });
}

/** The segments a segment list names, in order. */
function segmentsOf(list: string): { a: number; b: number; sha256: string; size: number }[] {
  return list === "" ? [] : list.split(",").map((entry) => {
    const [span, sha256, size] = entry.split(":");
    const [a, b] = span!.split("-");
    return { a: Number(a), b: Number(b), sha256: sha256!, size: Number(size) };
  });
}

/**
 * Whether generation `row` is whole at `now`: nothing changed since it began, or the first
 * change was within `RESTORABLE_LIFE_S`. Every row and chunk it names that the owner has since
 * deleted went at that change or later, so plain collection has reached none, and it holds
 * none deleted more than `RESTORABLE_LIFE_S` ago.
 */
function wholeAt(row: GenerationRow, now: number): boolean {
  return row.changed_at === null || row.changed_at > now - RESTORABLE_LIFE_S;
}

/**
 * Whether finished generation `row` can be restored at `now`: whole, what a restore stages of
 * its log within `LOG_BYTES`, and of a schema a restore brings forward (`restore.ts`,
 * `unforwardable`).
 */
function restorableAt(row: GenerationRow, now: number): boolean {
  return row.staged <= LOG_BYTES && wholeAt(row, now) && unforwardable(row.schema) === null;
}

/**
 * Whether finished generation `row` still is the owner at `now`: nothing it holds changed
 * since it began (`changed_at`), and a restore loads it (`restorableAt`). A migration a
 * restore refuses (a non-null `schema.ts` `FORWARD` entry) fails both: the start that applies
 * it marks (`owner-do.ts`), so its age also bounds how long such a generation stands
 * (`wholeAt`); one a restore brings forward changes no exported table and fails neither. An export
 * reuses only such a one (`forExport`), and the lane makes a fresh one while the newest is not
 * (`next`, `#run`).
 */
function currentAt(row: GenerationRow | undefined, now: number): row is GenerationRow {
  return row !== undefined && row.changed_at === null && restorableAt(row, now);
}

/**
 * The finished generation kept behind the newest while the newest cannot be restored: the
 * latest older one that can, so one a restore can load stands while one does; null while the
 * newest can be.
 */
function fallback(done: readonly GenerationRow[], now: number): GenerationRow | null {
  const newest = done.at(-1);
  if (newest === undefined || restorableAt(newest, now)) {
    return null;
  }
  return done.slice(0, -1).reverse().find((row) => restorableAt(row, now)) ?? null;
}

/** What the manifest lane runs on. */
interface BackupParts {
  readonly storage: OwnerStorage;
  /** The write gate's quiet units: this lane's own writes mark nothing changed. */
  readonly write: Write;
  readonly store: ChunkStore;
  /** The change log a generation captures (`changelog.ts`). */
  readonly log: ChangeLog;
  /** The owner's namespace and wrapped key, made on first use (`Files.space`). */
  readonly space: () => Promise<ChunkSpace>;
  readonly owner: () => string;
  /** Whether the object serves its owner yet (its first door ran): none before, nothing to keep. */
  readonly serves: () => boolean;
  /** Whether the owner is being erased: a pass under way stops before its next put. */
  readonly halted: () => boolean;
  /** The generation a restore holds (`restore.ts`), which no prune deletes; null for none. */
  readonly pinned: () => string | null;
  /** In a unit: the owner told something its work reports (`notices.ts`). */
  readonly notice: (type: string, detail: string) => void;
}

export class Backups {
  readonly #parts: BackupParts;
  /** The pass under way, which a second asked meanwhile joins (`run`). */
  #pass: Promise<void> | null = null;

  constructor(parts: BackupParts) {
    this.#parts = parts;
  }

  get #sql(): OwnerStorage["sql"] {
    return this.#parts.storage.sql;
  }

  /** One of this lane's units: quiet, so it marks nothing changed. */
  #write<T>(unit: () => T): Promise<T> {
    return this.#parts.write(unit);
  }

  /**
   * What stops the pass before its next outside write, read after each outside call lands:
   * "halted", an erasure begun (the lane ends, nothing goes on later: the root carries the
   * key), or "passed", the pass's end (what follows is the next pass's); null to go on. A
   * read.
   */
  #stop(until: Deadline): "halted" | "passed" | null {
    return this.#parts.halted() ? "halted" : until.passed() ? "passed" : null;
  }

  /**
   * In a unit that wrote (the write gate's `onChange`, never a quiet unit), or at once where a
   * changed control record is kept (`keepControl`, any unit): the owner changed
   * since each generation that had no change yet began (`changed_at`). Whether this was the
   * first change since one, which sets the job.
   */
  mark(sql: Pick<SqlStorage, "exec">): boolean {
    return sql.exec("UPDATE owner_backups SET changed_at = ? WHERE changed_at IS NULL " +
                      "RETURNING gen", clock()).toArray().length > 0;
  }

  /** When (s) the last generation was begun, given up or not, or null for none. */
  #began(): number | null {
    return this.#sql.exec<{ began_at: number | null }>(
      "SELECT began_at FROM owner_backup_state").one().began_at;
  }

  #rows(): GenerationRow[] {
    return this.#sql.exec<GenerationRow>(
      "SELECT * FROM owner_backups ORDER BY seq, started_at").toArray();
  }

  /** Until when (s) an open export pins generation `gen` from deletion, or null. A read. */
  #pinned(gen: string, now: number): number | null {
    return this.#sql.exec<{ until: number | null }>(
      "SELECT MAX(ends_at) AS until FROM owner_exports WHERE gen = ? AND ends_at > ?", gen, now)
      .one().until;
  }

  /**
   * The superseded generations a prune may delete once no export pins them: no restore's, no
   * fallback. A read.
   */
  #prunable(done: readonly GenerationRow[], now: number): GenerationRow[] {
    const newest = done.at(-1);
    const kept = [newest !== undefined && wholeAt(newest, now) ? newest.gen : null,
                  fallback(done, now)?.gen, this.#parts.pinned()];
    return done.filter((row) => !kept.includes(row.gen));
  }

  /**
   * The prunable generations the prune deletes at `now`: those no export pins, and every one
   * no longer whole, an export's too, so no deleted row outlives `RESTORABLE_LIFE_S` in one.
   * A read.
   */
  #superseded(done: readonly GenerationRow[], now: number): GenerationRow[] {
    return this.#prunable(done, now).filter((row) => this.#pinned(row.gen, now) === null
                                                      || !wholeAt(row, now));
  }

  /** Whether finished generation `gen` can be restored at `now` (`restorableAt`). A read. */
  restorable(gen: string, now: number): boolean {
    const row = this.#rows().find((each) => each.gen === gen && each.state === "done");
    return row !== undefined && restorableAt(row, now);
  }

  /**
   * In a quiet unit: the owner told, and the log written, when none can be restored at `now`
   * once a generation has finished (`lost`, its own mark: 0 from the first finish); told
   * again only once one can be (`#finish`).
   */
  #tellUnrestorable(now: number): void {
    if (this.#rows().some((row) => row.state === "done" && restorableAt(row, now))
        || this.#sql.exec("UPDATE owner_backup_state SET lost = 1 WHERE lost = 0 RETURNING lost")
          .toArray().length === 0) {
      return;
    }
    console.error("no generation of this owner can be restored");
    this.#parts.notice(MANIFEST_UNRESTORABLE, "No recovery copy of your data can be restored " +
      "right now: no recent copy could be written whole, or each was taken while more than " +
      `${LOG_BYTES / 2 ** 20} MB of your data changed, more than a restore takes. Your data is ` +
      "intact; export it to keep a copy. A new copy is tried each night.");
  }

  /**
   * The generations kept at `now`, oldest first: the one being written, the newest finished,
   * each an open export pins, the one a restore holds and the fallback. A read.
   */
  #retained(rows: readonly GenerationRow[], now: number): GenerationRow[] {
    const gone = this.#superseded(rows.filter((row) => row.state === "done"), now)
      .map((row) => row.gen);
    return rows.filter((row) => !gone.includes(row.gen));
  }

  /**
   * When (s) the oldest generation kept at `now` began, while one finished or began within
   * `MANIFEST_PROTECT_S`; else null. A kept generation names only chunks live when it began or
   * since, so garbage let go after this is never collected early (`files.ts`). A read.
   */
  protectsSince(now: number): number | null {
    const rows = this.#rows();
    if (Math.max(...rows.map((row) => row.finished_at ?? row.started_at))
          < now - MANIFEST_PROTECT_S) {
      return null;
    }
    return Math.min(...this.#retained(rows, now).map((row) => row.started_at));
  }

  /** The finished generations, oldest first. A read. */
  manifests(): { gen: string; day: string; parts: number; segments: number;
                 started_at: number; finished_at: number }[] {
    return this.#rows().filter((row) => row.state === "done").map((row) => ({
      gen: row.gen, day: row.day, parts: row.parts, segments: row.segments,
      started_at: row.started_at, finished_at: row.finished_at! }));
  }

  /** When the lane next has work, in seconds, never before `now`; null before any owner. */
  next(now: number): number | null {
    if (!this.#parts.serves()) {
      return null;
    }
    const rows = this.#rows();
    const retry = (at: number | null) => Math.max(now, at ?? now);
    const writing = rows.find((row) => row.state === "writing");
    if (writing !== undefined) {
      return retry(writing.retry_at);
    }
    const done = rows.filter((row) => row.state === "done");
    // A prunable generation goes once no export pins it (`#superseded`); a kept one once it is
    // no longer whole.
    const older = this.#prunable(done, now)
      .map((row) => wholeAt(row, now) ? this.#pinned(row.gen, now) ?? now : now);
    const ends = done.filter((row) => row.changed_at !== null)
      .map((row) => row.changed_at! + RESTORABLE_LIFE_S);
    // The night after the later of the newest's day and the last begun's, so one given up is
    // tried the next night, not at once.
    const began = this.#began();
    const day = [done.at(-1)?.day ?? manifestDay(now), began === null ? "" : manifestDay(began)]
      .sort().at(-1)!;
    const nightly = currentAt(done.at(-1), now) ? null
      : Math.max(now, dayStart(day) + DAY_S + spread(this.#parts.owner()));
    const { sweep, sweep_retry: sweepRetry } = this.#sweepState();
    const swept = sweep > 0 ? sweepRetry ?? now : null;
    const times = [...older, ...ends, nightly, swept].filter((at): at is number => at !== null)
      .map(retry);
    return times.length === 0 ? null : Math.min(...times);
  }

  /**
   * In a quiet unit: the generation an export at `now` reads: the one running, at the object's
   * schema (`#writing`); else the newest finished, while it still is the owner (`currentAt`);
   * else a new one begun now.
   */
  forExport(now: number): string {
    const writing = this.#writing(now);
    if (writing !== undefined) {
      return writing.gen;
    }
    const newest = this.#rows().filter((row) => row.state === "done").at(-1);
    return currentAt(newest, now) ? newest.gen : this.#open(now);
  }

  /**
   * The object of generation `gen` at `index` as it now stands: a base part once recorded,
   * a log segment once the base is read and the segment recorded, then its end once it is
   * done; `pending` until then. For a finished generation its root's lists (`root`). A read.
   */
  object(gen: string, index: number,
         root: { parts: readonly { sha256: string }[];
                 segments: readonly { a: number; b: number; sha256: string }[] } | null):
      GenerationObject | null {
    const row = this.#rows().find((each) => each.gen === gen);
    if (row === undefined) {
      return null;
    }
    const parts = row.state === "done" ? root?.parts ?? [] : partsOf(row.part_list);
    const segments = (row.state === "done" ? root?.segments ?? [] : segmentsOf(row.segment_list))
      .filter((segment) => row.e === null || segment.b <= row.e);
    if (index < parts.length) {
      return { kind: "part", part: index, sha256: parts[index]!.sha256 };
    }
    if (row.cursor !== ENDED) {
      return { kind: "pending" };
    }
    const at = index - parts.length;
    if (at < segments.length) {
      const { a, b, sha256 } = segments[at]!;
      return { kind: "segment", a, b, sha256 };
    }
    return row.state === "done" && at === segments.length
      ? { kind: "end", line: endLine(captureMs(row.ended_at!), row.e!) }
      : row.state === "done" ? null : { kind: "pending" };
  }

  /**
   * In a unit: the generation a restore read this object from (`restore.ts`), recorded as its
   * newest finished one, as its root lists it, with what the restore staged of its log at its
   * most (`staged`) and its own schema (its header's, which may be older than the object's):
   * kept, read by an export, and superseded by the next one as any is.
   */
  adopt(root: ManifestRoot, staged: number, schema: number): void {
    const at = root.at / 1000;
    this.#sql.exec(
      "INSERT INTO owner_backups (gen, day, state, cursor, parts, part_list, segments, " +
        "segment_list, bytes, s, schema, e, ended_at, started_at, finished_at, staged, seq) " +
        `VALUES (?, ?, 'done', ?, ?, '', ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ${NEXT_SEQ})`, root.gen,
      manifestDay(at), ENDED, root.parts.length, root.segments.length,
      [...root.parts, ...root.segments].reduce((sum, object) => sum + object.size, 0), root.s,
      schema, root.e, at, at, at, staged);
    // A generation finished here: from now on, none restorable is told (`#tellUnrestorable`).
    this.#sql.exec("UPDATE owner_backup_state SET lost = coalesce(lost, 0)");
    // Its namespace holds every generation the object had before it was lost or wiped, and
    // the one the restore's pin wrote: none named once the restore is done.
    this.#owe();
  }

  /** Whether generation `gen` is finished (its root holds its lists). A read. */
  finished(gen: string): boolean {
    return this.#rows().some((row) => row.gen === gen && row.state === "done");
  }

  /** Whether generation `gen` is kept: being written or finished, not given up. A read. */
  kept(gen: string): boolean {
    return this.#rows().some((row) => row.gen === gen);
  }

  /** The generation being written, or null. A read. */
  writing(): string | null {
    return this.#rows().find((row) => row.state === "writing")?.gen ?? null;
  }

  /**
   * One pass: the rows of generations no longer kept deleted and any sweep owed made, then the
   * one due begun or carried on, until `until` has passed, after which nothing new begins
   * (`#run` opens none, and each step gives the next leave only with time left). One it did
   * not finish goes on `MANIFEST_CONTINUE_S` later; an R2 call that fails backs the lane off
   * in its row (`MANIFEST_RETRY_S`); the pass itself completes. One at a time: a pass asked
   * while one runs (the lane's, or a restore's pin carrying its fresh generation) joins it.
   */
  run(now: number, until: Deadline): Promise<void> {
    this.#pass ??= this.#run(now, until).finally(() => {
      this.#pass = null;
    });
    return this.#pass;
  }

  async #run(now: number, until: Deadline): Promise<void> {
    try {
      await this.#write(() => this.#prune(clock()));
      if (!await this.#sweep(until)) {
        return;
      }
      const due = this.next(now);
      let writing = this.#rows().find((row) => row.state === "writing");
      const newest = this.#rows().filter((row) => row.state === "done").at(-1);
      // Nothing new begins once the pass has ended: tonight's generation is the next pass's.
      if (writing === undefined && due !== null && now >= due && !currentAt(newest, now)
          && !until.passed()) {
        const gen = await this.#write(() => this.#open(clock()));
        writing = this.#rows().find((row) => row.gen === gen);
      }
      if (writing !== undefined && !await this.#carry(writing, until)) {
        await this.#later(MANIFEST_CONTINUE_S);
      }
    } catch (error) {
      if (isSlotBusy(error)) {
        // A burst or a segment's ship found the pool full: nothing of it was read or put; it
        // goes on once units turn over, never counted a failure.
        await this.#later(MANIFEST_BUSY_RETRY_S);
        return;
      }
      // An R2 call that failed, kept in the rows: the lane comes back after its retry.
      console.error("the generation's pass failed; it is tried again later");
      await this.#later(MANIFEST_RETRY_S);
    } finally {
      // After what the pass did, so a give-up's own notice, the more telling one, comes first.
      if (!this.#parts.halted()) {
        await this.#write(() => this.#tellUnrestorable(clock()));
      }
    }
  }

  /**
   * The generation under way, whichever the pass ended on (`#carry` may have begun it in place
   * of the one it was given, `#writing`), goes on `seconds` from now (`retry_at`, `next`).
   */
  async #later(seconds: number): Promise<void> {
    await this.#write(() => this.#sql.exec(
      "UPDATE owner_backups SET retry_at = ? WHERE state = 'writing'", clock() + seconds));
  }

  /**
   * In a quiet unit: the row of every generation not kept at `now` (`#retained`) deleted, and a
   * sweep owed for its objects; the generations kept, the only ones whose objects R2 keeps
   * (`#sweep`).
   */
  #prune(now: number): string[] {
    const rows = this.#rows();
    const kept = this.#retained(rows, now);
    const gone = rows.filter((row) => !kept.includes(row));
    if (gone.length > 0) {
      this.#parts.storage.transactionSync(() => {
        for (const row of gone) {
          this.#sql.exec("DELETE FROM owner_backups WHERE gen = ?", row.gen);
        }
        this.#owe();
      });
    }
    return kept.map((row) => row.gen);
  }

  /** In a unit: a sweep owed, for objects in R2 of a generation no longer named. */
  #owe(): void {
    this.#sql.exec("UPDATE owner_backup_state SET sweep = sweep + 1");
  }

  /** The sweeps owed (0 for none) and when a failed one is tried again. A read. */
  #sweepState(): { sweep: number; sweep_retry: number | null } {
    return this.#sql.exec<{ sweep: number; sweep_retry: number | null }>(
      "SELECT sweep, sweep_retry FROM owner_backup_state").one();
  }

  /**
   * The sweep owed, unless one failed and its retry is not yet due: the owner's namespace's
   * generations listed a page at a time (`sweepManifests`), and every object of a generation
   * the object does not name deleted, root first, the names read afresh, after a prune, for
   * each page. Then the sweeps owed are settled, unless another was owed meanwhile (a prune
   * between pages), which the next pass sweeps for from the start. An R2 call that fails backs
   * the sweep off in its row (`sweep_retry`). None is made while a restore holds the owner,
   * the names read in the unit that asks: its wipe deletes every row, and only its record
   * names what it restores from. Whether the pass goes on: false when it ran out of time or
   * the lane halted, the sweep still owed.
   */
  async #sweep(until: Deadline): Promise<boolean> {
    const { sweep: owed, sweep_retry: retry } = this.#sweepState();
    if (owed === 0 || (retry !== null && retry > clock()) || this.#parts.pinned() !== null) {
      return true;
    }
    const { ns } = await this.#parts.space();
    let cursor: string | null = null;
    do {
      if (this.#stop(until) !== null) {
        return false;
      }
      const names = await this.#write(() => this.#parts.pinned() === null
        ? this.#prune(clock()) : null);
      if (names === null) {
        return true;  // a hold begun since: owed still, made once the restore is done
      }
      try {
        ({ cursor } = await this.#parts.store.sweepManifests(ns, names, cursor));
      } catch {
        console.error("the sweep of generations no longer named failed; it is tried again later");
        await this.#write(() => this.#sql.exec("UPDATE owner_backup_state SET sweep_retry = ?",
                                               clock() + MANIFEST_RETRY_S));
        return true;
      }
    } while (cursor !== null);
    await this.#write(() => this.#sql.exec(
      "UPDATE owner_backup_state SET sweep = 0, sweep_retry = NULL WHERE sweep = ?", owed));
    return true;
  }

  /**
   * In a quiet unit: a new generation begun at `now`, whatever the owner's change since the
   * last; its id. A restore's pin's (`restore.ts`), which needs one begun after its hold.
   */
  begin(now: number): string {
    return this.#open(now);
  }

  /** In a unit: a new generation begun at `now`, its capture on; its id. */
  #open(now: number): string {
    const gen = randomHex(8);
    this.#sql.exec("UPDATE owner_backup_state SET began_at = ?", now);
    const s = this.#parts.log.begin(gen);
    this.#sql.exec(
      "INSERT INTO owner_backups (gen, day, state, cursor, parts, part_list, bytes, s, " +
        `schema, started_at, seq) VALUES (?, ?, 'writing', NULL, 0, '', 0, ?, ?, ?, ${NEXT_SEQ})`,
      gen,
      manifestDay(now), s, MIGRATIONS.length, now);
    return gen;
  }

  /** `#giveUp`, in a unit of its own. */
  async #abandon(row: GenerationRow, why: string | null): Promise<void> {
    await this.#write(() => this.#giveUp(row, why));
  }

  /**
   * In a unit: the generation of `row` given up (past `MANIFEST_PARTS`, its log past
   * `LOG_BYTES`, a migration while it ran, or its capture lost): its row and its log gone, a
   * sweep owed for its objects, and the owner told once (`why`, unless null) until one is
   * written again. The newest still lacks what it would have held, so the lane tries the next
   * night, or at once after a migration, which begins a fresh one (`#writing`).
   */
  #giveUp(row: GenerationRow, why: string | null): void {
    console.error(`a generation was given up (${why ?? "its capture was lost"})`);
    this.#parts.storage.transactionSync(() => {
      this.#sql.exec("DELETE FROM owner_backups WHERE gen = ?", row.gen);
      this.#owe();
      if (this.#parts.log.state().gen === row.gen) {
        this.#parts.log.stop();
      }
      if (why !== null && this.#sql.exec(
            "UPDATE owner_backup_state SET told = 1 WHERE told = 0 RETURNING told")
            .toArray().length > 0) {
        this.#parts.notice(why, why === MANIFEST_CEILING
          ? `The nightly recovery copy of your data passed its ${MANIFEST_PARTS} parts and ` +
            "was not written. Your data is intact; export it to keep a copy."
          : why === MANIFEST_LINE
          ? "The nightly recovery copy of your data was not written: one of your records is " +
            "too large for one part of it. Your data is intact; it is tried again the next " +
            "night."
          : why === MANIFEST_SCHEMA
          ? "The recovery copy of your data under way was begun again: an update changed how " +
            "your data is stored while it ran. Your data is intact."
          : "The nightly recovery copy of your data could not be written: storage was " +
            "unavailable for too long while it ran. Your data is intact; it is tried again " +
            "the next night.");
      }
    });
  }

  /**
   * In a unit: the generation under way at `now`, as its writer carries it on and a new reader
   * binds to it; undefined while none is. One begun before a migration is the old schema's in
   * its base and log, so the writer would give it up: it is given up here, loudly
   * (`MANIFEST_SCHEMA`), and a fresh one begun under the new, in this one unit, so no reader
   * binds to it or comes between. A reader already bound to a finished generation keeps it
   * (`openExports.named`); one bound to the generation given up here is refused, told to
   * begin again ("this export is not open"), as its row is gone.
   */
  #writing(now: number): GenerationRow | undefined {
    const row = this.#rows().find((each) => each.state === "writing");
    if (row === undefined || row.schema === MIGRATIONS.length) {
      return row;
    }
    this.#giveUp(row, MANIFEST_SCHEMA);
    const gen = this.#open(now);
    return this.#rows().find((each) => each.gen === gen)!;
  }

  /**
   * The generation finished: its tail (segments past E) deleted, its root put naming the
   * segments through E, its row done (its lists in the root) with what a restore stages of its
   * log (the capture's peak), its log gone; from here on none restorable is told (`lost`, 0
   * while this one can be restored). Null once it is; else what stopped it after its tail's
   * delete landed (`#stop`): no root is put, and after "passed" the next pass deletes the tail
   * its row still lists again, then puts it.
   */
  async #finish(ns: string, key: string, gen: string,
                until: Deadline): Promise<"halted" | "passed" | null> {
    const row = this.#rows().find((each) => each.gen === gen)!;
    const segments = segmentsOf(row.segment_list);
    const tail = segments.filter((segment) => segment.b > row.e!);
    if (tail.length > 0) {
      await this.#parts.store.deleteSegments(ns, gen, tail);  // no root is put yet
      const stop = this.#stop(until);
      if (stop !== null) {
        return stop;
      }
    }
    const logged = segments.filter((segment) => segment.b <= row.e!);
    await this.#parts.store.putManifestRoot(ns, key, gen, partsOf(row.part_list), logged,
                                            { s: row.s, e: row.e! });
    await this.#write(() => this.#parts.storage.transactionSync(() => {
      const now = clock();
      this.#sql.exec("UPDATE owner_backups SET state = 'done', finished_at = ?, part_list = " +
                       "'', segment_list = '', staged = ? WHERE gen = ?", now,
                     this.#parts.log.state().peak, gen);
      const done = this.#rows().find((each) => each.gen === gen)!;
      this.#sql.exec("UPDATE owner_backup_state SET told = 0, lost = CASE WHEN ? THEN 0 " +
                       "ELSE coalesce(lost, 0) END", restorableAt(done, now) ? 1 : 0);
      this.#parts.log.stop();
    }));
    return null;
  }

  /**
   * Ship the generation's log through `through`, a segment at a time, until it is or the pass
   * ends: each pending segment recorded, put, then acknowledged with its list's entry. No
   * segment spans `cut` (E, once fixed): those past it are the tail, which only a base read
   * again after a crash needs, and which the root never names. Null once every seq through
   * `through` is shipped and the pass goes on; else what stopped it before a segment or after
   * the last landed (`#stop`: a segment that lands at the pass's end is kept, and what follows
   * is the next pass's), or "ceiling" once past `MANIFEST_PARTS`. Each segment built and put
   * holding `SHIP_UNITS` of the pool, now or refused `busy` (the lane goes on after
   * `MANIFEST_BUSY_RETRY_S`); never inside a burst, which holds its parts meanwhile.
   */
  async #ship(ns: string, key: string, row: GenerationRow, through: number, until: Deadline,
              cut: number | null = null): Promise<"halted" | "passed" | "ceiling" | null> {
    const log = this.#parts.log;
    while (log.state().shipped < through) {
      const stop = this.#stop(until);
      if (stop !== null) {
        return stop;
      }
      const at = this.#rows().find((each) => each.gen === row.gen)!;
      if (at.parts + at.segments + 1 > MANIFEST_PARTS) {
        return "ceiling";
      }
      if (!await this.#shipOne(ns, key, row, through, cut)) {
        break;  // nothing left to ship through `through`
      }
    }
    return this.#stop(until);
  }

  /**
   * One segment of the log shipped (`#ship`), in a frame of its own, so its bytes are let go
   * before the next is built (held in `#ship`'s frame, segment N's bytes stood beside
   * segment N+1's build): its units taken now or refused `busy` (before `pending`
   * sizes it, which writes each candidate line once), then sized, built, put and
   * acknowledged with its list's entry. Whether one was shipped (false: none was pending).
   */
  async #shipOne(ns: string, key: string, row: GenerationRow, through: number,
                 cut: number | null): Promise<boolean> {
    const log = this.#parts.log;
    const shipped = log.state().shipped;
    const slot = await unitsNow((signal) => ownerSlots().acquire(SHIP_UNITS, "", signal));
    try {
      const span = await this.#write(() => log.pending(
        cut !== null && shipped < cut ? Math.min(through, cut) : through));
      if (span === null) {
        return false;
      }
      const bytes = await this.#segment(span.a, span.b, SHIP_UNITS);
      const put = await this.#parts.store.putManifestSegment(ns, key, row.gen, span.a, span.b,
                                                             bytes);
      const entry = `${span.a}-${span.b}:${put.sha256}:${put.size}`;
      await this.#write(() => this.#parts.storage.transactionSync(() => {
        this.#sql.exec(
          "UPDATE owner_backups SET segments = segments + 1, bytes = bytes + ?, " +
            "segment_list = segment_list || CASE WHEN segment_list = '' THEN '' ELSE ',' " +
            "END || ? WHERE gen = ?", put.size, entry, row.gen);
        log.acknowledge(span.b);
      }));
      return true;
    } finally {
      slot.release();
    }
  }

  /**
   * A log segment's bytes (`ChangeLog.segment`: one buffer, never its lines held), the memory
   * leg sampling it at its widest row's encode and built (`units`, the hold it is built in).
   */
  async #segment(a: number, b: number, units: number): Promise<Uint8Array> {
    const pool = ownerSlots();
    const observe = pool.observe;
    const bytes = await this.#parts.log.segment(a, b, observe === null ? undefined
      : () => observe(units));
    if (observe !== null) {
      await observe(units);
    }
    return bytes;
  }

  /**
   * One base page from `cursor`, read in a unit of its own (the unit that reads the last
   * fixes E, the log's last seq then) and encoded outside it (`encodeLines`), in a frame of
   * its own so its text is let go once encoded; the memory leg samples it encoded, its text
   * and its bytes both in hand.
   */
  async #page(at: GenerationRow, cursor: string | null):
      Promise<{ lines: Lines[]; next: Cursor | null; last: number | null; at: number }> {
    const log = this.#parts.log;
    const page = await this.#write(() => {
      const read = readPage(this.#sql, decodeCursor(cursor),
                            { schema: MIGRATIONS.length, owner: this.#parts.owner(),
                              at: captureMs(at.started_at), gen: at.gen, s: at.s },
                            Number.MAX_SAFE_INTEGER, GENERATION_SIZES.page);
      return { read, last: read.next === null ? log.state().last : null, at: clockMs() };
    });
    const encoded = encodeLines(page.read.lines);
    const pool = ownerSlots();
    if (pool.observe !== null) {
      await pool.observe(BURST_UNITS);
      if (page.read.lines.length === 0 && encoded.bytes.byteLength > 0) {
        throw new Error("a page's bytes without its lines");  // its text held to here
      }
    }
    return { lines: [encoded, encodeLines(page.read.chunks.map(chunkLine))],
             next: page.read.next, last: page.last, at: page.at };
  }

  /**
   * The generation of `row` carried on until it finishes or the pass does: base bursts, each
   * followed by shipping the log so far. Whether it ended (finished, given up, or halted), so
   * a pass that did not finish backs off. A step stopped (`#stop`) goes back to the loop's
   * top, the one place that answers it, the halt before the pass's end.
   */
  async #carry(row: GenerationRow, until: Deadline): Promise<boolean> {
    const { ns, key } = await this.#parts.space();
    const log = this.#parts.log;
    if (row.schema !== MIGRATIONS.length) {
      // A migration ran while it was under way: given up, and a fresh one begun, in one unit.
      return this.#carry((await this.#write(() => this.#writing(clock())))!, until);
    }
    if (log.state().gen !== row.gen) {
      await this.#abandon(row, null);  // a generation whose capture is not its own
      return true;
    }
    for (;;) {
      const stop = this.#stop(until);
      if (stop !== null) {
        return stop === "halted";  // an erasure ends the lane; the pass's end backs off
      }
      if (log.state().overflow === 1) {
        await this.#abandon(row, MANIFEST_LOG_OVERFLOW);
        return true;
      }
      const at = this.#rows().find((each) => each.gen === row.gen)!;
      if (at.cursor === ENDED) {
        const shipped = await this.#ship(ns, key, at, at.e!, until);
        if (shipped === "ceiling") {
          await this.#abandon(at, MANIFEST_CEILING);
          return true;
        }
        if (shipped !== null || await this.#finish(ns, key, at.gen, until) !== null) {
          continue;  // stopped: the loop's top answers it
        }
        // What it supersedes goes in the same pass.
        await this.#write(() => this.#prune(clock()));
        await this.#sweep(until);
        return true;
      }
      // The log so far first: what a pass that ended mid-burst, and the wait for the next,
      // left unshipped never waits on another burst too.
      const first = await this.#ship(ns, key, at, log.state().last, until);
      if (first === "ceiling") {
        await this.#abandon(at, MANIFEST_CEILING);
        return true;
      }
      if (first !== null) {
        continue;  // stopped: no burst begins
      }
      // A burst of whole base pages, its parts put and recorded (`#burst`), in a frame of
      // its own, so nothing of it is live once its log ships.
      const burst = await this.#burst(ns, key, at);
      if (burst === "ended") {
        return true;
      }
      const e = burst.e;
      // And the log written while the burst's parts were put and recorded, before the next
      // burst, each segment under its own hold (cut at E once fixed).
      if (await this.#ship(ns, key, at, log.state().last, until, e) === "ceiling") {
        await this.#abandon(at, MANIFEST_CEILING);
        return true;
      }
    }
  }

  /**
   * One burst of generation `at`: whole base pages, each read in a unit of its own, with no
   * outside call between them (the unit that reads the last fixes E, the log's last seq
   * then), cut into parts, put, and recorded. Each page's lines encoded once, into one
   * buffer, as its parts will hold them: the burst bounded by their bytes. Its units of the
   * pool taken first, now or refused `busy` (nothing read yet: the lane goes on after
   * `MANIFEST_BUSY_RETRY_S`), and held to its parts' record, its pages and parts in hand
   * throughout. A frame of its own, so all it held is let go before the log ships. E if
   * the base is read, or "ended" (given up or halted).
   */
  async #burst(ns: string, key: string, at: GenerationRow):
      Promise<{ e: number | null } | "ended"> {
    const log = this.#parts.log;
    let e: number | null = null;
    const pool = ownerSlots();
    const slot = await unitsNow((signal) => pool.acquire(BURST_UNITS, "", signal));
    try {
      const lines: Lines[] = [];
      let size = 0;
      let next: string | null = at.cursor;
      let endedAt = 0;
      while (size < GENERATION_SIZES.gather) {
        const page = await this.#page(at, next);
        for (const each of page.lines) {
          lines.push(each);
          size += each.bytes.byteLength;
        }
        if (page.next === null) {
          e = page.last;
          endedAt = page.at;
          break;
        }
        next = encodeCursor(page.next);
      }
      // Parts of whole lines, at most a chunk each, so an export streams them as they are.
      const parts = cutParts(lines, GENERATION_SIZES.part);
      // The pages let go once cut: the parts hold their bytes from here on (the memory
      // leg samples the cut, the pages and parts both in hand).
      if (pool.observe !== null) {
        await pool.observe(BURST_UNITS);
      }
      lines.length = 0;
      if (parts.some((bytes) => bytes.byteLength > CHUNK_BYTES)) {
        await this.#abandon(at, MANIFEST_LINE);
        return "ended";
      }
      if (at.parts + at.segments + parts.length > MANIFEST_PARTS) {
        await this.#abandon(at, MANIFEST_CEILING);
        return "ended";
      }
      const written: { sha256: string; size: number }[] = [];
      for (const bytes of parts) {
        if (this.#parts.halted()) {
          return "ended";
        }
        // No segment is built between them: the log a burst's puts leave is shipped once
        // its parts are recorded and let go, under its own hold, so a burst
        // never holds its parts and a segment's build at once.
        written.push(await this.#parts.store.putManifestPart(ns, key, at.gen,
                                                             at.parts + written.length, bytes));
      }
      const added = written.map((put) => `${put.sha256}:${put.size}`).join(",");
      await this.#write(() => this.#parts.storage.transactionSync(() => {
        this.#sql.exec(
          "UPDATE owner_backups SET cursor = ?, parts = ?, bytes = bytes + ?, retry_at = NULL, " +
            "part_list = part_list || CASE WHEN part_list = '' OR ? = '' THEN '' ELSE ',' END " +
            "|| ? WHERE gen = ? AND parts = ?",
          e === null ? next : ENDED, at.parts + written.length,
          written.reduce((sum, put) => sum + put.size, 0), added, added, at.gen, at.parts);
        if (e !== null) {
          // The base's last page is held: E stands, and capture stops.
          this.#sql.exec("UPDATE owner_backups SET e = ?, ended_at = ? WHERE gen = ?", e,
                         endedAt / 1000, at.gen);
          log.end(e);
        }
      }));
      parts.length = 0;  // recorded: let go before the log ships
      if (pool.observe !== null) {
        await pool.observe(BURST_UNITS);
      }
    } finally {
      slot.release();
    }
    return { e };
  }
}

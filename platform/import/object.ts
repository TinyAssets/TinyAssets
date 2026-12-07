/**
 * The owner's object as the cutover's import writes it, over a new object's storage with the
 * owner's own schema (the job's memory, `sqlite.ts`): the files plane (`Files`), the bodies'
 * placement (`Bodies`) and the collections (`Collections`) over it, and the owner's rows and
 * tree written through them as the import doors write them (`owner/src/import.ts`), at the
 * tier's storage: each collection row, its body placed past `PLACE_BYTES` (begun, its chunks
 * reported stored, adopted by the row's write); then each folder made, each small file written
 * inline, each larger one begun, its chunks reported stored and committed, every one the
 * owner's. The doors' test writes one tree both ways and holds the two objects' counters equal
 * (`owner/test/import.test.ts`), so a change to the doors' writes this does not follow fails.
 *
 * So what the import takes of the file index (a placed body's content and chunks are charged
 * in it too), and the refusal at its ceiling (`file_index_full`, at `INDEX_BYTES`), are the
 * object's own: the schema's triggers charge every row a write makes, `Files` holds each
 * change to the ceiling, and nothing in the importer counts the charge or copies it
 * (`shapes-census.md`). The first refusal ends the writes, as it would end the window's; what
 * the object holds by then is the measure.
 *
 * No byte reaches a bucket: these writes record chunks as rows, and the chunk store the
 * files plane is handed here refuses every call, so a path that would reach one fails loudly.
 */
import type { ChunkStore } from "../contract/src/files";
import { FILE_DEFAULTS } from "../contract/src/file-defaults";
import { IMPORT_HISTORY_OP, type Row } from "../contract/src/import-message";
import { Refusal, type RefusalCode } from "../contract/src/refusal";
import { OWNER } from "../owner/src/authority";
import { Bodies } from "../owner/src/bodies";
import { Collections } from "../owner/src/collections";
import { FILE_INDEX_FULL, Files } from "../owner/src/files";
import type { OwnerStorage } from "../owner/src/gate";
import { STORAGE_FULL } from "../owner/src/storage-full";

import type { Code } from "./survey";

/** What the object made of the owner's tree. */
export interface Written {
  /** The file index's charge, in bytes: the object's own counter (`Files.usage`). */
  readonly index_bytes: number;
  /**
   * The bytes the tier's storage holds the owner to: the object's own counter (`Files.usage`),
   * its chunks, its inline contents and its rows' inline bodies, each history entry's too.
   */
  readonly stored: number;
  /** How many of the tree's writes the object took, of how many it was handed. */
  readonly written: number;
  readonly writes: number;
  /** The object's refusal that ended the writes, as the census names it, or null for none. */
  readonly refused: Wall | null;
}

/**
 * The object's two walls a write of the tree meets, each as the census's problem: its file
 * index's ceiling, and the tier's storage. Any other refusal is a fault of the census's own.
 */
const WALLS = Object.freeze({
  [FILE_INDEX_FULL]: "over_file_index", [STORAGE_FULL]: "over_storage",
} as const satisfies Partial<Record<RefusalCode, Code>>);
type Wall = (typeof WALLS)[keyof typeof WALLS];

/** The chunk store of an object no byte reaches: every call refused loudly. */
const NO_BUCKET = new Proxy({} as ChunkStore, {
  get: (_target, method) => () => {
    throw new Error(`the census's object reaches no bucket (${String(method)})`);
  },
});

/** A file's content as the import hands it: its bytes inline, or its size and its chunks. */
export type Body = { readonly inline: Uint8Array }
  | { readonly size: number; readonly chunks: readonly string[] };

/**
 * A new owner object over `store`, that the rows and the tree are written into, each as it is
 * made (`build.ts`); then what it holds (`written`).
 */
export class OwnerObject {
  /** The owner the object is named for: its rows' owner and caller, as the import's binding. */
  readonly #owner: string;
  readonly #files: Files;
  readonly #bodies: Bodies;
  readonly #collections: Collections;
  #writes = 0;
  #written = 0;
  #refused: Written["refused"] = null;

  /**
   * The object of `owner` (its principal), its storage the tier's figure (`storage`), as the
   * import's binding carries them, over a new object's `store`.
   */
  constructor(owner: string, storage: number, store: OwnerStorage) {
    const write = <T>(unit: () => T) => Promise.resolve(unit());
    this.#owner = owner;
    this.#files = new Files(store, NO_BUCKET, () => ({ ...FILE_DEFAULTS, max_bytes: storage }),
                            write, () => new Refusal(STORAGE_FULL), () => [], () => null);
    this.#bodies = new Bodies(this.#files, store, write);
    this.#collections = new Collections(store, this.#bodies.adopt, () => FILE_DEFAULTS);
  }

  /** One write, unless the object refused an earlier one; its two walls end the writes. */
  #write(act: () => void): void {
    this.#writes += 1;
    if (this.#refused !== null) {
      return;
    }
    try {
      act();
      this.#written += 1;
    } catch (error) {
      const wall = error instanceof Refusal && Object.hasOwn(WALLS, error.code)
        ? WALLS[error.code as keyof typeof WALLS] : null;
      if (wall === null) {
        throw error;
      }
      this.#refused = wall;
    }
  }

  /**
   * A collection row, as `importRows` writes it through the bodies' placement: a body past
   * `PLACE_BYTES` begun as the owner's upload, its chunks reported stored (where the window
   * sends them to `FILES`), adopted by the row's write, held to the storage, and its upload
   * released after, whatever the write did.
   */
  row(row: Extract<Row, { kind: "collection" }>): void {
    this.#write(() => {
      const placing = this.#bodies.begin(row.body, OWNER);
      if (placing !== null && placing.missing.length > 0) {
        this.#files.stored(placing.intent_id, placing.missing);
      }
      const placed = placing === null ? null
        : { intent_id: placing.intent_id, chunks: placing.chunks, bytes: placing.bytes };
      try {
        this.#files.held(OWNER, () => this.#collections.write(
          this.#owner, this.#owner, row.collection, row.row_id, row.body, "", row.private === 1,
          IMPORT_HISTORY_OP, placed, OWNER));
      } finally {
        if (placed !== null) {
          this.#files.abort(placed.intent_id);
        }
      }
    });
  }

  /** A folder, made where none is (a file's write makes its parents). */
  dir(path: string): void {
    this.#write(() => {
      if (this.#files.stat(path)?.kind !== "dir") {
        this.#files.mkdir(path, { expected: "", parents: true, writer: OWNER });
      }
    });
  }

  /**
   * A file, with its mode and its mtime from the old stack: written inline, or chunked, begun,
   * its chunks reported stored and committed, as the import doors take it.
   */
  file(path: string, mode: 0 | 1, mtime: number, body: Body): void {
    this.#write(() => {
      const options = { expected: "", mode, writer: OWNER, mtime_ms: mtime };
      if ("inline" in body) {
        this.#files.writeSmall(path, body.inline, options);
        return;
      }
      const begun = this.#files.begin(body.size, body.chunks, OWNER);
      if (begun.missing.length > 0) {
        this.#files.stored(begun.intent_id, begun.missing);
      }
      this.#files.commit(begun.intent_id, path, { ...options, parents: true });
    });
  }

  /** What the object holds of the writes. */
  written(): Written {
    const usage = this.#files.usage();
    return { index_bytes: usage.manifest_bytes, stored: usage.stored, written: this.#written,
             writes: this.#writes, refused: this.#refused };
  }
}

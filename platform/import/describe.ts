/**
 * What the census's report may say of what it refuses (`census-host-read.md`): each entry and
 * unknown center by its name's kind, what it is, its size and its age, and each orphan row by
 * its actor's kind, in words from closed lists alone. So the operator settles each from the
 * job's log (`platform/deploy/checklist.md`) with no read on the host. No path, no content and
 * no name an owner may have chosen is in a shape, a rule's included: only words, counts,
 * buckets, and the one platform name a refused entry's name is made from (`published`, which
 * the census prints anyway). The per-owner table on the host keeps where each one is.
 */
import { lstatSync, readdirSync } from "node:fs";

import { isStore, nameText, openStore, storeRefused, systemError, tablesOf } from "./backup";
import {
  CENTER, CENTER_NAME, type Level, madeFrom, ownerRuled, published, PYTHON_TEMPORARY, ruleOf,
  SESSIONS, TABLED_STORES,
} from "./rules";

const KIB = 1024;
const MIB = KIB * 1024;
const GIB = MIB * 1024;
const DAY = 86_400_000;

function bytes(n: number): string {
  return n === 0 ? "0 bytes" : n < KIB ? "under 1 KiB" : n < MIB ? "1 KiB to 1 MiB"
    : n < GIB ? "1 MiB to 1 GiB" : "1 GiB or more";
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** `mtime` (ms) against the backup's stamp (`backupTime`). */
function age(mtime: number, backup: number): string {
  const before = backup - mtime;
  return before < 0 ? "written after the backup's stamp"
    : before < DAY ? "written within a day before the backup"
    : before < 7 * DAY ? "written 1 to 7 days before the backup"
    : before < 30 * DAY ? "written 7 to 30 days before the backup"
    : before < 365 * DAY ? "written 30 to 365 days before the backup"
    : "written over a year before the backup";
}

/**
 * The family of what was appended to a platform name (`Derived.suffix`), from the old code's
 * and SQLite's own (`census-ready.md`, "Derived names"); its text is never printed.
 */
const SUFFIXES: readonly (readonly [RegExp, string])[] = [
  [/^-(wal|shm|journal)$/, "SQLite's log"],
  [/^-mj[0-9A-Fa-f]+$/, "SQLite's super-journal"],
  [/(^|[.-])(bak|legacy|premigration|cutover|restore)([.-]|$)/, "a backup copy's suffix"],
  [/[.-](lock|pid)$/, "a lock's suffix"],
  [/[.-](tmp|partial|new)$/, "a temporary's suffix"],
  [/\.sha256$/, "a digest's suffix"],
  [/\.(gz|\d+)$/, "a rotated copy's suffix"],
];

/** A name's generic shape, first match. */
const SHAPES: readonly (readonly [RegExp, string])[] = [
  [/^[0-9a-f]{64}$/, "64 hex digits"],
  [/^[0-9a-f]{32}(\.[a-z]+)?$/, "32 hex digits"],
  [/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i, "a UUID"],
  [new RegExp(String.raw`^\..*[.-]${PYTHON_TEMPORARY}(\.json)?(\.tmp)?$`),
   "a dotted name ending in Python's temporary-name characters"],
  [CENTER_NAME, "letters, digits, - and _ alone (a center id's characters)"],
];

/** The extensions a shape may name; any other is "another extension". */
const EXTENSIONS: ReadonlySet<string> = new Set(
  "db sqlite sqlite3 json jsonl lock log md txt tmp bak yaml yml toml py js ts sh gz".split(" "));

/**
 * What `name` is, found at a folder `at`'s rules hold (null: one no level's rules do), never
 * the name itself: a name a rule gives by its rule's kind alone (`at` prints a `published` one
 * already, and an owner's rule's name may be the owner's choice), and the platform name a
 * derived one is made from only when `published` and `center` is false (a center's name is the
 * owner's, so `at` never prints it).
 */
function nameWords(name: Buffer, at: Level | null, center: boolean): string[] {
  const text = nameText(name);
  if (text === null) {
    return ["a name not UTF-8"];
  }
  if (published(text)) {
    return ["a name a platform rule gives"];
  }
  if (ownerRuled(text)) {
    return ["a name an owner's rule gives"];
  }
  const made = madeFrom(at, text);
  if (made !== null) {
    const family = SUFFIXES.find(([pattern]) => pattern.test(made.suffix))?.[1]
      ?? "another suffix";
    return [!center && published(made.base) ? `made from ${made.base}`
              : "made from a platform name",
            `by ${family}`, ...text.startsWith(".") && !made.base.startsWith(".")
              ? ["with a leading dot"] : []];
  }
  const dot = text.lastIndexOf(".");
  const extension = dot > 0 ? text.slice(dot + 1) : null;
  return [SHAPES.find(([pattern]) => pattern.test(text))?.[1] ?? "another name",
          ...text.startsWith(".") ? ["dotted"] : [],
          ...extension === null ? []
            : [EXTENSIONS.has(extension) ? `extension .${extension}` : "another extension"]];
}

/** A file's store, if its bytes start as one: how many tables, and which ruled store's they are. */
function storeWords(path: Buffer, size: number): string[] {
  if (size === 0 || !isStore(path)) {
    return [];
  }
  let tables: string[];
  try {
    const db = openStore(path);
    try {
      tables = tablesOf(db);
    } finally {
      db.close();
    }
  } catch (error) {
    if (!storeRefused(error)) {
      throw error;
    }
    return ["a SQLite store that does not open"];
  }
  if (tables.length === 0) {
    return ["a SQLite store of no tables"];
  }
  const holders = [...new Set(TABLED_STORES.filter(([, set]) => tables.every((t) => set.has(t)))
    .map(([store]) => store))].sort();
  return [`a SQLite store of ${count(tables.length, "table", "tables")}`,
          holders.length === 0 ? "not all named by one ruled store"
            : `all named by the rules of ${holders.join(" or ")}`];
}

interface Below {
  files: number;
  folders: number;
  others: number;
  stores: number;
  bytes: number;
  newest: number;
}

/** Everything below the folder `dir`, by `lstat`, links unfollowed. */
function walk(dir: Buffer, below: Below): void {
  for (const name of readdirSync(dir, { encoding: "buffer" })) {
    const path = Buffer.concat([dir, Buffer.from("/"), name]);
    const stat = lstatSync(path);
    below.newest = Math.max(below.newest, stat.mtimeMs);
    if (stat.isDirectory()) {
      below.folders += 1;
      walk(path, below);
    } else if (stat.isFile()) {
      below.files += 1;
      below.bytes += stat.size;
      below.stores += stat.size > 0 && isStore(path) ? 1 : 0;
    } else {
      below.others += 1;
    }
  }
}

/** A folder: what is below it, and how many names at its top a center's or a session's rule. */
function folderWords(dir: Buffer, mtime: number, backup: number): string[] {
  const below: Below = { files: 0, folders: 0, others: 0, stores: 0, bytes: 0, newest: mtime };
  let top: string[];
  try {
    top = readdirSync(dir, { encoding: "buffer" }).flatMap((name) => nameText(name) ?? []);
    walk(dir, below);
  } catch (error) {
    if (!systemError(error)) {
      throw error;
    }
    return ["a folder whose contents could not be read", age(mtime, backup)];
  }
  const ruledAt = (level: Level) => top.filter((name) => ruleOf(level, name) !== null).length;
  return ["a folder",
          `below it ${count(below.files, "file", "files")}, ` +
            `${count(below.folders, "folder", "folders")}, ` +
            `${count(below.others, "other entry", "other entries")} and ` +
            `${count(below.stores, "SQLite store", "SQLite stores")}`,
          bytes(below.bytes),
          `at its top ${count(ruledAt(CENTER), "name", "names")} a center's rules give and ` +
            `${ruledAt(SESSIONS)} a sessions folder's`,
          age(below.newest, backup)];
}

/**
 * The shape of the refused entry or unknown center (`code`) at `place`, found in a folder
 * `at`'s rules hold (null: one no level's rules do), against the backup's stamp (`backupTime`).
 */
export function entryShape(code: "unknown_entry" | "unknown_center", place: Buffer,
                           at: Level | null, backup: number): string {
  const name = place.subarray(place.lastIndexOf(0x2f) + 1);
  const stat = lstatSync(place);
  const what = stat.isSymbolicLink() ? ["a link", age(stat.mtimeMs, backup)]
    : stat.isFile() ? ["a file", bytes(stat.size), ...storeWords(place, stat.size),
                       age(stat.mtimeMs, backup)]
    : stat.isDirectory() ? folderWords(place, stat.mtimeMs, backup)
    : ["another kind of entry", age(stat.mtimeMs, backup)];
  return [...nameWords(name, at, code === "unknown_center"), ...what].join(", ");
}

/**
 * Why a `universe:<id>` actor reaches no one (`attributeOwned`): no image records it, every
 * record is dated after the row, the records that held name no holder, or two holders.
 */
export type Unheld = "unrecorded" | "recorded_later" | "no_holder" | "two_holders";

const UNHELD: Readonly<Record<Unheld, string>> = Object.freeze({
  unrecorded: "a universe no image records",
  recorded_later: "a universe recorded only after the row",
  no_holder: "a universe whose records name no holder",
  two_holders: "a universe two holders' records name",
});

/** The shape of an orphan row's actor: a word the old stack wrote itself, or its kind. */
export function actorShape(actor: string, universe: Unheld | null): string {
  const text = actor.trim();
  return text === "" ? "an empty actor"
    : text === "host" || text === "system" ? `the actor ${text}`
    : text === "platform" ? "the platform's actor beyond its selector"
    : universe !== null ? UNHELD[universe]
    : text.startsWith("user_") ? "a principal no identity holds"
    : "another actor";
}

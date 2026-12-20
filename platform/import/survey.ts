/**
 * The survey: one read of a backup copy, by rule 0 (`rules.ts`), that both the census and
 * the bundle builder stand on. It reads the shared layer's fleet stores (who the owners
 * are, their admission, tier, volumes and tombstones) and, for each owner, its broker
 * stores and its mounted image: every entry and table held to its rule, every store
 * checked by SQLite's `integrity_check`, the files to carry and the stores to archive
 * listed, never their contents.
 *
 * A problem is a reason code and where it is: a rule's path, a table's name and a name some
 * rule gives (schema names), or a name's digest (`#` and the first 12 hex of its SHA-256),
 * never a name the owner chose, so the census's output holds no user content.
 */
import { lstatSync, readdirSync, readlinkSync, type Stats } from "node:fs";
import { join } from "node:path";

import { keyed, object } from "../contract/src/checks";
import { sha256Hex } from "../contract/src/digest";
import { SUSPENSIONS } from "../contract/src/owner";
import {
  IMPORTED, portableName, storedPath, unportable, WORKSPACE,
} from "../contract/src/paths";
import { DEFAULT_IGNORES, ignoredBy, type Matcher } from "../contract/src/sync-ignore";

import {
  backupTime, intact, isStore, layout, type Manifest, nameText, openStore, quoted, readSmall,
  rowsIn, storeRefused, systemError, tablesOf,
} from "./backup";
import { actorShape, entryShape, type Unheld } from "./describe";
import {
  type ErasureFacts, erasureFacts, imageTombstones, names, withImageFacts,
} from "./erasure";
import {
  ACCOUNT, ACCOUNT_NAME, CENTER, CENTER_NAME, type EntryRule, type Level, moveLeft, ownerNamed,
  platformNamed, PUBLISHED, PUBLISHED_APPS, published, ROOT, ruleOf, SESSIONS, SHARED, SIDECAR,
  type RowOwner, type StoreRule, tableUse, type Use,
} from "./rules";

/** Where the archived stores go, in that tree and in each center's. */
export const RECORDS = ".records";

/** The files the import itself writes in that tree beside what it carries (`build.ts`). */
export const MADE = Object.freeze({
  readme: "README.md", links: "links.txt", renamed: "renamed.txt", refused: "refused.tar",
  ignored: "ignored.tar", policy: "policy.json",
});

/**
 * The names the import makes at the image root's place (`imported/`) and at a center's: an
 * owner's entry there is carried under a free name (`freeName`), never in their place.
 */
const MADE_AT_ROOT: ReadonlySet<string> = new Set([RECORDS, ...Object.values(MADE)]);
const MADE_AT_CENTER: ReadonlySet<string> = new Set([RECORDS]);
const MADE_NONE: ReadonlySet<string> = new Set();

export type Code =
  // the backup copy itself
  | "manifest_archive" | "image_mismatch" | "image_missing" | "unpinned" | "pending_work"
  | "pin_mismatch" | "not_mounted"
  // rule 0
  | "unknown_entry" | "unknown_table" | "unknown_center" | "bad_store" | "unclean_store"
  | "integrity" | "path_collision" | "unreadable" | "orphan_row" | "never_admitted"
  | "unfinished_erasure" | "erasure_unread"
  // the new platform's limits
  | "over_file_bytes" | "over_storage" | "over_file_index" | "no_tier"
  | "over_tar_member"
  // the old policy's mapping (`policy.ts`)
  | "policy_unreadable" | "policy_spend"
  // what the old stack served that no door serves after `routes` (`UNSERVED`)
  | "published_app";

/**
 * The problems of an owner whose link the old stack serves and no door serves after `routes`
 * (founder call 7): the window may not close while the run's bundle holds one (`HELD`).
 */
export const UNSERVED: readonly Code[] = Object.freeze(["published_app"]);

export interface Problem {
  readonly code: Code;
  readonly at: string;
  /**
   * Where a refused entry is in the copy (`unknown_entry`, `unknown_center`): written to the
   * per-owner table on the host alone, so the operator reads that entry there.
   */
  readonly place?: Buffer;
  /**
   * What a placed problem is, in words from closed lists alone (`describe.ts`), made with its
   * `place`: what the report says of it, so the operator settles it from the log.
   */
  readonly shape?: string;
}

/** A refused entry or unknown center at `place`, found in a folder `level`'s rules hold. */
function refusedEntry(code: "unknown_entry" | "unknown_center", at: string, place: Buffer,
                      level: Level | null, backup: number): Problem {
  return { code, at, place, shape: entryShape(code, place, level, backup) };
}

/** A folder or file the bundle writes at `path`, read from `source` (a folder may have none). */
export interface Carried {
  readonly path: string;
  readonly kind: "file" | "dir";
  readonly source: Buffer | null;
  readonly size: number;
  readonly mode: 0 | 1;
  readonly mtime_ms: number;
}

/** A link: listed in `links.txt`, never followed nor imported. */
export interface Link {
  readonly path: string;
  readonly target: string;
}

/**
 * A name made before the rule that some place cannot hold, carried under a portable one
 * (`portableName`): listed in `renamed.txt`, its new path and its old.
 */
export interface Renamed {
  readonly path: string;
  readonly from: string;
}

/** A name that cannot be stored: kept, with all below it, as a member of `refused.tar`. */
export interface Refusal {
  readonly member: Buffer;
  readonly source: Buffer;
}

export interface TableCount {
  readonly table: string;
  readonly use: Use;
  readonly rows: number;
}

/** A store kept under `/workspace/imported`: copied whole, or its archived tables. */
export interface Archived {
  readonly path: string;
  readonly source: Buffer;
  readonly whole: boolean;
  readonly size: number;
  readonly tables: readonly TableCount[];
  /**
   * Whose rows of a shared store's table are kept (`StoreRule` `owner`): those whose `rowid`
   * is in `rows`, each the owner's by `attributeOwned`; null for an owner's own store, every
   * row kept.
   */
  readonly owner: { readonly rows: readonly number[] } | null;
}

/** A store's tables, as the census counts them: where its rule is, and each table. */
export interface StoreCount {
  readonly at: string;
  readonly tables: readonly TableCount[];
}

export interface Tree {
  readonly carried: Carried[];
  readonly links: Link[];
  readonly refused: Refusal[];
  readonly renamed: Renamed[];
  readonly archived: Archived[];
  readonly stores: StoreCount[];
  readonly problems: Problem[];
  /** What the sync's defaults leave out of the live tree: kept verbatim in `ignored.tar`. */
  readonly ignoredTrees: Refusal[];
  /** Counts of what is walked and not carried live: the ignored files, and the rest. */
  ignored: number;
  specials: number;
  hardlinks: number;
  sqliteInUser: number;
  /** The entries carried by `OWNER_NAMED`, at the image root and at each center's top. */
  ownerNamed: { root: number; center: number };
  /** The rows that carry live: the policy document, and the collections' rows and bodies. */
  rows: { policy: number; collection: number; body_bytes: number };
}

export interface Admission {
  readonly state: "admitted" | "suspended" | "erased";
  readonly reasons: readonly string[];
}

export interface Plan {
  readonly tier: string;
  readonly ends_at: number | null;
  readonly customer_id: string | null;
  readonly subscription_id: string | null;
}

export interface Volume {
  readonly uid: number;
  readonly snapshot_id: string | null;
  readonly snapshot_sha256: string | null;
  readonly work: string | null;
}

/**
 * The work kinds a volume row with no snapshot holds when there is no image anywhere
 * (`broker/owner_volumes.py`): none; `create`, a box never run, whose volume "is formatted on
 * first wake" (`_owed`), the same path `image_absent` takes with no snapshot; and `erase`, an
 * erased owner's snapshot released (`UPDATE owner_volumes SET snapshot_id=NULL`). The old
 * backup pins only rows with a snapshot (`platform_backup._bindings`).
 */
const NO_IMAGE: ReadonlySet<string | null> = new Set([null, "create", "erase"]);

/** A volume row's work kind, as the old stack writes it (`{"kind": ...}` or none). */
function workKind(volume: Volume): string | null {
  if (volume.work === null) {
    return null;
  }
  const work = JSON.parse(volume.work) as { kind?: unknown } | null;
  if (typeof work?.kind !== "string") {
    throw new Error("an owner_volumes row's work is no work the old stack wrote");
  }
  return work.kind;
}

/** Whether the row says no image exists: no snapshot, and work that makes none. */
export function noImage(volume: Volume): boolean {
  return volume.snapshot_id === null && NO_IMAGE.has(workKind(volume));
}

export interface Owner {
  readonly principal: string;
  /** The SHA-256 of the principal, as the old stack keyed it (admission, broker accounts). */
  readonly digest: string;
  /** The census's key: the digest's first 16 hex (`volume_lifecycle.report_fault`'s). */
  readonly key: string;
  readonly uid: number | null;
  readonly admission: Admission | null;
  readonly plan: Plan | null;
  readonly volume: Volume | null;
  /**
   * What the old stack's erasure facts say of the owner (`erasure.ts`, their one reader):
   * `erased` when its admission reads erased, `pending` when any other source names it
   * (an erasure asked for and not yet through), null when none does. Either way the owner
   * is in no bundle.
   */
  readonly erasure: "erased" | "pending" | null;
  /**
   * Each app the old router bound to the owner (`publishedApps`), by its slug's digest
   * (`hidden`): its link answers until `routes`, and from no door after it.
   */
  readonly published: readonly string[];
  readonly centers: readonly { readonly name: string; readonly retired: boolean }[];
  readonly tree: Tree;
}

export interface Fleet {
  readonly problems: Problem[];
  readonly stores: StoreCount[];
  readonly owners: Owner[];
  /** Every erasure fact the shared layer and the mounted images hold (`erasure.ts`). */
  readonly erasure: ErasureFacts;
  /** Erasure tombstones no identity holds: by principal, and by digest alone. */
  readonly tombstones: { readonly principals: readonly string[]; readonly digests: readonly string[] };
  readonly orphanAccounts: number;
  /**
   * Fleet rows whose principal or digest is no owner's: each a fleet problem too, and the
   * rows of a shared store's owned table no imported owner takes (one problem an actor).
   */
  readonly orphans: { readonly admission: number; readonly plans: number; readonly volumes: number;
                      readonly apps: number; readonly shared_rows: number };
  /** Each owned shared table's rows by where they went (`attributeOwned`). */
  readonly sharedRows: Readonly<Record<string, SharedRows>>;
  /** Identities with no volume row and no pin: owners who never had a box. */
  readonly noVolume: number;
  /**
   * Owners with a volume row but no snapshot and no image (`noImage`), so no files: a box
   * never run, and a box whose local image was lost before any snapshot (`image_absent`,
   * which sets the row back to `create`; the old stack lost those files itself). The old
   * stack formats either volume on first wake, so they import empty.
   */
  readonly neverRan: number;
  /** Owners withheld for a deletion job not finished. */
  readonly erasurePending: number;
}

/** The digest of a name the owner may have chosen: how a problem names it. */
export function hidden(name: Buffer | string): string {
  return `#${sha256Hex(name).slice(0, 12)}`;
}

/**
 * Where an entry no rule takes is (`unknown_entry`): by its name when a rule elsewhere gives
 * that name (`published`), so the census says which of the platform's names are out of place;
 * by its digest otherwise, since no rule says who chose it.
 */
function unknownAt(where: string, name: Buffer | string): string {
  const text = typeof name === "string" ? name : nameText(name);
  return `${where}/${text !== null && published(text) ? text : hidden(name)}`;
}

/** A problem's place with a name's digest cut to its `#`: what may leave the host. */
export function withoutDigest(at: string): string {
  return at.replace(/#[0-9a-f]{12}$/, "#");
}

export function newTree(): Tree {
  return { carried: [], links: [], refused: [], renamed: [], archived: [], stores: [],
           problems: [],
           ignoredTrees: [], ignored: 0, specials: 0, hardlinks: 0, sqliteInUser: 0,
           ownerNamed: { root: 0, center: 0 },
           rows: { policy: 0, collection: 0, body_bytes: 0 } };
}

function entriesOf(dir: Buffer): Buffer[] {
  return readdirSync(dir, { encoding: "buffer" }).sort(Buffer.compare);
}

const at = (dir: Buffer, name: Buffer): Buffer => Buffer.concat([dir, Buffer.from("/"), name]);

/**
 * A store held to its rule: a regular SQLite file that passes `integrity_check`, with no
 * hot journal or unmerged log beside it (a box stopped cleanly leaves neither), and every
 * table named by the rule.
 */
function checkStore(path: Buffer, rule: StoreRule, where: string, sidecars: Map<string, Stats>,
                    problems: Problem[]): TableCount[] | null {
  if (rule.tables === "drop") {
    // Kept only in the final backup, so never read: no table of it is the import's.
    return [];
  }
  const stat = lstatSync(path);
  if (!stat.isFile() || !isStore(path)) {
    problems.push({ code: "bad_store", at: where });
    return null;
  }
  for (const kind of ["wal", "journal"]) {
    if ((sidecars.get(kind)?.size ?? 0) > 0) {
      problems.push({ code: "unclean_store", at: where });
      return null;
    }
  }
  let db: ReturnType<typeof openStore>;
  try {
    db = openStore(path);
  } catch (error) {
    if (!storeRefused(error)) {
      throw error;
    }
    problems.push({ code: "integrity", at: where });
    return null;
  }
  try {
    let whole: boolean;
    try {
      whole = intact(db);
    } catch (error) {
      if (!storeRefused(error)) {
        throw error;
      }
      whole = false;
    }
    if (!whole) {
      problems.push({ code: "integrity", at: where });
      return null;
    }
    if (rule.tables === "archive") {
      // Kept whole: one total, so no name a table was given (an agent's own) is reported.
      return [{ table: "*", use: "archive",
                rows: tablesOf(db).reduce((sum, table) => sum + rowsIn(db, table), 0) }];
    }
    const counts: TableCount[] = [];
    for (const table of tablesOf(db)) {
      const use = tableUse(rule, table);
      if (use === null) {
        problems.push({ code: "unknown_table", at: `${where}/${table}` });
      } else {
        counts.push({ table, use, rows: rowsIn(db, table) });
      }
    }
    return counts;
  } finally {
    db.close();
  }
}

export interface LevelVisit {
  /** A store the level's rule names, checked, with its tables counted. */
  store(name: string, path: Buffer, rule: StoreRule, tables: readonly TableCount[]): void;
  /** An entry carried as the owner's files. */
  user?(name: string, path: Buffer): void;
  /** An entry no rule of the level names, which the caller answers for (the root's centers). */
  other?(name: string, path: Buffer): void;
}

/**
 * Every entry of the folder `dir`, held to `rules` (`where` names the level in problems):
 * stores checked, their sidecars claimed, folders with rules of their own walked, user
 * entries handed on, dropped entries left unread; a refused one described against the
 * backup's time (`backup`).
 */
function visitLevel(dir: Buffer, rules: Level, where: string, visit: LevelVisit,
                    problems: Problem[], stores: StoreCount[], backup: number): void {
  const names = entriesOf(dir).map((name) => ({ name, value: nameText(name) }));
  const present = new Set(names.map((entry) => entry.value));
  const sidecars = new Map<string, Map<string, Stats>>();
  const claimed = new Set<string>();
  for (const { name, value } of names) {
    const sidecar = SIDECAR.exec(value ?? "");
    const base = sidecar?.[1];
    if (base !== undefined && present.has(base) && ruleOf(rules, base)?.kind === "store") {
      const of = sidecars.get(base) ?? new Map<string, Stats>();
      of.set(sidecar![2]!, lstatSync(at(dir, name)));
      sidecars.set(base, of);
      claimed.add(value!);
    }
  }
  for (const { name, value } of names) {
    if (value !== null && claimed.has(value)) {
      continue;
    }
    const path = at(dir, name);
    if (value === null) {
      problems.push(refusedEntry("unknown_entry", unknownAt(where, name), path, rules, backup));
      continue;
    }
    const rule: EntryRule | null = ruleOf(rules, value) ?? leftByMove(rules, path);
    if (rule === null) {
      if (visit.other === undefined) {
        problems.push(refusedEntry("unknown_entry", unknownAt(where, name), path, rules, backup));
      } else {
        visit.other(value, path);
      }
    } else if (rule.kind === "store") {
      const tables = checkStore(path, rule, `${where}/${value}`, sidecars.get(value) ?? new Map(),
                                problems);
      if (tables !== null) {
        stores.push({ at: `${where}/${value}`, tables });
        visit.store(value, path, rule, tables);
      }
    } else if (rule.kind === "dir") {
      if (!lstatSync(path).isDirectory()) {
        problems.push(refusedEntry("unknown_entry", `${where}/${value}`, path, rules, backup));
      } else {
        visitLevel(path, rule.entries, `${where}/${value}`, nested(visit, value), problems, stores,
                   backup);
      }
    } else if (rule.kind === "user") {
      if (visit.user === undefined) {
        problems.push(refusedEntry("unknown_entry", `${where}/${value}`, path, rules, backup));
      } else {
        visit.user(value, path);
      }
    } else if (rule.kind === "hollow") {
      hollowFiles(path, `${where}/${value}`, rules, problems, backup);
    } else if (rule.kind === "empty") {
      // Absent or empty is fine; a link, a file, or a folder holding anything is not.
      const stat = lstatSync(path);
      if (!stat.isDirectory() || readdirSync(path).length > 0) {
        problems.push({ code: "unfinished_erasure", at: `${where}/${value}` });
      }
    }
  }
}

/**
 * Every entry below `path`, a folder the move emptied (`HollowRule`), that is no folder:
 * each refused where it is, by its own name at `where` (`unknownAt`). Links are not followed.
 * The folder is found where `level`'s rules hold; what is below it, where none do.
 */
function hollowFiles(path: Buffer, where: string, level: Level | null, problems: Problem[],
                     backup: number): void {
  if (!lstatSync(path).isDirectory()) {
    problems.push(refusedEntry("unknown_entry", where, path, level, backup));
    return;
  }
  for (const name of entriesOf(path)) {
    const child = at(path, name);
    if (lstatSync(child).isDirectory()) {
      hollowFiles(child, where, null, problems, backup);
    } else {
      problems.push(refusedEntry("unknown_entry", unknownAt(where, name), child, null, backup));
    }
  }
}

/** `MOVE_LEFT` for a folder of folders where `level` takes it, else null. */
function leftByMove(level: Level, path: Buffer): EntryRule | null {
  const left = moveLeft(level);
  return left !== null && foldersAlone(path) ? left : null;
}

/** Whether `path` is a folder every entry below which, at any depth, is a folder (`MOVE_LEFT`). */
function foldersAlone(path: Buffer): boolean {
  return lstatSync(path).isDirectory()
    && entriesOf(path).every((name) => foldersAlone(at(path, name)));
}

/** The visit of a folder inside a level: its stores named by their path from the level. */
function nested(visit: LevelVisit, folder: string): LevelVisit {
  return {
    store: (name, path, rule, tables) => visit.store(`${folder}/${name}`, path, rule, tables),
    ...(visit.user === undefined ? {}
      : { user: (name: string, path: Buffer) => visit.user!(`${folder}/${name}`, path) }),
  };
}

/** What the walk of the owner's files keeps of a node's `lstat`. */
function carriedOf(path: string, source: Buffer, stat: Stats): Carried {
  return { path, kind: stat.isDirectory() ? "dir" : "file", source,
           size: stat.isDirectory() ? 0 : stat.size, mode: (stat.mode & 0o100) !== 0 ? 1 : 0,
           mtime_ms: Math.floor(stat.mtimeMs) };
}

/** Whether `path` (a stored path under the workspace) is one the sync's defaults ignore. */
export function ignores(matcher: Matcher, path: string, dir: boolean): boolean {
  return matcher(path.slice(WORKSPACE.length + 1), dir) !== null;
}

/**
 * The owner's files below `source`, carried at `path`: every node read by `lstat` and never
 * followed. A link is listed; a socket, FIFO or device is skipped and counted; a name a
 * Windows computer cannot hold (`unportable`) is carried under a portable one
 * (`portableName`, then ` (2)` and on where a sibling holds it), listed in `renamed.txt`,
 * and a renamed file kept as it came in `refused.tar` too; a name that is not UTF-8, or
 * whose path the files plane cannot store, is kept (with everything below it) for
 * `refused.tar` as `member`; a path the sync's defaults ignore is counted and left in the
 * final backup.
 */
export function walkUser(source: Buffer, path: string, member: Buffer, tree: Tree,
                         matcher: Matcher): void {
  try {
    walkNode(source, path, member, tree, matcher);
  } catch (error) {
    // A node the file system will not hand over (a path past the host's own `PATH_MAX`
    // from where the image is mounted, or an unreadable folder) stops the owner, loudly.
    if (!systemError(error)) {
      throw error;
    }
    tree.problems.push({ code: "unreadable", at: `imported/${hidden(member)}` });
  }
}

function walkNode(source: Buffer, path: string, member: Buffer, tree: Tree,
                  matcher: Matcher): void {
  const stat = lstatSync(source);
  if (stat.isSymbolicLink()) {
    const target = nameText(readlinkSync(source, { encoding: "buffer" }));
    if (target === null) {
      tree.refused.push({ member, source });
    } else {
      tree.links.push({ path, target });
    }
    return;
  }
  if (!stat.isDirectory() && !stat.isFile()) {
    tree.specials += 1;
    return;
  }
  if (ignores(matcher, path, stat.isDirectory())) {
    tree.ignoredTrees.push({ member, source });
    tree.ignored += stat.isDirectory() ? countFiles(source) : 1;
    return;
  }
  tree.carried.push(carriedOf(path, source, stat));
  if (stat.isFile()) {
    tree.hardlinks += stat.nlink > 1 ? 1 : 0;
    tree.sqliteInUser += stat.size > 0 && isStore(source) ? 1 : 0;
    return;
  }
  const names = entriesOf(source);
  const taken = takenIn(names, MADE_NONE);
  for (const name of names) {
    carryChild(source, name, path, member, taken, MADE_NONE, tree, matcher);
  }
}

/**
 * The names in a folder carried as they are, which a portable name is never given, and the
 * names the import makes there (`made`).
 */
function takenIn(names: readonly Buffer[], made: ReadonlySet<string>): Set<string> {
  return new Set([...made, ...names.flatMap((name) => {
    const text = nameText(name);
    return text !== null && unportable(text) === null ? [text] : [];
  })]);
}

/**
 * The entry `name` of the folder `source`, carried below `path` as `walkUser` says, under a
 * free portable name where a Windows computer cannot hold its own or the import makes it
 * there (`made`); its member in `refused.tar` is `member`'s child (`member` empty: the name).
 */
function carryChild(source: Buffer, name: Buffer, path: string, member: Buffer,
                    taken: Set<string>, made: ReadonlySet<string>, tree: Tree,
                    matcher: Matcher): void {
  const text = nameText(name);
  const child = at(source, name);
  const childMember = member.length === 0 ? name : Buffer.concat([member, Buffer.from("/"), name]);
  const given = text === null || (unportable(text) === null && !made.has(text)) ? text
    : freeName(text, taken);
  const stored = given === null ? null : storable(`${path}/${given}`);
  if (stored === null) {
    tree.refused.push({ member: childMember, source: child });
    return;
  }
  if (given !== text) {
    taken.add(given!);
    tree.renamed.push({ path: stored, from: `${path}/${text}` });
    if (lstatSync(child).isFile()) {
      tree.refused.push({ member: childMember, source: child });
    }
  }
  walkUser(child, stored, childMember, tree, matcher);
}

/**
 * The entries of `dir` that `OWNER_NAMED` takes (`owned`), carried at `path` as the owner's
 * files, each counted at its `level`; a name the import makes there (`made`) is never given.
 */
function carryOwned(dir: Buffer, owned: readonly string[], path: string, member: Buffer,
                    made: ReadonlySet<string>, level: "root" | "center", tree: Tree,
                    matcher: Matcher): void {
  if (owned.length === 0) {
    return;
  }
  const taken = takenIn(entriesOf(dir), made);
  for (const name of owned) {
    tree.ownerNamed[level] += 1;
    carryChild(dir, Buffer.from(name), path, member, taken, made, tree, matcher);
  }
}

/**
 * Whether the folder at the root `path` holds, at its top, a name a center's rule gives the
 * platform (`platformNamed`: a store, a credential, a runtime record): a center's by what it
 * holds, which the old daemon takes for one (`erasure.ts` reads it so), never the owner's.
 */
function holdsCenterEntry(path: Buffer): boolean {
  try {
    return lstatSync(path).isDirectory() && entriesOf(path).some((name) => {
      const text = nameText(name);
      return text !== null && platformNamed(CENTER, text);
    });
  } catch (error) {
    if (!systemError(error)) {
      throw error;
    }
    // One the file system will not list is carried, and its walk stops the owner, loudly.
    return false;
  }
}

/** `path` as the files plane stores it, or null where it cannot (too long, ill-formed). */
function storable(path: string): string | null {
  try {
    return storedPath(path);
  } catch {
    return null;
  }
}

/**
 * The portable name for `name` (`portableName`) that no sibling holds (`taken`): as it is, or
 * with ` (2)`, ` (3)` and on before its extension.
 */
function freeName(name: string, taken: ReadonlySet<string>): string {
  const made = portableName(name);
  const dot = made.lastIndexOf(".");
  const [stem, ext] = dot > 0 ? [made.slice(0, dot), made.slice(dot)] : [made, ""];
  let free = made;
  for (let n = 2; taken.has(free); n++) {
    free = `${stem} (${n})${ext}`;
  }
  return free;
}

/** The regular files below `dir`, by the folder's own entry types (no `lstat` each). */
function countFiles(dir: Buffer): number {
  let files = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true, encoding: "buffer" })) {
    const name = Buffer.from(entry.name);
    files += entry.isFile() ? 1 : entry.isDirectory() ? countFiles(at(dir, name)) : 0;
  }
  return files;
}

/** The owner's store `name` archived at `path`: copied whole, or its kept tables. */
function archive(tree: Tree, path: string, source: Buffer, rule: StoreRule,
                 tables: readonly TableCount[]): void {
  const kept = tables.filter((table) => table.use !== "drop");
  if (rule.tables === "drop" || (rule.tables !== "archive" && kept.length === 0)) {
    return;
  }
  tree.archived.push({ path, source, whole: rule.tables === "archive",
                       size: lstatSync(source).size, tables: kept, owner: null });
}

/**
 * Rows of one table of a store, read whole (the fleet stores are small, research §1); none
 * when the store has no such table.
 */
function rows(path: string, table: string): Record<string, unknown>[] {
  const db = openStore(path);
  try {
    if (!tablesOf(db).includes(table)) {
      return [];
    }
    return db.prepare(`SELECT * FROM ${quoted(table)}`).all() as Record<string, unknown>[];
  } finally {
    db.close();
  }
}

/** A shared store whose rows are each one owner's (`StoreRule` `owner`), checked. */
interface OwnedStore {
  readonly name: string;
  readonly path: Buffer;
  readonly owner: RowOwner;
  readonly tables: readonly TableCount[];
}

/** An owned shared table's rows: archived to owners, the platform's, withheld, refused. */
export interface SharedRows {
  readonly archive: number;
  readonly platform: number;
  readonly withheld: number;
  readonly orphan: number;
}

/** The shared layer's fleet stores, read once, and those whose rows are each an owner's. */
function fleetStores(shared: string, problems: Problem[], stores: StoreCount[],
                     backup: number) {
  const seen = new Map<string, readonly TableCount[]>();
  const owned: OwnedStore[] = [];
  visitLevel(Buffer.from(shared), SHARED, "shared", {
    store: (name, path, rule, tables) => {
      seen.set(name, tables);
      if (rule.owner !== null) {
        owned.push({ name, path, owner: rule.owner, tables });
      }
    },
  }, problems, stores, backup);
  const read = (store: string, table: string): Record<string, unknown>[] =>
    seen.get(store)?.some((t) => t.table === table) === true
      ? rows(join(shared, store), table) : [];
  return { read, owned };
}

/**
 * The old stack's record of which universe was whose (`universe_owner.py`), as the owner-box
 * move carried it into each image's main stores: at its root and in each listed center, with
 * the image's owner and the `owner_id` it names (`attributeOwned` decides whom that is). A
 * founder's home was theirs before its record was written (`backfill_from_founder_home`), so
 * it holds from the start (`since` null).
 */
interface Binding {
  readonly universe: string;
  readonly named: string;
  readonly image: Owner;
  readonly since: number | null;
}

function imageBindings(root: string, image: Owner): Binding[] {
  const found: Binding[] = [];
  const stores = [join(root, ".tinyassets.db")];
  const isFile = (path: string) => lstatExists(path) && lstatSync(path).isFile();
  if (isFile(join(root, ".centers.db"))) {
    for (const row of rows(join(root, ".centers.db"), "centers")) {
      const center = String(row["center"]);
      if (CENTER_NAME.test(center)) {
        stores.push(join(root, center, ".tinyassets.db"));
      }
    }
  }
  for (const path of stores.filter(isFile)) {
    for (const row of rows(path, "universe_owner")) {
      found.push({ universe: String(row["universe_id"]), named: String(row["owner_id"]), image,
                   since: row["source"] === "founder_home" ? null
                     : Number(row["bound_at"]) * 1000 });
    }
  }
  return found;
}

/**
 * Each owned shared table's rows given out (`RowOwner`), once every image is read, row by
 * row as the old stack charged them: a principal to that imported owner; `universe:<id>` to
 * the one holder whose record of it (`Binding`) held when the row was written, an imported
 * owner's archived, and a withheld owner's or an erased person's withheld. A record holds for
 * its own image's owner when it names them, and for an erased person when it names their
 * fingerprint: `account_deletion` rewrites a surviving universe's owner to `deleted:` and the
 * first 16 hex of their tombstone's digest, and only a tombstone's counts
 * (`_redacted_owner_exemption`). Any other record holds for no one, the owner it names
 * included. An imported owner's rows are archived to
 * them at `.records/shared/<store>` (`owner`, by `rowid`, so the bundle copies exactly
 * these); the platform's own and a withheld owner's are counted apart; each actor that
 * reaches no one is refused (`orphan_row`, by its digest, placed on the host). The store's
 * count in `stores` becomes what the bundles copy, and what drops.
 */
function attributeOwned(owned: readonly OwnedStore[], owners: readonly Owner[],
                        bindings: readonly Binding[], facts: ErasureFacts, problems: Problem[],
                        stores: StoreCount[]):
  { rows: Record<string, SharedRows>; orphans: number } {
  const byPrincipal = new Map(owners.filter((owner) => owner.erasure === null)
    .map((owner) => [owner.principal, owner]));
  const withheld = new Set(owners.filter((owner) => owner.erasure !== null)
    .map((owner) => owner.principal));
  const erased = new Set([...facts.facts.keys()]
    .map((digest) => `deleted:${digest.slice(0, 16)}`));
  const holderOf = (binding: Binding): Owner | string | null =>
    binding.named === binding.image.principal ? binding.image
      : erased.has(binding.named) ? binding.named : null;
  // A universe's records, those that held at `when` (ms), and the holders they name.
  const recordsOf = (universe: string, when: number) => {
    const records = bindings.filter((binding) => binding.universe === universe);
    const held = records.filter((binding) => binding.since === null || binding.since <= when);
    const holders = new Set(held.map(holderOf));
    holders.delete(null);
    return { records, held, holders };
  };
  // `account_for_actor`: a person is their own account; `universe:<id>` is its holder's, by
  // the record that held at `when`; none, or two holders' records, is no one's.
  const ownerOf = (actor: string, when: number): Owner | string | null => {
    if (!actor.startsWith("universe:")) {
      return byPrincipal.get(actor) ?? null;
    }
    const { holders } = recordsOf(actor.slice("universe:".length), when);
    return holders.size === 1 ? [...holders][0]! : null;
  };
  // Why a universe reaches no one, for its orphan row's shape (null: no universe).
  const unheld = (actor: string, when: number): Unheld | null => {
    if (!actor.startsWith("universe:")) {
      return null;
    }
    const { records, held, holders } = recordsOf(actor.slice("universe:".length), when);
    return records.length === 0 ? "unrecorded" : held.length === 0 ? "recorded_later"
      : holders.size === 0 ? "no_holder" : "two_holders";
  };
  const counted: Record<string, SharedRows> = {};
  let orphans = 0;
  for (const store of owned) {
    const { column, at, platform } = store.owner;
    const db = openStore(store.path);
    try {
      for (const table of store.tables.filter((t) => t.use === "archive")) {
        const where = `shared/${store.name}/${table.table}`;
        const count = { archive: 0, platform: 0, withheld: 0, orphan: 0 };
        const given = new Map<Owner, number[]>();
        const refused = new Set<string>();
        const own = platform === null ? "0" : `${quoted(platform.column)} = ?`;
        const found = db.prepare(`SELECT rowid AS id, ${quoted(column)} AS actor, ` +
                                 `${quoted(at)} AS at, ${own} AS own FROM ` +
                                 `${quoted(table.table)} ORDER BY rowid`)
          .all(...(platform === null ? [] : [platform.value]));
        for (const row of found) {
          const actor = String(row["actor"] ?? "");
          const text = actor.trim();
          const when = Date.parse(String(row["at"] ?? ""));
          const owner = ownerOf(text, when);
          if (owner !== null && typeof owner !== "string" && owner.erasure === null) {
            count.archive += 1;
            given.set(owner, [...(given.get(owner) ?? []), Number(row["id"])]);
          } else if (owner !== null || withheld.has(text) || names(facts, actor)) {
            count.withheld += 1;
          } else if (platform !== null && actor === platform.actor && Number(row["own"]) === 1) {
            count.platform += 1;
          } else {
            count.orphan += 1;
            if (!refused.has(actor)) {
              refused.add(actor);
              problems.push({ code: "orphan_row", at: `${where}/${hidden(actor)}`,
                              place: store.path, shape: actorShape(actor, unheld(text, when)) });
            }
          }
        }
        for (const [owner, rowids] of given) {
          owner.tree.archived.push({
            path: `${IMPORTED}/${RECORDS}/shared/${store.name}`, source: store.path, whole: false,
            size: lstatSync(store.path).size, tables: [{ ...table, rows: rowids.length }],
            owner: { rows: rowids },
          });
        }
        counted[where] = count;
        orphans += count.orphan;
        const index = stores.findIndex((each) => each.at === `shared/${store.name}`);
        stores[index] = {
          at: `shared/${store.name}`,
          tables: [...stores[index]!.tables.filter((t) => t.table !== table.table),
                   { table: table.table, use: "archive", rows: count.archive },
                   { table: table.table, use: "drop", rows: count.platform + count.withheld }],
        };
      }
    } finally {
      db.close();
    }
  }
  return { rows: counted, orphans };
}

/**
 * The published apps' route bindings (`published_apps.py`): slug to `{owner, name}`, held to
 * the shape the old router read (`owner_for`), as each owner's slugs by digest (`hidden`). A
 * file the old stack could not have written stops the run loudly.
 */
function publishedApps(shared: string): Map<string, string[]> {
  const path = join(shared, PUBLISHED, PUBLISHED_APPS);
  const found = new Map<string, string[]>();
  if (!lstatExists(path)) {
    return found;
  }
  const wrong = () => new Error("a published app binding is no binding the old stack wrote");
  const document = JSON.parse(readSmall(path).toString("utf8")) as unknown;
  if (!object(document)) {
    throw wrong();
  }
  for (const [slug, row] of Object.entries(document)) {
    if (!keyed(row, ["owner"], ["name"]) || typeof row["owner"] !== "string"
        || row["owner"] === "") {
      throw wrong();
    }
    found.set(row["owner"], [...found.get(row["owner"]) ?? [], hidden(slug)]);
  }
  return found;
}

/** The old broker's deletion steps, in order (`broker/deletion_jobs.py` `STEPS`). */
const DELETION_STEPS = Object.freeze(["withdrawal", "volume", "snapshots", "custody", "billing",
                                      "credentials", "identity", "receipt"]);

/**
 * The broker's deletion jobs (`deletion_jobs`: `id`, the owner's digest, and `record`, the
 * job as `new_job` makes it), by owner: finished once every step is done, in order
 * (`load_unfinished_jobs`'s own test). A row the old code could not have written stops
 * loudly.
 */
function deletionJobs(rows: Record<string, unknown>[]):
    Map<string, { readonly id: string; readonly finished: boolean }> {
  const found = new Map<string, { id: string; finished: boolean }>();
  for (const row of rows) {
    const record = JSON.parse(String(row["record"])) as Record<string, unknown>;
    const owner = record["owner"];
    const steps = record["completed_steps"];
    if (typeof owner !== "string" || !Array.isArray(steps) || row["id"] !== sha256Hex(owner)
        || record["id"] !== row["id"]) {
      throw new Error("a deletion_jobs row is no job the old broker wrote");
    }
    found.set(owner, { id: String(row["id"]),
                       finished: JSON.stringify(steps) === JSON.stringify(DELETION_STEPS) });
  }
  return found;
}

/** Each owner's admission, by digest: the old stack's states and reasons, checked. */
function admissions(read: (store: string, table: string) => Record<string, unknown>[]) {
  const found = new Map<string, Admission>();
  for (const row of read(".broker/state/owner-identities.db", "owner_admission")) {
    const reasons = JSON.parse(String(row["reasons"])) as unknown;
    const state = row["state"];
    if ((state !== "admitted" && state !== "suspended" && state !== "erased")
        || !Array.isArray(reasons) || !reasons.every((r) => SUSPENSIONS.includes(r))
        || (state === "suspended") !== (reasons.length > 0)) {
      throw new Error("an owner_admission row is no state and reasons the old stack wrote");
    }
    found.set(String(row["digest"]), { state, reasons: reasons as string[] });
  }
  return found;
}

/** Where the backup copy is, and what is mounted read-only where. */
export interface Copy {
  readonly work: string;
  readonly manifest: Manifest;
  /** The root an owner's image is mounted at, or why it is not (`mountProblem`). */
  readonly volume: (uid: number) => { readonly root: string } | { readonly problem: string };
}

/** The survey of the whole backup copy: the fleet, then each owner. */
export function survey(copy: Copy): Fleet {
  const where = layout(copy.work);
  const problems: Problem[] = [];
  const stores: StoreCount[] = [];
  const backup = backupTime(copy.manifest);
  const { read, owned } = fleetStores(where.shared, problems, stores, backup);
  const admitted = admissions(read);
  const volumes = new Map(read(".broker/state/owner-identities.db", "owner_volumes")
    .map((row) => [String(row["principal"]), {
      uid: Number(row["uid"]), snapshot_id: row["snapshot_id"] as string | null,
      snapshot_sha256: row["snapshot_sha256"] as string | null, work: row["work"] as string | null,
    }]));
  const plans = new Map(read(".broker/plans.db", "plans").map((row) => [String(row["owner"]), {
    tier: String(row["tier"]), ends_at: row["ends_at"] as number | null,
    customer_id: row["customer_id"] as string | null,
    subscription_id: row["subscription_id"] as string | null,
  }]));
  const jobs = deletionJobs(read(".broker/state/owner-identities.db", "deletion_jobs"));
  const identities = read(".broker/state/owner-identities.db", "owner_identities")
    .map((row) => ({ principal: String(row["principal"]), uid: Number(row["machine_id"]) }));
  const digests = new Set(identities.map((identity) => sha256Hex(identity.principal)));
  // Erasure is read once, here, from every source the old stack consults.
  const erasure = erasureFacts(read, where.shared);
  if (erasure.unfinished > 0) {
    problems.push({ code: "unfinished_erasure", at: "shared/.disaster-restore.json" });
  }

  // Every fleet row is some identity's, or a counted problem: never a row nothing reads.
  const principals = new Set(identities.map((identity) => identity.principal));
  const orphans = { admission: 0, plans: 0, volumes: 0, apps: 0, shared_rows: 0 };
  for (const [digest, admission] of admitted) {
    if (!digests.has(digest) && admission.state !== "erased") {
      orphans.admission += 1;
      problems.push({ code: "orphan_row", at: `owner_admission/${digest.slice(0, 16)}` });
    }
  }
  for (const [principal] of plans) {
    if (!principals.has(principal)) {
      orphans.plans += 1;
      problems.push({ code: "orphan_row", at: `plans/${sha256Hex(principal).slice(0, 16)}` });
    }
  }
  for (const [principal, volume] of volumes) {
    if (!principals.has(principal)) {
      orphans.volumes += 1;
      problems.push({ code: "orphan_row", at: `owner_volumes/${volume.uid}` });
    }
  }
  const published = publishedApps(where.shared);
  for (const [principal, slugs] of published) {
    if (!principals.has(principal)) {
      orphans.apps += slugs.length;
      problems.push(...slugs.map((slug) => ({ code: "orphan_row" as const,
                                              at: `published/${slug}` })));
    }
  }

  // The accounts' folder and each account in it are folders, never followed through a link.
  const accounts = join(where.shared, ".broker", "accounts");
  let orphanAccounts = 0;
  let accountNames: Buffer[] = [];
  if (lstatExists(accounts)) {
    if (lstatSync(accounts).isDirectory()) {
      accountNames = entriesOf(Buffer.from(accounts));
    } else {
      problems.push(refusedEntry("unknown_entry", "shared/.broker/accounts",
                                 Buffer.from(accounts), null, backup));
    }
  }
  const accountDirs = new Set<string>();
  for (const name of accountNames) {
    const text = nameText(name);
    if (text === null || !ACCOUNT_NAME.test(text)
        || !lstatSync(at(Buffer.from(accounts), name)).isDirectory()) {
      problems.push(refusedEntry("unknown_entry", unknownAt("shared/.broker/accounts", name),
                                 at(Buffer.from(accounts), name), null, backup));
    } else if (!digests.has(text)) {
      orphanAccounts += 1;
    } else {
      accountDirs.add(text);
    }
  }
  const pins = new Map(copy.manifest.snapshots.map((pin) => [pin.uid, pin]));
  const matcher = ignoredBy(DEFAULT_IGNORES);
  // Every image's own tombstones, read before any owner is decided: every image the manifest
  // pins, an erased owner's too. One that cannot be read whole stops the run, since whom
  // its tombstones name cannot be told.
  const inImages: string[] = [];
  const unread = (uid: number, why: string) =>
    problems.push({ code: "erasure_unread", at: `erasure/${uid}/${why}` });
  const bound = new Set([...volumes.values()].map((volume) => volume.uid));
  for (const pin of copy.manifest.snapshots) {
    if (!bound.has(pin.uid)) {
      unread(pin.uid, "no_volume");
      continue;
    }
    const mounted = copy.volume(pin.uid);
    if ("problem" in mounted) {
      unread(pin.uid, "not_mounted");
      continue;
    }
    const found = imageTombstones(mounted.root);
    if ("problem" in found) {
      unread(pin.uid, found.problem);
    } else {
      inImages.push(...found.digests);
    }
  }
  // A row the manifest does not pin: an image missing from the copy, unless the row says
  // there is none (a box never run, an erased owner's snapshot released).
  for (const volume of volumes.values()) {
    if (pins.has(volume.uid)) {
      continue;
    }
    if (volume.snapshot_id !== null) {
      unread(volume.uid, "not_pinned");
    } else if (!noImage(volume)) {
      unread(volume.uid, "unpublished");
    }
  }
  const facts = withImageFacts(erasure, inImages);
  const tombstones = [...facts.facts].filter(([digest]) => !digests.has(digest));
  const owners = identities.map((identity) => {
    const digest = sha256Hex(identity.principal);
    const volume = volumes.get(identity.principal) ?? null;
    const owner: Owner = {
      principal: identity.principal, digest, key: digest.slice(0, 16),
      uid: identity.uid, admission: admitted.get(digest) ?? null,
      plan: plans.get(identity.principal) ?? null, volume,
      erasure: admitted.get(digest)?.state === "erased" ? "erased"
        : names(facts, identity.principal) ? "pending" : null,
      published: published.get(identity.principal) ?? [], centers: [], tree: newTree(),
    };
    if (owner.erasure !== null) {
      return owner;
    }
    if (accountDirs.has(digest)) {
      surveyAccount(owner, join(accounts, digest), backup);
    }
    if (volume === null && pins.has(identity.uid)) {
      // A pinned image no volume row binds: never left unread.
      owner.tree.problems.push({ code: "pin_mismatch", at: `volume/${identity.uid}` });
      return owner;
    }
    return surveyVolume(owner, copy, pins.get(volume?.uid ?? -1) ?? null, matcher, backup);
  });
  // The owned shared stores' rows, once every image's ownership records are read: a withheld
  // owner's too, whose image is read for its tombstones already, so their universes are not
  // given to an owner who made a center of the same name since.
  const bindings = owners.flatMap((owner) => {
    const uid = owner.volume?.uid;
    if (uid === undefined || !pins.has(uid)) {
      return [];
    }
    const mounted = copy.volume(uid);
    return "problem" in mounted ? [] : imageBindings(mounted.root, owner);
  });
  const shared = attributeOwned(owned, owners, bindings, facts, problems, stores);
  orphans.shared_rows = shared.orphans;
  for (const pin of copy.manifest.snapshots) {
    if (!owners.some((owner) => owner.uid === pin.uid)) {
      problems.push({ code: "pin_mismatch", at: `pin/${pin.uid}` });
    }
  }
  const noVolume = owners.filter((owner) => owner.erasure === null && owner.volume === null
                                 && !pins.has(owner.uid!))
    .length;
  const neverRan = owners.filter((owner) => owner.erasure === null && owner.volume !== null
                                 && !pins.has(owner.volume.uid) && noImage(owner.volume)).length;
  // A job whose owner is no identity: whose data it would withhold cannot be told.
  for (const [principal, job] of jobs) {
    if (!principals.has(principal)) {
      problems.push({ code: "orphan_row", at: `deletion_jobs/${job.id.slice(0, 16)}` });
    }
  }
  const erasurePending = owners.filter((owner) => owner.erasure === "pending").length;
  return { problems, stores, owners, orphanAccounts, orphans, noVolume, neverRan, erasurePending,
           erasure: facts, sharedRows: shared.rows,
           tombstones: {
             principals: tombstones.filter(([, fact]) => fact.principal !== null)
               .map(([, fact]) => fact.principal!),
             digests: tombstones.filter(([, fact]) => fact.principal === null)
               .map(([digest]) => digest),
           } };
}

function lstatExists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

/** The owner's own broker stores: the carried and archived ones under `.records/broker/`. */
function surveyAccount(owner: Owner, dir: string, backup: number): void {
  if (!lstatExists(dir)) {
    return;
  }
  const tree = owner.tree;
  visitLevel(Buffer.from(dir), ACCOUNT, "account", {
    store: (name, path, rule, tables) => {
      archive(tree, `${IMPORTED}/${RECORDS}/broker/${name}`, path, rule, tables);
      const has = (table: string) => tables.some((t) => t.table === table);
      if (name === "policy.db" && has("policy")) {
        tree.rows.policy = tables.find((t) => t.table === "policy")!.rows;
      }
      if (name === "conversations.db" && has("collection_rows")) {
        const db = openStore(path);
        try {
          const row = db.prepare("SELECT COUNT(*) AS n, " +
                                 "COALESCE(SUM(length(CAST(body AS BLOB))), 0) AS bytes " +
                                 "FROM collection_rows").get()!;
          tree.rows.collection = Number(row["n"]);
          tree.rows.body_bytes = Number(row["bytes"]);
        } finally {
          db.close();
        }
      }
    },
  }, tree.problems, tree.stores, backup);
}

/** The owner's image: its root, each center and each center's sessions. */
function surveyVolume(owner: Owner, copy: Copy, pin: { snapshot_id: string; sha256: string } | null,
                      matcher: Matcher, backup: number): Owner {
  const tree = owner.tree;
  const volume = owner.volume;
  if (volume === null) {
    return owner;
  }
  if (volume.uid !== owner.uid) {
    tree.problems.push({ code: "pin_mismatch", at: `volume/${volume.uid}` });
    return owner;
  }
  if (pin === null && noImage(volume)) {
    // A box never run: no image, so no files (the old stack formats it on first wake).
    return owner;
  }
  if (volume.work !== null) {
    tree.problems.push({ code: "pending_work", at: `volume/${volume.uid}` });
  }
  if (volume.snapshot_id === null || pin === null) {
    tree.problems.push({ code: "unpinned", at: `volume/${volume.uid}` });
    return owner;
  }
  if (pin.snapshot_id !== volume.snapshot_id || pin.sha256 !== volume.snapshot_sha256) {
    tree.problems.push({ code: "pin_mismatch", at: `volume/${volume.uid}` });
    return owner;
  }
  const mounted = copy.volume(volume.uid);
  if ("problem" in mounted) {
    tree.problems.push({ code: "not_mounted", at: `volume/${volume.uid}` });
    return owner;
  }
  const root = Buffer.from(mounted.root);
  // The root's entries first, so the centers list is read only from a store held to its rule.
  const checked = new Set<string>();
  const others: string[] = [];
  visitLevel(root, ROOT, "root", {
    store: (name, path, rule, tables) => {
      checked.add(name);
      archive(tree, `${IMPORTED}/${RECORDS}/${name}`, path, rule, tables);
    },
    user: (name, path) => walkUser(path, `${IMPORTED}/${name}`, Buffer.from(name), tree, matcher),
    other: (name) => {
      others.push(name);
    },
  }, tree.problems, tree.stores, backup);
  const centers = checked.has(".centers.db")
    ? rows(join(mounted.root, ".centers.db"), "centers")
      .map((row) => ({ name: String(row["center"]), retired: Number(row["retired"]) !== 0 }))
    : [];
  for (const center of centers) {
    if (!CENTER_NAME.test(center.name)) {
      throw new Error("a centers row is no center name the old stack mints");
    }
  }
  const names = new Set(centers.map((center) => center.name));
  for (const center of centers) {
    if (ruleOf(ROOT, center.name) !== null) {
      // A center named as a root entry would be read by that entry's rule, not as a center.
      tree.problems.push({ code: "path_collision", at: `center/${hidden(center.name)}` });
    }
  }
  const centerDirs: string[] = [];
  const owned: string[] = [];
  for (const name of others) {
    const path = Buffer.from(join(mounted.root, name));
    if (names.has(name) && lstatSync(path).isDirectory()) {
      centerDirs.push(name);
    } else if (names.has(name) || ownerNamed(ROOT, name) === null) {
      // A listed center that is no folder, or a name a platform rule gives elsewhere.
      tree.problems.push(refusedEntry("unknown_entry", unknownAt("root", name), path, ROOT,
                                      backup));
    } else if (holdsCenterEntry(path)) {
      // A center's by what it holds, its list not naming it: never carried as plain files.
      tree.problems.push(refusedEntry("unknown_center", `root/${hidden(name)}`, path, ROOT,
                                      backup));
    } else {
      owned.push(name);
    }
  }
  // The image root was the box's HOME, and its place now is `imported/` (`IMPORTED`).
  carryOwned(root, owned, IMPORTED, Buffer.alloc(0), MADE_AT_ROOT, "root", tree, matcher);
  for (const center of centerDirs) {
    const base = `${IMPORTED}/${center}`;
    const dir = Buffer.from(join(mounted.root, center));
    const ownedHere: string[] = [];
    visitLevel(dir, CENTER, `center`, {
      store: (name, path, rule, tables) =>
        archive(tree, `${base}/${RECORDS}/${name}`, path, rule, tables),
      user: (name, path) =>
        walkUser(path, `${base}/${name}`, Buffer.from(`${center}/${name}`), tree, matcher),
      other: (name, path) => {
        if (ownerNamed(CENTER, name) === null) {
          tree.problems.push(refusedEntry("unknown_entry", unknownAt("center", name), path,
                                          CENTER, backup));
        } else {
          ownedHere.push(name);
        }
      },
    }, tree.problems, tree.stores, backup);
    carryOwned(dir, ownedHere, base, Buffer.from(center), MADE_AT_CENTER, "center", tree, matcher);
  }
  const sessions = join(mounted.root, ".agent-sessions");
  if (lstatExists(sessions) && lstatSync(sessions).isDirectory()) {
    for (const name of entriesOf(Buffer.from(sessions))) {
      const center = nameText(name);
      if (center === null || !names.has(center)
          || !lstatSync(at(Buffer.from(sessions), name)).isDirectory()) {
        tree.problems.push(refusedEntry("unknown_center", `sessions/${hidden(name)}`,
                                        at(Buffer.from(sessions), name), null, backup));
        continue;
      }
      visitLevel(at(Buffer.from(sessions), name), SESSIONS, "sessions", {
        store: (store, path, rule, tables) =>
          archive(tree, `${IMPORTED}/${center}/${RECORDS}/sessions/${store}`, path, rule, tables),
      }, tree.problems, tree.stores, backup);
    }
  }
  const paths = new Set<string>();
  for (const item of [...tree.carried, ...tree.archived]) {
    if (paths.has(item.path)) {
      tree.problems.push({ code: "path_collision", at: `imported/${hidden(item.path)}` });
    }
    paths.add(item.path);
  }
  return { ...owner, centers };
}

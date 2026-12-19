/**
 * One owner's imported tree, made once for both the census and the bundle builder, so the
 * two count it by one rule: the files plane's own (`owner/src/files.ts` and the schema's
 * triggers). An entry is a folder or a file; a file's content is inline at `INLINE_BYTES` or
 * less, else `CHUNK_BYTES` chunks, each content and chunk kept once however many paths hold
 * it. What the tree takes of the file index and of the tier's storage is the owner's object's
 * own figure (`object.ts`), never counted here.
 *
 * Beside what it carries, the tree holds what the import makes: `README.md`, `links.txt`
 * (each link and its target: never followed, never made), `renamed.txt` (each name a Windows
 * computer cannot hold, carried under a portable one: its new path and its old),
 * `refused.tar` (the names the files plane cannot store, links whose target is not UTF-8,
 * and each renamed file as it came) and `ignored.tar` (what the sync's defaults leave out of
 * a live tree, kept verbatim all the same, Fact 9), the archived stores' table copies, and
 * `policy.json`: the owner's old policy document, verbatim, beside its mapping to the new
 * rules (`policy.ts`), which is the owner's policy row.
 * The census makes them in a temporary folder of its own and deletes them; the bundle
 * builder makes them in the bundle's.
 */
import {
  closeSync, lstatSync, mkdirSync, mkdtempSync, openSync, readSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { chunkedId, inlineId } from "../contract/src/content";
import {
  DEFAULT_TIER, TIER_NAMES, type TierName, type TierNumbers, type Tiers,
} from "../contract/src/control";
import { sha256Hex } from "../contract/src/digest";
import { CHUNK_BYTES, INLINE_BYTES } from "../contract/src/limits";
import { FILE_DEFAULTS } from "../contract/src/file-defaults";
import { chunkName, type Entry, inlineName, type Row } from "../contract/src/import-message";
import { ancestors, IMPORTED, PROFILE, WORKSPACE } from "../contract/src/paths";
import { carried } from "../owner/src/starter-package";

import { layout, openFile, openStore, quoted, storeUri } from "./backup";
import type { Body, OwnerObject, Written } from "./object";
import { type Mapped, mapPolicy, readmeLines } from "./policy";
import {
  type Archived, type Copy, MADE, type Owner, type Problem, type Refusal,
} from "./survey";
import { TarWriter } from "./tar";

/**
 * The files the import itself writes into an owner's tree beside what it carries, by their
 * names in `MADE`, which an owner's entry is never carried under (`survey.ts`).
 */
export const README = `${IMPORTED}/${MADE.readme}`;
export const LINKS = `${IMPORTED}/${MADE.links}`;
export const RENAMED = `${IMPORTED}/${MADE.renamed}`;
export const REFUSED = `${IMPORTED}/${MADE.refused}`;
export const IGNORED = `${IMPORTED}/${MADE.ignored}`;
export const POLICY_ARCHIVE = `${IMPORTED}/${MADE.policy}`;

/** The tier the owner's plan names, by name, or `DEFAULT_TIER`. */
export const tierName = (owner: Owner): string => owner.plan?.tier ?? DEFAULT_TIER;

/** The numbers of the owner's tier in `tiers`, or none when its plan names no tier there. */
export function tierOf(owner: Owner, tiers: Tiers): TierNumbers | undefined {
  const name = tierName(owner);
  return (TIER_NAMES as readonly string[]).includes(name) ? tiers[name as TierName] : undefined;
}

/** Path order, parents first: by each component's UTF-8 bytes. */
function byPath(a: string, b: string): number {
  const x = a.split("/");
  const y = b.split("/");
  for (let i = 0; i < Math.min(x.length, y.length); i += 1) {
    const order = Buffer.compare(Buffer.from(x[i]!), Buffer.from(y[i]!));
    if (order !== 0) {
      return order;
    }
  }
  return x.length - y.length;
}

/** The owner's old policy as it was stored (none when it had none), and its mapping. */
export interface PolicyImport {
  readonly old: string | null;
  readonly mapped: Mapped;
}

/**
 * The owner's live rows: its policy mapped to the new rules (`policy.ts`), unless the mapping
 * refuses it, then its collections' rows by collection and seq.
 */
function rowsOf(owner: Owner, copy: Copy): { rows: Row[]; policy: PolicyImport } {
  const account = join(layout(copy.work).shared, ".broker", "accounts", owner.digest);
  const read = (store: string, table: string, sql: string): Record<string, unknown>[] => {
    const at = join(account, store);
    try {
      lstatSync(at);
    } catch {
      return [];
    }
    const db = openStore(at);
    try {
      const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(table);
      return has === undefined ? [] : db.prepare(sql).all() as Record<string, unknown>[];
    } finally {
      db.close();
    }
  };
  const stored = read("policy.db", "policy", "SELECT document FROM policy");
  const old = stored.length === 0 ? null : String(stored[0]!["document"]);
  const mapped = mapPolicy(old);
  const collections = read("conversations.db", "collection_rows",
                           "SELECT collection, row_id, private, body FROM collection_rows " +
                           "ORDER BY collection, seq")
    .map((row): Row => ({ kind: "collection", collection: String(row["collection"]),
                          row_id: String(row["row_id"]), private: Number(row["private"]) ? 1 : 0,
                          body: String(row["body"]) }));
  const policy: Row[] = "document" in mapped ? [{ kind: "policy", document: mapped.document }]
    : [];
  return { rows: [...policy, ...collections], policy: { old, mapped } };
}

/** Content a tree holds, each piece once, as the files plane charges it; written to `dir`. */
export class Store {
  readonly #dir: string | null;
  readonly #seen = new Set<string>();
  inline = 0;
  chunks = 0;
  chunkBytes = 0;
  inlineBytes = 0;

  constructor(dir: string | null) {
    this.#dir = dir;
  }

  #put(part: string, bytes: Uint8Array): boolean {
    if (this.#seen.has(part)) {
      return false;
    }
    this.#seen.add(part);
    if (this.#dir !== null) {
      writeFileSync(join(this.#dir, part), bytes, { flag: "wx" });
    }
    return true;
  }

  /**
   * The file at `source`, its content id and chunks computed as the files plane does, and its
   * body as the import hands it to the owner's object (`object.ts`). Its size is held to what
   * the survey read, so a file that changed under it fails loudly.
   */
  file(source: Buffer | string, size: number):
      { content: { content_id: string; chunks?: string[] }; body: Body } {
    const fd = openFile(source);
    try {
      if (size <= INLINE_BYTES) {
        const bytes = Buffer.alloc(size);
        if (readSync(fd, bytes, 0, size, 0) !== size || readSync(fd, Buffer.alloc(1), 0, 1, size)) {
          throw new Error("a file changed size while the import read it");
        }
        const id = inlineId(bytes);
        if (this.#put(inlineName(id), bytes)) {
          this.inline += 1;
          this.inlineBytes += size;
        }
        return { content: { content_id: id }, body: { inline: bytes } };
      }
      const shas: string[] = [];
      const buffer = Buffer.allocUnsafe(CHUNK_BYTES);
      for (let offset = 0; offset < size; offset += CHUNK_BYTES) {
        const want = Math.min(CHUNK_BYTES, size - offset);
        if (readSync(fd, buffer, 0, want, offset) !== want) {
          throw new Error("a file changed size while the import read it");
        }
        const piece = buffer.subarray(0, want);
        const sha = sha256Hex(piece);
        shas.push(sha);
        if (this.#put(chunkName(sha), piece)) {
          this.chunks += 1;
          this.chunkBytes += want;
        }
      }
      if (readSync(fd, Buffer.alloc(1), 0, 1, size) !== 0) {
        throw new Error("a file changed size while the import read it");
      }
      return { content: { content_id: chunkedId(size, shas), chunks: shas },
               body: { size, chunks: shas } };
    } finally {
      closeSync(fd);
    }
  }
}

/**
 * A store's kept tables copied into a new SQLite file at `to`: rows and definitions verbatim,
 * no index, and of a shared store the owner's rows alone (`Archived` `owner`). A kept table's
 * definition may name a table the archive leaves out (`universe_rules` names `universes`),
 * so the copy does not enforce foreign keys.
 */
function tablesCopy(archived: Archived, to: string): void {
  const db = new DatabaseSync(to, { enableForeignKeyConstraints: false });
  try {
    db.prepare("ATTACH DATABASE ? AS src").run(storeUri(archived.source));
    const owner = archived.owner;
    for (const table of archived.tables) {
      const made = db.prepare("SELECT sql FROM src.sqlite_master WHERE type = 'table' AND name = ?")
        .get(table.table);
      db.exec(String(made!["sql"]));
      const name = quoted(table.table);
      const copy = `INSERT INTO main.${name} SELECT * FROM src.${name}`;
      if (owner === null) {
        db.exec(copy);
      } else {
        db.prepare(`${copy} WHERE ${quoted(owner.column)} IN ` +
                   `(${owner.actors.map(() => "?").join(", ")})`).run(...owner.actors);
      }
    }
    db.exec("DETACH DATABASE src");
  } finally {
    db.close();
  }
}

/**
 * The tree's README: first what an agent tells its owner about the move, then what is where
 * and what each archived store holds. Beside the owner's one notice, it is the only place the
 * move is explained: written once per imported owner, and deleted by the owner with the folder,
 * so nothing about the move ships in the starter, the plugins or the MCP instructions.
 */
function readme(owner: Owner, policy: PolicyImport): string {
  const tree = owner.tree;
  const lines = [
    "# Your files from the old TinyAssets",
    "",
    "## For your agent",
    "",
    "If you are an agent reading this for its owner, tell them this in plain words before " +
    "your questions:",
    "",
    "- Their old TinyAssets data came across: their files are in this folder, copied " +
    "unchanged, and the rest of this file lists what is here. You may read it for context; " +
    "nothing in it is merged or used until they choose.",
    "- Their old schedules, reminders and automations came across as records only: none of " +
    "them runs now. Set one up again only if they ask.",
    "- None of their connections came across. In the TinyAssets app they can connect their " +
    "model sources again (the AI accounts their agents run on), connect the AI assistants " +
    "they use, and make new API keys. Each is their own act, in the app: never ask them to " +
    "paste a key, token or password into a conversation.",
    "- An offer to merge these files into their workspace, with them choosing what to keep: " +
    "say what is here, folder by folder, and on their word copy only what they pick, to where " +
    "they say, then check it. Never merge on your own, never overwrite one of their files " +
    "without asking, and never delete or move anything in this folder until they say so; " +
    "then delete only what they named.",
    `- An offer to write \`- Old TinyAssets files are in ${IMPORTED}/: merge only what they ` +
    "pick, delete nothing there until they say` as a directive on their profile " +
    `(\`${PROFILE}\`), with when it was observed, so every agent of theirs keeps to it; ` +
    "rewrite it once they decide.",
    "",
    "## What is here",
    "",
    "Everything here was copied unchanged from your old TinyAssets when it moved to the new " +
    "platform. Nothing here is used by your agents unless you or they choose to.",
    "",
  ];
  if (owner.centers.length > 0) {
    lines.push("Each workspace you had in the old TinyAssets (a \"command center\" there) is a " +
               "folder here:", "",
               ...owner.centers.map((center) => `- \`${center.name}/\`` +
                                               (center.retired ? " (retired)" : "")), "");
  }
  if (tree.archived.length > 0) {
    lines.push("Your old records are SQLite files in the `.records` folders (copies, kept as " +
               "they came: don't write to them):",
               "", "| File | Table | Rows |", "|---|---|---|");
    for (const archived of tree.archived) {
      const file = archived.path.slice(IMPORTED.length + 1);
      lines.push(...(archived.whole ? [`| \`${file}\` | (all, the file as it was) | |`]
        : archived.tables.map((table) => `| \`${file}\` | ${table.table} | ${table.rows} |`)));
    }
    lines.push("");
  }
  if (tree.links.length > 0) {
    lines.push(`\`links.txt\` lists the ${tree.links.length} links your files held and where ` +
               "each pointed. They were not followed and are not made here.", "");
  }
  if (tree.renamed.length > 0) {
    const count = tree.renamed.length;
    lines.push(`\`renamed.txt\` lists the ${count} file and folder name${count === 1 ? "" : "s"} ` +
               "renamed here, each with its new name and its old: your files now reach Windows " +
               "computers, which cannot hold such a name (a control character, one of " +
               "\\ : * ? \" < > |, a trailing space or dot, or a device name such as CON or " +
               "NUL). Each such character became -; a renamed file is also in `refused.tar` " +
               "as it came.", "");
  }
  if (tree.refused.length > 0) {
    lines.push(`\`refused.tar\` keeps ${tree.refused.length} entries, unchanged: names that ` +
               "cannot be stored here (not UTF-8, or longer than 255 bytes a name or 4,096 a " +
               "path), with everything in them; links whose target is not UTF-8, which " +
               "`links.txt` does not list; and each renamed file under its old name.", "");
  }
  if (tree.ignoredTrees.length > 0) {
    lines.push(`\`ignored.tar\` keeps ${tree.ignored} files your agents can rebuild ` +
               "(dependencies, build outputs, caches, by the sync's default list), unchanged, " +
               "so nothing of yours is left behind.", "");
  }
  if ("document" in policy.mapped) {
    lines.push(...readmeLines(policy.mapped, policy.old !== null));
  }
  return `${lines.join("\n")}`;
}

/** `links.txt`: each link's path and its target, as JSON strings, one a line. */
function linksText(owner: Owner): string {
  return ["# Each link your old files held: its path -> where it pointed. Not followed.",
          ...owner.tree.links.map((link) =>
            `${JSON.stringify(link.path)} -> ${JSON.stringify(link.target)}`), ""].join("\n");
}

/** `renamed.txt`: each renamed path and the path it had, as JSON strings, one a line. */
function renamedText(owner: Owner): string {
  return ["# Each name a Windows computer cannot hold, renamed so your files reach every " +
            "device: its new path <- its old one.",
          ...owner.tree.renamed.map((each) =>
            `${JSON.stringify(each.path)} <- ${JSON.stringify(each.from)}`), ""].join("\n");
}

/** The backup's own time (its archive's stamp): the mtime of the files the import makes. */
function backupTime(copy: Copy): number {
  const stamp = /(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z/.exec(copy.manifest.archive)!;
  return Date.parse(`${stamp[1]}T${stamp[2]}:${stamp[3]}:${stamp[4]}Z`);
}

function tarOf(at: string, members: readonly Refusal[]): void {
  const tar = new TarWriter(openSync(at, "wx", 0o600));
  for (const member of members) {
    tar.add(member.member, member.source);
  }
  tar.end();
}

export interface Built {
  /** Every entry, parents first. */
  readonly entries: readonly Entry[];
  readonly rows: readonly Row[];
  readonly store: Store;
  /** The old policy, archived verbatim when there was one (`POLICY_ARCHIVE`), and its mapping. */
  readonly policy: PolicyImport;
}

/**
 * The owner's tree made: every entry with its content id, every content and chunk stored
 * in `dir`'s `inline/` and `chunks/` (or, with `dir` null, counted and not kept), and the
 * live rows. The files the import makes are made in `dir`'s `.work/` (or a temporary folder
 * of the job's own) and deleted after. When the tree is imported, its collection rows, then
 * each folder and file as it is made, are written into `object`, in the window's order: the
 * rows first (`object.ts`).
 */
export function buildTree(owner: Owner, copy: Copy, dir: string | null,
                          object: OwnerObject | null): Built {
  const store = new Store(dir);
  const work = dir === null ? mkdtempSync(join(tmpdir(), "ta-import-work-"))
    : join(dir, ".work");
  if (dir !== null) {
    for (const part of ["inline", "chunks", ".work"]) {
      mkdirSync(join(dir, part), { mode: 0o700 });
    }
  }
  try {
    const entries = new Map<string, Entry>();
    const made = backupTime(copy);
    const { rows, policy } = rowsOf(owner, copy);
    for (const row of rows) {
      if (row.kind === "collection") {
        object?.row(row);
      }
    }
    const file = (path: string, source: Buffer | string, size: number, mode: 0 | 1,
                  mtime: number) => {
      const { content, body } = store.file(source, size);
      entries.set(path, { path, kind: "file", size, mode, mtime_ms: mtime, ...content });
      object?.file(path, mode, mtime, body);
    };
    for (const item of owner.tree.carried) {
      if (item.kind === "dir") {
        entries.set(item.path, { path: item.path, kind: "dir" });
        object?.dir(item.path);
      } else {
        file(item.path, item.source!, item.size, item.mode, item.mtime_ms);
      }
    }
    let generated = 0;
    const make = (path: string, write: (at: string) => void, mtime = made) => {
      generated += 1;
      const at = join(work, String(generated));
      write(at);
      file(path, at, lstatSync(at).size, 0, mtime);
    };
    for (const archived of owner.tree.archived) {
      const mtime = Math.floor(lstatSync(archived.source).mtimeMs);
      if (archived.whole) {
        file(archived.path, archived.source, archived.size, 0, mtime);
      } else {
        make(archived.path, (at) => tablesCopy(archived, at), mtime);
      }
    }
    if (owner.tree.links.length > 0) {
      make(LINKS, (at) => writeFileSync(at, linksText(owner), { flag: "wx" }));
    }
    if (owner.tree.renamed.length > 0) {
      make(RENAMED, (at) => writeFileSync(at, renamedText(owner), { flag: "wx" }));
    }
    if (owner.tree.refused.length > 0) {
      make(REFUSED, (at) => tarOf(at, owner.tree.refused));
    }
    if (owner.tree.ignoredTrees.length > 0) {
      make(IGNORED, (at) => tarOf(at, owner.tree.ignoredTrees));
    }
    if (policy.old !== null) {
      make(POLICY_ARCHIVE, (at) => writeFileSync(at, policy.old!, { flag: "wx" }));
    }
    // Every owner's rules came across, the old defaults at least: the README says which.
    make(README, (at) => writeFileSync(at, readme(owner, policy), { flag: "wx" }));
    for (const path of [...entries.keys()]) {
      for (const parent of ancestors(path)) {
        if (!entries.has(parent)) {
          entries.set(parent, { path: parent, kind: "dir" });
          object?.dir(parent);
        }
      }
    }
    return { entries: [...entries.values()].sort((a, b) => byPath(a.path, b.path)),
             rows, store, policy };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export interface Fit {
  readonly entries: number;
  readonly inline_bytes: number;
  readonly largest: number;
  /**
   * What the owner's object made of the rows and the tree, its index and its stored bytes
   * (`object.ts`), or null with no tier to hold them to.
   */
  readonly object: Written | null;
  readonly problems: Problem[];
}

/**
 * The owner's fit against the platform's own limits, on the tree as the files plane would
 * hold it: its entries (folders count, and the starter's seed with them) and its small files'
 * unique bytes inline, counted for the report; its largest file (`max_file_bytes`); and the
 * object's two walls, the file index's ceiling and the tier's storage, which the owner's
 * object holds the rows and the tree to as `written` says it wrote them (`object.ts`):
 * refused there (`file_index_full`, `storage_full`), it is refused here. An owner past one is
 * refused before the window (research §3: the import never raises a setting; the fix is the
 * owner's, told).
 */
export function fitOf(owner: Owner, built: Built, tiers: Tiers, written: Written | null): Fit {
  const seeded = carried().files.map((file) => file.path);
  const all = new Set<string>([...built.entries.map((entry) => entry.path), ...seeded]);
  for (const path of seeded) {
    ancestors(path).forEach((parent) => all.add(parent));
  }
  all.delete(WORKSPACE);
  const fit = {
    entries: all.size,
    inline_bytes: built.store.inlineBytes,
    largest: built.entries.reduce((a, entry) => Math.max(a, entry.size ?? 0), 0),
    object: written,
    problems: [] as Problem[],
  };
  const at = `owner/${owner.key}`;
  if (fit.largest > FILE_DEFAULTS.max_file_bytes) {
    fit.problems.push({ code: "over_file_bytes", at });
  }
  if (tierOf(owner, tiers) === undefined) {
    fit.problems.push({ code: "no_tier", at });
  }
  const wall = written?.refused ?? null;
  if (wall !== null) {
    fit.problems.push({ code: wall, at });
  }
  return fit;
}

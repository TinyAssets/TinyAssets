/**
 * A package's install by copy (ADR-039 decision 3; the founder's call 9 of 2026-11-21): a
 * package is a folder `folderPackage` takes, the one rule the owner app's list keeps too, and
 * installing it copies the folder whole as a new agent, `/workspace/agents/<agent>/`, which is
 * then the owner's own to change as files. The starter's `main` is one. The one way a package is
 * installed: the MCP door's `package_copy`, which the owner app's New agent picker calls through
 * `tools/package_copy`, the one way the app makes an agent.
 *
 * Any owner publishes a package by naming its folder in `/workspace/published.json`
 * (`PUBLISHED`, `publishedPackages`), and withdraws it by taking the name out. Another owner
 * lists them by `package_list` (`packageList`), a message its outbox sends through the
 * postmaster (`outbox.ts`), and reaches only those, as a visitor the postmaster carries
 * (ADR-032 d2; `package-directory.md`, `package-directory-2.md`):
 * `publishedPackages`, the directory, and `publishedFiles`, the package's files a page at a time,
 * their bytes as stored, which the installer writes as its own copy, every page of one read
 * of the folder as the first found it (its `state`). Nothing else of the publisher's
 * crosses: no path outside the folder, no kept version but the current one, and no entry's
 * version, writer or time. The installer (`package_copy` with `owner`, `copiedFrom`) stages
 * each page's entries as they come and lands the copy whole in one unit (`Files.stage`,
 * `land`; `package-directory-3.md`).
 */
import {
  AGENT_FILES, agentPath, checkDefinitionFile, definitionText, folderPackage, type PackageEntry,
  packageRead, publishedPackages,
} from "../../contract/src/agent-definition";
import { keyed, whole } from "../../contract/src/checks";
import { chunkPlan } from "../../contract/src/content";
import { sha256Hex } from "../../contract/src/digest";
import type { ChunkGet } from "../../contract/src/files";
import { BATCH_BYTES, INLINE_BYTES, MAX_LIST } from "../../contract/src/limits";
import { AGENTS_DIR, PUBLISHED, storedPath } from "../../contract/src/paths";
import { Refusal, refusalOf } from "../../contract/src/refusal";
import { slotted } from "../../contract/src/slots";
import { HEX64, randomHex } from "../../contract/src/ids";
import { agentId } from "../../contract/src/text";
import { principal } from "../../contract/src/text";
import type { Door } from "./door";
import { type Entry, fileWriter, type FilesDoorNeeds, ownersTree } from "./files";
import { ADMITTED_FILE_BYTES } from "./holds";
import type { OutboxDoorNeeds } from "./outbox";
import { wholeFile } from "./whole";

/**
 * One of a package's own two files as `folderPackage` takes it: its entry, and the file read
 * whole where `reads` says of that entry, the entry then the file as read.
 */
async function held(o: FilesDoorNeeds, path: string, reads: (entry: Entry | null) => boolean):
    Promise<{ entry: PackageEntry | null; whole: Awaited<ReturnType<typeof wholeFile>> }> {
  const entry = await o.door(() => o.files.stat(path));
  if (!reads(entry)) {
    return { entry, whole: null };
  }
  const whole = await wholeFile(o, path, slotted);
  return { entry: whole && { kind: "file", size: whole.bytes.length }, whole };
}

/**
 * The package `folder` is, by `folderPackage`, and its manifest as read: `agent.json`'s entry
 * alone, as the rule reads it, so a directory of many reads no agent's file.
 */
async function packageAt(o: FilesDoorNeeds, folder: string) {
  const manifest = await held(o, `${folder}/${AGENT_FILES.package}`, packageRead);
  const agent = await held(o, `${folder}/${AGENT_FILES.agent}`, () => false);
  const found = folderPackage(folder, { agent: agent.entry, manifest: manifest.entry,
                                        bytes: manifest.whole?.bytes ?? null });
  return { found, manifest: manifest.whole! };
}

/** The folders the owner publishes, by its `published.json`: none where it has none. */
async function publishedMark(o: FilesDoorNeeds): Promise<readonly string[]> {
  const read = await wholeFile(o, PUBLISHED, slotted);
  return read === null ? [] : publishedPackages(definitionText(PUBLISHED, read.bytes));
}

/** The refusals of a published folder that is no package, which the directory tells. */
const NOT_A_PACKAGE: readonly string[] = Object.freeze(["not_found", "invalid",
                                                        "agent_file_invalid"]);

/**
 * What an install is asked: the package's folder, and the new agent's name; or, with `owner`,
 * the name another owner publishes it under (`publishedPackages`).
 */
export interface PackageCopyRequest {
  readonly package: string;
  readonly agent: string;
  readonly owner?: string;
}

/** What a listing of another owner's packages is asked: that owner, the publisher. */
export interface PackageListRequest {
  readonly owner: string;
}

/** The directory of an owner's published packages, as `publishedPackages` answers it. */
export interface PackageDirectory {
  readonly packages: { package: string; description: string }[];
  readonly refused: { package: string; why: string }[];
}

/**
 * What a published package's page is asked: the package by its folder's name, and where the
 * last page left off (its `next`).
 */
export interface PublishedFilesRequest {
  readonly package: string;
  readonly after?: string;
  readonly offset?: number;
  readonly state?: string;
}

/** A file of a published package as a page shows it, its path relative to the folder. */
interface ShownFile {
  readonly path: string;
  readonly kind: "file";
  readonly size: number;
  readonly mode: number;
  readonly offset: number;
}

/**
 * One entry of a published package's page, its path relative to the package's folder: a
 * folder, or a piece of a file, its bytes as stored from `offset` (a small file whole, a larger
 * one a stored chunk a piece), with the file's size and mode; a larger file's first piece
 * names its chunks' hashes in order (`chunks`), which its installer's upload begins with.
 */
export type PublishedPiece = { readonly path: string; readonly kind: "dir" }
  | (ShownFile & { readonly bytes: Uint8Array; readonly chunks?: readonly string[] });

/**
 * Where the next page starts: after the path `after`, or, with `offset` past 0, inside that
 * file, from `offset`; and the folder's `state` as the first page read it
 * (`Files.stateOf`), which a next page refuses (`conflict`) once the folder's own moved.
 */
export interface PublishedNext {
  readonly after: string;
  readonly offset: number;
  readonly state: string;
}

/** A page as its unit lays it out: each chunked piece's bytes still to fetch, by index. */
type Laid = { readonly path: string; readonly kind: "dir" }
  | (ShownFile & { readonly bytes: Uint8Array })
  | (ShownFile & { readonly chunk: number; readonly chunks?: readonly string[] });

/** What an install from another owner was asked, as its first unit checked it. */
interface Remote {
  readonly agent: string;
  readonly target: string;
  readonly name: string;
  readonly publisher: string;
  readonly writer: string;
}

/** A page as the publisher answered it, every field checked, or refused (`invalid`). */
function pageOf(value: unknown): { entries: PublishedPiece[]; next: PublishedNext | null } {
  const bad = () => new Refusal("invalid", "the publisher's answer is not a package's page");
  if (!keyed(value, ["entries", "next"]) || !Array.isArray(value["entries"])) {
    throw bad();
  }
  const next = value["next"];
  if (next !== null && !(keyed(next, ["after", "offset", "state"])
      && typeof next["after"] === "string" && whole(next["offset"], 0)
      && typeof next["state"] === "string")) {
    throw bad();
  }
  const entries = value["entries"].map((piece: unknown): PublishedPiece => {
    if (keyed(piece, ["path", "kind"]) && typeof piece["path"] === "string"
        && piece["kind"] === "dir") {
      return { path: piece["path"], kind: "dir" };
    }
    if (keyed(piece, ["path", "kind", "size", "mode", "offset", "bytes"], ["chunks"])
        && typeof piece["path"] === "string" && piece["kind"] === "file"
        && whole(piece["size"], 0) && (piece["mode"] === 0 || piece["mode"] === 1)
        && whole(piece["offset"], 0) && piece["bytes"] instanceof Uint8Array
        && (piece["chunks"] === undefined || (Array.isArray(piece["chunks"])
          && piece["chunks"].every((sha: unknown) => typeof sha === "string"
                                   && HEX64.test(sha))))) {
      return { path: piece["path"], kind: "file", size: piece["size"] as number,
               mode: piece["mode"], offset: piece["offset"] as number, bytes: piece["bytes"],
               ...piece["chunks"] === undefined ? {} : { chunks: piece["chunks"] as string[] } };
    }
    throw bad();
  });
  return { entries, next: next as PublishedNext | null };
}

/**
 * Another owner's published package `name` installed as the agent `agent`, through the outbox
 * (`package-directory-3.md` decision 4): its first page, then each `next`, each entry staged
 * as it comes, its path below the copy (`Files.stage`): a folder, a small file's bytes, or a
 * larger file's pieces put under its upload, each checked against its hash first, the upload
 * staged at its last piece, one upload open at a time. Then the package is checked as a local
 * install checks it, from the bytes the pages sent (`folderPackage`, `checkDefinitionFile`),
 * and the stage lands as the caller's write in the owner's trees (`ownersTree`), in the unit
 * that checks it. A refusal at any page, the publisher's or the postmaster's, or of any piece,
 * fails the install whole, nothing written; the stage and any open upload end however it
 * ended.
 */
async function copiedFrom(o: FilesDoorNeeds & OutboxDoorNeeds, door: Door<PackageCopyRequest>,
                          asked: Remote): Promise<{ agent: string; entry: Entry }> {
  const stage = randomHex(16);
  // The agent's files an install checks before it lands, by their names in the package.
  const checked: readonly string[] = [AGENT_FILES.package, AGENT_FILES.agent, AGENT_FILES.mcp,
                                      AGENT_FILES.hooks];
  const read = new Map<string, { kind: string; size: number; bytes: Uint8Array | null }>();
  // The larger file whose pieces are coming: its upload, its chunk list and its next offset.
  let file: { path: string; name: string; mode: number; size: number; chunks: readonly string[];
              intent: string; missing: Set<string>; offset: number } | null = null;
  const bad = (why: string) => new Refusal("invalid", `the publisher's page ${why}`);
  try {
    let next: PublishedNext | null = null;
    do {
      const page = pageOf(await o.outbox.post(asked.publisher, "publishedFiles",
                                              { package: asked.name, ...next ?? {} }));
      if (page.entries.length === 0 && page.next !== null) {
        throw bad("holds nothing and goes on");
      }
      for (const piece of page.entries) {
        // Below the copy: a stored path has no empty, `.` or `..` component (`storedPath`).
        const path = storedPath(`${asked.target}/${piece.path}`);
        const top = checked.includes(piece.path) ? piece.path : null;
        if (piece.kind === "dir" || piece.offset === 0) {
          if (file !== null) {
            throw bad(`ends ${file.name} before its last piece`);
          }
          if (top !== null) {
            read.set(top, { kind: piece.kind, size: piece.kind === "dir" ? 0 : piece.size,
                            bytes: null });
          }
        }
        if (piece.kind === "dir") {
          await o.door(() => o.files.stage(stage, path, asked.writer, { kind: "dir" }));
          continue;
        }
        // A definition file's piece out of its place has no entry here: the check below
        // refuses it, in the words every such piece is refused in.
        const definition = top === null ? undefined : read.get(top);
        if (definition !== undefined && piece.size <= ADMITTED_FILE_BYTES) {
          definition.bytes = piece.bytes;
        }
        if (piece.offset === 0 && piece.size <= INLINE_BYTES) {
          if (piece.bytes.byteLength !== piece.size || piece.chunks !== undefined) {
            throw bad(`sends ${piece.path} as other than its bytes`);
          }
          await o.door(() => o.files.stage(stage, path, asked.writer,
                                           { kind: "file", mode: piece.mode, bytes: piece.bytes }));
          continue;
        }
        if (piece.offset === 0) {
          const chunks = piece.chunks ?? [];
          const begun = await o.door(() => o.files.begin(piece.size, chunks, asked.writer));
          file = { path, name: piece.path, mode: piece.mode, size: piece.size, chunks,
                   intent: begun.intent_id, missing: new Set(begun.missing), offset: 0 };
        }
        if (file === null || file.path !== path || file.offset !== piece.offset
            || file.size !== piece.size || file.mode !== piece.mode) {
          throw bad(`sends a piece of ${piece.path} out of its place`);
        }
        const index = file.chunks.length - chunkPlan(file.size - file.offset).length;
        const sha256 = file.chunks[index]!;
        if (piece.bytes.byteLength !== chunkPlan(file.size)[index]
            || sha256Hex(piece.bytes) !== sha256) {
          throw bad(`sends a piece of ${piece.path} that is not its hash's bytes`);
        }
        if (file.missing.delete(sha256)) {
          await o.files.upload(file.intent, [{ sha256, bytes: piece.bytes }]);
        }
        file.offset += piece.bytes.byteLength;
        if (file.offset === file.size) {
          const { intent, mode } = file;
          await o.door(() => o.files.stage(stage, path, asked.writer, { kind: "file", mode,
                                                                         intent }));
          file = null;
        }
      }
      next = page.next;
    } while (next !== null);
    if (file !== null) {
      throw bad(`ends ${file.name} before its last piece`);
    }
    const held = (name: string) => read.get(name) ?? null;
    const manifest = held(AGENT_FILES.package);
    folderPackage(asked.name, {
      agent: held(AGENT_FILES.agent), manifest,
      bytes: manifest !== null && packageRead(manifest) ? manifest.bytes : null,
    });
    for (const name of [AGENT_FILES.agent, AGENT_FILES.mcp, AGENT_FILES.hooks]) {
      const found = held(name);
      const at = `${asked.name}/${name}`;
      if (found === null) {
        continue;
      }
      if (found.kind !== "file") {
        throw new Refusal("invalid", `${at} is not a file`);
      }
      if (found.bytes === null) {
        throw new Refusal("invalid", `${at} is past the ${ADMITTED_FILE_BYTES} bytes the ` +
                          "owner's object reads whole");
      }
      checkDefinitionFile(agentPath(asked.agent, name), definitionText(at, found.bytes));
    }
    return await o.door(() => {
      const { account, binding } = door.check();
      ownersTree(o, binding, account, "PACKAGE.copy", door.request, asked.target);
      return { agent: asked.agent, entry: o.files.land(stage, asked.target, asked.writer) };
    });
  } finally {
    const open = file;
    await o.door(() => {
      if (open !== null) {
        o.files.abort(open.intent);
      }
      o.files.unstage(stage);
    });
    await o.sync();
  }
}

export const packagesDoors = Object.freeze({
  /**
   * The package at `package` installed as the agent `agent`: a package by `folderPackage`, its
   * agent's JSON files read whole and checked by their readers, then the folder copied in one
   * unit (`Files.copy`), never over anything there, as the caller's write in the owner's trees
   * (`ownersTree`, as `file_write` there). A checked file changed before the copy refuses it
   * (`conflict`): nothing is written that was not checked as it is. With `owner`, the package
   * that owner publishes as `package`, copied through the outbox (`copiedFrom`).
   */
  async packageCopy(o: FilesDoorNeeds & OutboxDoorNeeds, door: Door<PackageCopyRequest>):
      Promise<{ agent: string; entry: Entry }> {
    const asked = await o.door((): Remote | (Omit<Remote, "name" | "publisher"> & {
        from: string }) => {
      const { account, binding, r } = door.check();
      const agent = agentId(r["agent"]);
      const target = `${AGENTS_DIR}/${agent}`;
      ownersTree(o, binding, account, "PACKAGE.copy", door.request, target);
      // Refused before any page is asked; the unit that lands the copy checks it again.
      o.files.vacant(target);
      const writer = fileWriter(account);
      return r["owner"] === undefined ? { agent, target, writer, from: storedPath(r["package"]) }
        : { agent, target, writer, name: agentId(r["package"]), publisher: principal(r["owner"]) };
    });
    if (!("from" in asked)) {
      return await copiedFrom(o, door, asked);
    }
    const { from } = asked;
    const at = (name: string) => `${from}/${name}`;
    const { manifest } = await packageAt(o, from);
    const read = new Map<string, string | null>([[at(AGENT_FILES.package), manifest.content_id]]);
    // The agent's JSON files an install checks by their readers before it copies.
    for (const name of [AGENT_FILES.agent, AGENT_FILES.mcp, AGENT_FILES.hooks]) {
      const whole = await wholeFile(o, at(name), slotted);
      read.set(at(name), whole?.content_id ?? null);
      if (whole !== null) {
        checkDefinitionFile(agentPath(asked.agent, name), definitionText(at(name), whole.bytes));
      }
    }
    try {
      return await o.door(() => {
        const { account, binding } = door.check();
        ownersTree(o, binding, account, "PACKAGE.copy", door.request, asked.target);
        return { agent: asked.agent, entry: o.files.copy(from, asked.target, {
          writer: fileWriter(account), expected: read }) };
      });
    } finally {
      await o.sync();
    }
  },

  /**
   * The directory of another owner's published packages, `owner`'s: its `publishedPackages`,
   * asked as this owner visiting, through the outbox and the postmaster; its answer, or its
   * refusal, unchanged. An owner naming itself, or no owner, is refused by the postmaster's
   * visitor binding (`invalid`).
   */
  async packageList(o: OutboxDoorNeeds & Pick<FilesDoorNeeds, "door">,
                    door: Door<PackageListRequest>): Promise<PackageDirectory> {
    const publisher = await o.door(() => principal(door.check().r["owner"]));
    return await o.outbox.post(publisher, "publishedPackages") as PackageDirectory;
  },

  /**
   * The directory of the owner's published packages: each folder `published.json` names, by its
   * name and its manifest's description, a package by `folderPackage` as the install reads it;
   * one the rule refuses is `refused` in its words. None where the owner publishes none.
   */
  async publishedPackages(o: FilesDoorNeeds, door: Door): Promise<PackageDirectory> {
    await o.door(() => door.check());
    const packages: { package: string; description: string }[] = [];
    const refused: { package: string; why: string }[] = [];
    for (const name of await publishedMark(o)) {
      try {
        const { found } = await packageAt(o, `${AGENTS_DIR}/${name}`);
        packages.push({ package: name, description: found.description });
      } catch (error) {
        const refusal = refusalOf(error);
        if (refusal === null || !NOT_A_PACKAGE.includes(refusal.code)) {
          throw error;
        }
        refused.push({ package: name, why: refusal.message });
      }
    }
    return { packages, refused };
  },

  /**
   * A page of the published package `package`: its entries below its folder, a folder before
   * what it holds, from where the last page left off, each file's bytes as stored, verbatim:
   * at most `MAX_LIST` entries and `BATCH_BYTES` of bytes, a page's first piece whatever its
   * size, so a page crosses the postmaster's two calls well inside Workers RPC's 32 MiB. A
   * folder `published.json` does not name is `not_found` in one set of words whether or not it
   * is there; one that is no package is refused in the package rule's words; one withdrawn
   * between pages, at the next. The pages are one read of the folder as the first page found
   * it: a next page after any change to what it holds, or a folder holding other files under
   * its name, is `conflict` (`Files.stateOf`), so an install never mixes two states of it;
   * a rewrite of equal bytes, or a folder holding the same files, reads on into the same copy.
   * A page reads at most twice the folder's size for it, whatever the cursor or when it
   * comes: as many history rows as it has entries, then its entries (`Files.stateOf`).
   */
  async publishedFiles(o: FilesDoorNeeds, door: Door<PublishedFilesRequest>):
      Promise<{ entries: PublishedPiece[]; next: PublishedNext | null }> {
    const { r } = await o.door(() => door.check());
    const name = agentId(r["package"]);
    if (!(await publishedMark(o)).includes(name)) {
      throw new Refusal("not_found", `no published package ${name}`);
    }
    const folder = `${AGENTS_DIR}/${name}`;
    await packageAt(o, folder);
    const from = r["after"] === undefined ? null : storedPath(`${folder}/${r["after"]}`);
    const offset = r["offset"] ?? 0;
    if (!whole(offset, 0) || (offset > 0 && from === null)) {
      throw new Refusal("invalid", "offset is a whole number, past 0 only inside a file");
    }
    const asked = r["state"] === undefined ? undefined : String(r["state"]);
    if ((from === null) !== (asked === undefined) || (asked !== undefined && !HEX64.test(asked))) {
      throw new Refusal("invalid", "a next page carries its first page's state, and only it");
    }
    const fetched: ChunkGet[] = [];
    const page = await o.door((): { entries: Laid[]; next: PublishedNext | null } => {
      const state = o.files.stateOf(folder);
      if (asked !== undefined && asked !== state) {
        throw new Refusal("conflict", `${name} changed as it was read; read the package again`);
      }
      const entries: Laid[] = [];
      let bytes = 0;
      const relative = (path: string) => path.slice(folder.length + 1);
      const fits = (size: number) => entries.length < MAX_LIST
        && (entries.length === 0 || bytes + size <= BATCH_BYTES);
      /**
       * The file's pieces from `start` laid out: null once the file is in the page, "full"
       * where its first piece is not, or where the next page goes on inside it.
       */
      const take = (entry: Entry, inline: Uint8Array | null, start: number):
          PublishedNext | "full" | null => {
        const shown = { path: relative(entry.path), kind: "file" as const, size: entry.size,
                        mode: entry.mode };
        const content = inline === null ? o.files.open(entry.path) : null;
        const stored = inline ?? content?.inline;
        let at = 0;
        const pieces = stored !== undefined ? [{ at: 0, size: entry.size, sha256: null }]
          : (content!.chunks ?? []).map(({ sha256, size }) => {
            at += size;
            return { at: at - size, size, sha256 };
          });
        if (start > 0 && !pieces.some((piece) => piece.at === start)) {
          throw new Refusal("invalid", `offset ${start} starts no piece of ${shown.path}`);
        }
        for (const piece of pieces.filter((each) => each.at >= start)) {
          if (!fits(piece.size)) {
            return piece.at === 0 ? "full" : { after: shown.path, offset: piece.at, state };
          }
          bytes += piece.size;
          // A larger file's first piece names its chunks, which its installer's upload begins with.
          const named = piece.at === 0 ? { chunks: pieces.map((each) => each.sha256!) } : {};
          entries.push(piece.sha256 === null ? { ...shown, offset: 0, bytes: stored! }
            : { ...shown, offset: piece.at, ...named,
                chunk: fetched.push({ sha256: piece.sha256 }) - 1 });
        }
        return null;
      };
      if (offset > 0) {
        const entry = o.files.stat(from);
        if (entry?.kind !== "file") {
          throw new Refusal("invalid", `${relative(from!)} is no file a page goes on in`);
        }
        const left = take(entry, null, offset);
        if (left !== null) {
          return { entries, next: left as PublishedNext };
        }
      }
      const scanned = o.files.scan(folder, from, MAX_LIST);
      let last = from === null ? null : relative(from);
      for (const entry of scanned.entries) {
        const left = entry.kind === "dir" ? (fits(0) ? null : "full")
          : take(entry, entry.inline, 0);
        if (left === "full") {
          return { entries, next: { after: last!, offset: 0, state } };
        }
        if (left !== null) {
          return { entries, next: left };
        }
        if (entry.kind === "dir") {
          entries.push({ path: relative(entry.path), kind: "dir" });
        }
        last = relative(entry.path);
      }
      return { entries, next: scanned.next === null ? null
        : { after: relative(scanned.next), offset: 0, state } };
    });
    const chunks = fetched.length === 0 ? [] : await o.files.fetch(fetched);
    return {
      entries: page.entries.map((entry): PublishedPiece => {
        if (!("chunk" in entry)) {
          return entry;
        }
        const { chunk, ...shown } = entry;
        return { ...shown, bytes: chunks[chunk]! };
      }),
      next: page.next,
    };
  },
});

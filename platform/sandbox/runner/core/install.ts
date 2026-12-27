/**
 * An engine's CLI installed by its record's lock, with no package manager and no install
 * script, at any place (`docs/decisions/untangle-2026-11/device-install.md`): the lock is the
 * whole install, each package by its `resolved` URL and `integrity`, so nothing but the lock,
 * the registry and this module runs.
 *
 * - **The lock** is the record's: its SHA-256 the record's `lock_sha256`, its scripts each
 *   accounted for by the record (`scriptProblems`), or nothing is fetched.
 * - **Each package** this system takes (an optional one whose `os` or `cpu` excludes it, or a
 *   platform package the record's `placed` does not name for it, is skipped) is fetched only
 *   from the record's `hosts.registry` over https, within `FETCH_MS` and `FETCH_MAX_BYTES`,
 *   checked by its SHA-512 against the lock's `integrity` before a byte of it is unpacked, then
 *   unpacked as regular files and folders alone under its own path (the tarball's top folder
 *   stripped, as npm strips it). Any other entry, a name that is absolute or holds `..`, or
 *   more than `UNPACKED_MAX_BYTES` fails the install loudly (Fact 8).
 * - **Then** the record's `placed` (the one file a script would have put in place), and its
 *   bin linked at `node_modules/.bin`, as `npm ci` lays it out (`layout.ts` `engineBin`); its
 *   `verify_argv` run as the place runs an engine (`runs`: its user and its PATH, so no vendor
 *   code runs as the process that installs, which may be root, and an engine's `env node`
 *   finds the place's Node), its output naming the record's version; and the marker
 *   (`markInstalled`) written last.
 * - **Every folder and file** has its mode set whatever the umask: folders 0755 (the engines'
 *   own 0700 where this makes it), files 0644 or 0755, so a tree root writes under a umask of
 *   077 is the same tree its user's runner can run.
 * - **All of it in `<engines>/.<id>.next`**, renamed over `<engines>/<id>` only once whole, so
 *   no run and no `installedAt` sees half an install, and a failed one leaves the last whole.
 *   The last is moved aside to `.<id>.old` for the swap; an install cut short between the
 *   two renames leaves it there, and `putBack` puts it back: the next install before anything
 *   else, and a device's runner as it opens.
 *
 * It reads of a record its install and the home its check runs in (`InstallRecord`), and
 * imports nothing that reads a record whole, so the template's bundle of it
 * (`template/engines.ts`) carries no record but those it installs.
 *
 * The tar reader is this module's own: the pinned tarballs hold ustar regular files, folders
 * (`@types/node`'s) and pax headers that only restate the next file's path and size
 * (`buffer-equal-constant-time`'s), so a reader of exactly those refuses everything else by
 * construction, with no dependency (`device-install.md`, "The tarballs' shapes").
 */
import { createHash } from "node:crypto";
import {
  chmodSync, closeSync, copyFileSync, createReadStream, lchownSync, linkSync, lstatSync,
  openSync, readdirSync, renameSync, rmSync, symlinkSync, unlinkSync, writeSync,
} from "node:fs";
import { dirname, join, posix } from "node:path";
import { pipeline } from "node:stream";
import { createGunzip } from "node:zlib";

import {
  lockDigest, type LockEntry, lockPackages, scriptProblems,
} from "../../../sources/src/lock";
import type { CliSpec, Install } from "../../../sources/src/schema";

import { engineEnv, homeDirs } from "./engine-env";
import { removeEmpty, safeDirs, safeStream } from "./fsafe";
import { markInstalled } from "./layout";
import type { Fetch } from "./send";
import { spawnBounded } from "./spawn";

/**
 * One package's fetch, body included, its bound: about 150 MB of a native package (Codex's)
 * at 2 Mbit/s.
 */
export const FETCH_MS = 10 * 60_000;
/** One package's tarball, its bound: four times the largest pinned (Codex's native). */
export const FETCH_MAX_BYTES = 1024 ** 3;
/** One package unpacked, its bound: four times the largest pinned (Codex's, 456 MB). */
export const UNPACKED_MAX_BYTES = 2 * 1024 ** 3;
/** The CLI's check, its bound: a cold start of the largest (Codex's native) on a slow disk. */
export const VERIFY_MS = 60_000;
/** How much of what a failed check printed its refusal shows. */
const VERIFY_SHOWN = 300;

/** An install that cannot be made from its record and lock, and why: nothing was installed. */
export class InstallRefused extends Error {
  override readonly name = "InstallRefused";
}

/** How far an install is: `done` of the `of` packages it fetches, unpacked. */
export interface Progress {
  readonly done: number;
  readonly of: number;
}

/**
 * What an install reads of a record: its id, its install, the home and environment its check
 * runs on, and its registry. A served record is one.
 */
export interface InstallRecord {
  readonly id: string;
  readonly cli: Pick<CliSpec, "install" | "home_env" | "env" | "no_update">
    & { readonly hosts: Pick<CliSpec["hosts"], "registry"> };
}

/** `record`'s `InstallRecord` alone: what a place carries of a record to install it. */
export function installRecord(record: InstallRecord): InstallRecord {
  const { install, home_env, env, no_update, hosts } = record.cli;
  return { id: record.id, cli: { install, home_env, ...env === undefined ? {} : { env },
                                 no_update, hosts: { registry: hosts.registry } } };
}

/**
 * How a place runs an engine: as which user and group, and on which PATH (the folder of the
 * Node its runs run on first, so an engine started by `#!/usr/bin/env node` runs on it).
 */
export interface Runs {
  readonly uid: number;
  readonly gid: number;
  readonly path: string;
}

export interface InstallOptions {
  /** Where each engine's CLI is installed (`<engines>/<id>`, `layout.ts` `engineBin`). */
  readonly engines: string;
  readonly record: InstallRecord;
  /** The record's lock (`sources/src/locks.ts`), as its file holds it. */
  readonly lock: unknown;
  /** The place's network, which reaches the registry. */
  readonly fetch: Fetch;
  /** How the place runs the engine, as its CLI's check runs it. */
  readonly runs: Runs;
  readonly progress: (progress: Progress) => void;
}

type NpmInstall = Extract<Install, { readonly manager: "npm" }>;

const SHA512 = /^sha512-([A-Za-z0-9+/]{86}==)$/;

/** This computer's system as npm and the records name one: `<os>-<cpu>`. */
export function hostSystem(): string {
  return `${process.platform}-${process.arch}`;
}

function npmOf(record: InstallRecord): NpmInstall {
  const install = record.cli.install;
  if (install.manager !== "npm") {
    throw new InstallRefused(`${record.id} is not an npm package, which this installs`);
  }
  return install;
}

/** Whether npm's `os` or `cpu` list takes `value` (a `!` entry excludes it). */
function takes(list: unknown, value: string): boolean {
  if (list === undefined) {
    return true;
  }
  if (!Array.isArray(list) || !list.every((item) => typeof item === "string")) {
    throw new InstallRefused("a lock package's os or cpu is not a list of names");
  }
  const named = list as string[];
  const allowed = named.filter((item) => !item.startsWith("!"));
  return !named.includes(`!${value}`) && (allowed.length === 0 || allowed.includes(value));
}

/** The packages `system` takes, by path, in the lock's order. */
function wanted(record: InstallRecord, install: NpmInstall,
                packages: Readonly<Record<string, LockEntry>>,
                system: string): [string, LockEntry][] {
  const [os = "", cpu = ""] = system.split("-");
  const placed = install.placed;
  if (placed !== undefined && !placed.systems.includes(system)) {
    throw new InstallRefused(`${record.id} places no build for ${system}`);
  }
  const placedFrom = placed?.from.replace("{system}", system) ?? null;
  const out: [string, LockEntry][] = [];
  for (const [path, entry] of Object.entries(packages)) {
    if (path === "" || entry.dev === true) {
      continue;
    }
    const platform = entry.os !== undefined || entry.cpu !== undefined;
    const fits = takes(entry.os, os) && takes(entry.cpu, cpu)
      && (placedFrom === null || !platform || placedFrom.startsWith(`${path}/`));
    if (!fits) {
      if (entry.optional === true) {
        continue;
      }
      throw new InstallRefused(`${path} is not for ${system}, and is not optional`);
    }
    if (entry.link === true) {
      throw new InstallRefused(`${path} is a link in the lock, which this installs no package as`);
    }
    out.push([path, entry]);
  }
  return out;
}

/** `entry`'s `resolved`, an https URL on the record's registry, or a refusal. */
function urlOf(record: InstallRecord, path: string, entry: LockEntry): string {
  let url: URL | null = null;
  try {
    url = typeof entry.resolved === "string" ? new URL(entry.resolved) : null;
  } catch {
    url = null;
  }
  if (url === null || url.protocol !== "https:" || url.port !== "" || url.username !== ""
      || url.password !== "" || !record.cli.hosts.registry.includes(url.hostname)) {
    throw new InstallRefused(`${path} is not fetched from ${record.id}'s registry over https ` +
                             `(${JSON.stringify(entry.resolved)})`);
  }
  return url.href;
}

/** `url` fetched into `file`, whole, its SHA-512 `integrity`'s, within the bounds; or why not. */
async function fetched(fetch: Fetch, url: string, file: string, integrity: unknown):
    Promise<void> {
  const expected = typeof integrity === "string" ? SHA512.exec(integrity)?.[1] : undefined;
  if (expected === undefined) {
    throw new InstallRefused(`${url} has no sha512 integrity in the lock`);
  }
  const stop = new AbortController();
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  const bound = setTimeout(() => {
    stop.abort();
    void reader?.cancel().catch(() => undefined);
  }, FETCH_MS);
  const fd = openSync(file, "wx", 0o600);
  try {
    const answer = await fetch(url, { signal: stop.signal, redirect: "error" });
    if (answer.status !== 200 || answer.body === null) {
      throw new InstallRefused(`${url} answered ${answer.status}`);
    }
    if (Number(answer.headers.get("content-length") ?? 0) > FETCH_MAX_BYTES) {
      throw new InstallRefused(`${url} is larger than ${FETCH_MAX_BYTES} bytes`);
    }
    const hash = createHash("sha512");
    let size = 0;
    reader = answer.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (stop.signal.aborted) {
        throw new InstallRefused(`${url} took longer than ${FETCH_MS} ms`);
      }
      if (done) {
        break;
      }
      size += value.byteLength;
      if (size > FETCH_MAX_BYTES) {
        throw new InstallRefused(`${url} is larger than ${FETCH_MAX_BYTES} bytes`);
      }
      hash.update(value);
      for (let at = 0; at < value.byteLength;) {
        at += writeSync(fd, value, at, value.byteLength - at);
      }
    }
    if (hash.digest("base64") !== expected) {
      throw new InstallRefused(`${url} is not the lock's (its integrity differs)`);
    }
  } catch (error) {
    if (stop.signal.aborted && !(error instanceof InstallRefused)) {
      throw new InstallRefused(`${url} took longer than ${FETCH_MS} ms`);
    }
    throw error;
  } finally {
    clearTimeout(bound);
    closeSync(fd);
  }
}

/** One pax extended header's body, at most: the pinned locks' largest is 984 bytes. */
const PAX_MAX_BYTES = 64 * 1024;

/** A tar archive's block: a header is one, and an entry's body is padded to whole ones. */
const TAR_BLOCK = 512;
/**
 * The fields of a ustar header this reads, each its first byte and the byte past its last
 * (POSIX `pax`, "ustar Interchange Format"); `magic` with `version` after it, and `type` the
 * one byte of `typeflag`.
 */
const USTAR = Object.freeze({
  name: [0, 100], mode: [100, 108], size: [124, 136], checksum: [148, 156], type: 156,
  magic: [257, 265], prefix: [345, 500],
} as const);

/**
 * One ustar header: a regular file or a folder (its path below the top folder, its size and
 * mode; the top folder itself an empty path), or a pax extended header (`x`, its body's
 * size), its `name` the header's own whole name; any other type, or a name that is absolute,
 * holds an empty, `.` or `..` part, or has no top folder, refused.
 */
function headerOf(block: Buffer): {
  kind: "file" | "folder" | "pax"; name: string; path: string; size: number; mode: number;
} {
  const text = ([from, to]: readonly [number, number]) => {
    const raw = block.subarray(from, to);
    const end = raw.indexOf(0);
    return raw.subarray(0, end === -1 ? raw.length : end).toString("utf8");
  };
  const octal = (field: readonly [number, number], what: string) => {
    const value = text(field).trim();
    if (!/^[0-7]+$/.test(value)) {
      throw new InstallRefused(`a tar entry's ${what} is not an octal number`);
    }
    return parseInt(value, 8);
  };
  // The checksum is of the header with its own field read as spaces.
  const [blankFrom, blankTo] = USTAR.checksum;
  let sum = 0;
  for (let at = 0; at < TAR_BLOCK; at += 1) {
    sum += at >= blankFrom && at < blankTo ? 0x20 : block[at]!;
  }
  if (octal(USTAR.checksum, "checksum") !== sum
      || block.subarray(...USTAR.magic).toString("latin1") !== "ustar\u000000") {
    throw new InstallRefused("a tar header is not a whole ustar one");
  }
  const name = [text(USTAR.prefix), text(USTAR.name)].filter((part) => part !== "").join("/");
  const size = octal(USTAR.size, "size");
  const type = block[USTAR.type]!;
  const kind = type === 0x30 || type === 0 ? "file" : type === 0x35 ? "folder"
    : type === 0x78 ? "pax" : null;
  if (kind === null) {
    throw new InstallRefused(`${JSON.stringify(name)} is a tar entry of type ` +
                             `${JSON.stringify(String.fromCharCode(type))}: only regular files ` +
                             "and folders install");
  }
  if (kind === "pax") {
    if (size > PAX_MAX_BYTES) {
      throw new InstallRefused(`${JSON.stringify(name)}'s pax header is larger than ` +
                               `${PAX_MAX_BYTES} bytes`);
    }
    return { kind, name, path: "", size, mode: 0 };
  }
  // A folder's name ends in one `/`, and the top folder's is that folder alone. A `.` part
  // names the folder it is in, as `agent-base`'s `package/./dist/index.js` does: dropped.
  const parts = (kind === "folder" && name.endsWith("/") ? name.slice(0, -1) : name)
    .split("/");
  const [top, ...below] = parts.filter((part) => part !== ".");
  if (name.startsWith("/") || top === undefined || (kind === "file" && below.length === 0)
      || parts.some((part) => part === "" || part === "..")) {
    throw new InstallRefused(`${JSON.stringify(name)} is no name a file installs under`);
  }
  if (kind === "folder" && size !== 0) {
    throw new InstallRefused(`${JSON.stringify(name)} is a folder that holds bytes`);
  }
  return { kind, name, path: below.join("/"), size,
           mode: (octal(USTAR.mode, "mode") & 0o111) === 0 ? 0o644 : 0o755 };
}

/**
 * A pax extended header's `path` and `size` records (POSIX `pax`, "extended header records":
 * `<length> <keyword>=<value>\n`, the length counting the whole record), every other record
 * ignored, or a refusal of a body that is not whole records.
 */
function paxOf(body: Buffer): { path?: string; size?: string } {
  const out: { path?: string; size?: string } = {};
  for (let at = 0; at < body.byteLength;) {
    const space = body.indexOf(0x20, at);
    const length = space === -1 ? NaN : Number(body.subarray(at, space).toString("latin1"));
    const record = body.subarray(at, at + length);
    if (!Number.isSafeInteger(length) || length <= space - at + 1 || at + length > body.byteLength
        || record[record.byteLength - 1] !== 0x0a) {
      throw new InstallRefused("a pax header's records are not whole ones");
    }
    const field = record.subarray(space - at + 1, record.byteLength - 1).toString("utf8");
    const equals = field.indexOf("=");
    if (equals < 1) {
      throw new InstallRefused("a pax header's records are not whole ones");
    }
    const key = field.slice(0, equals);
    if (key === "path" || key === "size") {
      out[key] = field.slice(equals + 1);
    }
    at += length;
  }
  return out;
}

/**
 * The gzipped tarball `file` unpacked under `into` (a folder under `next`): its regular files
 * and folders alone, each pax header skipped once its `path` and `size` are the next entry's
 * own (any other record of it ignored), or a refusal.
 */
async function unpacked(file: string, next: string, into: string): Promise<void> {
  safeDirs(next, into, 0o755);
  let header = Buffer.alloc(0);
  let out: ReturnType<typeof safeStream> | null = null;
  // A pax header's body as it is read, its bytes `paxLeft` still to come.
  let pax: Buffer[] | null = null;
  let paxLeft = 0;
  // The last pax header's records, which the next entry's header must match.
  let pending: { path?: string; size?: string } | null = null;
  let left = 0;
  let pad = 0;
  let zeros = 0;
  let total = 0;
  try {
    const gunzipped = pipeline(createReadStream(file), createGunzip(), () => undefined);
    for await (const piece of gunzipped as AsyncIterable<Buffer>) {
      total += piece.byteLength;
      if (total > UNPACKED_MAX_BYTES) {
        throw new InstallRefused(`a package unpacks to more than ${UNPACKED_MAX_BYTES} bytes`);
      }
      for (let at = 0; at < piece.byteLength;) {
        if (paxLeft > 0) {
          const n = Math.min(paxLeft, piece.byteLength - at);
          pax!.push(piece.subarray(at, at + n));
          at += n;
          paxLeft -= n;
          if (paxLeft === 0) {
            pending = paxOf(Buffer.concat(pax!));
            pax = null;
          }
        } else if (left > 0) {
          const n = Math.min(left, piece.byteLength - at);
          out!.append(piece.subarray(at, at + n));
          at += n;
          left -= n;
          if (left === 0) {
            out!.commit();
            out = null;
          }
        } else if (pad > 0) {
          const n = Math.min(pad, piece.byteLength - at);
          at += n;
          pad -= n;
        } else if (zeros === 2) {
          at = piece.byteLength;
        } else {
          const n = Math.min(TAR_BLOCK - header.byteLength, piece.byteLength - at);
          header = Buffer.concat([header, piece.subarray(at, at + n)]);
          at += n;
          if (header.byteLength < TAR_BLOCK) {
            continue;
          }
          const block = header;
          header = Buffer.alloc(0);
          if (block.every((byte: number) => byte === 0)) {
            if (pending !== null) {
              throw new InstallRefused("a pax header is the archive's last entry");
            }
            zeros += 1;
            continue;
          }
          if (zeros > 0) {
            throw new InstallRefused("a tar entry follows the archive's end");
          }
          const entry = headerOf(block);
          pad = (TAR_BLOCK - (entry.size % TAR_BLOCK)) % TAR_BLOCK;
          if (entry.kind === "pax") {
            if (pending !== null) {
              throw new InstallRefused(`${JSON.stringify(entry.name)} is a pax header after ` +
                                       "another");
            }
            pending = {};
            pax = [];
            paxLeft = entry.size;
            if (paxLeft === 0) {
              pax = null;
            }
            continue;
          }
          if (pending !== null) {
            if ((pending.path !== undefined && pending.path !== entry.name)
                || (pending.size !== undefined && pending.size !== String(entry.size))) {
              throw new InstallRefused(`${JSON.stringify(entry.name)}'s pax header names ` +
                                       "another path or size than its own");
            }
            pending = null;
          }
          if (entry.kind === "folder") {
            safeDirs(into, join(into, entry.path), 0o755);
            continue;
          }
          out = safeStream(into, join(into, entry.path), entry.mode, undefined, 0o755);
          left = entry.size;
          if (left === 0) {
            out.commit();
            out = null;
          }
        }
      }
    }
    if (zeros < 2 || left > 0 || pad > 0 || paxLeft > 0 || header.byteLength > 0) {
      throw new InstallRefused("a package's tarball ends before its archive does");
    }
  } finally {
    out?.abort();
  }
}

/** The record's `placed`: `from` for `system` linked over `to` (copied across devices). */
function place(next: string, install: NpmInstall, system: string): void {
  const placed = install.placed;
  if (placed === undefined) {
    return;
  }
  const from = join(next, placed.from.replace("{system}", system));
  const to = join(next, placed.to);
  if (!lstatSync(from, { throwIfNoEntry: false })?.isFile()) {
    throw new InstallRefused(`${placed.from} for ${system} is not in its package`);
  }
  rmSync(to, { force: true });
  try {
    linkSync(from, to);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "EXDEV" && code !== "EPERM") {
      throw error;
    }
    copyFileSync(from, to);
  }
  chmodSync(to, 0o755);
}

/** The record's bin linked at `node_modules/.bin/<bin>`, its target the package's own bin. */
function linkBin(next: string, install: NpmInstall, packages: Readonly<Record<string, LockEntry>>):
    string {
  const bins = packages[`node_modules/${install.package}`]?.bin;
  const target = typeof bins === "string" ? bins
    : typeof bins === "object" && bins !== null
      ? (bins as Record<string, unknown>)[install.bin] : undefined;
  const normal = typeof target === "string" ? posix.normalize(target) : "";
  if (normal === "" || normal.startsWith("/") || normal.startsWith("../") || normal === "..") {
    throw new InstallRefused(`${install.package} names no bin ${install.bin} in its lock`);
  }
  const file = join(next, "node_modules", install.package, normal);
  if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) {
    throw new InstallRefused(`${install.package}'s bin ${normal} is not in its package`);
  }
  chmodSync(file, 0o755);
  safeDirs(next, join(next, "node_modules", ".bin"), 0o755);
  const bin = join(next, "node_modules", ".bin", install.bin);
  symlinkSync(posix.join("..", install.package, normal), bin);
  return bin;
}

/** Every entry under `dir`, then `dir`, given to `runs`, the deepest first. */
function givenTo(dir: string, runs: Runs): void {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (lstatSync(path).isDirectory()) {
      givenTo(path, runs);
    } else {
      lchownSync(path, runs.uid, runs.gid);
    }
  }
  lchownSync(dir, runs.uid, runs.gid);
}

/**
 * A folder another user owns, emptied by that user (`find -delete`, which follows no link, its
 * folders first made that user's to write), in a bounded child started in it (its folder, this
 * process's, holds it in place, and the child needs no way through the folders above): what
 * that user may not remove stays, so the caller's `rmdir` after refuses it. Its end is said, its
 * exit code or the signal that killed it, for that refusal to say.
 */
async function emptiedByOwner(dir: string, owner: { uid: number; gid: number }): Promise<string> {
  const started = performance.now();
  const emptying = spawnBounded(
    ["/bin/sh", "-c", "chmod u+rwx .; find . -mindepth 1 -type d -exec chmod u+rwx {} +; " +
     "find . -mindepth 1 -delete"],
    { env: { PATH: "/usr/bin:/bin" }, cwd: dir, uid: owner.uid, gid: owner.gid,
      stdio: "ignore" }, VERIFY_MS);
  const ended = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
    (resolve) => emptying.child.once("close", (code, signal) => resolve({ code, signal })));
  await emptying.exit;
  const { code, signal } = await ended;
  const after = Math.round(performance.now() - started);
  return signal === null
    ? `its user's emptying exited ${code}`
    : `its user's emptying was killed by ${signal} after ${after} ms (its bound: ${VERIFY_MS} ms)`;
}

/**
 * `path` removed without this process walking a folder another user may write: a check's home
 * is given to the user the check runs as, whose processes could swap a folder in it for a link
 * while root walks it (`fsafe.ts`). A link or file is unlinked where it is (its folder this
 * process's); a folder this process owns is emptied entry by entry, then removed; one another
 * user owns is emptied by that user (`emptiedByOwner`), then removed by `rmdir`, which follows
 * nothing. A folder its user's processes still fill is refused, left for the next try, and so is
 * one another user owns where this process is not root, which cannot act as that user.
 */
export async function removedTree(path: string): Promise<void> {
  const found = lstatSync(path, { throwIfNoEntry: false });
  if (found === undefined) {
    return;
  }
  if (!found.isDirectory()) {
    unlinkSync(path);
    return;
  }
  const own = process.getuid?.() ?? found.uid;
  let emptied = "emptied by this process, and written to since";
  if (found.uid === own) {
    for (const name of readdirSync(path)) {
      await removedTree(join(path, name));
    }
  } else {
    emptied = own === 0 ? await emptiedByOwner(path, found)
      : "not emptied: this process is not root";
  }
  if (!removeEmpty(path)) {
    throw new InstallRefused(`${path} is uid ${found.uid}'s and still holds what it wrote ` +
                             `(${emptied}), so it was left as it is`);
  }
}

/**
 * The installed CLI's `verify_argv`, run as `runs` on its PATH, in a home of its own that
 * `runs` owns (given to it last, so nothing of its user's reaches the home while root makes
 * it), naming the record's version. The home is removed by `removedTree`, before and after.
 */
async function verified(record: InstallRecord, install: NpmInstall, bin: string, home: string,
                        runs: Runs): Promise<void> {
  await removedTree(home);
  safeDirs(dirname(home), home, 0o700);
  try {
    homeDirs(home, record);
    givenTo(home, runs);
    const check = spawnBounded(install.verify_argv.map((arg) => arg.replaceAll("{bin}", bin)),
                               { env: { ...engineEnv(record, home), PATH: runs.path },
                                 cwd: home, uid: runs.uid, gid: runs.gid,
                                 stdio: ["ignore", "pipe", "pipe"] }, VERIFY_MS);
    const said: Buffer[] = [];
    check.child.stdout!.on("data", (chunk: Buffer) => { said.push(chunk); });
    check.child.stderr!.on("data", (chunk: Buffer) => { said.push(chunk); });
    const code = await check.exit;
    const text = Buffer.concat(said).toString("utf8");
    if (code !== 0 || !text.includes(install.version)) {
      throw new InstallRefused(`${record.id}'s ${install.verify_argv.join(" ")} exited ${code}, ` +
                               `not naming ${install.version}: ` +
                               `${text.slice(0, VERIFY_SHOWN).trim()}`);
    }
  } catch (error) {
    // The check's refusal is the one told; a home its user still fills is the next try's.
    await removedTree(home).catch(() => undefined);
    throw error;
  }
  await removedTree(home);
}

/**
 * `record`'s last install under `engines` put back where an install cut short between its two
 * renames left it aside (`.<id>.old`, with no `<id>`), so it reads as installed again.
 */
export function putBack(engines: string, record: { readonly id: string }): void {
  const dest = join(engines, record.id);
  const old = join(engines, `.${record.id}.old`);
  if (lstatSync(dest, { throwIfNoEntry: false }) === undefined
      && lstatSync(old, { throwIfNoEntry: false }) !== undefined) {
    renameSync(old, dest);
  }
}

/**
 * `record`'s CLI installed under `engines` from `lock`, as this module's head says: the last
 * whole install replaced only by a new whole one, or kept, with the refusal thrown.
 */
export async function installEngine(o: InstallOptions): Promise<void> {
  const { record } = o;
  const install = npmOf(record);
  const dest = join(o.engines, record.id);
  const old = join(o.engines, `.${record.id}.old`);
  putBack(o.engines, record);
  if (lockDigest(o.lock) !== install.lock_sha256) {
    throw new InstallRefused(`${record.id}'s lock is not its record's (lock_sha256)`);
  }
  const problems = scriptProblems(install, o.lock);
  if (problems.length > 0) {
    throw new InstallRefused(`${record.id} installs no script: ${problems.join("; ")}`);
  }
  const system = hostSystem();
  const packages = lockPackages(o.lock);
  const fetching = wanted(record, install, packages, system);
  const plan = fetching.map(([path, entry]) => ({ path, url: urlOf(record, path, entry),
                                                  integrity: entry.integrity }));
  safeDirs(dirname(o.engines), o.engines, 0o700);
  const next = join(o.engines, `.${record.id}.next`);
  rmSync(next, { recursive: true, force: true });
  safeDirs(o.engines, next, 0o755);
  try {
    o.progress({ done: 0, of: plan.length });
    for (const [done, step] of plan.entries()) {
      const tarball = join(next, ".tarball.tgz");
      try {
        await fetched(o.fetch, step.url, tarball, step.integrity);
        await unpacked(tarball, next, join(next, step.path));
      } finally {
        rmSync(tarball, { force: true });
      }
      o.progress({ done: done + 1, of: plan.length });
    }
    place(next, install, system);
    const bin = linkBin(next, install, packages);
    await verified(record, install, bin, join(o.engines, `.${record.id}.home`), o.runs);
    markInstalled(next, record);
    rmSync(old, { recursive: true, force: true });
    if (lstatSync(dest, { throwIfNoEntry: false }) !== undefined) {
      renameSync(dest, old);
    }
    renameSync(next, dest);
    rmSync(old, { recursive: true, force: true });
  } finally {
    rmSync(next, { recursive: true, force: true });
  }
}

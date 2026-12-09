/**
 * An engine's committed lock (`platform/sources/locks/<id>/package-lock.json`, `locks.ts`) as
 * its record reads it: its digest, which the record pins (`lock_sha256`), its packages, and
 * whether the record accounts for each install script in it (`Install`'s `placed` and
 * `inert_scripts`), which every place that installs it with no script holds it to (the runner's
 * install, `sandbox/runner/core/install.ts`) and the sources guard holds every record to.
 */
import { sha256Hex } from "../../contract/src/digest.ts";

import type { Install } from "./schema.ts";

type NpmInstall = Extract<Install, { readonly manager: "npm" }>;

/** A lock's package, as an install reads it. */
export interface LockEntry {
  readonly version?: unknown;
  readonly resolved?: unknown;
  readonly integrity?: unknown;
  readonly os?: unknown;
  readonly cpu?: unknown;
  readonly optional?: unknown;
  readonly dev?: unknown;
  readonly link?: unknown;
  readonly bin?: unknown;
  readonly hasInstallScript?: unknown;
}

/** A package's path in a lock: under `node_modules`, with no `.` or `..` segment. */
export const PACKAGE_PATH = /^node_modules(?:\/(?!\.\.?(?:\/|$))[@A-Za-z0-9._-]+)+$/;

/**
 * A lock's SHA-256 as its file holds it: npm writes a lock as two-space JSON and a newline,
 * so the bytes are the parsed lock's, which the guard holds for every lock.
 */
export function lockDigest(lock: unknown): string {
  return sha256Hex(`${JSON.stringify(lock, null, 2)}\n`);
}

/** The lock's packages by path, each a path a lock may hold. */
export function lockPackages(lock: unknown): Readonly<Record<string, LockEntry>> {
  const packages = (lock as { packages?: unknown } | null)?.packages;
  if (typeof packages !== "object" || packages === null || Array.isArray(packages)) {
    throw new Error("the lock holds no packages");
  }
  for (const [path, entry] of Object.entries(packages)) {
    if ((path !== "" && !PACKAGE_PATH.test(path)) || typeof entry !== "object" || entry === null) {
      throw new Error(`the lock's package ${JSON.stringify(path)} is not one`);
    }
  }
  return packages as Record<string, LockEntry>;
}

/** The lock package whose folder holds `file`, a path in the engine's folder. */
function packageHolding(packages: Readonly<Record<string, LockEntry>>,
                        file: string): string | null {
  return Object.keys(packages).filter((path) => path !== "" && file.startsWith(`${path}/`))
    .sort((a, b) => b.length - a.length)[0] ?? null;
}

/**
 * Whether `cite`'s path starts with the package at lock path `path` at `version`
 * (`/<name>@<version>/`, as unpkg's do), so a script's cite is its own source at that version.
 */
export function citesAt(cite: string, path: string, version: string): boolean {
  const name = path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
  return new URL(cite).pathname.startsWith(`/${name}@${version}/`);
}

/**
 * Why `install`'s scripts are not all accounted for in `lock`, one line each: a package with
 * an install script that neither `placed` stands in for (the package `placed.to` is in) nor
 * `inert_scripts` names, a `placed` or `inert_scripts` naming a package with no script, and
 * an `inert_scripts` entry, or `placed`'s cite, read at another version than the lock's, so a
 * pin bump that moves a scripted package is refused until its script is read again. An
 * install with no script installs only a lock with none.
 */
export function scriptProblems(install: NpmInstall, lock: unknown): string[] {
  const packages = lockPackages(lock);
  const placedIn = install.placed === undefined ? null
    : packageHolding(packages, install.placed.to);
  const inert = (install.inert_scripts ?? []).map((script) => script.package);
  const found: string[] = [];
  for (const script of install.inert_scripts ?? []) {
    const version = packages[script.package]?.version;
    if (version !== undefined && version !== script.version) {
      found.push(`${script.package} is ${String(version)} in the lock, but its script was ` +
                 `read at ${script.version}`);
    }
  }
  for (const [path, entry] of Object.entries(packages)) {
    if (entry.hasInstallScript === true && path !== placedIn && !inert.includes(path)) {
      found.push(`${path} has an install script the record does not account for`);
    }
  }
  for (const path of [...placedIn === null ? [] : [placedIn], ...inert]) {
    if (packages[path]?.hasInstallScript !== true) {
      found.push(`${path} is named for an install script it does not have`);
    }
  }
  if (install.placed !== undefined && placedIn === null) {
    found.push(`${install.placed.to} is in no package of the lock`);
  }
  const placedAt = placedIn === null ? undefined : packages[placedIn]?.version;
  if (install.placed !== undefined && placedIn !== null
      && !citesAt(install.placed.cite, placedIn, String(placedAt))) {
    found.push(`${placedIn} is ${String(placedAt)} in the lock, but placed.cite was not read ` +
               `at it`);
  }
  return found;
}

// The catalog's list of record files (`src/records.ts`), written from `records/`: every
// `*.json` there is a record, imported in name order. A Worker's bundle has no
// filesystem, so the list is code. Beside it, each engine's lock by its id (`src/locks.ts`),
// from `locks/<id>/package-lock.json`, which the runner's install reads and no Worker imports.
// One of `npm run generate`'s generators, which `ci/guards/generated.test.ts` holds current,
// so a record or a lock added is never left out.
import { readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const RECORDS_DIR = join(HERE, "records");
const RECORDS_FILE = join(HERE, "src", "records.ts");
export const LOCKS_DIR = join(HERE, "locks");
const LOCKS_FILE = join(HERE, "src", "locks.ts");
/**
 * Each import's attribute, which Node's own loader needs for a JSON file: the desktop app's
 * main runs from the tree unbundled, and reads the records (`device-signin.md`).
 */
const AS_JSON = ' with { type: "json" }';

/** A record file's binding: its name in camel case (`claude-code.json` is `claudeCode`). */
function binding(file: string): string {
  const name = file.slice(0, -".json".length)
    .replace(/[-_.]+([a-z0-9])/g, (_match, next: string) => next.toUpperCase());
  return /^[0-9]/.test(name) ? `_${name}` : name;
}

export function recordFiles(dir: string = RECORDS_DIR): string[] {
  return readdirSync(dir).filter((name) => name.endsWith(".json")).sort();
}

/** `src/records.ts` as the record files in `dir` make it. */
export function recordsText(dir: string = RECORDS_DIR): string {
  const files = recordFiles(dir);
  return [
    "// Written by `npm run generate` (`write-records.ts`) from the record files in",
    "// `records/`: never by hand.",
    ...files.map((file) => `import ${binding(file)} from "../records/${file}"${AS_JSON};`),
    "",
    "/**",
    " * Every record file in `platform/sources/records/`, as it holds it. Never written: each",
    " * read is a copy (`sourceRecord`).",
    " */",
    "export const RECORDS: readonly unknown[] = Object.freeze([",
    ...files.map((file) => `  ${binding(file)},`),
    "]);",
    "",
  ].join("\n");
}

/** `src/locks.ts` as the lock folders in `dir` make it: each engine's lock, by its id. */
export function locksText(dir: string = LOCKS_DIR): string {
  const ids = readdirSync(dir).sort();
  return [
    "// Written by `npm run generate` (`write-records.ts`) from the lock folders in `locks/`:",
    "// never by hand.",
    ...ids.map((id) =>
      `import ${binding(`${id}.json`)} from "../locks/${id}/package-lock.json"${AS_JSON};`),
    "",
    "/**",
    " * Each npm engine's lock, by its record's id, as `locks/<id>/package-lock.json` holds it:",
    " * what the runner's install installs (`sandbox/runner/core/install.ts`). Never written.",
    " */",
    "export const LOCKS: Readonly<Record<string, unknown>> = Object.freeze({",
    ...ids.map((id) => `  ${JSON.stringify(id)}: ${binding(`${id}.json`)},`),
    "});",
    "",
  ].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(RECORDS_FILE, recordsText());
  writeFileSync(LOCKS_FILE, locksText());
}

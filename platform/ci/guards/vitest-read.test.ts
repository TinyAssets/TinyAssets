/**
 * `resolve-once.ts` keeps module resolutions on what one Vitest, its `READ`, was read to do.
 * `deps.ts` holds the install to `platform/package-lock.json`, so this holds every Vitest the
 * lockfile installs, a workspace's nested copy too, and every workspace's own pin to `READ`:
 * a bump fails here and is sent to read that file again. A check at setup could not: the
 * import it reads resolves from `ci/` to the hoisted copy, not the one a workspace runs.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

import { PLATFORM } from "../paths";

const SOURCE = readFileSync(join(PLATFORM, "ci", "resolve-once.ts"), "utf8");
const READ = /^export const READ = "([^"]+)";$/m.exec(SOURCE)?.[1];
const FIELDS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];

interface Entry {
  readonly name?: string;
  readonly version?: string;
}

const { packages } = JSON.parse(readFileSync(join(PLATFORM, "package-lock.json"), "utf8")) as
  { packages: Record<string, Entry> };

it("holds every Vitest the lockfile installs, and every workspace's pin, to resolve-once's", () => {
  expect(READ, "ci/resolve-once.ts states no `export const READ = \"<version>\";`").toBeTypeOf(
    "string");
  const locked = Object.entries(packages).filter(([path, entry]) =>
    /(^|\/)node_modules\/vitest$/.test(path) || entry.name === "vitest");
  expect(locked.length, "the lockfile installs no Vitest, so none is held").toBeGreaterThan(0);
  // The root's and each workspace's entries are the checkout's own manifests: their pins.
  const pins = Object.keys(packages).filter((path) => !path.includes("node_modules/"))
    .flatMap((path) => {
      const manifest = JSON.parse(readFileSync(join(PLATFORM, path, "package.json"), "utf8")) as
        Record<string, Record<string, string> | undefined>;
      return FIELDS.flatMap((field) => {
        const pin = manifest[field]?.vitest;
        return pin === undefined ? [] : [[`${path || "platform"}/package.json ${field}`, pin]];
      });
    });
  const other = [...locked.map(([path, entry]) => [path, entry.version]), ...pins]
    .filter(([, version]) => version !== READ).map(([where, version]) => `${where}: ${version}`);
  expect(other, `Vitest other than ${READ}, the one ci/resolve-once.ts keeps module resolutions ` +
                "on: read again where this Vitest invalidates modules in a run request and where " +
                "its runner resolves (docs/decisions/untangle-2026-11/workerd-node-wait.md, " +
                "Decided 1), then set READ there").toEqual([]);
});

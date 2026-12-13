/**
 * The `owed` ratchet: a guard can land before the fixes that make it pass.
 *
 * Each workspace's `guards/rules.ts` may export `OWED`, the violations it still owes, each
 * tagged with the fix that removes it. A guard fails on any violation its workspace does not
 * list, and on any listed entry that no longer violates, so a list only shrinks, and each
 * workspace edits only its own. A workspace with no `OWED` owes nothing.
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { PLATFORM } from "../paths.ts";

export interface Owed {
  /**
   * The guard that finds it (`"layers"`, the import-layer table's; `"refusals"`; `"kernels"`).
   * `"cutover"` (the manifest's) is owed by the file it finds.
   */
  readonly guard: string;
  /** The violation, exactly as the guard names it. */
  readonly what: string;
  /** The fix that removes it (`"B23"`). */
  readonly fix: string;
}

/** A violation a guard found, in the workspace that owes it. */
export interface Found {
  readonly workspace: string;
  readonly what: string;
}

/** The guards a workspace may owe: each one's test holds `ratchet` over what it finds. */
export const GUARDS: readonly string[] = Object.freeze(["cutover", "kernels", "layers",
                                                         "literals", "refusals",
                                                         "vendor-names"]);

/** Each entry owed to a guard no test holds, which would never be found stale. */
export function unheld(owed: ReadonlyMap<string, readonly Owed[]>): string[] {
  return [...owed].flatMap(([workspace, entries]) => entries
    .filter((each) => !GUARDS.includes(each.guard))
    .map((each) => `${rulesOf(workspace)} owes "${each.what}" to "${each.guard}", ` +
                   "a guard no one holds"));
}

/**
 * The kernel guard's violation (`kernels.ts`): the source `from`, from the repository root,
 * does `kernel`'s work `count` times outside its home.
 */
export const kernelBreak = (from: string, kernel: string, count: number): string =>
  `${from}: ${kernel} ×${count}`;

/**
 * What each source owes the kernel guard for `kernel`, until `fix` removes them: the times
 * it does the kernel's work, by its path from the repository root.
 */
export function kernels(fix: string, kernel: string,
                        counts: Readonly<Record<string, number>>): Owed[] {
  return Object.entries(counts).map(([from, count]) =>
    Object.freeze({ guard: "kernels", what: kernelBreak(from, kernel, count), fix }));
}

/**
 * The literal guard's finding (`deploy/guards/literals.test.ts`): the file `from`, by its path
 * from the repository root, spells live names `count` times outside the configs and
 * `deploy/platform.json`. It names none, so the entry that owes it spells none.
 */
export const literalBreak = (from: string, count: number): string =>
  `${from}: live names ×${count}`;

/**
 * The vendor-name guard's finding (`ci/guards/vendor-names.test.ts`): the Worker or runner
 * source `from`, by its path from the repository root, spells the vendor or engine id `id`
 * `count` times outside the records' data.
 */
export const vendorBreak = (from: string, id: string, count: number): string =>
  `${from}: "${id}" ×${count}`;

/** The file that holds a workspace's `OWED`. */
export const rulesOf = (workspace: string): string => `platform/${workspace}/guards/rules.ts`;

/**
 * What every workspace states as `name` in its `guards/rules.ts`, by workspace: each one's
 * own rules data, which a guard over every workspace reads (`OWED`, `MODULE_STATE`).
 */
export async function ruleLists<T>(name: string): Promise<Map<string, T>> {
  const lists = new Map<string, T>();
  for (const workspace of readdirSync(PLATFORM).sort()) {
    const path = join(PLATFORM, workspace, "guards", "rules.ts");
    if (existsSync(path)) {
      const stated = (await import(path) as Record<string, T | undefined>)[name];
      if (stated !== undefined) {
        lists.set(workspace, stated);
      }
    }
  }
  return lists;
}

/** Every workspace's `OWED`, by workspace. */
export function owedLists(): Promise<Map<string, readonly Owed[]>> {
  return ruleLists<readonly Owed[]>("OWED");
}

/**
 * Each way `found`, `guard`'s violations, and what the workspaces owe disagree: a violation
 * its workspace does not owe, an owed one that no longer holds, an entry owed twice, and an
 * entry with no fix named.
 */
export function ratchet(guard: string, found: readonly Found[],
                        owed: ReadonlyMap<string, readonly Owed[]>): string[] {
  const problems: string[] = [];
  const held = new Set(found.map((each) => `${each.workspace}\n${each.what}`));
  const listed = new Set<string>();
  for (const [workspace, entries] of owed) {
    for (const entry of entries.filter((each) => each.guard === guard)) {
      const key = `${workspace}\n${entry.what}`;
      if (!/^B[1-9]\d*$/.test(entry.fix)) {
        problems.push(`${rulesOf(workspace)} owes "${entry.what}" with no fix named ` +
                      `("${entry.fix}")`);
      }
      if (listed.has(key)) {
        problems.push(`${rulesOf(workspace)} owes "${entry.what}" twice`);
      } else if (!held.has(key)) {
        problems.push(`${rulesOf(workspace)} owes "${entry.what}", which no longer holds: ` +
                      "delete the entry");
      }
      listed.add(key);
    }
  }
  for (const each of found) {
    if (!listed.has(`${each.workspace}\n${each.what}`)) {
      problems.push(`${each.what}: owed by no one (fix it; ${rulesOf(each.workspace)}'s ` +
                    "OWED lists only what the fix it names will remove)");
    }
  }
  return [...new Set(problems)];
}

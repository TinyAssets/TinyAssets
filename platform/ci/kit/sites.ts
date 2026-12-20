/**
 * A guard's table of allowed findings, by file: each file's count of one kind of finding and
 * why each is allowed, held against what the guard found (`model-calls.test.ts`'s model calls
 * and reaches of the network, `exits.test.ts`'s exits).
 */

/** One finding: its file from `platform/`, its line, and what it is. */
export interface Hit {
  readonly file: string;
  readonly line: number;
  readonly what: string;
}

/** A file's count of one kind of finding, and why each is allowed. */
export interface Site {
  readonly file: string;
  readonly count: number;
  readonly reason: string;
}

/** Each finding as `file:line: what`. */
export const where = (hits: readonly Hit[]): string[] =>
  hits.map((hit) => `${hit.file}:${hit.line}: ${hit.what}`);

/**
 * Every way `hits` and `allowed` disagree: a file's finding no entry allows, with its lines,
 * and an entry that no longer holds. `table` names the list, `kind` the finding.
 */
export function siteProblems(hits: readonly Hit[], allowed: readonly Site[], table: string,
                             kind: string): string[] {
  const byFile = Map.groupBy(hits, (hit) => hit.file);
  const problems: string[] = [];
  for (const [file, found] of byFile) {
    const entry = allowed.find((each) => each.file === file);
    if (entry?.count !== found.length) {
      problems.push(`${file}: ${found.length} ${kind}, ${table} allows ${entry?.count ?? 0} ` +
                    "(name each with its reason, or remove it)", ...where(found));
    }
  }
  return [...problems, ...allowed.filter((each) => !byFile.has(each.file))
    .map((each) => `${table} allows ${each.count} ${kind} in ${each.file}, which no longer ` +
                   "holds: delete or correct the entry")];
}

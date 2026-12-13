/**
 * The cutover's manifest (`platform/cutover.json`): what the cutover deletes, edits, moves and
 * takes down, phase by phase, so the cutover's change is "do what it lists, then delete it".
 * `ci/guards/cutover.test.ts` holds it to the tree; the layer table (`imports.ts`) reads the
 * paths it deletes as the cutover layer.
 */
import { posix } from "node:path";

import manifest from "../../cutover.json" with { type: "json" };

/** The phases, in order: before mode `routes`, the cutover's change, the 14-day hold's end. */
export const PHASES = Object.freeze(["routes", "cutover", "hold"] as const);
export type Phase = (typeof PHASES)[number];

/** What a live entry is: an object the account or a vendor holds, not a path. */
export const LIVE = Object.freeze(["worker", "route", "bucket", "queue", "secret", "token",
                                   "dns", "address", "droplet", "workflow", "tunnel",
                                   "record", "volume", "image", "webhook",
                                   "redirect", "repo"] as const);

/**
 * An entry, each with `what` it is:
 * - `delete`: a path, a file or a folder, deleted whole;
 * - `edit`: a file that stays, less each of the `names` it holds today (`edited`), and less
 *   its `imports`: each file the cutover deletes that it loads today, by an import or by a
 *   path it hands a tool (a test config's setup file);
 * - `move`: a file to `to`, or with `names`, those of it into the file `to`, in before the line
 *   `at` starts (the import of them that `to`'s edit cuts); inside a path the cutover deletes, it
 *   is a carry-out, made before the deletes. A move of a whole file nothing deletes re-points every
 *   mention of its path in the files that resolve it (`repointed`): its importers' imports and its
 *   own, the code and configs that stay, and the living docs whose paths a guard holds (the limits
 *   audit's Where cells); history under a `keep`, `docs/decisions` among them, is left as written;
 * - `live`: an object of kind `live` by its `name`, which the file `in` names today;
 * - `keep`: a path that stays as it is although it names what goes, and why.
 *
 * An edit, or a move with `names`, marked `anchors` is not exact yet: its names anchor the text
 * that goes, which the cutover would rewrite by hand, so the dry run leaves that entry's names
 * unapplied (`dryRun`): its file takes its other entries' cuts, what its edit loads is kept, and a
 * test it cuts is set aside whole. The mark goes when its names are made exact; none may be left
 * when the window opens.
 */
export type Entry =
  | { readonly delete: string; readonly what: string }
  | { readonly edit: string; readonly names: readonly string[];
      readonly imports?: readonly string[]; readonly anchors?: true; readonly what: string }
  | { readonly move: string; readonly to: string; readonly names?: readonly string[];
      readonly at?: string; readonly anchors?: true; readonly what: string }
  | { readonly live: (typeof LIVE)[number]; readonly name: string; readonly in: string;
      readonly what: string }
  | { readonly keep: string; readonly what: string };

/**
 * `text`, the file at `path`, less each of `names` wherever it stands. A name that is whole
 * lines (a name that starts with its indent, only where a line does) goes with the block it
 * heads: a Markdown heading's section, a TOML table, or else the lines after it indented
 * deeper (a YAML key's value, a list item, a Python body), with the line at its indent that
 * closes it (`)`, `}`, `fi`). Any other name goes as its text.
 */
export function edited(path: string, text: string, names: readonly string[]): string {
  let out = "";
  let from = 0;
  for (const [start, end] of reaches(path, text, names)) {
    out += text.slice(from, Math.max(from, start));
    from = Math.max(from, end);
  }
  return out + text.slice(from);
}

/** What a move with `names` takes from `text`, the file at `path`, into its `to`. */
function taken(path: string, text: string, names: readonly string[]): string {
  return reaches(path, text, names).map(([start, end]) => text.slice(start, end)).join("\n")
    .replace(/\n*$/, "\n");
}

/** Where each of `names` reaches in `text` (`edited`), as offsets, in order. */
export function reaches(path: string, text: string,
                 names: readonly string[]): (readonly [number, number])[] {
  const lines = text.split("\n");
  const starts: number[] = [];
  lines.reduce((start, line) => (starts.push(start), start + line.length + 1), 0);
  const lineAt = (offset: number) => starts.findLastIndex((start) => start <= offset);
  const indent = (line: string) => /^\s*/.exec(line)![0].length;
  const heading = (line: string) => path.endsWith(".md") ? /^(#{1,6}) /.exec(line)?.[1]!.length
    : path.endsWith(".toml") && line.startsWith("[") ? 0 : undefined;
  const cut: (readonly [number, number])[] = [];
  for (const name of names) {
    for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1)) {
      const first = lineAt(at);
      const last = lineAt(at + name.length - 1);
      const before = text.slice(starts[first], at);
      if (/^\s/.test(name) && before !== "") {
        continue;
      }
      if (before.trim() !== "" || lines[last]!.slice(at + name.length - starts[last]!).trim()
          !== "") {
        cut.push([at, at + name.length]);
        continue;
      }
      const level = heading(lines[first]!);
      let end = last + 1;
      for (let next = end; next < lines.length; next += 1) {
        const line = lines[next]!;
        if (level !== undefined ? (heading(line) ?? 7) <= level
          : line.trim() !== "" && indent(line) <= indent(lines[first]!)) {
          break;
        }
        if (level !== undefined || line.trim() !== "") {
          end = next + 1;
        }
      }
      if (level === undefined && end < lines.length
          && indent(lines[end]!) === indent(lines[first]!)
          && /^(?:[)\]}]+[,;]?|fi|done|esac)$/.test(lines[end]!.trim())) {
        end += 1;
      }
      cut.push([starts[first]!, end < lines.length ? starts[end]! : text.length]);
    }
  }
  return cut.sort(([a], [b]) => a - b);
}

export interface Manifest {
  readonly about: string;
  readonly phases: Readonly<Record<Phase, { readonly why: string;
                                            readonly entries: readonly Entry[] }>>;
}

/** The manifest as checked in: its shape is the guard's to hold. */
export const MANIFEST = manifest as unknown as Manifest;

/** A file an edit cuts: its text before the edit, and the names the edit cuts it by. */
export interface Cut {
  readonly text: string;
  readonly names: readonly string[];
}

/**
 * The tree `of` leaves once `upTo`'s phase is done, from `files` (each file today, by path, with
 * its text): each file that stays, at its path then (a carry-out at its new one), with each named
 * move's text put in at its `at` and its edits of every phase so far applied (`edited`); what is
 * deleted by then; and each file an edit cuts, by its path, with the text and the names its edits
 * cut it by.
 */
export function applied(files: ReadonlyMap<string, string>, upTo: Phase = "hold",
                        of: Manifest = MANIFEST): { left: Map<string, string>; gone: string[];
                                                    cut: Map<string, Cut> } {
  const done = PHASES.slice(0, PHASES.indexOf(upTo) + 1).flatMap((phase) =>
    of.phases[phase].entries);
  const gone = done.flatMap((entry) => "delete" in entry ? [entry.delete] : []);
  const names = new Map<string, string[]>();
  const carried = new Map<string, string>();
  const into = new Map<string, (readonly [string | undefined, string])[]>();
  for (const entry of done) {
    if ("edit" in entry) {
      names.set(entry.edit, [...names.get(entry.edit) ?? [], ...entry.names]);
    } else if ("move" in entry && entry.names !== undefined) {
      into.set(entry.to, [...into.get(entry.to) ?? [],
        [entry.at, taken(entry.move, files.get(entry.move) ?? "", entry.names)]]);
      names.set(entry.move, [...names.get(entry.move) ?? [], ...entry.names]);
    } else if ("move" in entry && isGone(gone, entry.move)) {
      carried.set(entry.move, entry.to);
    }
  }
  const left = new Map<string, string>();
  const cut = new Map<string, Cut>();
  for (const [path, content] of files) {
    if (carried.has(path) || !isGone(gone, path)) {
      // Each move's line is found in the file as it is today, and the moves put in from the last
      // line to the first (at one line, in manifest order), so no move reads another's block.
      const text = (into.get(path) ?? []).map(([at, moved], order) => {
        if (at === undefined || !content.includes(at)) {
          throw new Error(`a move into ${path} puts its names in at ${at}, which it does not hold`);
        }
        return { line: content.lastIndexOf("\n", content.indexOf(at)) + 1, moved, order };
      }).sort((a, b) => b.line - a.line || b.order - a.order)
        .reduce((was, { line, moved }) => `${was.slice(0, line)}${moved}${was.slice(line)}`,
                content);
      const named = names.get(path) ?? [];
      if (named.length > 0) {
        cut.set(path, { text, names: named });
      }
      left.set(carried.get(path) ?? path, edited(path, text, named));
    }
  }
  return { left, gone, cut };
}

/**
 * Each entry of `of` marked `anchors`, every phase's: what the dry run leaves unapplied
 * (`dryRun`), and what the window's gate refuses to open over (`ci/window.ts`).
 */
export function anchored(of: Manifest = MANIFEST): Entry[] {
  return PHASES.flatMap((phase) => of.phases[phase].entries)
    .filter((entry) => "anchors" in entry);
}

/** `of` less each entry marked `anchors`: what the dry run applies. */
export function applicable(of: Manifest = MANIFEST): Manifest {
  const each = (phase: Phase) => ({ ...of.phases[phase],
    entries: of.phases[phase].entries.filter((entry) => !("anchors" in entry)) });
  return { ...of, phases: { routes: each("routes"), cutover: each("cutover"),
                            hold: each("hold") } };
}

/**
 * The cutover layer: the paths the manifest deletes, whose files may import one another, and,
 * by the file that stays, the imports into them it names (an edit's `imports`), the only ones.
 */
export interface CutoverLayer {
  readonly gone: readonly string[];
  readonly entries: ReadonlyMap<string, readonly string[]>;
}

export function cutoverLayer(of: Manifest = MANIFEST): CutoverLayer {
  const all = PHASES.flatMap((phase) => of.phases[phase].entries);
  // A file edited in two phases names its imports in each: the layer takes both.
  const entries = new Map<string, readonly string[]>();
  for (const entry of all) {
    if ("edit" in entry && entry.imports !== undefined) {
      entries.set(entry.edit, [...entries.get(entry.edit) ?? [], ...entry.imports]);
    }
  }
  return { gone: all.flatMap((entry) => ("delete" in entry ? [entry.delete] : [])), entries };
}

/** Whether `path`, from the repository root, is one `gone` names or lies inside one. */
export function isGone(gone: readonly string[], path: string): boolean {
  return gone.some((each) => path === each || path.startsWith(`${each}/`));
}

/**
 * Each move of `of` of a whole file nothing deletes, from its path to its new one (from the
 * repository root): the cutover makes it and re-points what names it (`repointed`); the dry run
 * makes neither (`DryRun`).
 */
export function moves(of: Manifest = MANIFEST): Map<string, string> {
  const done = PHASES.flatMap((phase) => of.phases[phase].entries);
  const gone = done.flatMap((entry) => "delete" in entry ? [entry.delete] : []);
  return new Map(done.flatMap((entry) => "move" in entry && entry.names === undefined
    && !isGone(gone, entry.move) ? [[entry.move, entry.to] as const] : []));
}

/**
 * `text`, the file at `path` (from the repository root) once `of`'s moves are made (`moves`; a
 * moved file at its new path), each mention of a moved path re-pointed as its move re-points
 * it: each relative specifier (a string literal that starts `./` or `../`: an import's, a
 * dynamic `import()`'s, a `vi.mock`'s or a constant's) that resolves, from where the file was,
 * to a moved file, with its extension or without, and each of a moved file's own, from where the
 * file now is, each spelled as it was (no extension, `.ts` or `.js`); and every other mention of
 * a moved path, from the repository root or from `platform/`. It refuses a path under a `keep`
 * (history, `docs/decisions` among them), left as written; and a template literal it cannot
 * re-point, whose fixed head before `${` resolves, from where the file was, into a moved path,
 * or any such template of a moved file's own, so the cutover is told rather than left a dead
 * path.
 */
export function repointed(path: string, text: string, of: Manifest = MANIFEST): string {
  const keep = PHASES.flatMap((phase) => of.phases[phase].entries)
    .find((entry) => "keep" in entry && isGone([entry.keep], path));
  if (keep !== undefined && "keep" in keep) {
    throw new Error(`${path} is under the keep of ${keep.keep}, left as written: a move ` +
                    "re-points no mention in it");
  }
  const moved = moves(of);
  const was = new Map([...moved].map(([from, to]) => [to, from]));
  const own = was.has(path);
  for (const [, head] of text.matchAll(/`(\.\.?\/[^`$\\\n]*)\$\{/g)) {
    const at = posix.join(posix.dirname(was.get(path) ?? path), head!);
    const into = [...moved.keys()].find((each) => each.startsWith(at));
    if (own || into !== undefined) {
      throw new Error(`${path} holds the template \`${head}\${...}\`, which may name ` +
                      `${into ?? "a path its move breaks"}: a move re-points no template, so ` +
                      "name the file whole");
    }
  }
  const imports = text.replace(/(["'`])(\.\.?\/[^"'`$\\\n]*)\1/g,
                               (literal, quote: string, specifier: string) => {
    const target = posix.join(posix.dirname(was.get(path) ?? path), specifier);
    // Spelled as it was: the moved file's new path with the specifier's own extension, or none.
    const spelled = [[target, (to: string) => to], [`${target}.ts`, (to: string) =>
      to.replace(/\.ts$/, "")], [target.replace(/\.js$/, ".ts"), (to: string) =>
      to.replace(/\.ts$/, ".js")]] as const;
    const hit = spelled.find(([each]) => moved.has(each));
    if (hit === undefined && !own) {
      return literal;
    }
    const to = posix.relative(posix.dirname(path),
                              hit === undefined ? target : hit[1](moved.get(hit[0])!));
    return `${quote}${to.startsWith(".") ? to : `./${to}`}${quote}`;
  });
  return [...moved].reduce((out, [from, to]) =>
    out.replaceAll(from.replace(/^platform\//, ""), to.replace(/^platform\//, "")), imports);
}

/**
 * The files `source`, a Python module at `from`, imports by name (`import a.b`, `from a.b import
 * c`): each module, or a module it imports from a package, found in `from`'s folder or a
 * folder above it, as the scripts put their own folder or the root on the path.
 */
export function pythonLoads(from: string, source: string,
                            has: (path: string) => boolean): string[] {
  return [...new Set(pythonModules(from, source, has).values())].sort();
}

/** The file each module `source` imports by name is (`pythonLoads`), by its dotted name. */
export function pythonModules(from: string, source: string,
                              has: (path: string) => boolean): Map<string, string> {
  const first = (list: string) => list.split(",").map((each) => each.trim().split(/\s+/)[0]!)
    .filter((each) => each !== "");
  const modules: string[] = [];
  for (const [, module, names, plain] of source.matchAll(
    /^[ \t]*(?:from[ \t]+([\w.]+)[ \t]+import[ \t]+\(?([\w, \t]+)|import[ \t]+([\w., \t]+))/gm)) {
    modules.push(...(plain !== undefined ? first(plain)
      : [module!, ...first(names!).map((name) => `${module}.${name}`)]));
  }
  const parts = from.split("/").slice(0, -1);
  const folders = parts.map((_, at) => parts.slice(0, parts.length - at).join("/")).concat([""]);
  const found = new Map<string, string>();
  for (const module of modules) {
    const path = module.replaceAll(".", "/");
    const file = folders.map((folder) => folder === "" ? path : `${folder}/${path}`)
      .flatMap((at) => [`${at}.py`, `${at}/__init__.py`]).find(has);
    if (file !== undefined) {
      found.set(module, file);
    }
  }
  return found;
}

/** A leg of `platform-tests`' matrix: its name and the one command it runs. */
export interface Leg {
  readonly leg: string;
  readonly command: string;
}

/** The legs the dry run runs: `platform-tests`' own, less each of a workspace that goes. */
export function dryRunLegs(legs: readonly Leg[], of: Manifest = MANIFEST): Leg[] {
  const { gone } = cutoverLayer(of);
  return legs.filter(({ command }) => {
    const ws = / -w (\S+)/.exec(command)?.[1];
    if (ws === undefined) {
      throw new Error(`platform-tests' leg ${command} names no workspace`);
    }
    return !isGone(gone, `platform/${ws}`);
  });
}

/** A test file: what a suite runs, never what another file loads. */
export const TEST_FILE = /\.test\.[cm]?[jt]s$|(?:^|\/)tests\/test_[^/]+\.py$/;

/**
 * The tree the dry run makes of the checkout (`ci/dry-run.ts`, `tests.yml` `cutover-dry-run`): all
 * three phases' entries applied (`applied` over `applicable`), so whatever stays is shown to hold
 * without what goes, each edited test run as its edit leaves it. An entry marked `anchors` is the
 * cutover's to rewrite: its names stay unapplied, so what its edit still loads, and the source of
 * an anchored named move, which its `to` still loads, stay (`kept`, with all that loads in turn),
 * and a test it cuts is set aside (`setAside`). A move of a whole file nothing deletes re-points
 * every mention of its path in the files that resolve it (`repointed`): its importers' imports and
 * its own, the code and configs that stay, and the living docs whose paths a guard holds (the
 * limits audit's Where cells); history under a `keep`, `docs/decisions` among them, is left as
 * written. No entry can name those, and the dry run does not make the move.
 */
export interface DryRun {
  /** Each carry-out, from and to, made before the deletes. */
  readonly carried: readonly (readonly [string, string])[];
  /**
   * What an anchored edit loads, or an anchored named move takes from, that the manifest deletes,
   * and what that loads, kept.
   */
  readonly kept: readonly string[];
  /** Every other tracked file the manifest deletes. */
  readonly removed: readonly string[];
  /** The test files an anchored entry cuts. */
  readonly setAside: readonly string[];
  /** Each file that stays whose text the entries change, by its path then, with that text. */
  readonly written: ReadonlyMap<string, string>;
}

/**
 * The dry run over `tracked`, the checkout's files from the repository root, by `files`, the text
 * of each one that is text, each file's loads by `loads` (`imports.ts` `relativeLoads`).
 */
export function dryRun(tracked: readonly string[], files: ReadonlyMap<string, string>,
                       loads: (path: string) => readonly string[],
                       of: Manifest = MANIFEST): DryRun {
  const exact = applicable(of);
  const { gone } = cutoverLayer(of);
  const marked = anchored(of);
  const kept = new Set<string>();
  const queue = marked.flatMap((entry) => "edit" in entry ? entry.imports ?? []
    : "move" in entry && entry.names !== undefined ? [entry.move] : []);
  while (queue.length > 0) {
    const path = queue.pop()!;
    if (!kept.has(path) && isGone(gone, path)) {
      kept.add(path);
      queue.push(...loads(path));
    }
  }
  const carried = PHASES.flatMap((phase) => exact.phases[phase].entries).flatMap((entry) =>
    "move" in entry && entry.names === undefined && isGone(gone, entry.move)
      ? [[entry.move, entry.to] as const] : []);
  const source = new Map(carried.map(([path, to]) => [to, path]));
  const setAside = [...new Set(marked.flatMap((entry) =>
    "edit" in entry ? [entry.edit] : "move" in entry ? [entry.move] : []))]
    .filter((path) => TEST_FILE.test(path) && !isGone(gone, path)).sort();
  const written = new Map([...applied(files, "hold", exact).left].filter(([path, text]) =>
    !setAside.includes(path) && text !== files.get(source.get(path) ?? path)));
  return {
    carried, kept: [...kept].sort(), setAside, written,
    removed: tracked.filter((path) => isGone(gone, path) && !kept.has(path)
      && !carried.some(([from]) => from === path)),
  };
}

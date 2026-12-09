/**
 * The cutover's manifest (`platform/cutover.json`, read by `ci/kit/cutover.ts`) held to the
 * tree, so the cutover's change is the manifest applied and nothing else:
 * - it is in its shape: three phases, each entry a delete, an edit, a move, a live object or
 *   a keep;
 * - every entry exists: each path, each name an edit or a move takes out of its file, each
 *   import an edit names, and each live object's name in the file that names it today; no
 *   delete or edit lies inside a path the manifest deletes, and no file is edited twice in a
 *   phase; a move may (a carry-out, made before the deletes), but never into one;
 * - the tree it leaves, every tracked file with its edits applied (`kit/cutover.ts` `edited`):
 *   no file names a path it deletes or imports a Python module it deletes, unless a keep says
 *   why; under `platform/` and `.github/`, none says what is "deleted at the cutover" unedited or
 *   speaks the cutover's vocabulary (`/workspace/imported`, "old TinyAssets", the `import` and
 *   `discard` callers, `IMPORT_*`); and in each phase, an edited YAML file parses, an edited
 *   workflow's jobs that stay are cut only by whole steps, list items and lines of a `run`,
 *   every line of a `run` stays whole of what goes, its jobs need only jobs that stay and read
 *   only the `needs` they have, and every heredoc its steps run is read and each Python one
 *   compiles; and its Python compiles and binds every name it reads, and its TOML parses
 *   (`kit/python_names.py`). What is not yet so is owed by file (`ci/guards/rules.ts`), and
 *   only shrinks;
 * - the layer table's cutover layer (`ci/kit/imports.ts`): what it deletes may import itself,
 *   and nothing that stays imports it but an import an edit names (held over the tree by
 *   `isolation.test.ts`, its cases here); a Python file that stays the same, by its imports;
 * - its dry run (`ci/dry-run.ts`) makes the tree its cases say, and `tests.yml`'s `required-tests`
 *   needs it on every event.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";

import { describe, expect, it } from "vitest";
import { isMap, isNode, isScalar, isSeq, parse, parseDocument } from "yaml";

import { type CutoverLayer, cutoverLayer, dryRun, dryRunLegs, edited, type Entry, isGone, LIVE,
         type Manifest, MANIFEST, type Phase, PHASES, pythonLoads,
         pythonModules, reaches, taken } from "../kit/cutover";
import { keyed, object } from "../../contract/src/checks";
import { layerProblems, repoScripts } from "../kit/imports";
import { owedLists, ratchet } from "../kit/owed";
import { treeFiles } from "../kit/sources";
import { REPO } from "../paths";
import { actionFiles, type Data, workflow, workflowNames } from "../workflows";
import { workerFolders } from "../wrangler";

const APPLY = "node --experimental-strip-types --no-warnings ci/dry-run.ts apply";

/**
 * Each way `tests.yml`'s dry run could fail to gate a merge, the queue's included: a job, a
 * step of one or the gate step that skips an event, a leg that runs no applied tree or not its command, or
 * `required-tests` passing without both its jobs' success (run as the gate step's own script).
 */
function dryRunGateProblems(jobs: Data): string[] {
  const found: string[] = [];
  const [legs, suites, checks, agg] = ["cutover-dry-run-legs", "cutover-dry-run",
    "cutover-dry-run-checks", "required-tests"].map((name) => jobs[name] ?? {});
  if ([legs, suites, checks].some((job) => job.if !== undefined
        || (job.steps ?? []).some((step: Data) => step.if !== undefined))
      || suites.needs !== "cutover-dry-run-legs") {
    found.push("the dry run's jobs run on every event, its legs after their matrix");
  }
  const runs = (job: Data) => (job.steps ?? []).map((step: Data) => step.run).filter(Boolean);
  if (JSON.stringify(runs(suites).slice(-3)) !== JSON.stringify([APPLY, "npm ci",
                                                                 "${{ matrix.command }}"])
      || !runs(checks).some((run: string) => run === APPLY.replace("ci/", "platform/ci/"))) {
    found.push("each dry-run job applies the manifest, then runs its leg's command alone");
  }
  if (![suites, legs, checks, agg].every((job) => job["continue-on-error"] === undefined
      && (job.steps ?? []).every((step: Data) => step["continue-on-error"] === undefined))) {
    found.push("no dry-run job or gate step may be allowed to fail");
  }
  const needs = [agg.needs ?? []].flat();
  const gate = (agg.steps ?? []).filter((step: Data) => "DRY_RUN_RESULT" in (step.env ?? {}));
  if (!needs.includes("cutover-dry-run") || !needs.includes("cutover-dry-run-checks")
      || gate.length !== 1 || gate[0].if !== undefined
      || JSON.stringify(gate[0].env) !== JSON.stringify({
        DRY_RUN_RESULT: "${{ needs.cutover-dry-run.result }}",
        DRY_RUN_CHECKS_RESULT: "${{ needs.cutover-dry-run-checks.result }}" })) {
    found.push("required-tests needs both dry-run jobs and reads their results on every event");
    return found;
  }
  const results = ["success", "failure", "skipped", "cancelled", ""];
  for (const first of results) {
    for (const second of results) {
      const { status } = spawnSync("bash", ["-s"], { input:
        `DRY_RUN_RESULT=${first}\nDRY_RUN_CHECKS_RESULT=${second}\n${gate[0].run}` });
      if (status !== (first === "success" && second === "success" ? 0 : 1)) {
        found.push(`the gate step exits ${status} on ${first} and ${second}`);
      }
    }
  }
  return found;
}

/** A text that says what is deleted at the cutover, however its comment wraps the words. */
const MARKER = /deleted(?:[\s*#/]|<!--)+at(?:[\s*#/])+the(?:[\s*#/])+cutover/i;
/** The cutover's vocabulary: no file that stays may speak it. */
const VOCABULARY: readonly RegExp[] = Object.freeze([
  /\/workspace\/imported/, /old TinyAssets/i, /["'](?:import|discard)["']/, /\bIMPORT_[A-Z0-9_]+/]);
/** A path a text names, with a folder in it: from the root, or as a step's local action (`./x`). */
const PATH = /(?<![\w.@/-])(?:\.\/)?((?:[\w-]|\.[\w-])[\w.-]*(?:\/[\w.-]+)+)/g;
/** A link to a path of this repository's main, which names that path from the root. */
const REPO_LINK = /https:\/\/github\.com\/TinyAssets\/TinyAssets\/(?:tree|blob)\/main\//g;

/**
 * Each folder or file of `goes` (what the manifest deletes) that `content`, the file at `path`,
 * names: from the repository root, or under `platform/` from there (`import/bundle.ts`), and
 * never one `stays` holds (the tree the manifest leaves). A one-word folder (`tests`) is named
 * only with a path below it. Under `platform/`, the old stack's own paths are left out: a
 * platform comment cites the code it was ported from as history (b24-manifest item 1; the
 * founder's call, IQ2).
 */
function goneMentions(path: string, content: string, goes: ReadonlySet<string>,
                      stays: ReadonlySet<string>): string[] {
  const found = new Set<string>();
  for (const [, token] of content.replace(REPO_LINK, " ").matchAll(PATH)) {
    const named = token!.replace(/\.+$/, "");
    const forms = [named, `platform/${named}`];
    const hit = forms.some((each) => stays.has(each)) ? undefined
      : forms.find((each) => goes.has(each));
    if (hit !== undefined
        && (!path.startsWith("platform/") || /^(?:platform|\.github|scripts)\//.test(hit))) {
      found.add(named);
    }
  }
  return [...found];
}

/** Each folder and file of `paths`, from the repository root. */
function withFolders(paths: Iterable<string>): Set<string> {
  const all = new Set<string>();
  for (const path of paths) {
    path.split("/").forEach((_, at, parts) => all.add(parts.slice(0, at + 1).join("/")));
  }
  return all;
}

/** The shells of a workflow's or a composite action's `run` steps, one after another. */
function runs(text: string): string {
  const data = (parse(text) ?? {}) as Data;
  return [...Object.values(data.jobs ?? {}) as Data[], data.runs ?? {}]
    .flatMap((job: Data) => (job.steps ?? []) as Data[])
    .flatMap((step: Data) => typeof step.run === "string" ? [step.run as string] : []).join("\n");
}

/**
 * Each script of `gone` a workflow's steps run: named by its path, or as a module
 * (`python -m scripts.x`). A step's script is the workflow's load, as an import is a module's.
 */
function stepLoads(text: string, gone: readonly string[]): string[] {
  const shell = runs(text);
  const escape = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return gone.filter((path) => /^scripts\/.+\.py$/.test(path)).filter((path) =>
    new RegExp(`(?<![\\w./-])(?:${escape(path)}|${escape(path.slice(0, -3).replaceAll("/", "."))
    })(?![\\w-])`).test(shell));
}

/** A tree the manifest is held to: whether a path is there, and a file's text. */
interface Tree {
  readonly exists: (path: string) => boolean;
  readonly text: (path: string) => string | null;
}

const REPO_TREE: Tree = {
  exists: (path) => existsSync(join(REPO, path)),
  text: (path) => {
    const at = join(REPO, path);
    return existsSync(at) && statSync(at).isFile() ? readFileSync(at, "utf8") : null;
  },
};

const words = (value: unknown) => Array.isArray(value) && value.length > 0
  && value.every((each) => typeof each === "string" && each !== "");
const text = (value: unknown) => typeof value === "string" && value !== "";

/** A key of an entry: whether it must be there, and what its value is. */
type Key = readonly [boolean, (value: unknown) => boolean];
/** Each entry's keys, by its action. */
const SHAPES: Readonly<Record<string, Readonly<Record<string, Key>>>> = {
  delete: { delete: [true, text], what: [true, text] },
  edit: { edit: [true, text], names: [true, words], imports: [false, words], what: [true, text] },
  move: { move: [true, text], to: [true, text], names: [false, words], what: [true, text] },
  live: { live: [true, (v) => LIVE.includes(v as (typeof LIVE)[number])], name: [true, text],
          in: [true, text], what: [true, text] },
  keep: { keep: [true, text], what: [true, text] },
};

/** How the manifest is out of its shape. */
function shapeProblems(value: unknown): string[] {
  if (!keyed(value, ["about", "phases"]) || !text(value["about"])
      || !object(value["phases"]) || Object.keys(value["phases"]).join() !== PHASES.join()) {
    return [`the manifest is its about and its phases, ${PHASES.join(", ")}, in order`];
  }
  const problems: string[] = [];
  for (const phase of PHASES) {
    const body = value["phases"][phase];
    if (!keyed(body, ["entries", "why"]) || !text(body["why"])
        || !Array.isArray(body["entries"])) {
      problems.push(`phase ${phase} is its why and its entries`);
      continue;
    }
    body["entries"].forEach((entry: unknown, n: number) => {
      const action = object(entry) ? Object.keys(SHAPES).filter((key) => key in entry) : [];
      const shape = action.length === 1 ? SHAPES[action[0]!]! : null;
      if (shape === null || !Object.keys(entry as object).every((key) => key in shape)
          || !Object.entries(shape).every(([key, [needed, valid]]) =>
            (entry as Record<string, unknown>)[key] === undefined ? !needed
              : valid((entry as Record<string, unknown>)[key]))) {
        problems.push(`phase ${phase}'s entry ${n} is no delete, edit, move, live object or keep`);
      }
    });
  }
  return problems;
}

const entries = (manifest: Manifest) => PHASES.flatMap((phase) =>
  manifest.phases[phase].entries.map((entry) => ({ phase, entry })));

/** The paths an entry lists: what it deletes, edits, moves or keeps. */
const pathOf = (entry: Entry): string | null =>
  "delete" in entry ? entry.delete : "edit" in entry ? entry.edit
    : "move" in entry ? entry.move : "keep" in entry ? entry.keep : null;

/** How an entry is not what the tree holds today. */
function entryProblems(manifest: Manifest, tree: Tree): string[] {
  const problems: string[] = [];
  const { gone } = cutoverLayer(manifest);
  const edited = new Set<string>();
  const holds = (path: string, names: readonly string[], what: string) => {
    const found = tree.text(path);
    for (const name of names) {
      if (found === null || !found.includes(name)) {
        problems.push(`${what} names ${name}, which ${path} does not hold`);
      }
    }
  };
  for (const { phase, entry } of entries(manifest)) {
    const path = pathOf(entry);
    if (path !== null && !tree.exists(path)) {
      problems.push(`${phase}: ${path} is not there`);
      continue;
    }
    if (path !== null && !("move" in entry)
        && gone.some((each) => each !== path && isGone([each], path))) {
      problems.push(`${phase}: ${path} lies inside a path the manifest deletes`);
    }
    if ("edit" in entry) {
      if (edited.has(`${phase} ${entry.edit}`)) {
        problems.push(`${phase}: ${entry.edit} is edited twice`);
      }
      edited.add(`${phase} ${entry.edit}`);
      holds(entry.edit, entry.names, `the edit of ${entry.edit}`);
      for (const to of entry.imports ?? []) {
        if (!isGone(gone, to)) {
          problems.push(`the edit of ${entry.edit} names an import of ${to}, which stays`);
        }
      }
    } else if ("move" in entry) {
      holds(entry.move, entry.names ?? [], `the move of ${entry.move}`);
      if (isGone(gone, entry.to)) {
        problems.push(`${phase}: ${entry.move} moves into ${entry.to}, which the manifest deletes`);
      }
      if (tree.exists(entry.to) !== (entry.names !== undefined)) {
        problems.push(`${phase}: ${entry.move} moves ${entry.names === undefined
          ? `to ${entry.to}, which is there already` : `its names into ${entry.to}, not there`}`);
      }
    } else if ("live" in entry) {
      holds(entry.in, [entry.name], `the ${entry.live} ${entry.name}`);
    }
  }
  return problems;
}

/**
 * The tree the manifest leaves once `upTo`'s phase is done, from `files` (each tracked file
 * today, by path, with its text): each file that stays, at its path then (a carry-out at its
 * new one), with its edits of every phase so far applied (`edited`), and what is deleted by then;
 * and each file an edit cuts, by its path, with the text and the names its edits cut it by.
 */
function leaves(manifest: Manifest, files: ReadonlyMap<string, string>,
                upTo: Phase = "hold"): { left: Map<string, string>; gone: string[];
                                         cut: Map<string, Cut> } {
  const done = entries(manifest).filter(({ phase }) =>
    PHASES.indexOf(phase) <= PHASES.indexOf(upTo)).map(({ entry }) => entry);
  const gone = done.flatMap((entry) => "delete" in entry ? [entry.delete] : []);
  const names = new Map<string, string[]>();
  const carried = new Map<string, string>();
  const into = new Map<string, string>();
  for (const entry of done) {
    if ("edit" in entry) {
      names.set(entry.edit, [...names.get(entry.edit) ?? [], ...entry.names]);
    } else if ("move" in entry && entry.names !== undefined) {
      into.set(entry.to, `${into.get(entry.to) ?? ""}\n${
        taken(entry.move, files.get(entry.move) ?? "", entry.names)}`);
      names.set(entry.move, [...names.get(entry.move) ?? [], ...entry.names]);
    } else if ("move" in entry && isGone(gone, entry.move)) {
      carried.set(entry.move, entry.to);
    }
  }
  const left = new Map<string, string>();
  const cut = new Map<string, Cut>();
  for (const [path, content] of files) {
    if (carried.has(path) || !isGone(gone, path)) {
      const text = content + (into.get(path) ?? "");
      const named = names.get(path) ?? [];
      if (named.length > 0) {
        cut.set(path, { text, names: named });
      }
      left.set(carried.get(path) ?? path, edited(path, text, named));
    }
  }
  return { left, gone, cut };
}

/** A file an edit cuts: its text before the edit, and the names the edit cuts it by. */
interface Cut {
  readonly text: string;
  readonly names: readonly string[];
}

/**
 * How the tree the manifest leaves still holds what goes: a file that stays, as its edits leave
 * it, that names a path the manifest deletes (`goneMentions`) or imports a Python module it
 * deletes; under `platform/` and `.github/`, that says what is "deleted at the cutover" or
 * speaks the cutover's vocabulary. A `keep` leaves its files as they are, and must still name
 * what goes.
 */
function leftProblems(manifest: Manifest, files: ReadonlyMap<string, string>): string[] {
  const { left, gone } = leaves(manifest, files);
  const stays = withFolders(left.keys());
  const goes = withFolders([...files.keys()].filter((path) => isGone(gone, path)));
  const keeps = entries(manifest).flatMap(({ entry }) => "keep" in entry ? [entry.keep] : []);
  const edits = new Set(entries(manifest).flatMap(({ entry }) =>
    "edit" in entry ? [entry.edit] : []));
  const kept = new Set<string>();
  const problems = [...left].flatMap(([path, content]) => {
    const said = goneMentions(path, content, goes, stays);
    if (path.endsWith(".py")) {
      said.push(...pythonLoads(path, content, (each) => files.has(each))
        .filter((to) => isGone(gone, to)).map((to) => `an import of ${to}`));
    }
    const edit = edits.has(path) ? " less its edit" : "";
    // In an edited file, the marker marks what its edit takes: an anchor of its own.
    if (/^(?:platform|\.github)\//.test(path)) {
      said.push(...[MARKER.test(content) && edit === "" ? "deleted at the cutover" : null,
                    ...VOCABULARY.map((word) => word.exec(content)?.[0] ?? null)]
        .filter((each) => each !== null));
    }
    const keep = keeps.find((each) => isGone([each], path));
    if (keep !== undefined) {
      if (said.length > 0) kept.add(keep);
      return [];
    }
    return said.length === 0 ? [] : [`${path}${edit} says ${said.join(", ")}`];
  });
  return [...problems, ...keeps.filter((each) => !kept.has(each))
    .map((each) => `${each}: a keep that names nothing that goes: drop it`)];
}

/**
 * A heredoc a step's shell reads: the command line it feeds, up to `<<`; whether Python runs
 * it; its text; and why it cannot be read.
 */
interface Heredoc {
  readonly command: string;
  readonly python: boolean;
  readonly script: string;
  readonly unread?: string;
}

/**
 * Each heredoc `run` feeds a command (`<<'TAG'` in code, a `$(...)` in quotes included; not in
 * quotes or a comment, not `<<<`), and each one a heredoc feeds a shell (`ssh host 'bash -s'
 * <<'SH'`) has in turn. Its command is its line up to `<<` with the lines a `\` continues into
 * it, or the compound it ends (`fi <<'PY'`, from its `if`); it starts after the last line a `\`
 * continues its line into. Python runs it as its program when a `python` in its command, or
 * after a `|` past its `<<` on its line (`cat <<'PY' | python3 -`), reads its input
 * (`readsInput`), whatever arguments and redirections follow: `python3 - "$arg" > out <<'PY'`,
 * `python3 << 'ENDSCRIPT'`, `ssh host "python3 -" <<'PY'`. One is not read when its delimiter is
 * not a word (`<<''`, an
 * edit's cut tag), when no `TAG` line ends it, when it goes into
 * a compound or group whose start is not found, or when Python runs it and a shell expands it
 * first (its tag, or the tag of a heredoc it is in, is not quoted).
 */
function heredocs(run: string, expanded = false): Heredoc[] {
  const lines = run.split("\n");
  const found: Heredoc[] = [];
  const inside: string[] = [];
  const opened: { n: number; at: number; after: number; strip: boolean; quoted: boolean;
                  tag: string }[] = [];
  for (let n = 0; n < lines.length; n += 1) {
    const line = lines[n]!;
    let continued = false;
    for (let i = 0; i < line.length; i += 1) {
      const [top, char] = [inside.at(-1), line[i]!];
      const op = /^<<(-?)[ \t]*(['"]?)(\\?)(\w+)\2/.exec(line.slice(i));
      if (top === "'" || top === "((") {
        const end = top === "'" ? "'" : "))";
        if (line.startsWith(end, i)) {
          inside.pop();
          i += end.length - 1;
        }
      } else if (char === "\\") {
        continued = i === line.length - 1;
        i += 1;
      } else if (line.startsWith("$((", i) || line.startsWith("$(", i)) {
        inside.push(line.startsWith("$((", i) ? "((" : "(");
        i += inside.at(-1)!.length;
      } else if (top === '"') {
        if (char === '"') {
          inside.pop();
        }
      } else if (char === ")") {
        // It ends the `$(` or `(` it is in; a case pattern's ends none.
        if (top === "(") {
          inside.pop();
        }
      } else if (char === "'" || char === '"' || char === "(") {
        inside.push(char);
      } else if (char === "#" && (i === 0 || /[\s;]/.test(line[i - 1]!))) {
        break;
      } else if (line.startsWith("<<<", i)) {
        i += 2;
      } else if (line.startsWith("<<", i)) {
        // A delimiter not read (`<<''`, `<<$TAG`) is a heredoc all the same: tag "".
        const after = i + (op?.[0].length ?? 2);
        opened.push({ n, at: i, after, strip: op?.[1] === "-",
                      quoted: op !== null && (op[2] !== "" || op[3] !== ""), tag: op?.[4] ?? "" });
        i = after - 1;
      }
    }
    // A `\` that ends the line continues its command: its heredocs start after the last line.
    if (continued && n + 1 < lines.length) {
      continue;
    }
    let next = n + 1;
    for (const { n: on, at, after, strip, quoted, tag } of opened.splice(0)) {
      const body = (each: string) => strip ? each.replace(/^\t+/, "") : each;
      let start = on;
      while (start > 0 && lines[start - 1]!.endsWith("\\")) {
        start -= 1;
      }
      const head = commandOf(lines, start, on, at);
      // The readers piped on from its command: its line after the first `|` past it (not `||`
      // or `>|`), every one a later pipe feeds included.
      const rest = [lines[on]!.slice(after), ...lines.slice(on + 1, n + 1)].join("\n");
      const pipe = /(?<![|>])\|(?!\|)/.exec(rest);
      const reads = (reader: keyof typeof READERS) => readsInput(head ?? "", reader)
        || (pipe !== null && readsInput(rest.slice(pipe.index + 1), reader));
      let end = tag === "" ? next - 1 : next;
      while (tag !== "" && end < lines.length && body(lines[end]!) !== tag) {
        end += 1;
      }
      const script = lines.slice(next, end).map(body).join("\n");
      const python = reads("python");
      const unread = tag === "" ? "its delimiter is not read"
        : end === lines.length ? `no ${tag} line ends it`
        : head === null ? "it goes into a compound or group whose start is not found"
          : python && (expanded || !quoted) ? "its shell expands it: its tag is not quoted"
            : undefined;
      const command = lines[on]!.slice(0, at).trim();
      found.push({ command, python, script, ...unread === undefined ? {} : { unread } },
                 ...unread === undefined && !python && reads("shell")
                   ? heredocs(script, expanded || !quoted) : []);
      next = end + 1;
    }
    n = next - 1;
  }
  return found;
}

/**
 * The command a heredoc at `at` of line `n` feeds, its line starting at `start`: that text up
 * to `<<`, or from the start of the compound it ends; null for a compound or group whose start
 * is not found.
 */
function commandOf(lines: readonly string[], start: number, n: number, at: number): string | null {
  const from = (m: number) => [...lines.slice(m, n), lines[n]!.slice(0, at)].join("\n");
  const first = /^\s*([^\s;]*)/.exec(from(start))![1]!;
  if (/^[})]/.test(first)) {
    return null;
  }
  if (!/^(?:fi|done|esac)$/.test(first)) {
    return from(start);
  }
  let depth = 0;
  for (let m = start; m >= 0; m -= 1) {
    const each = lines[m]!.trim();
    if (/^(?:fi|done|esac)\b/.test(each)) {
      depth += 1;
    } else if (/^(?:if|for|while|until|case)\b/.test(each)
               && !/\b(?:fi|done|esac)\s*;?\s*$/.test(each)) {
      depth -= 1;
    }
    if (depth === 0) {
      return from(m);
    }
  }
  return null;
}

/** Each program whose input a heredoc may be: its name, the signs its short options take, the
 * options that take its program as an argument instead, the options that take a value, the
 * options that read its program from its input whatever follows (a shell's `-s`; bash reads it
 * for `+s` too, dash runs the script after `+s`: read all the same, loud), and the long options
 * that take a value (from `python3 --help` and `bash --help`; every other `--name` takes none).
 */
const READERS = {
  python: { name: "python(?:3(?:\\.\\d+)?)?", sign: "-", script: /[cm]/, value: /[XW]/,
            stdin: null, long: /^check-hash-based-pycs$/ },
  shell: { name: "(?:ba|da|z)?sh", sign: "[-+]", script: /c/, value: /[oO]/, stdin: /s/,
           long: /^(?:rcfile|init-file)$/ },
} as const;

/**
 * Where the construct at `at` of `text` ends, as the shell reads it: a quoted string, a `$(...)`
 * (or a `(` in one) with what nests in it, a backtick word, an escaped character, or one
 * character; undefined when it is never closed.
 */
function past(text: string, at: number, inParens = false): number | undefined {
  const [open, close] = text.startsWith("$(", at) ? [2, ")"]
    : inParens && text[at] === "(" ? [1, ")"]
      : [1, ({ "'": "'", '"': '"', "`": "`" } as Record<string, string>)[text[at]!]];
  if (close === undefined) {
    return text[at] === "\\" ? at + 2 : at + 1;
  }
  for (let i = at + open; i < text.length;) {
    if (text[i] === close) {
      return i + 1;
    }
    const next = close === "'" ? i + 1
      : close === ")" ? past(text, i, true)
        : text[i] === "\\" ? i + 2
          : text.startsWith("$(", i) || (close === '"' && text[i] === "`") ? past(text, i)
            : i + 1;
    if (next === undefined) {
      return undefined;
    }
    i = next;
  }
  return undefined;
}

/** How long the word `text` starts with is, as the shell splits it; one never closed ends it. */
function wordLength(text: string): number {
  let at = 0;
  while (at < text.length && !/\s/.test(text[at]!)) {
    const next = past(text, at);
    if (next === undefined) {
      break;
    }
    at = next;
  }
  return Math.min(at, text.length);
}

/**
 * Whether a `python` (or a shell) in `command` reads its program from its input: no script,
 * `-c` or `-m` after its options (with the signs `READERS` gives), and then `--`, `-`, a path
 * that is stdin, a quoted word, an expansion (`$FLAGS`, `$(...)`, backticks), a redirection or
 * no argument (a shell's `-s` reads it whatever follows). An option's first letter that takes
 * a script or a value takes the rest of its word (`-Xutf8`), or else the next word; a long
 * option that takes a value takes the next word, unless its word holds it (`--name=value`). A
 * word is as the shell splits it (`wordLength`): `-X $(echo utf8)` takes the whole `$(...)`.
 */
function readsInput(command: string, reader: keyof typeof READERS): boolean {
  const { name, sign, script, value, stdin, long } = READERS[reader];
  const word = new RegExp(`(?<![\\w.-])(?:[\\w./-]*/)?${name}(?![\\w.-])`, "g");
  const option = new RegExp(String.raw`^\s+(?:--([A-Za-z][\w-]*)|${sign}([A-Za-z]+))`);
  // The text after the next word, or `text` when no word follows its spaces.
  const skip = (text: string) => {
    const spaces = /^\s+/.exec(text)?.[0] ?? "";
    const length = spaces === "" ? 0 : wordLength(text.slice(spaces.length));
    return length === 0 ? text : text.slice(spaces.length + length);
  };
  const ends = String.raw`(?=[\s"'<>;|&)]|$)`;
  const input = new RegExp(String.raw`^(?:\s+--${ends})?(?:\s+(?:-|/dev/stdin|/dev/fd/0|` +
    String.raw`/proc/self/fd/0)${ends}|\s*(?=[<>"'$\`;|&)]|$)|\s+\d*[<>])`);
  return [...command.matchAll(word)].some((match) => {
    let tail = command.slice(match.index + match[0].length).replace(/\\\n/g, " ");
    let reads = false;
    for (let flag = option.exec(tail); flag !== null; flag = option.exec(tail)) {
      const [named, letters = ""] = [flag[1], flag[2]];
      const rest = tail.slice(flag[0].length);
      const attached = wordLength(rest);
      if (named !== undefined) {
        tail = long.test(named) && attached === 0 ? skip(rest) : rest.slice(attached);
        continue;
      }
      const at = [...letters].findIndex((letter) => script.test(letter) || value.test(letter));
      if (at !== -1 && script.test(letters[at]!)) {
        break;
      }
      reads ||= stdin?.test(letters) ?? false;
      tail = at === letters.length - 1 && attached === 0 ? skip(rest) : rest.slice(attached);
    }
    return reads || input.test(tail);
  });
}

/** Why `script` does not compile as Python, or undefined. */
function noCompile(script: string): string | undefined {
  const { status, stderr } = spawnSync("python3",
    ["-I", "-c", "import sys\ncompile(sys.stdin.read(), 'run', 'exec')"],
    { input: script, encoding: "utf8" });
  return status === 0 ? undefined : stderr.trim().split("\n").at(-1);
}

/**
 * How each YAML file the manifest edits does not hold together as each phase leaves it, a file
 * a later phase deletes included (restart-daemon.yml, the hold's rollback): no YAML; and in a
 * workflow, a job that needs a job the edit removes, or reads `needs.<job>` of a job its `needs`
 * lacks; a job that stays cut inside, but by whole items of its lists (a step, a need, a matrix
 * leg) and its steps' `run`s (`cutInside`); a path the manifest deletes cut out of a line of a
 * `run` that stays (a command that loses its argument: take the step or the line whole); a
 * Python heredoc a step runs that no longer compiles, or a heredoc the guard cannot read
 * (`heredocs`). A cut of whole lines from a `run` is the script's to hold: its parse.
 */
function workflowProblems(manifest: Manifest, files: ReadonlyMap<string, string>): string[] {
  return PHASES.flatMap((phase) => {
    const { left, gone, cut } = leaves(manifest, files, phase);
    const stays = withFolders(left.keys());
    const goes = withFolders([...files.keys()].filter((path) => isGone(gone, path)));
    return [...cut].filter(([path]) => /\.ya?ml$/.test(path) && left.has(path))
      .flatMap(([path, { text, names }]) => {
        const cuts = reaches(path, text, names);
        const said = yamlProblems(path, text, left.get(path)!, cuts);
        if (path.startsWith(".github/workflows/")) {
          said.push(...stepCuts(path, text, cuts, goes, stays));
        }
        return said.length === 0 ? [] : [`${phase}: ${path} less its edit says ${said.join(", ")}`];
      });
  });
}

/**
 * How `content`, a YAML file as its edit leaves it from `text` by `cuts`, is no YAML, or no
 * workflow that runs.
 */
function yamlProblems(path: string, text: string, content: string,
                      cuts: readonly (readonly [number, number])[]): string[] {
  let data: Data;
  try {
    data = (parse(content) ?? {}) as Data;
  } catch (error) {
    return [`no YAML (${(error as Error).message.split("\n")[0]})`];
  }
  if (!path.startsWith(".github/workflows/")) {
    return [];
  }
  const said: string[] = [];
  const jobs = (data.jobs ?? {}) as Record<string, Data>;
  const before = ((parse(text) as Data).jobs ?? {}) as Record<string, Data>;
  const nodes = parseDocument(text).get("jobs");
  for (const [id, job] of Object.entries(jobs)) {
    const needs = [job.needs ?? []].flat();
    said.push(...needs.filter((need) => !(need in jobs))
      .map((need) => `job ${id} needs ${need}, which the edit removes`));
    const reads = new Set([...JSON.stringify(job).matchAll(/\bneeds\.([\w-]+)/g)]
      .map(([, need]) => need!));
    said.push(...[...reads].filter((need) => !needs.includes(need))
      .map((need) => `job ${id} reads needs.${need}, which it does not need`));
    said.push(...cutInside(isMap(nodes) ? nodes.get(id, true) : null, before[id], job, "", cuts)
      .map((at) => `job ${id}'s ${at} is cut inside it`));
    for (const [n, step] of ((job.steps ?? []) as Data[]).entries()) {
      for (const { command, python, script, unread } of heredocs(String(step.run ?? ""))) {
        const why = unread === undefined && python ? noCompile(script) : undefined;
        if (unread !== undefined) {
          said.push(`job ${id}'s step ${n + 1} runs a heredoc the guard cannot read (\`${
            command} <<\`: ${unread})`);
        } else if (why !== undefined) {
          said.push(`job ${id}'s step ${n + 1} runs Python that does not compile (${why})`);
        }
      }
    }
  }
  return said;
}

/**
 * Where `after`, a job that stays as its edit leaves it, differs from `before`, the job today
 * (`node` in the workflow's text): each value the job then runs with that a cut reached inside
 * (`strategy.matrix`, `env`, a step's `name`, `if`, `with` or `uses`), by its path in the job.
 * An item of a list is gone exactly when one of `cuts` (`reaches`) covers its start; those left
 * are paired in order with the list's items after. A step's `run` may change: `stepCuts` and
 * the parse hold it.
 */
function cutInside(node: unknown, before: unknown, after: unknown, at: string,
                   cuts: readonly (readonly [number, number])[]): string[] {
  if (isSeq(node) && Array.isArray(before) && Array.isArray(after)) {
    const kept = node.items.flatMap((item, n) => isNode(item) && cuts.some(([from, to]) =>
      from <= item.range![0] && item.range![0] < to) ? [] : [n]);
    return Array.from({ length: Math.max(kept.length, after.length) }, (_, n) => {
      const was = kept[n];
      return was === undefined ? [`${at}[${n + 1}]`]
        : cutInside(node.items[was], before[was], after[n], `${at}[${was + 1}]`, cuts);
    }).flat();
  }
  if (isMap(node) && object(before) && object(after)) {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .filter((key) => !(key === "run" && typeof before[key] === "string"
                         && typeof after[key] === "string"))
      .flatMap((key) => cutInside(node.get(key, true), before[key], after[key],
                                  at === "" ? key : `${at}.${key}`, cuts));
  }
  return JSON.stringify(before) === JSON.stringify(after) ? [] : [at];
}

/**
 * What `cuts`, the offsets an edit takes out of `text` (`reaches`), cut from a workflow's steps
 * that stay: a path of `goes` from a line of a step's `run` that keeps the rest.
 */
function stepCuts(path: string, text: string, cuts: readonly (readonly [number, number])[],
                  goes: ReadonlySet<string>, stays: ReadonlySet<string>): string[] {
  const lineStart = (at: number) => at === 0 || at === text.length || text[at - 1] === "\n";
  const hits = (range: readonly number[]) => cuts.filter(([from, to]) =>
    from < range[1]! && to > range[0]!);
  const said: string[] = [];
  const jobs = parseDocument(text).get("jobs");
  for (const job of isMap(jobs) ? jobs.items : []) {
    const steps = isMap(job.value) ? job.value.get("steps") : null;
    for (const [n, step] of (isSeq(steps) ? steps.items : []).entries()) {
      if (!isMap(step) || hits([step.range![0], step.range![0] + 1]).length > 0) {
        continue;
      }
      const at = `job ${String(job.key)}'s step ${n + 1}`;
      const run = step.get("run", true);
      const lost = isScalar(run) ? hits(run.range!).filter(([from, to]) =>
        !lineStart(from) || !lineStart(to))
        .flatMap(([from, to]) => goneMentions(path, text.slice(from, to), goes, stays)) : [];
      if (lost.length > 0) {
        said.push(`${at} loses ${[...new Set(lost)].join(", ")} from a line of its run`);
      }
    }
  }
  return said;
}

const EXPIRY = ".github/workflows/secrets-expiry-check.yml";

/** The rows of `DEFAULT_METADATA` in each Python heredoc the steps of `workflow` run. */
function expiryRows(workflow: string): Record<string, unknown>[] {
  const read = "import ast, json, sys\nprint(json.dumps([row for node in " +
    "ast.walk(ast.parse(sys.stdin.read())) if isinstance(node, ast.Assign) and " +
    "any(getattr(each, 'id', None) == 'DEFAULT_METADATA' for each in node.targets) " +
    "for row in ast.literal_eval(node.value)]))";
  return Object.values((((parse(workflow) ?? {}) as Data).jobs ?? {}) as Record<string, Data>)
    .flatMap((job) => ((job.steps ?? []) as Data[])
      .flatMap((step) => heredocs(String(step.run ?? ""))))
    .filter(({ python }) => python)
    .flatMap(({ script }) => JSON.parse(execFileSync("python3", ["-I", "-c", read],
                                                     { input: script, encoding: "utf8" })));
}

/**
 * The anchors a Markdown text's headings make, as GitHub makes them: none inside a fenced code
 * block, and a repeated one's with `-1`, `-2` and on.
 */
function anchors(text: string): Set<string> {
  const made = new Set<string>();
  const seen = new Map<string, number>();
  let fence: string | null = null;
  for (const line of text.split("\n")) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark !== undefined && (fence === null
        || (mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark))) {
      fence = fence === null ? mark : null;
      continue;
    }
    const heading = fence === null ? /^#{1,6} (.+)$/.exec(line)?.[1] : undefined;
    if (heading !== undefined) {
      const slug = heading.trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "")
        .replace(/ /g, "-");
      const n = seen.get(slug) ?? 0;
      seen.set(slug, n + 1);
      made.add(n === 0 ? slug : `${slug}-${n}`);
    }
  }
  return made;
}

/**
 * How a row the expiry check keeps in each phase names no runbook that phase leaves: a row with
 * none, or a `path#anchor` whose file the phase deletes or whose anchor no heading makes.
 */
function runbookProblems(manifest: Manifest, files: ReadonlyMap<string, string>): string[] {
  return PHASES.flatMap((phase) => {
    const { left } = leaves(manifest, files, phase);
    return expiryRows(left.get(EXPIRY) ?? "").flatMap(({ name, runbook }) => {
      const [path, anchor] = String(runbook).split("#");
      const text = left.get(path!);
      const why = typeof runbook !== "string" ? "names no runbook"
        : text === undefined ? `names ${runbook}, which the phase leaves no file of`
          : anchor !== undefined && !anchors(text).has(anchor)
            ? `names ${runbook}, whose anchor no heading makes` : undefined;
      return why === undefined ? [] : [`${phase}: ${EXPIRY}'s row ${String(name)} ${why}`];
    });
  });
}

/**
 * The file a problem of `leftProblems`, `workflowProblems` or `pythonProblems` is in: what a
 * workspace owes.
 */
const fileOf = (problem: string) => /^(?:(?:routes|cutover|hold): )?([^\s:]+)/.exec(problem)![1]!;

/**
 * How the Python and TOML files each phase leaves do not hold together (`kit/python_names.py`):
 * a `.py` file that does not compile, reads a name nothing binds, or imports a name its module
 * no longer defines; a `.toml` file that does not parse.
 */
function pythonProblems(manifest: Manifest, files: ReadonlyMap<string, string>): string[] {
  // Each phase's tree of what stays when the hold ends: the old stack's own modules go.
  const final = new Set(leaves(manifest, files).left.keys());
  const trees = Object.fromEntries(PHASES.map((phase) => {
    const tree = [...leaves(manifest, files, phase).left].filter(([path]) =>
      /\.(?:py|toml)$/.test(path) && final.has(path));
    const has = new Set(tree.map(([path]) => path));
    return [phase, Object.fromEntries(tree.map(([path, text]) => [path, {
      text, modules: Object.fromEntries(pythonModules(path, text, (each) => has.has(each))) }]))];
  }));
  const found = JSON.parse(execFileSync("python3",
    ["-I", join(REPO, "platform/ci/kit/python_names.py")],
    { input: JSON.stringify(trees), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })) as
    Record<Phase, string[]>;
  return PHASES.flatMap((phase) => found[phase].map((each) => `${phase}: ${each}`));
}

/** The imports into what the cutover deletes that files which stay make: `<from> imports <to>`. */
function cutoverImports(files: ReadonlyMap<string, string>, layer: CutoverLayer): string[] {
  const { violations } = layerProblems({ files, workers: workerFolders(),
                                         cutover: { gone: layer.gone, entries: new Map() } });
  return violations.flatMap((each) =>
    /^(\S+ imports \S+), which the cutover deletes/.exec(each.what)?.[1] ?? []);
}

/** A manifest of `entries` in its cutover phase, the other two empty. */
const manifestOf = (...list: Entry[]): Manifest => ({
  about: "a probe", phases: { routes: { why: "a probe", entries: [] },
                               cutover: { why: "a probe", entries: list },
                               hold: { why: "a probe", entries: [] } } });

/** A tree of `files`, by path, with their folders. */
function treeOf(files: Record<string, string>): Tree {
  return {
    exists: (path) => Object.keys(files).some((each) => each === path
      || each.startsWith(`${path}/`)),
    text: (path) => files[path] ?? null,
  };
}

describe("the cutover's manifest", () => {
  it("is in its shape", () => {
    expect(shapeProblems(MANIFEST)).toEqual([]);
    const what = "a probe";
    for (const [why, entry] of [
      ["two actions", { delete: "a", edit: "a", what }],
      ["a key no action has", { delete: "a", why: "b", what }],
      ["an edit that takes out nothing", { edit: "a", names: [], what }],
      ["a kind of live object there is none of", { live: "server", name: "a", in: "b", what }],
      ["no what", { delete: "a" }],
    ] as const) {
      expect([why, shapeProblems(manifestOf(entry as unknown as Entry))])
        .toEqual([why, ["phase cutover's entry 0 is no delete, edit, move, live object or keep"]]);
    }
    expect(shapeProblems({ about: "a", phases: { cutover: { why: "a", entries: [] } } }))
      .toEqual(["the manifest is its about and its phases, routes, cutover, hold, in order"]);
  });

  it("names only what the tree holds today, and nothing inside what it deletes", () => {
    expect(entryProblems(MANIFEST, REPO_TREE)).toEqual([]);
    const tree = treeOf({ "platform/a/x.ts": "export const ALPHA = 1;",
                          "platform/b.ts": "export const BETA = 2;", "platform/c.ts": "" });
    const what = "a probe";
    expect(entryProblems(manifestOf(
      { delete: "platform/a", what }, { delete: "platform/gone.ts", what },
      { edit: "platform/b.ts", names: ["BETA", "GAMMA"], imports: ["platform/c.ts"], what },
      { edit: "platform/b.ts", names: ["BETA"], what },
      { edit: "platform/a/x.ts", names: ["ALPHA"], what },
      { move: "platform/b.ts", to: "platform/c.ts", what },
      { move: "platform/b.ts", to: "platform/d.ts", names: ["BETA"], what },
      { move: "platform/a/x.ts", to: "platform/a/y.ts", what },
      { move: "platform/a/x.ts", to: "platform/e.ts", what },
      { live: "queue", name: "tinyassets-probe", in: "platform/b.ts", what }), tree)).toEqual([
      "cutover: platform/gone.ts is not there",
      "the edit of platform/b.ts names GAMMA, which platform/b.ts does not hold",
      "the edit of platform/b.ts names an import of platform/c.ts, which stays",
      "cutover: platform/b.ts is edited twice",
      "cutover: platform/a/x.ts lies inside a path the manifest deletes",
      "cutover: platform/b.ts moves to platform/c.ts, which is there already",
      "cutover: platform/b.ts moves its names into platform/d.ts, not there",
      "cutover: platform/a/x.ts moves into platform/a/y.ts, which the manifest deletes",
      "the queue tinyassets-probe names tinyassets-probe, which platform/b.ts does not hold",
    ]);
  });

  it("leaves no file that names what goes, its edits applied, and Python that holds together, " +
     "but what ci owes", async () => {
    const files = treeFiles(["."]);
    const found = [...leftProblems(MANIFEST, files), ...workflowProblems(MANIFEST, files),
                   ...pythonProblems(MANIFEST, files)];
    const owed = await owedLists();
    const owes = new Set((owed.get("ci") ?? []).flatMap((each) =>
      each.guard === "cutover" ? [each.what] : []));
    expect(found.filter((each) => !owes.has(fileOf(each)))).toEqual([]);
    expect(ratchet("cutover", [...new Set(found.map(fileOf))].map((what) =>
      ({ workspace: "ci", what })), owed)).toEqual([]);
  });

  it("takes each name with the block it heads, or as its text", () => {
    expect(edited("a.md", "# A\n\n## Old\n\nold\n\n### Deeper\n\nold\n\n## New\n\nkept\n",
                  ["## Old"])).toBe("# A\n\n## New\n\nkept\n");
    expect(edited("a.toml", "[project]\nname = 'x'\n\n[tool.ruff]\nk = 1\n", ["[project]"]))
      .toBe("[tool.ruff]\nk = 1\n");
    expect(edited("a.yml", "jobs:\n  old:\n    steps:\n\n      - run: x\n  new:\n    k: 1\n",
                  ["  old:"])).toBe("jobs:\n  new:\n    k: 1\n");
    expect(edited("a.py", "KEYS = (\n    'A',\n)\nB = 1\n", ["KEYS = ("])).toBe("B = 1\n");
    expect(edited("a.sh", "if x; then\n  y\nfi\nz\n", ["if x; then"])).toBe("z\n");
    // A fragment goes as its text; a name that starts with its indent only where a line does.
    expect(edited("a.py", "from a import b, c\n", ["b, "])).toBe("from a import c\n");
    expect(edited("a.yml", "a:\n    x:\n      k: 1\n  x:\n    k: 2\nb: 1\n", ["  x:"]))
      .toBe("a:\n    x:\n      k: 1\nb: 1\n");
    expect(edited("a.py", "# one\n# two\nX = 1\nY = 2\n", ["# one\n# two\nX = 1"])).toBe("Y = 2\n");
  });

  it("finds what an edit leaves of what goes, and what a file that stays still names", () => {
    const what = "a probe";
    const manifest = manifestOf(
      { delete: "platform/import", what }, { delete: ".github/actions/gone", what },
      { delete: "scripts/old.py", what }, { delete: "tests", what }, { delete: "deploy", what },
      { edit: "platform/kept.ts", names: ["IMPORT_X"], what },
      { edit: "docs/a.md", names: ["## Old"], what },
      { edit: "docs/b.md", names: ["Old"], what },
      { edit: ".github/workflows/w.yml", names: ["  old:"], what },
      { keep: "notes", what }, { keep: "ideas", what });
    expect(leftProblems(manifest, new Map([
      ["platform/import/bundle.ts", "export const IMPORT_X = 1;"],
      [".github/actions/gone/action.yml", ""], ["tests/test_x.py", ""], ["deploy/x.sh", ""],
      ["scripts/old.py", ""],
      ["platform/deploy/checklist.md", ""],
      ["platform/kept.ts", "export const IMPORT_X = 1;"],
      ["platform/a.ts", "/**\n * Deleted at the\n * cutover with the job.\n */"],
      ["platform/b.md", "Your files from the old TinyAssets are in /workspace/imported."],
      ["platform/c.ts", 'const caller = "discard";'],
      ["platform/d.ts", "export const IMPORTANT_IMPORTS = 1; // imports a module"],
      ["platform/e.ts", "// built by `import/bundle.ts`, ported from `tests/test_x.py`"],
      [".github/workflows/f.yml", "      - uses: ./.github/actions/gone\n      - run: python scripts/old.py"],
      ["platform/g.ts", "// platform/importer/x.ts, deploy/import, scripts/old.pyc, tests/import/x"],
      ["docs/a.md", "# A\n\n## Old\n\nsee tests/test_x.py\n\n## New\n\nkept\n"],
      ["docs/b.md", "## Old\n\nsee scripts/old.py\n"],
      ["docs/c.md", "The kit's own: deploy/checklist.md. The old host's: deploy/x.sh."],
      ["docs/d.md", "[x](https://github.com/TinyAssets/TinyAssets/blob/main/scripts/old.py)"],
      ["scripts/keep.py", "import old\n"],
      [".github/workflows/w.yml", "jobs:\n  old:\n    steps:\n      - run: python scripts/old.py\n" +
                                  "  new:\n    steps: [a, b]\n"],
      ["notes/n.md", "see tests/test_x.py"], ["ideas/i.md", "nothing that goes"],
    ]))).toEqual([
      "platform/a.ts says deleted at the cutover",
      "platform/b.md says /workspace/imported, old TinyAssets",
      'platform/c.ts says "discard"',
      "platform/e.ts says import/bundle.ts",
      ".github/workflows/f.yml says .github/actions/gone, scripts/old.py",
      "docs/b.md less its edit says scripts/old.py",
      "docs/c.md says deploy/x.sh",
      "docs/d.md says scripts/old.py",
      "scripts/keep.py says an import of scripts/old.py",
      "ideas: a keep that names nothing that goes: drop it",
    ]);
  });

  it("finds a workflow each phase leaves broken: a job cut inside, a line's path cut, a need " +
     "gone, Python that does not compile, no YAML", () => {
    const what = "a probe";
    const steps = (...lines: string[]) => `jobs:\n  x:\n    steps:\n${lines.join("\n")}\n`;
    const manifest: Manifest = { about: what, phases: {
      routes: { why: what, entries: [] },
      cutover: { why: what, entries: [
        { delete: "scripts/old.py", what },
        { edit: ".github/workflows/a.yml", names: ["  old:", "old, ", "Require old"], what },
        { edit: ".github/workflows/b.yml", names: ["scripts/old.py"], what },
        { edit: ".github/workflows/c.yml", names: ["          python scripts/old.py",
                                                   "      - name: Old"], what },
        { edit: ".github/workflows/d.yml", names: ["\"OLD\""], what },
        { edit: ".github/workflows/e.yml", names: ["a"], what },
        { edit: ".github/workflows/f.yml", names: ["  old:"], what },
        { edit: ".github/workflows/g.yml", names: ["npm run old", "inputs.old",
                                                   "      - uses: actions/old@v1"], what },
        { edit: ".github/workflows/h.yml", names: ["        if: c", "      - run: other"], what },
        { edit: ".github/workflows/i.yml", names: ["        env:", "      - run: other"], what },
        { edit: ".github/workflows/j.yml", names: ["        with:", "      - uses: e/f@v1"], what },
        { edit: ".github/workflows/r.yml", names: ["Converge"], what }] },
      // A workflow the hold deletes is still held as the cutover leaves it (the rollback).
      hold: { why: what, entries: [{ delete: ".github/workflows/r.yml", what }] } } };
    const found = workflowProblems(manifest, new Map([
      ["scripts/old.py", ""],
      [".github/workflows/a.yml", "jobs:\n  old:\n    steps:\n" +
        "      - run: python scripts/old.py\n  kept:\n    runs-on: x\n" +
        "  gate:\n    needs: [old, kept]\n    steps:\n      - name: Require old\n" +
        "        env:\n          R: ${{ needs.old.result }}\n        run: test \"$R\" = success\n"],
      [".github/workflows/b.yml", steps("      - name: Run", "        run: |",
                                        "          python scripts/old.py --flag",
                                        "          echo kept")],
      // Whole lines of a run, or the step whole, are the script's to hold: none is a problem.
      [".github/workflows/c.yml", steps("      - name: Run", "        run: |",
                                        "          python scripts/old.py", "          echo kept",
                                        "      - name: Old", "        run: python scripts/old.py")],
      [".github/workflows/d.yml", steps("      - name: Check", "        run: |",
                                        "          python - <<'PY'", "          ROWS = [",
                                        "              {\"name\": \"OLD\"},",
                                        "              {\"name\": \"KEPT\"},", "          ]",
                                        "          PY")],
      [".github/workflows/e.yml", "on: [a, b]\n"],
      [".github/workflows/f.yml", "jobs:\n  old:\n    runs-on: x\n  gate:\n    needs: [old]\n"],
      // A cut inside a job's matrix or a step's `if`; a whole step may go.
      [".github/workflows/g.yml", "jobs:\n  x:\n    strategy:\n      matrix:\n        include:\n" +
        "          - leg: old\n            command: npm run old -- --shard=1/1\n" +
        "          - leg: kept\n            command: npm run kept\n    steps:\n" +
        "      - uses: actions/old@v1\n      - name: Run\n        if: inputs.old\n" +
        "        run: echo\n"],
      // The review's case: a step that loses its `if` (`env`, `with`) while a later one goes
      // whole, the steps alike but for their `run`s.
      [".github/workflows/h.yml", steps("      - run: deploy", "        if: c", "      - run: echo",
                                        "      - run: other")],
      [".github/workflows/i.yml", steps("      - run: deploy", "        env:", "          A: b",
                                        "      - run: echo", "      - run: other")],
      [".github/workflows/j.yml", steps("      - uses: a/b@v1", "        with:", "          x: y",
                                        "      - uses: c/d@v1", "      - uses: e/f@v1")],
      [".github/workflows/r.yml", steps("      - name: Converge", "        run: echo")],
    ])).map((each) => each.replace(/\(SyntaxError: .*\)$/, "(SyntaxError)"));
    const said = (path: string, ...what: string[]) =>
      `.github/workflows/${path} less its edit says ${what.join(", ")}`;
    const each = [
      said("a.yml", "job gate reads needs.old, which it does not need",
           "job gate's steps[1].name is cut inside it"),
      said("b.yml", "job x's step 1 loses scripts/old.py from a line of its run"),
      said("d.yml", "job x's step 1 runs Python that does not compile (SyntaxError)"),
      said("e.yml", "no YAML (Unexpected , in flow sequence at line 1, column 6:)"),
      said("f.yml", "job gate needs old, which the edit removes"),
      said("g.yml", "job x's strategy.matrix.include[1].command is cut inside it",
           "job x's steps[2].if is cut inside it"),
      said("h.yml", "job x's steps[1].if is cut inside it"),
      said("i.yml", "job x's steps[1].env is cut inside it"),
      said("j.yml", "job x's steps[1].with is cut inside it"),
    ];
    expect(found).toEqual([
      ...each.map((one) => `cutover: ${one}`),
      `cutover: ${said("r.yml", "job x's steps[1].name is cut inside it")}`,
      ...each.map((one) => `hold: ${one}`),
    ]);
  });

  it("finds tests.yml's own edit broken by the reviewer's cases: a need the edit removes, and " +
     "the import leg's command cut inside its matrix", () => {
    const path = ".github/workflows/tests.yml";
    const found = (change: (names: readonly string[]) => string[]) => {
      const manifest = structuredClone(MANIFEST);
      const entry = manifest.phases.cutover.entries.find((each) =>
        "edit" in each && each.edit === path) as { names: readonly string[] };
      Object.assign(entry, { names: change(entry.names) });
      return workflowProblems(manifest, new Map([[path, REPO_TREE.text(path)!]]))
        .filter((each) => each.startsWith("cutover: "));
    };
    const says = (...what: string[]) => [`cutover: ${path} less its edit says ${what.join(", ")}`];
    expect(found((names) => [...names])).toEqual([]);
    // Its leaving needs not named: required-tests needs six jobs that are gone.
    expect(found((names) => names.filter((name) => !name.includes("\n      - select\n"))))
      .toEqual(says(...["select", "required-tests-shard", "affected-tests", "structural-guards",
                        "cutover-dry-run", "cutover-dry-run-checks"]
        .map((need) => `job required-tests needs ${need}, which the edit removes`)));
    // main's name for the import leg: its command left `-- --shard=1/1`.
    expect(found((names) => names.map((name) => name === "          - leg: import"
      ? "npm run test -w import" : name)))
      .toEqual(says("job platform-tests's strategy.matrix.include[14].command is cut inside it"));
  });

  it("reads every heredoc the repo's workflows run, each form Python runs whatever its " +
     "arguments and redirections, and finds one it cannot read", () => {
    const workflows = execFileSync("git", ["ls-files", ".github/workflows"],
                                   { cwd: REPO, encoding: "utf8" })
      .split("\n").filter((path) => /\.ya?ml$/.test(path));
    const read = (path: string) => Object.values(
      ((parse(REPO_TREE.text(path)!) as Data).jobs ?? {}) as Record<string, Data>)
      .flatMap((job) => ((job.steps ?? []) as Data[])
        .flatMap((step) => heredocs(String(step.run ?? ""))));
    // Each one read, and each Python one compiles.
    expect(workflows.flatMap((path) => read(path).flatMap(({ command, python, script, unread }) => {
      const why = unread ?? (python ? noCompile(script) : undefined);
      return why === undefined ? [] : [`${path}: ${command}: ${why}`];
    }))).toEqual([]);
    // The forms, by the command each feeds: Python runs it, or (the last two) another program.
    const forms = [
      ["dr-drill.yml", 'python3 - "${DROPLET_ID}" "${droplet_response}"'],
      ["fetch-prod-logs.yml", 'python3 - "${RUNNER_TEMP}/prod-logs.summary"'],
      ["install-host-services.yml", 'python - "${response_file}" > "${credentials_file}"'],
      ["dns-canary.yml", "output=$(python3"],
      ["release-reconcile.yml", 'PATHS="$(python3 -'],
      ["dr-drill.yml", "fi"],
      ["dr-drill.yml", '"root@${DRILL_IP}" "python3 -"'],
      // In a heredoc the host's shell runs.
      ["p0-outage-triage.yml", 'rollback_target="$(python3 -'],
      ["p0-outage-triage.yml", '"sudo python3 /tmp/retire-cheat-loop-deploy-fence.py ' +
        'guard-host-mutation --command-timeout 120 -- /bin/bash -se"'],
      ["diagnose-prod-startup.yml", "2>/dev/null"],
    ] as const;
    expect(forms.map(([path, command]) => read(`.github/workflows/${path}`)
      .filter((each) => each.command === command).map(({ python }) => python)))
      .toEqual(forms.map((_, n) => [n < forms.length - 2]));
    // Not read: no end, a delimiter not a word, an unquoted tag Python runs (here or in a
    // heredoc a shell runs), a group whose start is not found.
    expect(["python3 - <<'PY'\nprint(1)", "python3 - <<''\nprint(1)\n",
            "python3 - <<PY\nprint(1)\nPY", "ssh h 'bash -s' <<SH\npython3 - <<'PY'\n1\nPY\nSH",
            "}\n} <<'PY'\nprint(1)\nPY"]
      .map((run) => heredocs(run).map(({ unread }) => unread ?? "read")))
      .toEqual([["no PY line ends it"], ["its delimiter is not read"],
                ["its shell expands it: its tag is not quoted"],
                ["read", "its shell expands it: its tag is not quoted"],
                ["it goes into a compound or group whose start is not found"]]);
    // A heredoc's command is its whole line up to `<<`: whatever separators, substitutions,
    // expansions, parentheses or other fds stand there, a `python3` there reads it as Python's.
    // A narrower reading tried in a review skipped each of these silently.
    const pythonLines = ["python3 - \"$(git rev-parse HEAD | cut -c1-7)\" <<'PY'",
                         "python3 - $(date | tr -d :) <<'PY'", "python3 - <(a | b) <<'PY'",
                         "python3 - `date | tr -d :` <<'PY'", "python3 - ${PATHS//;/ } <<'PY'",
                         "python3 - \"`echo \"a|b\"`\" <<'PY'",
                         "python3 - \"${X:-\"a;b\"}\" <<'PY'", "python3 - 2>&1 <<'PY'",
                         "a | python3 - \\\n  \"$(b | c)\" <<'PY'",
                         "((cd platform && npm ci) || exit 1)\npython3 - <<'PY'",
                         "[[ $v =~ ((a)|b) ]]\npython3 - <<'PY'",
                         "((echo '))'; python3 - <<'PY')", "(( n == \"))\" )); python3 - <<'PY'"];
    expect([...pythonLines.map((line) => `${line}\nprint(1)\nPY`),
            "ssh h 'bash -s' <<'SH'\npython3 - \"$(a | b)\" <<'PY'\nprint(1)\nPY\nSH"]
      .map((run) => heredocs(run).map(({ python, unread }) => `${unread ?? "read"} ${python}`)))
      .toEqual([...pythonLines.map(() => ["read true"]), ["read false", "read true"]]);
    // Where its rule over-reads, the guard refuses loudly: a heredoc after a `python3` on its
    // line, unquoted; one before a `| python3 -` on its line that the `|` does not pipe on
    // from, compiled; a `<<` shift in arithmetic, while no later line is its operand alone;
    // and a heredoc on another fd, which `<&3` may yet feed to Python, compiled.
    // No workflow has these forms; the author splits the line or quotes the tag.
    expect(["(python3 -; cat <<B\n$x\nB\n)",
            "cat <<'A'; python3 - <<'PY'; cat <<B\na\nA\nprint(1)\nPY\n$x\nB",
            "cat <<'A' > f; a | python3 -\nkey = (\nA",
            "(( n = 1 << 2 ))", "for ((i = 1 << 1; i; i--)); do :; done",
            "python3 - 3<<'PY' <&3\nprint(\nPY",
            "python3 - 3<<'CFG' <<'PY'\nkey = (\nCFG\nprint(1)\nPY"]
      .map((run) => heredocs(run).map(({ python, script, unread }) => unread !== undefined
        ? `${unread} ${python}`
        : `read ${python}${python && noCompile(script) !== undefined ? ", refused" : ""}`)))
      .toEqual([["its shell expands it: its tag is not quoted true"],
                ["read false", "read true", "its shell expands it: its tag is not quoted true"],
                ["read true, refused"], ["no 2 line ends it false"], ["no 1 line ends it false"],
                ["read true, refused"], ["read true, refused", "read true"]]);
    // Python reads its program from its input past an option's value, attached or apart (a
    // word as the shell splits it: a `$(...)` or backticks whole), a long option's value or an
    // expansion (read as a quoted word is), after `--`, by a path that is stdin, and piped on
    // after the `<<` (a `\` continues its line: the heredoc starts after it); not after `||` or
    // `>|`.
    const fed = ["python3 -Xutf8 - <<'PY'", "python3 -Wignore::DeprecationWarning - <<'PY'",
                 "python3 -X utf8 - <<'PY'", "python3 --check-hash-based-pycs always - <<'PY'",
                 "python3 -X $(echo utf8) - <<'PY'", "python3 -X `echo utf8` - <<'PY'",
                 "python3 --check-hash-based-pycs $(x y) - <<'PY'",
                 "python3 -X $(a b $(c d) e) - <<'PY'",
                 "python3 $PYFLAGS - <<'PY'", "python3 ${ARGS[@]} - <<'PY'",
                 "python3 $(cat flags) - <<'PY'", "python3 `cat flags` - <<'PY'",
                 "python3 -- <<'PY'", "python3 -- - <<'PY'", "python3 /dev/stdin <<'PY'",
                 "python3 /dev/fd/0 <<'PY'", "python3 /proc/self/fd/0 <<'PY'",
                 "cat <<'PY' | python3 -",
                 "cat <<'PY' \\\n  | python3 -", "python3 - <<'PY' \\\n  > out"];
    expect([...fed.map((line) => `${line}\nprint(${line.endsWith("out") ? "1)" : ""}\nPY`),
            "cat <<'PY' || python3 -\nprint(\nPY", "cat <<'PY' >| out; python3 -\nprint(\nPY"]
      .map((run) => heredocs(run).map(({ python, script, unread }) => `${unread ?? "read"} ${
        python}${python && noCompile(script) !== undefined ? ", refused" : ""}`)))
      .toEqual([...fed.slice(0, -1).map(() => ["read true, refused"]), ["read true"],
                ["read false"], ["read false"]]);
    // A shell reads its program past a long option, and past its value where it takes one,
    // and past a `+` option (`+o` takes a value as `-o` does), and from its input after `-s`
    // whatever follows (bash's `+s` too): its heredoc is read in turn, and the Python in it
    // refused.
    const shells = ["bash --norc -s", "bash --rcfile x -s", "ssh h 'bash +e'",
                    "bash +o posix -s", "bash -s x", "bash +s x"];
    expect(shells
      .map((line) => heredocs(`${line} <<'SH'\npython3 - <<'PY'\nprint(\nPY\nSH`)
        .map(({ python, script }) => python && noCompile(script) !== undefined)))
      .toEqual(shells.map(() => [false, true]));
    // An edit that cuts a line from such a script, or its tag.
    const what = "a probe";
    const paths = [".github/workflows/fetch-prod-logs.yml", ".github/workflows/dns-canary.yml",
                   ".github/workflows/install-host-services.yml"];
    expect(workflowProblems(manifestOf(
      { edit: paths[0]!, names: ['              if line.startswith("TINYASSETS_SUMMARY "):'],
        what },
      { edit: paths[1]!, names: ["              try:"], what },
      { edit: paths[2]!, names: ["'DIAGNOSTIC_PY'"], what }),
    new Map(paths.map((path) => [path, REPO_TREE.text(path)!])))
      .filter((each) => each.startsWith("cutover: "))
      .map((each) => each.replace(/\((\w+Error): .*\)/g, "($1)"))).toEqual([
      `cutover: ${paths[0]} less its edit says job fetch's step 7 runs Python that does not ` +
        "compile (SyntaxError)",
      `cutover: ${paths[1]} less its edit says job dns-check's step 1 runs Python that does ` +
        "not compile (SyntaxError)",
      `cutover: ${paths[2]} less its edit says job install's step 5 runs a heredoc the guard ` +
        "cannot read (`python - \"${response_file}\" <<`: its delimiter is not read)",
    ]);
  });

  it("leaves the scope guard's release-critical list matching only what it lists", () => {
    const path = ".github/workflows/pr-scope-guard.yml";
    const { left } = leaves(MANIFEST, new Map([[path, REPO_TREE.text(path)!]]));
    const pattern = new RegExp(/SENSITIVE_RE='([^']+)'/.exec(left.get(path)!)![1]!);
    expect(["README.md", "platform/owner/src/x.ts", "deploy/x.sh", "Dockerfile"]
      .filter((each) => pattern.test(each))).toEqual([]);
    expect([".github/workflows/tests.yml", "scripts/review_checks.py", "platform/deploy/deploy.ts"]
      .filter((each) => !pattern.test(each))).toEqual([]);
  });

  it("leaves each row the expiry check keeps naming a runbook each phase leaves", () => {
    // The workflow as given, and each runbook file it names today.
    const found = (workflow: string) => runbookProblems(MANIFEST, new Map([[EXPIRY, workflow],
      ...expiryRows(workflow).flatMap(({ runbook }) => {
        const path = String(runbook).split("#")[0]!;
        return REPO_TREE.exists(path) ? [[path, REPO_TREE.text(path)!] as const] : [];
      })]));
    const today = REPO_TREE.text(EXPIRY)!;
    expect(found(today)).toEqual([]);
    // The cutover takes the old host's rows and the zone id's, whole.
    const kept = ["CLOUDFLARE_API_TOKEN", "PUSHOVER_USER_KEY", "PUSHOVER_APP_TOKEN"];
    const names = (phase: Phase) => expiryRows(leaves(MANIFEST, new Map([[EXPIRY, today]]),
                                                      phase).left.get(EXPIRY)!)
      .map(({ name }) => name);
    expect(PHASES.map(names)).toEqual([expiryRows(today).map(({ name }) => name), kept, kept]);
    // A kept row's runbook the cutover deletes; a kept row with none; an anchor no heading makes.
    const at = "platform/deploy/checklist.md#before-you-run-it";
    const line = `\n                  "runbook": "${at}",`;
    const says = (phases: readonly Phase[], row: string, why: string) =>
      phases.map((phase) => `${phase}: ${EXPIRY}'s row ${row} ${why}`);
    const gone = "docs/ops/host-independence-runbook.md#cloudflare-api-token";
    expect(found(today.replace(at, gone))).toEqual(says(["cutover", "hold"],
      "CLOUDFLARE_API_TOKEN", `names ${gone}, which the phase leaves no file of`));
    const last = today.lastIndexOf(line);
    expect(found(today.slice(0, last) + today.slice(last + line.length)))
      .toEqual(says(PHASES, "PUSHOVER_APP_TOKEN", "names no runbook"));
    expect(found(today.replace(at, `${at}-now`))).toEqual(says(PHASES, "CLOUDFLARE_API_TOKEN",
      `names ${at}-now, whose anchor no heading makes`));
    // A shell comment in a fenced block is no heading; a repeated heading's anchor takes `-1`.
    expect(anchors("# A\n\n```sh\n# Before you run it\n```\n")).toEqual(new Set(["a"]));
    expect(anchors("## Steps\n\n~~~\n## Steps\n~~~\n\n## Steps\n"))
      .toEqual(new Set(["steps", "steps-1"]));
  });

  it("finds Python a phase leaves that reads a name nothing binds, and TOML that does not parse",
     () => {
    const what = "a probe";
    const manifest = manifestOf(
      { delete: "scripts/old.py", what }, { delete: "tinyassets", what },
      { edit: "scripts/q.py", names: ["from old import NO"], what },
      { edit: "scripts/r.py", names: ["from old import NO", "NO,"], what },
      { move: "tinyassets/base.py", to: "scripts/peer.py", names: ["KEYS = (", "def scrub():"],
        what },
      { edit: "scripts/peer.py", names: ["from tinyassets.base import scrub"], what },
      { edit: "pyproject.toml", names: ["[project]"], what },
      { edit: "a.toml", names: ["= 1"], what });
    const found = pythonProblems(manifest, new Map([
      ["scripts/old.py", "NO = 1\n"],
      // The old oracle's line, its import taken and its one use left: a NameError at run time.
      ["scripts/q.py", "from old import NO\n\n\ndef f(line):\n    return line.startswith(NO)\n"],
      ["scripts/r.py", "from old import NO\nLINES = (NO,)\n\n\ndef f(line):\n" +
                       "    return line.startswith(LINES)\n"],
      ["scripts/s.py", "import q as qa\nprint(qa.f, qa.gone, qa.__file__)\n"],
      ["scripts/t.py", "from r import f, g\n"],
      ["scripts/u.py", "from pkg import (\n    sub,\n)\n"], ["scripts/pkg/__init__.py", ""],
      ["scripts/pkg/sub.py", "﻿X = 1\n"],
      ["tinyassets/base.py", "import os\n\nKEYS = (\n    'A',\n)\n\n\ndef scrub():\n" +
                             "    return {k: v for k, v in os.environ.items() if k not in KEYS}\n"],
      ["scripts/peer.py", "import os\nfrom tinyassets.base import scrub\n\nprint(scrub())\n"],
      ["pyproject.toml", "[project]\nname = 'x'\n\n[tool.ruff]\nline-length = 100\n"],
      ["a.toml", "[x]\nk = 1\n"],
    ]));
    expect(found.filter((each) => each.startsWith("cutover: ")).map((each) =>
      each.replace(/(is no TOML).*/, "$1"))).toEqual([
      "cutover: scripts/q.py:4: reads NO, which nothing binds",
      "cutover: a.toml: is no TOML",
      "cutover: scripts/s.py:2: reads qa.gone, which scripts/q.py does not define",
      "cutover: scripts/t.py:1: imports g from scripts/r.py, which does not define it",
    ]);
    expect(found.filter((each) => each.startsWith("routes: "))).toEqual([
      "routes: scripts/s.py:2: reads qa.gone, which scripts/q.py does not define",
      "routes: scripts/t.py:1: imports g from scripts/r.py, which does not define it",
    ]);
  });

  it("names an import from a file that stays only where that file makes it today", () => {
    const named = [...cutoverLayer().entries].flatMap(([from, to]) =>
      to.map((each) => `${from} imports ${each}`));
    const made = new Set(cutoverImports(repoScripts(), cutoverLayer()));
    // Or a Python module it imports, or a path it hands a tool, as a test config its setup file.
    const handed = (each: string) => {
      const [from, to] = each.split(" imports ") as [string, string];
      const source = REPO_TREE.text(from) ?? "";
      return pythonLoads(from, source, REPO_TREE.exists).includes(to)
        || (/\.ya?ml$/.test(from) && stepLoads(source, [to]).includes(to))
        || [...source.matchAll(/["'](\.{1,2}\/[^"']+)["']/g)]
          .some(([, path]) => posix.normalize(posix.join(posix.dirname(from), path!)) === to);
    };
    expect(named.filter((each) => !made.has(each) && !handed(each))).toEqual([]);
  });

  it("names every module of what goes that a Python file which stays imports", () => {
    const { gone, entries } = cutoverLayer();
    const python = execFileSync("git", ["ls-files", "-z", "--", "*.py"], { cwd: REPO,
      encoding: "utf8" }).split("\0").filter((path) => path !== "" && !isGone(gone, path));
    expect(python.length).toBeGreaterThan(20);
    expect(python.flatMap((path) => pythonLoads(path, REPO_TREE.text(path)!, REPO_TREE.exists)
      .filter((to) => isGone(gone, to) && !(entries.get(path) ?? []).includes(to))
      .map((to) => `${path} imports ${to}: name it on the file's edit`))).toEqual([]);
    // A module beside it, a folder above it, or from the root; a package's module; none else.
    const tree = new Set(["scripts/a.py", "scripts/b/__init__.py", "scripts/b/c.py",
                          "scripts/tests/t.py", "tools/d.py"]);
    expect(pythonLoads("scripts/tests/t.py", [
      "import a", "from b import c as see, e", "    from tools.d import x", "import os, a",
      "from . import nothing", "# import gone"].join("\n"), (path) => tree.has(path)))
      .toEqual(["scripts/a.py", "scripts/b/__init__.py", "scripts/b/c.py", "tools/d.py"]);
  });

  it("names every script that goes a workflow which stays runs, on its edit", () => {
    const { gone, entries } = cutoverLayer();
    const flows = [...workflowNames().map((name) => `.github/workflows/${name}`),
                   ...actionFiles()].filter((path) => !isGone(gone, path));
    expect(flows.length).toBeGreaterThan(20);
    expect(flows.flatMap((path) => stepLoads(REPO_TREE.text(path)!, gone)
      .filter((to) => !(entries.get(path) ?? []).includes(to))
      .map((to) => `${path} runs ${to}: name it on the file's edit`))).toEqual([]);
    // By path or as a module, in a job's step or a composite action's; never in a comment.
    const gone2 = ["scripts/a.py", "scripts/b.py", "scripts/c.py", "scripts/d/e.py"];
    expect(stepLoads(["# python scripts/c.py", "jobs:", "  x:", "    steps:",
                      "      - run: python scripts/a.py --x",
                      "      - run: python -m scripts.d.e"].join("\n"), gone2))
      .toEqual(["scripts/a.py", "scripts/d/e.py"]);
    expect(stepLoads("runs:\n  steps:\n    - run: python scripts/b.py\n", gone2))
      .toEqual(["scripts/b.py"]);
  });

  it("makes the tree a dry run applies: carry-outs, the deletes, what an edit loads kept, and " +
     "the tests it edits set aside", () => {
    const what = "a probe";
    const manifest = manifestOf(
      { delete: "platform/old", what }, { delete: "tests", what },
      { move: "tests/test_kept.py", to: "scripts/tests/test_kept.py", what },
      { move: "platform/kept.ts", to: "platform/moved.ts", what },
      { edit: "platform/stays.ts", names: ["x"], imports: ["platform/old/a.ts"], what },
      { edit: "platform/stays.test.ts", names: ["x"], what });
    const loads: Record<string, string[]> = { "platform/old/a.ts": ["platform/old/b.ts"],
                                              "platform/old/b.ts": ["platform/kept.ts"] };
    const tracked = ["platform/old/a.ts", "platform/old/b.ts", "platform/old/c.ts",
                     "tests/test_kept.py", "tests/test_gone.py", "platform/kept.ts",
                     "platform/stays.ts", "platform/stays.test.ts"];
    expect(dryRun(tracked, (path) => loads[path] ?? [], manifest)).toEqual({
      carried: [["tests/test_kept.py", "scripts/tests/test_kept.py"]],
      kept: ["platform/old/a.ts", "platform/old/b.ts"],
      removed: ["platform/old/c.ts", "tests/test_gone.py"],
      setAside: ["platform/stays.test.ts"],
    });
    // It runs platform-tests' legs, less those of a workspace that goes.
    expect(dryRunLegs([{ leg: "old", command: "npm run test -w old -- --shard=1/1" },
                       { leg: "kept", command: "npm run test:workerd -w kept" }], manifest))
      .toEqual([{ leg: "kept", command: "npm run test:workerd -w kept" }]);
    expect(() => dryRunLegs([{ leg: "x", command: "npm test" }], manifest))
      .toThrow("platform-tests' leg npm test names no workspace");
  });

  it("gates every merge, in the queue too, through required-tests, on the applied tree", () => {
    expect(dryRunGateProblems(workflow("tests.yml").jobs)).toEqual([]);
    const mutations: Record<string, (jobs: Data) => void> = {
      "the legs run on pull requests only": (jobs) => {
        jobs["cutover-dry-run-legs"].if = "github.event_name == 'pull_request'";
      },
      "the checks skip the queue": (jobs) => {
        jobs["cutover-dry-run-checks"].if = "github.event_name != 'merge_group'";
      },
      "a leg's command skips the queue": (jobs) => {
        jobs["cutover-dry-run"].steps.at(-1).if = "github.event_name != 'merge_group'";
      },
      "the gate skips the queue": (jobs) => {
        jobs["required-tests"].steps.find((each: Data) => "DRY_RUN_RESULT" in (each.env ?? {}))
          .if = "github.event_name != 'merge_group'";
      },
      "a leg on the unapplied tree": (jobs) => { jobs["cutover-dry-run"].steps.splice(-3, 1); },
      "a leg swallowed": (jobs) => { jobs["cutover-dry-run"].steps.at(-1).run += " || true"; },
      "the checks allowed to fail": (jobs) => {
        jobs["cutover-dry-run-checks"]["continue-on-error"] = true;
      },
      "not needed": (jobs) => {
        jobs["required-tests"].needs = jobs["required-tests"].needs
          .filter((name: string) => name !== "cutover-dry-run-checks");
      },
      "a skip passes": (jobs) => {
        const step = jobs["required-tests"].steps.find((each: Data) => "DRY_RUN_RESULT" in
          (each.env ?? {}));
        step.run = step.run.replace('"$DRY_RUN_RESULT" != success',
                                    '"$DRY_RUN_RESULT" = failure');
      },
    };
    for (const [name, mutate] of Object.entries(mutations)) {
      const jobs = structuredClone(workflow("tests.yml").jobs);
      mutate(jobs);
      expect(dryRunGateProblems(jobs), name).not.toEqual([]);
    }
  });

  it("holds the cutover layer: what goes imports itself, and what stays only named imports", () => {
    const layer: CutoverLayer = {
      gone: ["platform/import", "platform/doors/src/import.ts",
             "platform/doors/test/import.test.ts"],
      entries: new Map([["platform/doors/src/index.ts", ["platform/doors/src/import.ts"]]]),
    };
    // What goes reaches across the layers, where nothing else may; what stays reaches what goes
    // only by a named import its own layer allows.
    const files = new Map([
      ["platform/doors/test/import.test.ts", 'import { x } from "../../import/bundle";'],
      ["platform/doors/src/import.ts", 'import { y } from "../../import/bundle";'],
      ["platform/import/bundle.ts", 'import { z } from "../doors/src/import";'],
      ["platform/doors/src/index.ts", 'import { importQueue } from "./import";'],
      ["platform/doors/src/ring.ts", 'import { importQueue } from "./import";'],
      ["platform/owner/src/probe.ts", 'import { x } from "../../import/bundle";'],
    ]);
    const { violations } = layerProblems({ files, workers: workerFolders(), cutover: layer });
    expect(violations.map((each) => each.what)).toEqual([
      "platform/doors/src/ring.ts imports platform/doors/src/import.ts, which the cutover " +
        "deletes: name the import on the file's edit in platform/cutover.json",
      "platform/owner/src/probe.ts imports platform/import/bundle.ts",
    ]);
    expect(cutoverImports(files, layer)).toEqual([
      "platform/doors/src/index.ts imports platform/doors/src/import.ts",
      "platform/doors/src/ring.ts imports platform/doors/src/import.ts",
    ]);
  });
});

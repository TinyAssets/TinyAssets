/**
 * The cutover's manifest (`platform/cutover.json`, read by `ci/kit/cutover.ts`) held to the
 * tree, so the cutover's change is the manifest applied and nothing else:
 * - it is in its shape: three phases, each entry a delete, an edit, a move, a live object or a
 *   keep;
 * - every entry exists: each path, each name an edit or a move takes out of its file, the line of
 *   its `to` a named move puts them in before (`at`, which only such a move has: the start of
 *   exactly one line of `to`, which, for a move not marked `anchors`, an applied edit of `to` in
 *   the move's phase cuts whole), each import an edit names, and each live object's name in the
 *   file that names it today; no delete or edit lies inside a path the manifest deletes, and no
 *   file is edited twice in a phase; a move may (a carry-out, made before the deletes), but never
 *   into one;
 * - the tree it leaves, every tracked file with its edits applied (`kit/cutover.ts` `edited`): no
 *   file names a path it deletes or imports a Python module it deletes, unless a keep says why;
 *   under `platform/` and `.github/`, none says what is "deleted at the cutover" unedited or speaks
 *   the cutover's vocabulary (`/workspace/imported`, "old TinyAssets", the `import` and `discard`
 *   callers, `IMPORT_*`); and in each phase, an edited YAML file parses, an edited workflow's jobs
 *   that stay are cut only by whole steps, list items and lines of a `run`, every line of a `run`
 *   stays whole of what goes, its jobs need only jobs that stay and read only the `needs` they
 *   have, and every heredoc its steps run is read and each Python one compiles; its Python compiles
 *   and binds every name it reads, and its TOML parses (`kit/python_names.py`); and a JSON file an
 *   edit the dry run applies (one not marked `anchors`) cuts parses. What is not yet so is owed by
 *   file (`ci/guards/rules.ts`), and only shrinks;
 * - the layer table's cutover layer (`ci/kit/imports.ts`): what it deletes may import itself,
 *   and nothing that stays imports it but an import an edit names (held over the tree by
 *   `isolation.test.ts`, its cases here); a Python file that stays the same, by its imports;
 * - its dry run (`ci/dry-run.ts`) makes the tree its cases say, every entry applied but those
 *   marked `anchors` and the moves of files nothing deletes, and `tests.yml`'s `required-tests`
 *   needs it on every event.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";

import { type Command, forEachChild, type HereDoc, parse as parseBash, type Redirection,
         type SyntaxNode as Node, type Word, type WordPart } from "unbash";
import { describe, expect, it } from "vitest";
import { isMap, isNode, isScalar, isSeq, parse, parseDocument, visit } from "yaml";

import { applicable, applied, type CutoverLayer, cutoverLayer, dryRun, dryRunLegs, edited,
         type Entry, isGone, LIVE, type Manifest, MANIFEST, type Phase, PHASES, pythonLoads,
         pythonModules, reaches, repointed } from "../kit/cutover";
import { keyed, object } from "../../contract/src/checks";
import { layerProblems, repoScripts } from "../kit/imports";
import { owedLists, ratchet } from "../kit/owed";
import { treeFiles } from "../kit/sources";
import { REPO } from "../paths";
import { actionFiles, type Data, workflow, workflowNames } from "../workflows";
import { workerFolders } from "../wrangler";
import { FORMS } from "./fixtures/heredoc-forms";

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
/**
 * The cutover's vocabulary: no file that stays may speak it. Apple's `security import`, a
 * certificate into a keychain (the desktop release's signer, `desktop-release-signed.md`), is
 * that tool's word, not the window's.
 */
const VOCABULARY: readonly RegExp[] = Object.freeze([
  /\/workspace\/imported/, /old TinyAssets/i,
  /(?<!["']security["'],\s*)["'](?:import|discard)["']/, /\bIMPORT_[A-Z0-9_]+/]);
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
  edit: { edit: [true, text], names: [true, words], imports: [false, words],
          anchors: [false, (v) => v === true], what: [true, text] },
  move: { move: [true, text], to: [true, text], names: [false, words], at: [false, text],
          anchors: [false, (v) => v === true], what: [true, text] },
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

/**
 * Whether an edit the dry run applies (`applicable`) of `path`, in the move's own `phase`, cuts the
 * whole line of `text` that `at` starts, as the cut itself reaches (`reaches`): so the line a named
 * move goes in before is one its phase's edit takes out (the import of the moved names), still
 * there when the move is made, not a line an earlier phase's edit has already taken.
 */
const cutBy = (manifest: Manifest, path: string, text: string, at: number, phase: Phase) => {
  const newline = text.indexOf("\n", at);
  const end = newline === -1 ? text.length : newline + 1;
  return entries(applicable(manifest)).some((each) => "edit" in each.entry
    && each.entry.edit === path && each.phase === phase
    && reaches(path, text, each.entry.names).some(([from, to]) => from <= at && to >= end));
};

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
      if ("anchors" in entry && entry.names === undefined) {
        problems.push(`${phase}: ${entry.move} is marked anchors, but a move of a whole file ` +
                      "names nothing");
      }
      if ((entry.names === undefined) !== (entry.at === undefined)) {
        problems.push(`${phase}: ${entry.move} moves names into ${entry.to} only at a line of it`);
      } else if (entry.at !== undefined && tree.exists(entry.to)) {
        holds(entry.to, [entry.at], `the move of ${entry.move} into ${entry.to}`);
        const text = tree.text(entry.to) ?? "";
        const at = text.indexOf(entry.at);
        if (at > -1 && (text.includes(entry.at, at + 1) || (at > 0 && text[at - 1] !== "\n"))) {
          problems.push(`${phase}: ${entry.move} moves its names into ${entry.to} at ` +
                        `${entry.at}, which starts no one line of it`);
        } else if (at > -1 && !("anchors" in entry)
                   && !cutBy(manifest, entry.to, text, at, phase)) {
          problems.push(`${phase}: ${entry.move} moves its names into ${entry.to} at ` +
                        `${entry.at}, which no edit of it in that phase cuts`);
        }
      }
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
 * How the tree the manifest leaves still holds what goes: a file that stays, as its edits leave
 * it, that names a path the manifest deletes (`goneMentions`) or imports a Python module it
 * deletes; under `platform/` and `.github/`, that says what is "deleted at the cutover" or
 * speaks the cutover's vocabulary. A `keep` leaves its files as they are, and must still name
 * what goes.
 */
function leftProblems(manifest: Manifest, files: ReadonlyMap<string, string>): string[] {
  const { left, gone } = applied(files, "hold", manifest);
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
 * A heredoc a step's script feeds a command: that command up to `<<` (a compound's from its
 * line); whether Python reads it as its program; its text; and why the guard cannot read it.
 * A step's whole script (a Python step's, or one the guard cannot read) has no command.
 */
interface Heredoc {
  readonly command: string;
  readonly python: boolean;
  readonly script: string;
  readonly unread?: string;
}

/**
 * How the guard reads a step's `run`, by its shell, a bare name (`shell:`, or the job's or the
 * workflow's `defaults.run.shell`, or its runner's default, `runnerShell`): parsed as bash;
 * compiled whole as Python; or scanned only for a name of Python, a shell that runs no bash and
 * so no heredoc of bash's. Any other shell is refused, a template among them (`bash -c
 * "python3 {0}"` runs the script as Python).
 */
const SHELLS: Readonly<Record<string, "bash" | "python" | "none">> = {
  bash: "bash", sh: "bash", python: "python", pwsh: "none", powershell: "none", cmd: "none",
};

/**
 * The shell GitHub runs a step of `job` in when nothing names one: pwsh on a Windows runner,
 * bash on any other. A runner is the labels `runs-on` names (a label, a list, or an object's
 * `labels`; a group's name is not a label), an expression read only as each value of the job's
 * matrix (`${{ matrix.os }}`), and its OS the one its whole labels name: Windows (`windows`,
 * `windows-*`), or not (`ubuntu`, `macos`, `linux`, `*-*` of each). Undefined when a runner's
 * labels name no OS or two, or one is not known, or when the runners are Windows and not.
 */
function runnerShell(job: Data): "bash" | "pwsh" | undefined {
  const runsOn = job["runs-on"];
  let runners = [JSON.stringify([(object(runsOn) ? runsOn.labels : runsOn) ?? []].flat())];
  const matrix = (job.strategy ?? {}).matrix;
  for (const [expression, name] of runners[0]!.matchAll(/\$\{\{\s*([^}]*?)\s*\}\}/g)) {
    const key = /^matrix\.([\w-]+)$/.exec(name!)?.[1];
    const values = key === undefined || !object(matrix) ? []
      : [matrix[key] ?? [], ...((matrix.include ?? []) as Data[]).map((each) => each[key] ?? [])]
        .flat();
    if (values.length === 0 || values.some((each) => typeof each !== "string"
        || each.includes("${{"))) {
      return undefined;
    }
    runners = runners.flatMap((runner) => values.map((each) =>
      runner.replace(expression, JSON.stringify(each).slice(1, -1))));
  }
  const shells = new Set(runners.map((runner) => {
    const labels: unknown[] = JSON.parse(runner);
    const os = new Set(labels.map((label) => typeof label !== "string" ? "unknown"
      : /^windows(?:-|$)/i.test(label) ? "pwsh"
        : /^(?:ubuntu|macos|linux)(?:-|$)/i.test(label) ? "bash" : "none"));
    os.delete("none");
    return os.size === 1 ? [...os][0] : "unknown";
  }));
  const [shell] = shells;
  return shells.size === 1 && (shell === "bash" || shell === "pwsh") ? shell : undefined;
}

/** The shell the step `step` of `job` in `workflow` runs in, or undefined when not known. */
function stepShell(workflow: Data, job: Data, step: Data): unknown {
  return step.shell ?? job.defaults?.run?.shell ?? workflow.defaults?.run?.shell
    ?? runnerShell(job);
}

/**
 * What the step `step` of `job` in `workflow` gives Python, by its shell (`SHELLS`): a bash
 * script's heredocs (`heredocs`); a Python step's whole script; in a shell that runs no bash,
 * nothing, unless its text names Python, which the guard does not parse there: refused. A step
 * that may set `PYTHONINSPECT` (its own text or env, its job's or its workflow's env) is
 * refused: Python then reads its stdin after a file's program, so a file's runner would read
 * text the guard does not.
 */
function stepHeredocs(workflow: Data, job: Data, step: Data): Heredoc[] {
  const sets = JSON.stringify([workflow.env, job.env, job.container, step]);
  if (/PYTHONINSPECT/i.test(spelled(sets))) {
    return [{ command: "", python: false, script: String(step.run ?? ""),
              unread: "it may set PYTHONINSPECT, so Python reads its stdin after a file" }];
  }
  if (typeof step.run !== "string") {
    return [];
  }
  const shell = stepShell(workflow, job, step);
  if (shell === undefined) {
    return [{ command: "", python: false, script: step.run,
              unread: "its job's `runs-on` may be Windows or not, so its shell is not known" }];
  }
  const how = Object.hasOwn(SHELLS, String(shell)) ? SHELLS[String(shell)] : undefined;
  return how === "bash" ? heredocs(step.run)
    : how === "python" ? [{ command: "", python: true, script: step.run }]
      : how === "none" ? NAMES_PYTHON.test(spelled(step.run)) ? [{ command: "", python: false,
        script: step.run, unread: `it names Python in \`${shell}\`, which the guard does not ` +
          "parse" }] : []
        : [{ command: "", python: false, script: step.run,
             unread: `its shell \`${shell}\` is not one the guard reads` }];
}

/** The heredocs every step of the workflow `text` runs, in order. */
function workflowHeredocs(text: string): Heredoc[] {
  const data = (parse(text) ?? {}) as Data;
  return Object.values((data.jobs ?? {}) as Record<string, Data>).flatMap((job) =>
    ((job.steps ?? []) as Data[]).flatMap((step) => stepHeredocs(data, job, step)));
}

/**
 * What a bash script `run` gives Python, as bash parses it (unbash): each heredoc, in order, and
 * then a word that names Python anywhere the guard does not read. GitHub puts each `${{ }}` in
 * before bash runs: an expansion as long stands in for it. The guard reads one form, whose
 * reader needs no walk: a heredoc on fd 0 of a command named by a literal Python interpreter
 * whose first argument is `-`, or none (`python3 - "$a" <<'PY'`), and nothing else setting fd 0
 * (`setsFd`); Python reads its text as its program. Every other heredoc is refused, true or not,
 * as is a name of Python (`NAMES_PYTHON`, but a file's runner: `python3 x.py`) in a command's
 * words as bash gives them (`textOf`), such a command's name apart, or in a word no command runs,
 * since what it reads is not in the text the guard reads.
 * None is read when the script does not parse. One is not read when its delimiter is empty, when
 * no line ends it, or when its tag is not quoted, so that a shell expands it first.
 */
function heredocs(run: string): Heredoc[] {
  const ast = parseBash(run.replace(/\$\{\{[\s\S]*?\}\}/g,
    (expression) => `\${${"_".repeat(expression.length - 3)}}`));
  const [error] = ast.errors ?? [];
  if (error !== undefined) {
    return [{ command: "", python: false, script: run,
              unread: `bash cannot parse it (${error.message})` }];
  }
  const parents = new Map<Node, Node>();
  const docs: HereDoc[] = [];
  const commands: Command[] = [];
  const words: Word[] = [];
  const index = (node: Node) => forEachChild(node, (child) => {
    parents.set(child, node);
    if (child.type === "HereDoc") {
      docs.push(child);
    } else if (child.type === "Command") {
      commands.push(child);
    } else if (child.type === "Word") {
      words.push(child);
    }
    index(child);
  });
  index(ast);
  const line = (from: number, to: number) => run.slice(from, to).replace(/\\\n/g, " ")
    .replace(/\s+/g, " ").trim();
  const forms = new Set<Node>();
  const found = docs.sort((a, b) => a.pos - b.pos).map((doc): Heredoc => {
    const node = parents.get(doc)!;
    const plain = node.type === "Command" && runsStdin(node)
      && setsFd(doc) === "0" && redirectsOf(node).filter((each) => setsFd(each) === "0")
        .length === 1;
    if (plain) {
      forms.add(node);
    }
    const strip = doc.operator === "<<-";
    const text = run.slice(doc.body.pos, doc.body.end);
    const script = strip ? text.replace(/^\t+/gm, "") : text;
    const tag = doc.delimiter?.value ?? "";
    const ended = new RegExp(`^${strip ? "\\t*" : ""}${tag.replace(/[.*+?^${}()|[\]\\]/g,
      "\\$&")}(?:\\n|$)`).test(run.slice(doc.body.end));
    const unread = tag === "" ? "its delimiter is empty"
      : !ended ? `no ${tag} line ends it`
        : !plain ? "it is not the heredoc of `python3 - <<'TAG'`, the one form the guard reads"
          : !doc.delimiter!.quoted ? "its shell expands it: its tag is not quoted" : undefined;
    const start = node.type === "Command" ? node.pos
      : Math.max(node.pos, run.lastIndexOf("\n", doc.pos - 1) + 1);
    return { command: line(start, doc.pos), python: plain, script,
             ...unread === undefined ? {} : { unread } };
  });
  // Python named: in each command's words as it runs them (the one form's but its name), and in
  // each word no command runs (an assignment's value, a redirection's target, a test's operand).
  const ran = new Set<Node>(commands.flatMap(wordsOf));
  const named = [...commands.map((command) => [command.pos, wordsOf(command)
    .slice(forms.has(command) ? 1 : 0).map(textOf).join(" ")] as const),
  ...words.filter((word) => !ran.has(word)).map((word) => [word.pos, textOf(word)] as const)]
    .filter(([, text]) => NAMES_PYTHON.test(spelled(text))).sort(([a], [b]) => a - b)[0]?.[0];
  if (named === undefined) {
    return found;
  }
  const end = run.indexOf("\n", named);
  return [...found, { command: "", python: false, script: run, unread: "it names Python where " +
    `the guard does not read what it runs (\`${line(run.lastIndexOf("\n", named) + 1,
      end === -1 ? run.length : end)}\`)` }];
}

/** What stands in, in `textOf`, for each expansion a word holds, whose words bash alone knows. */
const EXPANSION = "\u0001";

/** `word`'s prefixes, as a pattern: `py` gives `p(?:y)?`. */
const prefixes = (word: string): string => [...word].reduceRight((rest, char) =>
  rest === "" ? char : `${char}(?:${rest})?`, "");

/**
 * A Python interpreter's or launcher's name, in a text as `spelled` gives it: a word that ends
 * in one (`python`, `python3`, `python3.N`, a build's suffix: `python3.13t`, `pythonw`,
 * `python3-dbg`; `ipython`, `jython`, `micropython`, `rustpython`, `pypy3`, `graalpy`,
 * `pyston`; Windows' `py` and `.exe`; `uv run`, `pipx run`, `conda run`), or an option glued to
 * one (`-Spython3`, `-vSpython3`), but as a file's runner (the
 * name, then spaces or tabs, then a path of path characters ending in `.py` and then a space or
 * the end: `python3 x.py`, `sudo python3 /tmp/x.py`); or a word that may begin to before an
 * expansion (`python3.$V`, `py$x`, `py{thon3,}`). The list is closed: a name outside it (any
 * other program that runs Python) passes.
 */
const NAMES_PYTHON = new RegExp("(?:^|[^\\w.$-]|(?<=(?:^|\\s)-[A-Za-z\\d]+))(?:(?:(?:(?:[ij]"
  + "|micro|rust)?python|pypy|graalpy|pyston)(?:\\d+(?:\\.\\d+)?)?(?:[dmtw]|-dbg)*|pyw?"
  + "|(?:uv|pipx|conda)[ \\t]+run)(?:\\.exe)?"
  + "(?![\\w.-])(?![ \\t]+[\\w./~][\\w./~@+-]*\\.py(?=\\s|$))"
  + `|(?:${prefixes("python")}|${prefixes("pypy")})(?:\\d+(?:\\.\\d*)?)?${EXPANSION})`);

/**
 * `text` as a shell that parses it again may spell it (`bash -c`, `ssh`, `sudo sh -c`, pwsh,
 * cmd), in two spellings: quotes and escapes (`"`, `'`, a backslash, a backtick, `^`) taken
 * out; and the same with a backslash a path's separator (`C:\Py\python.exe`). Each `$`, `%`
 * (cmd's `%X%`) and glob character (`*`, `?`, `[`: `pyt*n3`) is an expansion's stand-in.
 */
function spelled(text: string): string {
  const bare = text.replace(/["'`^]/g, "");
  return [bare.replaceAll("\\", ""), bare.replaceAll("\\", "/")].join("\n")
    .replace(/[$%*?[]/g, EXPANSION);
}

/** The words of `command`, as it runs them: its name, then its arguments. */
function wordsOf(command: Command): Word[] {
  return [command.name, ...command.suffix ?? []].filter((each): each is Word =>
    each?.type === "Word").sort((a, b) => a.pos - b.pos);
}

/**
 * Whether a literal word names `command` a Python interpreter (`python`, `python3`,
 * `python3.N`, any path) that runs its stdin: its first argument `-`, or none.
 */
function runsStdin(command: Command): boolean {
  const [name, first] = command.name === undefined ? [EXPANSION] : wordsOf(command).map(textOf);
  return !name!.includes(EXPANSION) && /^python(?:3(?:\.\d+)?)?$/.test(name!.split("/").at(-1)!)
    && (first === undefined || first === "-");
}

/** The redirections on `command`. */
function redirectsOf(command: Command): readonly Redirection[] {
  return [...command.prefix ?? [], ...command.suffix ?? []]
    .filter((each): each is Redirection => /^(?:Redirect|HereString|HereDoc)$/.test(each.type));
}

/**
 * The fd a redirection sets: the one its descriptor names (`3<<`, `0>&3`, `{fd}<`), else 1 for
 * an output (`>`, `>&`, `&>`) and 0 for an input (`<`, `<&`, `<>`, a here-string or heredoc).
 */
function setsFd(redirect: Redirection): string {
  const { descriptor } = redirect;
  return descriptor !== undefined ? "value" in descriptor ? String(descriptor.value)
    : `{${descriptor.name}}`
    : redirect.type === "Redirect" && /^[>&]/.test(redirect.operator) ? "1" : "0";
}

/**
 * `word`'s text as bash gives it, quotes and escapes taken out, each expansion in it (a
 * parameter, a substitution, a brace expansion) stood in for by `EXPANSION`, a brace expansion
 * followed by its own text, whose words are all in it (`{python3,}`). A substitution's own words
 * are words of the script.
 */
function textOf(word: Word): string {
  const walk = (parts: readonly WordPart[]): string => parts.map((part) =>
    part.type === "DoubleQuoted" || part.type === "LocaleString" ? walk(part.parts)
      : part.type === "Literal" || part.type === "SingleQuoted" || part.type === "AnsiCQuoted"
        ? part.value : part.type === "BraceExpansion" ? `${EXPANSION}${part.text}`
          : EXPANSION).join("");
  return word.parts?.length ? walk(word.parts) : word.value;
}

/**
 * Why each of `scripts` does not compile as Python, or undefined: the last line Python prints
 * for it, compiled one by one in one Python. A Python that fails itself fails loudly.
 */
function noCompiles(scripts: readonly string[]): (string | undefined)[] {
  const { status, stdout, stderr } = spawnSync("python3", ["-I", "-c", [
    "import json, sys, traceback", "out = []", "for script in json.load(sys.stdin):",
    "    try:", "        compile(script, 'run', 'exec')", "        out.append(None)",
    "    except Exception as error:",
    "        out.append(traceback.format_exception_only(error)[-1].strip())",
    "print(json.dumps(out))"].join("\n")], { input: JSON.stringify(scripts), encoding: "utf8" });
  if (status !== 0) {
    throw new Error(`python3 could not compile the scripts: ${stderr}`);
  }
  return (JSON.parse(stdout) as (string | null)[]).map((why) => why ?? undefined);
}

/** Why `script` does not compile as Python, or undefined. */
function noCompile(script: string): string | undefined {
  return noCompiles([script])[0];
}

/**
 * How each YAML file the manifest edits does not hold together as each phase leaves it, a file
 * a later phase deletes included (restart-daemon.yml, the hold's rollback): no YAML; and in a
 * workflow, a job that needs a job the edit removes, or reads `needs.<job>` of a job its `needs`
 * lacks; a job that stays cut inside, but by whole items of its lists (a step, a need, a matrix
 * leg) and its steps' `run`s (`cutInside`); a path the manifest deletes cut out of a line of a
 * `run` that stays (a command that loses its argument: take the step or the line whole); in a
 * step a cut can reach (`reached`), Python that does not compile, or what the guard cannot read
 * (`heredocs`). A cut of whole lines from a `run` is the script's to hold: its parse.
 */
function workflowProblems(manifest: Manifest, files: ReadonlyMap<string, string>): string[] {
  return PHASES.flatMap((phase) => {
    const { left, gone, cut } = applied(files, phase, manifest);
    const stays = withFolders(left.keys());
    const goes = withFolders([...files.keys()].filter((path) => isGone(gone, path)));
    return [...cut].filter(([path]) => /\.ya?ml$/.test(path) && left.has(path))
      .flatMap(([path, { text, names }]) => {
        const cuts = reaches(path, text, names);
        const said = yamlProblems(path, text, left.get(path)!, cuts, (at) => left.get(at)
          ?? (isGone(gone, at) ? null : REPO_TREE.text(at)));
        if (path.startsWith(".github/workflows/")) {
          said.push(...stepCuts(path, text, cuts, goes, stays));
        }
        return said.length === 0 ? [] : [`${phase}: ${path} less its edit says ${said.join(", ")}`];
      });
  });
}

/**
 * How `content`, a YAML file as its edit leaves it from `text` by `cuts`, is no YAML, or no
 * workflow that runs. An edited local action or called workflow (`workflow_call`) is refused:
 * its callers are not read. Of a workflow's steps, the guard reads each one a cut can reach
 * (`reached`, `stepHeredocs`), and the steps of each local action or reusable workflow such a
 * step or job calls, whole, by `open` (a path as the phase leaves it): what it passes them may
 * have changed.
 * A job no cut reaches runs as it did, so its Python is as it was.
 */
function yamlProblems(path: string, text: string, content: string,
                      cuts: readonly (readonly [number, number])[],
                      open: (path: string) => string | null): string[] {
  let data: Data;
  try {
    data = (parse(content) ?? {}) as Data;
  } catch (error) {
    return [`no YAML (${(error as Error).message.split("\n")[0]})`];
  }
  const action = /(?:^|\/)action\.ya?ml$/.test(path);
  if (!action && !path.startsWith(".github/workflows/")) {
    return [];
  }
  // A local action or a called workflow runs in its callers' jobs, which are not read here.
  const callable = (each: Data) => [each.on ?? []].flat().includes("workflow_call")
    || object(each.on) && "workflow_call" in each.on;
  if (action || callable(data) || callable((parse(text) ?? {}) as Data)) {
    return ["it runs in its callers' jobs, which the guard cannot read: it is a local action " +
      "or a called workflow (`workflow_call`)"];
  }
  const said: string[] = [];
  const jobs = (data.jobs ?? {}) as Record<string, Data>;
  const before = (((parse(text) ?? {}) as Data).jobs ?? {}) as Record<string, Data>;
  const nodes = parseDocument(text).get("jobs");
  const reach = reached(text, cuts, before);
  // What a step runs: its script, and a local action or reusable workflow it calls, read whole.
  const says = (at: string, workflow: Data, job: Data, step: Data,
                seen: ReadonlySet<string>): string[] => [
    ...stepHeredocs(workflow, job, step).flatMap(({ command, python, script, unread }) => {
      const why = unread === undefined && python ? noCompile(script) : undefined;
      return unread !== undefined ? [command === ""
        ? `${at} runs a script the guard cannot read: ${unread}`
        : `${at} runs a heredoc the guard cannot read (\`${command} <<\`: ${unread})`]
        : why !== undefined ? [`${at} runs Python that does not compile (${why})`] : [];
    }), ...calls(at, step.uses, seen)];
  const calls = (at: string, uses: unknown, seen: ReadonlySet<string>): string[] => {
    if (typeof uses !== "string" || !uses.startsWith("./")) {
      return [];
    }
    // A path as the tree names it (`a/../b` is `b`); one outside the repository is not read.
    const target = posix.normalize(uses.slice(2)).replace(/\/+$/, "");
    const called = /\.ya?ml$/.test(target);
    const body = target.startsWith("..") ? null : called ? open(target)
      : open(`${target}/action.yml`) ?? open(`${target}/action.yaml`);
    const data = body === null ? undefined : (parse(body) ?? {}) as Data;
    if (seen.has(target)) {
      return [];
    } else if (data === undefined || !called && data.runs?.using !== "composite") {
      return [`${at} uses ${uses}, whose code the guard cannot read`];
    }
    const next = new Set([...seen, target]);
    return called ? Object.entries((data.jobs ?? {}) as Record<string, Data>).flatMap(
      ([name, each]) => [...calls(`${at} via ${target}'s job ${name}`, each.uses, next),
        ...((each.steps ?? []) as Data[]).flatMap((step, k) => says(
          `${at} via ${target}'s job ${name}'s step ${k + 1}`, data, each, step, next))])
      : ((data.runs.steps ?? []) as Data[]).flatMap((step, k) =>
        says(`${at} via ${target}'s step ${k + 1}`, {}, {}, step, next));
  };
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
    // Only a job a cut can reach: one it cannot runs as it did and gives Python what it did.
    if (reach !== "all" && !reach.has(id)) {
      continue;
    }
    said.push(...calls(`job ${id}`, job.uses, new Set()), ...((job.steps ?? []) as Data[])
      .flatMap((step, n) => says(`job ${id}'s step ${n + 1}`, data, job, step, new Set())));
  }
  return said;
}

/**
 * The jobs of the workflow `text` whose steps `cuts` (`reaches`) can reach, by their ids in
 * `before` (its jobs), or "all". A cut outside every job (a top-level key: `on`, `env`,
 * `defaults`, `jobs` itself) reaches every step. A cut inside a job, anywhere (a step's `run`,
 * a whole step, its `strategy`, `env`, `container`), reaches each of its steps, since a step
 * passes what it writes (`$GITHUB_ENV`, `$GITHUB_OUTPUT`, files) to the steps after it, and each
 * job that needs it, as far as `needs` goes, since a job passes its outputs and artifacts on.
 * In a workflow with an alias (`*name`, `<<: *name`), a cut reaches every step: an anchor's
 * value is in each job that names it.
 */
function reached(text: string, cuts: readonly (readonly [number, number])[],
                 before: Readonly<Record<string, Data>>): Set<string> | "all" {
  const document = parseDocument(text);
  let aliased = false;
  visit(document, { Alias: () => {
    aliased = true;
    return visit.BREAK;
  } });
  const top = document.contents;
  const pairs = isMap(top) ? top.items : [];
  const at = pairs.findIndex(({ key }) => isScalar(key) && key.value === "jobs");
  const jobs = pairs[at]?.value;
  const lineOf = (offset: number) => text.lastIndexOf("\n", offset - 1) + 1;
  const keyLine = (key: unknown) => lineOf(isNode(key) ? key.range![0] : text.length);
  const ids = isMap(jobs) ? jobs.items : [];
  const end = at !== -1 && at + 1 < pairs.length ? keyLine(pairs[at + 1]!.key) : text.length;
  // Each job's lines: from its key's line to the next job's, the last to the next top key's.
  const spans = ids.map(({ key }, n) => [String(isScalar(key) ? key.value : key), keyLine(key),
    n + 1 < ids.length ? keyLine(ids[n + 1]!.key) : end] as const);
  const hit = new Set<string>();
  for (const [from, to] of cuts) {
    const within = spans.filter(([, start, stop]) => from < stop && to > start);
    if (aliased || within.length === 0 || from < within[0]![1] || to > within.at(-1)![2]) {
      return "all";
    }
    within.forEach(([id]) => hit.add(id));
  }
  for (let size = -1; size !== hit.size;) {
    size = hit.size;
    for (const [id, job] of Object.entries(before)) {
      if ([job.needs ?? []].flat().some((need) => hit.has(need))) {
        hit.add(id);
      }
    }
  }
  return hit;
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
  return workflowHeredocs(workflow).filter(({ python }) => python)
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
    const { left } = applied(files, phase, manifest);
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
  const final = new Set(applied(files, "hold", manifest).left.keys());
  const trees = Object.fromEntries(PHASES.map((phase) => {
    const tree = [...applied(files, phase, manifest).left].filter(([path]) =>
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

/**
 * How a JSON file that an edit the dry run applies cuts (one not marked `anchors`) is no JSON as
 * each phase leaves it: what reads it may not run in the dry run.
 */
function jsonProblems(manifest: Manifest, files: ReadonlyMap<string, string>): string[] {
  return PHASES.flatMap((phase) => {
    const { left, cut } = applied(files, phase, applicable(manifest));
    return [...cut.keys()].filter((path) => path.endsWith(".json")).flatMap((path) => {
      try {
        JSON.parse(left.get(path)!);
        return [];
      } catch (error) {
        return [`${phase}: ${path} as its edit leaves it is no JSON: ${(error as Error).message}`];
      }
    });
  });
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
                          "platform/b.ts": "export const BETA = 2;", "platform/c.ts": "",
                          "platform/f.ts": "// BETA here\nexport const BETA = 2;\nconst y = 1;\n",
                          "platform/g.ts": "const z = 1;\n" });
    const what = "a probe";
    expect(entryProblems(manifestOf(
      { delete: "platform/a", what }, { delete: "platform/gone.ts", what },
      { edit: "platform/b.ts", names: ["BETA", "GAMMA"], imports: ["platform/c.ts"], what },
      { edit: "platform/b.ts", names: ["BETA"], what },
      { edit: "platform/a/x.ts", names: ["ALPHA"], what },
      { move: "platform/b.ts", to: "platform/c.ts", what },
      { move: "platform/b.ts", to: "platform/d.ts", names: ["BETA"], at: "x", what },
      { move: "platform/b.ts", to: "platform/c.ts", names: ["BETA"], what },
      { move: "platform/b.ts", to: "platform/c.ts", names: ["BETA"], at: "GAMMA", what },
      { move: "platform/a/x.ts", to: "platform/a/y.ts", what },
      { move: "platform/a/x.ts", to: "platform/e.ts", what },
      { edit: "platform/f.ts", names: ["export const BETA = 2;"], what },
      { move: "platform/b.ts", to: "platform/f.ts", names: ["BETA"], at: "export const BETA",
        what },
      { move: "platform/b.ts", to: "platform/f.ts", names: ["BETA"], at: "BETA", what },
      { move: "platform/b.ts", to: "platform/f.ts", names: ["BETA"], at: "const y", what },
      { move: "platform/b.ts", to: "platform/f.ts", names: ["BETA"], at: "const y", anchors: true,
        what },
      { edit: "platform/g.ts", names: ["const z = 1;"], anchors: true, what },
      { move: "platform/b.ts", to: "platform/g.ts", names: ["BETA"], at: "const z", what },
      { move: "platform/b.ts", to: "platform/h.ts", anchors: true, what },
      { live: "queue", name: "tinyassets-probe", in: "platform/b.ts", what }), tree)).toEqual([
      "cutover: platform/gone.ts is not there",
      "the edit of platform/b.ts names GAMMA, which platform/b.ts does not hold",
      "the edit of platform/b.ts names an import of platform/c.ts, which stays",
      "cutover: platform/b.ts is edited twice",
      "cutover: platform/a/x.ts lies inside a path the manifest deletes",
      "cutover: platform/b.ts moves to platform/c.ts, which is there already",
      "cutover: platform/b.ts moves its names into platform/d.ts, not there",
      "cutover: platform/b.ts moves names into platform/c.ts only at a line of it",
      "the move of platform/b.ts into platform/c.ts names GAMMA, which platform/c.ts does not hold",
      "cutover: platform/a/x.ts moves into platform/a/y.ts, which the manifest deletes",
      "cutover: platform/b.ts moves its names into platform/f.ts at BETA, which starts no one " +
        "line of it",
      "cutover: platform/b.ts moves its names into platform/f.ts at const y, which no edit of it " +
        "in that phase cuts",
      "cutover: platform/b.ts moves its names into platform/g.ts at const z, which no edit of it " +
        "in that phase cuts",
      "cutover: platform/b.ts is marked anchors, but a move of a whole file names nothing",
      "the queue tinyassets-probe names tinyassets-probe, which platform/b.ts does not hold",
    ]);
    // An earlier phase's edit has taken the line out before the move is made.
    const phased: Manifest = { about: what, phases: {
      routes: { why: what, entries: [{ edit: "platform/g.ts", names: ["const z = 1;"], what }] },
      cutover: { why: what, entries: [
        { move: "platform/b.ts", to: "platform/g.ts", names: ["BETA"], at: "const z", what }] },
      hold: { why: what, entries: [] } } };
    expect(entryProblems(phased, tree)).toEqual([
      "cutover: platform/b.ts moves its names into platform/g.ts at const z, which no edit of it " +
        "in that phase cuts"]);
  });

  it("leaves no file that names what goes, its edits applied, and Python that holds together, " +
     "but what ci owes", async () => {
    const files = treeFiles(["."]);
    const found = [...leftProblems(MANIFEST, files), ...workflowProblems(MANIFEST, files),
                   ...pythonProblems(MANIFEST, files), ...jsonProblems(MANIFEST, files)];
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
      ["platform/h.mjs", 'ran(["security", "import", p12]);'],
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
    const steps = (...lines: string[]) =>
      `jobs:\n  x:\n    runs-on: ubuntu-latest\n    steps:\n${lines.join("\n")}\n`;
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
        "  gate:\n    runs-on: ubuntu-latest\n    needs: [old, kept]\n    steps:\n" +
        "      - name: Require old\n" +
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
      [".github/workflows/g.yml", "jobs:\n  x:\n    runs-on: ubuntu-latest\n    strategy:\n" +
        "      matrix:\n        include:\n" +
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
      // Its runner left without its file names Python the guard does not read.
      said("b.yml", "job x's step 1 runs a script the guard cannot read: it names Python where " +
           "the guard does not read what it runs (`python --flag`)",
           "job x's step 1 loses scripts/old.py from a line of its run"),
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
    const today = REPO_TREE.text(path)!;
    const found = (change: (names: readonly string[]) => string[], text = today) => {
      const manifest = structuredClone(MANIFEST);
      const entry = manifest.phases.cutover.entries.find((each) =>
        "edit" in each && each.edit === path) as { names: readonly string[] };
      Object.assign(entry, { names: change(entry.names) });
      return workflowProblems(manifest, new Map([[path, text]]))
        .filter((each) => each.startsWith("cutover: "));
    };
    const says = (...what: string[]) => [`cutover: ${path} less its edit says ${what.join(", ")}`];
    expect(found((names) => [...names])).toEqual([]);
    // Its leaving needs not named: required-tests needs six jobs that are gone.
    expect(found((names) => names.filter((name) => !name.includes("\n      - select\n"))))
      .toEqual(says(...["select", "required-tests-shard", "affected-tests", "structural-guards",
                        "cutover-dry-run", "cutover-dry-run-checks"]
        .map((need) => `job required-tests needs ${need}, which the edit removes`)));
    // main's name for the import leg: its command left `-- --shard=1/1`. The guard names the
    // leg by its 1-based place in the text it is given, read here from that text, so a leg
    // added before it moves nothing: one is, below.
    const importLeg = (names: readonly string[]) => names.map((name) =>
      name === "          - leg: import" ? "npm run test -w import" : name);
    const cutImport = (text: string) => says(
      `job platform-tests's strategy.matrix.include[${(parse(text) as Data).jobs["platform-tests"]
        .strategy.matrix.include.findIndex((leg: Data) => leg.leg === "import") + 1}].command ` +
      "is cut inside it");
    expect(found(importLeg)).toEqual(cutImport(today));
    const before = "          - leg: import\n";
    const added = today.replace(before, "          - leg: added\n" +
      "            command: npm run test -w added -- --shard=1/1\n" + before);
    expect(added).not.toBe(today);
    expect(found(importLeg, added)).toEqual(cutImport(added));
    expect(cutImport(added)).not.toEqual(cutImport(today));
  });

  it("reads each step a cut can reach, by its shell: Python's program only as a `python3 - " +
     "<<'TAG'` heredoc, which compiles, and refuses anything else there", () => {
    // Each step a cut can reach (`reached`): a cut outside every job (`env`, `on`) reaches
    // every step; one in a job (a `run`, a step, a matrix leg) its steps and its dependents'.
    // A job no cut reaches runs as it did, and is not read.
    const path = ".github/workflows/x.yml";
    const before = "on:\n  workflow_dispatch:\n    inputs:\n      tool:\n        default: cat\n" +
      "env:\n  TOOL: cat\njobs:\n  a:\n    runs-on: ubuntu-latest\n    strategy:\n" +
      "      matrix:\n        include:\n          - leg: one\n          - leg: two\n" +
      "            TOOL: tee\n    steps:\n      - run: echo a\n  b:\n" +
      "    runs-on: ubuntu-latest\n    needs: a\n    steps:\n      - run: |\n" +
      "          ${{ env.TOOL || 'python3' }} - <<'PY'\n          print(\n          PY\n" +
      "  c:\n    runs-on: ubuntu-latest\n    steps:\n      - run: |\n" +
      "          echo TOOL=cat >> \"$GITHUB_ENV\"\n          echo kept\n      - run: |\n" +
      "          \"${TOOL:-python3}\" - <<'PY'\n          print(\n          PY\n";
    const cut = (...names: string[]) => yamlProblems(path, before, edited(path, before, names),
      reaches(path, before, names), () => null).filter((each) => each.includes("cannot read"));
    const form = "it is not the heredoc of `python3 - <<'TAG'`, the one form the guard reads";
    const heredoc = (job: string, command: string) =>
      `job ${job} runs a heredoc the guard cannot read (\`${command} <<\`: ${form})`;
    const b = heredoc("b's step 1", "${{ env.TOOL || 'python3' }} -");
    const c = [heredoc("c's step 2", "\"${TOOL:-python3}\" -"), "job c's step 2 runs a script " +
      "the guard cannot read: it names Python where the guard does not read what it runs " +
      "(`\"${TOOL:-python3}\" - <<'PY'`)"];
    expect([cut("  TOOL: cat"), cut("      tool:"), cut("          - leg: two"),
            cut("          echo TOOL=cat >> \"$GITHUB_ENV\""), cut("      - run: echo a"), cut()])
      .toEqual([[b, ...c], [b, ...c], [b], c, [b], []]);
    // A local reusable workflow or action that a job or step a cut reaches calls is read whole,
    // since what it is passed may have changed (review 6258739234); one not read is refused.
    const files = new Map([[".github/workflows/called.yml", "on:\n  workflow_call:\n" +
      "    inputs:\n      tool:\n        type: string\njobs:\n  run:\n" +
      "    runs-on: ubuntu-latest\n    steps:\n      - run: |\n" +
      "          ${{ inputs.tool || 'python3' }} - <<'PY'\n          print(\n          PY\n"],
    [".github/actions/act/action.yml",
      "runs:\n  using: composite\n  steps:\n    - shell: bash\n      run: py$x -c 1\n"],
    [".github/actions/js/action.yml", "runs:\n  using: node20\n  main: index.js\n"],
    // One that calls itself is read once.
    [".github/actions/loop/action.yml", "runs:\n  using: composite\n  steps:\n" +
      "    - uses: ./.github/actions/loop\n    - shell: bash\n      run: python3 -c 1\n"]]);
    const caller = "jobs:\n  d:\n    uses: ./.github/workflows/called.yml\n    with:\n" +
      "      tool: cat\n  e:\n    runs-on: ubuntu-latest\n    steps:\n" +
      "      - uses: ./.github/actions/act\n        with:\n          tool: cat\n" +
      "      - uses: ./.github/actions/gone\n      - uses: ./.github/actions/js\n" +
      "      - uses: ./.github/actions/loop\n" +
      "  f:\n    runs-on: ubuntu-latest\n    steps:\n" +
      "      - uses: ./.github/actions/act\n";
    const calls = (name: string) => yamlProblems(path, caller, edited(path, caller, [name]),
      reaches(path, caller, [name]), (at) => files.get(at) ?? null)
      .filter((each) => each.includes("cannot read"));
    expect([calls("      tool: cat"), calls("          tool: cat")]).toEqual([
      [heredoc("d via .github/workflows/called.yml's job run's step 1",
               "${{ inputs.tool || 'python3' }} -")],
      ["job e's step 1 via .github/actions/act's step 1 runs a script the guard cannot read: " +
        "it names Python where the guard does not read what it runs (`py$x -c 1`)",
      "job e's step 2 uses ./.github/actions/gone, whose code the guard cannot read",
      "job e's step 3 uses ./.github/actions/js, whose code the guard cannot read",
      "job e's step 4 via .github/actions/loop's step 2 runs a script the guard cannot read: " +
        "it names Python where the guard does not read what it runs (`python3 -c 1`)"]]);
    // A call's path as the tree names it (`a/../b` is `b`), so the phase's deletion holds; one
    // outside the repository is refused.
    const tree = (at: string) => files.get(at) ?? (at.startsWith(".github/actions/gone/") ? null
      : [".github/actions/gone/action.yml", "../x/action.yml"].includes(posix.normalize(at))
        ? "runs:\n  using: composite\n  steps: []\n" : null);
    const climbs = caller.replace("  f:\n", "      - uses: ./.github/actions/../actions/gone\n" +
      "      - uses: ./../x\n  f:\n");
    expect(yamlProblems(path, climbs, edited(path, climbs, ["          tool: cat"]),
      reaches(path, climbs, ["          tool: cat"]), tree)
      .filter((each) => /step [56] /.test(each))).toEqual([
      "job e's step 5 uses ./.github/actions/../actions/gone, whose code the guard cannot read",
      "job e's step 6 uses ./../x, whose code the guard cannot read"]);
    // A cut reaches every step of a workflow with an alias, whose anchor's value is in each job
    // that names it. An edited local action or called workflow is refused: its callers are not
    // read.
    const aliasing = "on: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n" +
      "      - run: echo a\n      - &s\n        run: echo kept\n  g:\n" +
      "    runs-on: ubuntu-latest\n    steps:\n      - *s\n      - run: python3 -c 1\n";
    const act = ".github/actions/act/action.yml";
    const steps2 = "runs:\n  using: composite\n  steps:\n    - shell: bash\n      run: echo a\n" +
      "    - shell: bash\n      run: echo b\n";
    const callee = "on:\n  workflow_call:\njobs:\n  a:\n    runs-on: ubuntu-latest\n" +
      "    steps:\n      - run: echo a\n      - run: echo b\n";
    const callers = "it runs in its callers' jobs, which the guard cannot read: it is a local " +
      "action or a called workflow (`workflow_call`)";
    // A called workflow whose edit takes `workflow_call` away, and one whose `on` is a list.
    const uncalled = callee.replace("on:\n", "on:\n  push:\n");
    const listed = callee.replace("on:\n  workflow_call:\n", "on: [push, workflow_call]\n");
    const callee2 = ".github/workflows/callee.yml";
    expect([[path, aliasing, "      - run: echo a"], [act, steps2, "      run: echo a"],
            [callee2, callee, "      - run: echo a"], [callee2, uncalled, "  workflow_call:"],
            [callee2, listed, "      - run: echo a"]]
      .map(([at, text, name]) => yamlProblems(at!, text!, edited(at!, text!, [name!]),
        reaches(at!, text!, [name!]), () => null).filter((each) => each.includes("cannot read"))))
      .toEqual([[`job g's step 2 runs a script the guard cannot read: it names Python where ` +
                 "the guard does not read what it runs (`python3 -c 1`)"], [callers], [callers],
                [callers], [callers]]);
    // Each form the reviews found, and more (`fixtures/heredoc-forms.ts`).
    const labels = (found: readonly Heredoc[]) => {
      const compiled = noCompiles(found.map(({ python, script }) => python ? script : ""));
      return found.map(({ python, unread }, n) => unread !== undefined
        ? `unread: ${unread.replace(/ \(.*\)$/s, "")}` : !python ? "not python"
          : compiled[n] === undefined ? "python" : "python, refused");
    };
    const readings = FORMS.map(([run]) => heredocs(run));
    const got = labels(readings.flat());
    expect(readings.map((found, n) => [FORMS[n]![0], got.splice(0, found.length)]))
      .toEqual(FORMS.map(([run, want]) => [run, want]));
    // A step's shell, its own or its job's or workflow's default, or else its runner's (pwsh
    // on Windows, bash on any other; each value a matrix gives `runs-on`): bash's and sh's
    // parsed, Python's compiled whole, pwsh's not parsed (refused when it names Python), any
    // other refused, a template (`bash -e {0}`) among them, and a runner that may be Windows
    // or not refused.
    const run = "python3 - <<'PY'\nprint(\nPY";
    const pwsh = "if ($x) { Write-Host 1 }";
    const on = (runsOn: unknown, matrix?: unknown) => ({ "runs-on": runsOn,
                                                         strategy: { matrix } });
    const unknown = "unread: its job's `runs-on` may be Windows or not, so its shell is not known";
    const linux = on("ubuntu-latest");
    expect([[{}, linux, { run }], [{}, linux, { shell: "bash -e {0}", run }],
            [{ defaults: { run: { shell: "sh" } } }, {}, { run }],
            [{}, {}, { shell: "python", run: "print(" }], [{}, {}, { shell: "pwsh", run }],
            [{}, { defaults: { run: { shell: "pwsh" } } }, { run: pwsh }],
            [{}, {}, { shell: "fish", run }],
            [{}, on("windows-latest"), { run: pwsh }],
            [{}, on("${{ matrix.os }}", { include: [{ os: "windows-2022" }] }), { run: pwsh }],
            [{}, on(["self-hosted", "linux"]), { run }],
            [{}, on("${{ matrix.os }}", { os: ["ubuntu-latest", "macos-latest"] }), { run }],
            [{}, on("${{ matrix.os }}", { os: ["ubuntu-latest", "windows-latest"] }), { run }],
            [{}, on("${{ inputs.runner }}"), { run }],
            [{}, on("${{ matrix.os }}", "${{ fromJSON(inputs.matrix) }}"), { run }],
            // Whole labels, never a group's name; a runner whose labels name no OS, or two.
            [{}, on({ group: "windows-builders", labels: ["linux"] }), { run }],
            [{}, on({ group: "linux-builders" }), { run }],
            [{}, on(["self-hosted", "linux", "windows-cross"]), { run }],
            [{}, on(["self-hosted", "gpu"]), { run }], [{}, {}, { run }],
            [{}, on(["self-hosted", "Windows"]), { run: pwsh }],
            [{}, on(["ubuntu-latest", "builds-windows-apps"]), { run }],
            [{}, linux, { shell: "bash -c \"python3 {0}\"", run: "print(" }],
            [{}, {}, { shell: "pwsh", run: "'print(' | python3 #x.py" }],
            [{}, {}, { shell: "pwsh", run: "& p`ython3 -c 1\npython3 x.py" }],
            // Windows' names and paths; a name an expression makes (the residue).
            [{}, {}, { shell: "pwsh", run: "& C:\\Py\\python.exe -c 1" }],
            [{}, {}, { shell: "pwsh", run: "py -3 -c 1" }],
            [{}, {}, { shell: "pwsh", run: "& (\"pyt\" + \"hon3\") -c 1" }],
            // A file's runner reads its stdin as Python once `PYTHONINSPECT` is set, from the
            // workflow's env or the step's text, in text another shell parses too.
            [{ env: { PYTHONINSPECT: "1" } }, linux, { run: "python3 x.py <<< 'print('" }],
            [{}, linux, { run: "ssh h 'PYTHON\"\"INSPECT=1 python3 x.py' <<< 'print('" }],
            [{}, linux, { run: "python3 x.py <<< 'print('" }]]
      .map(([workflow, job, step]) => labels(stepHeredocs(workflow!, job!, step!))))
      .toEqual([["python, refused"],
                ["unread: its shell `bash -e {0}` is not one the guard reads"],
                ["python, refused"],
                ["python, refused"],
                ["unread: it names Python in `pwsh`, which the guard does not parse"], [],
                ["unread: its shell `fish` is not one the guard reads"], [], [],
                ["python, refused"], ["python, refused"], [unknown], [unknown], [unknown],
                ["python, refused"], [unknown], [unknown], [unknown], [unknown], [],
                ["python, refused"],
                ["unread: its shell `bash -c \"python3 {0}\"` is not one the guard reads"],
                ["unread: it names Python in `pwsh`, which the guard does not parse"],
                ["unread: it names Python in `pwsh`, which the guard does not parse"],
                ["unread: it names Python in `pwsh`, which the guard does not parse"],
                ["unread: it names Python in `pwsh`, which the guard does not parse"], [],
                ["unread: it may set PYTHONINSPECT, so Python reads its stdin after a file"],
                ["unread: it may set PYTHONINSPECT, so Python reads its stdin after a file"],
                []]);
    // Each refused by its job and step, in steps a cut reaches.
    const steps = "on: push\njobs:\n  a:\n    runs-on: macos-15\n    steps:\n" +
      "      - run: 'if a; then'\n      - shell: fish\n        run: x\n";
    expect(yamlProblems(path, steps,
      edited(path, steps, ["on: push"]), reaches(path, steps, ["on: push"]), () => null)
      .filter((each) => each.includes("cannot read"))).toEqual([
      "job a's step 1 runs a script the guard cannot read: bash cannot parse it (expected " +
        "command after 'then')",
      "job a's step 2 runs a script the guard cannot read: its shell `fish` is not one the " +
        "guard reads"]);
    // An edit that cuts a line from such a script, or its tag; the job it cuts is read whole,
    // so a heredoc beside the one cut, and Python its other steps name, are refused too.
    const what = "a probe";
    const paths = [".github/workflows/fetch-prod-logs.yml", ".github/workflows/dns-canary.yml",
                   ".github/workflows/install-host-services.yml"];
    const found = workflowProblems(manifestOf(
      { edit: paths[0]!, names: ['              if line.startswith("TINYASSETS_SUMMARY "):'],
        what },
      { edit: paths[1]!, names: ["              try:"], what },
      { edit: paths[2]!, names: ["'DIAGNOSTIC_PY'"], what }),
    new Map(paths.map((path) => [path, REPO_TREE.text(path)!])))
      .filter((each) => each.startsWith("cutover: "))
      .map((each) => each.replace(/\((\w+Error): .*\)/g, "($1)"));
    expect(found.slice(0, 2)).toEqual([
      `cutover: ${paths[0]} less its edit says job fetch's step 3 runs a script the guard ` +
        "cannot read: it names Python where the guard does not read what it runs (`python -m " +
        "pip install --disable-pip-version-check 'cryptography==46.0.3'`), job fetch's step 7 " +
        "runs Python that does not compile (SyntaxError)",
      `cutover: ${paths[1]} less its edit says job dns-check's step 1 runs Python that does ` +
        "not compile (SyntaxError)",
    ]);
    expect([found.length, ...["(`python - \"${response_file}\" <<`: its delimiter is empty)",
                              "<<`: it is not the heredoc of `python3 - <<'TAG'`"]
      .map((part) => found[2]!.includes(part))]).toEqual([3, true, true]);
  });

  it("leaves the scope guard's release-critical list matching only what it lists", () => {
    const path = ".github/workflows/pr-scope-guard.yml";
    const { left } = applied(new Map([[path, REPO_TREE.text(path)!]]));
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
    const names = (phase: Phase) => expiryRows(applied(new Map([[EXPIRY, today]]), phase)
      .left.get(EXPIRY)!)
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
        at: "from tinyassets.base import scrub", what },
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

  it("finds a JSON file an edit the dry run applies leaves broken, but not an anchored one", () => {
    const what = "a probe";
    const files = new Map([["a.json", '{\n  "a": 1,\n  "b": 2\n}\n'],
                           ["b.json", '{\n  "a": 1,\n  "b": 2\n}\n']]);
    expect(jsonProblems(manifestOf({ edit: "a.json", names: ['  "b": 2'], what },
                                   { edit: "b.json", names: ['  "a": 1,'], what }), files)
      .map((each) => each.replace(/ is no JSON: .*$/, "")))
      .toEqual(["cutover: a.json as its edit leaves it", "hold: a.json as its edit leaves it"]);
    expect(jsonProblems(manifestOf({ edit: "a.json", names: ['  "b": 2'], anchors: true, what }),
                        files)).toEqual([]);
  });

  it("makes the tree a dry run applies: carry-outs, the deletes, every edit and named move but " +
     "an anchored one, whose loads it keeps and whose tests it sets aside", () => {
    const what = "a probe";
    const manifest = manifestOf(
      { delete: "platform/old", what }, { delete: "tests", what },
      { move: "tests/test_kept.py", to: "scripts/tests/test_kept.py", what },
      { move: "platform/kept.ts", to: "platform/moved.ts", what },
      { move: "platform/old/d.ts", to: "platform/stays.ts", names: ["export const D = 4;"],
        at: "import { a }", what },
      { edit: "platform/stays.ts", names: ['import { a } from "./old/a.ts";'],
        imports: ["platform/old/a.ts"], what },
      { edit: "platform/stays.test.ts", names: ['it("x");'], what },
      { edit: "platform/held.ts", names: ["x"], imports: ["platform/old/b.ts"], anchors: true,
        what },
      { edit: "platform/held.test.ts", names: ["x"], anchors: true, what },
      { move: "platform/old/f.ts", to: "platform/held.ts", names: ["F"], at: "x", anchors: true,
        what },
      { move: "platform/src.test.ts", to: "platform/into.test.ts", names: ["G"], at: "y",
        anchors: true, what });
    const loads: Record<string, string[]> = { "platform/old/a.ts": ["platform/old/c.ts"],
                                              "platform/old/b.ts": ["platform/kept.ts"] };
    const files = new Map([
      ["platform/old/a.ts", ""], ["platform/old/b.ts", ""], ["platform/old/c.ts", ""],
      ["platform/old/d.ts", "export const D = 4;\n"], ["tests/test_kept.py", "X = 1\n"],
      ["tests/test_gone.py", ""], ["platform/kept.ts", ""],
      ["platform/stays.ts", 'import { a } from "./old/a.ts";\nexport const B = 2;\n'],
      ["platform/stays.test.ts", 'it("x");\nit("y");\n'],
      ["platform/held.ts", "x\n"], ["platform/held.test.ts", "x\n"], ["platform/old/f.ts", "F\n"],
      ["platform/src.test.ts", "G\n"], ["platform/into.test.ts", "y\n"]]);
    const run = dryRun([...files.keys(), "platform/old/e.ico"], files,
                       (path) => loads[path] ?? [], manifest);
    expect({ ...run, written: Object.fromEntries(run.written) }).toEqual({
      carried: [["tests/test_kept.py", "scripts/tests/test_kept.py"]],
      // An anchored edit's loads, and an anchored named move's source, which its `to` loads.
      kept: ["platform/old/b.ts", "platform/old/f.ts"],
      removed: ["platform/old/a.ts", "platform/old/c.ts", "platform/old/d.ts",
                "tests/test_gone.py", "platform/old/e.ico"],
      // A test an anchored entry cuts: an edit's file, a named move's source; never a move's `to`,
      // which nothing cuts.
      setAside: ["platform/held.test.ts", "platform/src.test.ts"],
      // A move's names land in its `to` before the line `at` starts, an import its edit then cuts;
      // an anchored edit writes nothing.
      written: { "platform/stays.ts": "export const D = 4;\nexport const B = 2;\n",
                 "platform/stays.test.ts": 'it("y");\n' },
    });
    // Unmarked, the held edit's loads go and its test runs as its edit leaves it.
    const unmarked = JSON.parse(JSON.stringify(manifest).replaceAll('"anchors":true,', "")) as
      Manifest;
    const plain = dryRun([...files.keys()], files, (path) => loads[path] ?? [], unmarked);
    expect([plain.kept, plain.setAside, plain.written.get("platform/held.test.ts")])
      .toEqual([[], [], ""]);
    // Each move's line is found in the file as it is today, so a block moved in first that holds
    // the next move's line takes nothing of it.
    expect(applied(new Map([["platform/t.ts", "// import p\n// import q\nbody\n"],
                            ["platform/p.ts", "// P block\n// import q\n"],
                            ["platform/q.ts", "// Q\n"]]), "hold", manifestOf(
      { move: "platform/p.ts", to: "platform/t.ts", names: ["// P block\n// import q"],
        at: "// import p", what },
      { move: "platform/q.ts", to: "platform/t.ts", names: ["// Q"], at: "// import q", what }))
      .left.get("platform/t.ts"))
      .toBe("// P block\n// import q\n// import p\n// Q\n// import q\nbody\n");
    // A named move with no line of its `to` to land at fails, never lands at a guess.
    expect(() => applied(files, "hold", manifestOf(
      { move: "platform/old/d.ts", to: "platform/kept.ts", names: ["export const D = 4;"], what })))
      .toThrow("a move into platform/kept.ts puts its names in at undefined");
    // It runs platform-tests' legs, less those of a workspace that goes.
    expect(dryRunLegs([{ leg: "old", command: "npm run test -w old -- --shard=1/1" },
                       { leg: "kept", command: "npm run test:workerd -w kept" }], manifest))
      .toEqual([{ leg: "kept", command: "npm run test:workerd -w kept" }]);
    expect(() => dryRunLegs([{ leg: "x", command: "npm test" }], manifest))
      .toThrow("platform-tests' leg npm test names no workspace");
  });

  it("re-points each relative specifier that resolves to a moved file, spelled as it was, and " +
     "a moved file's own, never a file a keep holds", () => {
    const what = "a probe";
    const manifest = manifestOf({ keep: "docs/decisions", what },
                                { move: "platform/contract/src/p.ts", to: "platform/owner/src/p.ts",
                                  what });
    // An import, a constant (owner-bound's form, and in backticks), a dynamic import and a
    // vi.mock, each in its own spelling; a specifier of a file that stays is left as it is.
    expect(repointed("platform/owner/guards/b.test.ts", [
      'import { P } from "../../contract/src/p.ts";',
      'const P_DOCUMENT = "../../contract/src/p";',
      'const loaded = await import("../../contract/src/p.js");',
      "vi.mock('../../contract/src/p', () => ({}));",
      "const P_PATH = `../../contract/src/p.ts`;",
      'import { Q } from "../../contract/src/q.ts";',
      "the root's mention: contract/src/p.ts"].join("\n"), manifest)).toBe([
      'import { P } from "../src/p.ts";',
      'const P_DOCUMENT = "../src/p";',
      'const loaded = await import("../src/p.js");',
      "vi.mock('../src/p', () => ({}));",
      "const P_PATH = `../src/p.ts`;",
      'import { Q } from "../../contract/src/q.ts";',
      "the root's mention: owner/src/p.ts"].join("\n"));
    // The moved file's own, from where it now is.
    expect(repointed("platform/owner/src/p.ts", 'import { L } from "./limits.ts";', manifest))
      .toBe('import { L } from "../../contract/src/limits.ts";');
    // A template it cannot re-point, whose fixed head resolves into a moved path, is refused;
    // one whose head resolves into none is left as written.
    expect(() => repointed("platform/owner/guards/b.test.ts",
                           "const P_AT = `../../contract/src/p${suffix}`;", manifest))
      .toThrow("holds the template `../../contract/src/p${...}`, which may name " +
               "platform/contract/src/p.ts");
    expect(repointed("platform/owner/guards/b.test.ts", "const Q = `../../contract/src/q${x}`;",
                     manifest)).toBe("const Q = `../../contract/src/q${x}`;");
    expect(() => repointed("docs/decisions/x.md", "contract/src/p.ts", manifest))
      .toThrow("docs/decisions/x.md is under the keep of docs/decisions, left as written");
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

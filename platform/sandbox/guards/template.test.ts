/**
 * The sandbox's template and the pair it runs (`template/`):
 * - the image (`image.py`, from `image.ts`'s spec and staged files) is the recipe the next
 *   build will produce, as E2B's SDK serializes it: a step changed is a new image;
 * - its tag moves with every input of the image's build (the lock of the SDK that runs it
 *   among them, and the core's install, which installs its engines), and with nothing else
 *   (the runner, the probes, the checks, the tag's own code, a record's fields the install
 *   does not read);
 * - its install of the engines is the core's (`template/engines.ts`), carrying no record, no
 *   catalog and none of the runner's protocol, so a model's change moves no image, and of the
 *   contract only what it reads, so a limit it does not read moves none;
 * - the runner the Worker ships is the bundle as built, byte for byte, and carries none of
 *   the probes, which are a bundle of their own beside it; a change to the probes alone
 *   moves the pair's tag;
 * - the pinned template passed its standing checks, and a tree whose image passed is pinned
 *   to it. That the pin is this tree's image is the deploy kit's check (`deploy.ts`'s
 *   `template` step), where it is decidable: a build is made from `main` alone, so the pin
 *   follows its build in a PR of its own;
 * - the bundles' file names are `pair.ts`'s alone: beside it only the Worker's config,
 *   which is not a script, the runner's import as data and its declaration, and the config
 *   guard's letter of that config name them.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  chmodSync, cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import ts from "typescript";
import { afterAll, describe, expect, it } from "vitest";

import { repoScripts } from "../../ci/kit/imports";
import { PLATFORM } from "../../ci/paths";
import { NAME, spec, stage, tag } from "../template/image";
import { BUILD, BUNDLES, bundles, pairTag, pinned, tsTool } from "../template/pair";

const TEMPLATE = join(PLATFORM, "sandbox", "template");
/**
 * The release of E2B's SDK that `SDK` is written to the letter of, and that `requirements.txt`
 * pins: a new pin fails here until the copy is checked against the new release.
 */
const SDK_RELEASE = "2.62.0";
/**
 * The image's recipe as E2B's SDK serializes it (`Template.to_json`, `SDK_RELEASE`). Its
 * copies' hashes take each staged file's mode: git's, 0644 (`image.ts` stages so). A new
 * recipe is a new image: a paid build, then the pin PR.
 */
const RECIPE = "6252a614ce90166b489c34f733320108c48d9a757b2ab56a21e28debd09cafa3";

/**
 * E2B's SDK as far as the image's steps reach it (`Template`, `Template.to_json`), written
 * out to the letter of its `SDK_RELEASE` (`template/main.py` `to_json` and `_serialize`,
 * `template/utils.py` `calculate_files_hash` for one regular file), so the recipe is checked
 * here without the SDK: no network, no build. Checked once against the SDK's own bytes for
 * this `image.py`, at git's mode and at an umask-002 checkout's.
 */
const SDK = `
import hashlib, json, os, stat

class Template:
    def __init__(self, file_context_path=None):
        self._context = str(file_context_path)
        self._steps = []
        self._base = None

    def from_base_image(self):
        self._base = "e2bdev/base"
        return self

    def set_user(self, user):
        self._steps.append({"type": "USER", "args": [user], "force": False})
        return self

    def run_cmd(self, command, user=None):
        if not isinstance(command, str) or user is not None:
            raise ValueError("a step here is one command, as the template's user")
        self._steps.append({"type": "RUN", "args": [command], "force": False})
        return self

    def copy(self, src, dest, user=None, mode=None):
        path = os.path.join(self._context, src)
        info = os.lstat(path)
        if not stat.S_ISREG(info.st_mode):
            raise ValueError(f"{src}: a copy here is one regular file")
        digest = hashlib.sha256(f"COPY {src} {dest}".encode())
        digest.update(os.path.relpath(path, self._context).encode())
        digest.update(str(info.st_mode).encode())
        digest.update(str(info.st_size).encode())
        with open(path, "rb") as file:
            digest.update(file.read())
        self._steps.append({"type": "COPY",
                            "args": [src, str(dest), user or "",
                                     "" if mode is None else f"{mode:04o}"],
                            "force": False, "filesHash": digest.hexdigest()})
        return self

    @staticmethod
    def to_json(template):
        return json.dumps({"steps": template._steps, "force": False,
                           "fromImage": template._base}, indent=2)
`;

/** `image.py`'s template, serialized (argv: the SDK, the template dir, the stage, the spec). */
const SERIALIZE = `
import json, sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
sys.path.insert(0, sys.argv[2])
import image
from e2b import Template
sys.stdout.write(Template.to_json(image.template(Path(sys.argv[3]),
                                                 json.loads(Path(sys.argv[4]).read_text()))))
`;

const dirs: string[] = [];
function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const sha = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

/** The image's recipe from `stage`'s files. */
function recipe(): string {
  const sdk = temp("ta-sdk-");
  writeFileSync(join(sdk, "e2b.py"), SDK);
  const staged = temp("ta-stage-");
  const image = spec();
  stage(staged, image);
  const specFile = join(sdk, "spec.json");
  writeFileSync(specFile, JSON.stringify(image));
  return execFileSync("python3", ["-I", "-c", SERIALIZE, sdk, TEMPLATE, staged, specFile],
                      { encoding: "utf8" });
}

let tree: string | null = null;

/**
 * A copy of what the image, the runner and the probes are made from, to change (each change
 * put back after its test): the contract, the records and their locks, the runner, the
 * template, and the gateway's catalog the probes' plan names models by, with the installed
 * packages it imports. One for the file.
 */
function copied(): string {
  if (tree === null) {
    tree = temp("ta-tree-");
    for (const part of ["contract/src", "contract/package.json", "contract/identity.json",
                        "contract/acts.json",
                        "contract/egress.json", "contract/placement.json",
                        "contract/place-kinds.json", "sources", "sandbox/runner",
                        "sandbox/template", "sandbox/build", "gateway/src/catalog.ts"]) {
      cpSync(join(PLATFORM, part), join(tree, part), { recursive: true });
    }
    symlinkSync(join(PLATFORM, "node_modules"), join(tree, "node_modules"));
  }
  return tree;
}

/** The image's tag as the copy's own `image.ts` computes it, from the copy alone. */
function tagOf(copy: string): string {
  const argv = tsTool("image.ts").map((arg) => arg.replace(PLATFORM, copy));
  return execFileSync(process.execPath, argv, { encoding: "utf8" }).trim();
}

/** `file` in `copy` changed by `change` while `act` runs (and settles), then put back. */
async function changed<T>(copy: string, file: string, change: (text: string) => string,
                          act: () => T | Promise<T>): Promise<T> {
  const path = join(copy, file);
  const was = readFileSync(path, "utf8");
  const now = change(was);
  expect(now, `${file} is changed`).not.toBe(was);
  writeFileSync(path, now);
  try {
    return await act();
  } finally {
    writeFileSync(path, was);
  }
}

/** One bundle as the Worker's build (`BUILD`) builds it: its bytes, digest and source files. */
interface Built {
  readonly bytes: Buffer;
  readonly sha: string;
  readonly inputs: readonly string[];
}

/** The core's process starter (`spawnBounded`): every process a bundle starts. */
const STARTER = "sandbox/runner/core/spawn.ts";
/** The sandbox's run session (`withRunUser`): every CLI as a run runs it, as a pool user. */
const SESSION = "sandbox/runner/run-user.ts";

/**
 * What the source at `path` (from `platform/`) imports that only the starter or the run session
 * may: a process starter of `node:child_process` (anything but `spawnSync`, whose callers start
 * no CLI: none can take a run user), the starter's alone, or the pool's `take`, the session's.
 */
function outsideSession(path: string, source: string): string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)
        || statement.importClause === undefined || statement.importClause.isTypeOnly) {
      continue;
    }
    const from = statement.moduleSpecifier.text;
    const users = from.startsWith(".")
      && join(path, "..", from).replace(/\.ts$/, "") === "sandbox/runner/users";
    if ((from !== "node:child_process" && from !== "child_process" && !users)
        || path === (users ? SESSION : STARTER)) {
      continue;
    }
    const bindings = statement.importClause.namedBindings;
    if (bindings === undefined || ts.isNamespaceImport(bindings)
        || statement.importClause.name !== undefined) {
      found.push(`${path} imports ${from} whole`);
      continue;
    }
    for (const element of bindings.elements) {
      const name = (element.propertyName ?? element.name).text;
      if (!element.isTypeOnly && (users ? name === "take" : name !== "spawnSync")) {
        found.push(`${path} imports ${name} from ${from}`);
      }
    }
  }
  return found;
}

/**
 * The Worker's own build (`BUILD`), both bundles of the platform tree at `root` (this one), and
 * the hook program the runner carries.
 */
type Build = (root?: string) => Promise<{ hooks: Built; runner: Built; probes: Built }>;
async function bundler(): Promise<{ build: Build; engines: (root?: string) => Built }> {
  return await import(pathToFileURL(BUILD).href) as
    { build: Build; engines: (root?: string) => Built };
}

/** A pair's record in `passed.json`, as far as the pin's guard reads it. */
interface Passed {
  readonly tag: string;
  readonly runner?: string;
  readonly probes?: string;
  readonly logins: readonly { readonly ok: boolean }[];
  readonly routes: readonly { readonly ok: boolean }[];
}

/**
 * Whether a record says every check passed. Each check's `ok` is its probe's own verdict
 * (`runner/probes.ts`: a sign-in's shape; a route's two turns, its resume),
 * and `checks.ts` records only a pair whose every step passed, so this reads the verdicts and
 * judges none again.
 */
function passing(entry: Passed): boolean {
  return entry.logins.length > 0 && entry.logins.every((each) => each.ok)
    && entry.routes.length > 0 && entry.routes.every((each) => each.ok);
}

/**
 * How the records (`passed`, newest last), the pin and this tree's image (`tree`, its tag)
 * disagree: the pin with no passing record; this tree's image passed and not pinned, so its
 * pin PR was forgotten; a pair recorded with its probes whose bundles are not each named by
 * their SHA-256.
 */
function pinProblems(passed: readonly Passed[], pin: string, tree: string): string[] {
  const problems: string[] = [];
  const entry = passed.findLast((each) => `${NAME}:${each.tag}` === pin);
  if (entry === undefined || !passing(entry)) {
    problems.push(`the pin ${pin} has no passing record`);
  }
  if (passed.some((each) => each.tag === tree && passing(each)) && pin !== `${NAME}:${tree}`) {
    problems.push(`this tree's image ${tree} passed, and is not the pin`);
  }
  for (const each of passed.filter((one) => one.probes !== undefined)) {
    if (![each.runner, each.probes].every((one) => /^[0-9a-f]{64}$/.test(one ?? ""))) {
      problems.push(`the pair of ${each.tag} names a bundle by no SHA-256`);
    }
  }
  return problems;
}

describe("the image", () => {
  it("is the recipe the next build will produce, as E2B's SDK serializes it", () => {
    const steps = JSON.parse(recipe()) as { steps: { type: string }[]; fromImage: string };
    expect(steps.fromImage).toBe("e2bdev/base");
    expect(steps.steps).toHaveLength(13);
    expect(steps.steps.filter((step) => step.type === "COPY")).toHaveLength(7);
    expect(sha(recipe())).toBe(RECIPE);
    expect(readFileSync(join(TEMPLATE, "requirements.txt"), "utf8"))
      .toContain(`\ne2b==${SDK_RELEASE} `);
  });

  it("is versioned by its build's inputs: image.py, its SDK's lock, the spec, the staged files",
     async () => {
    const copy = copied();
    const image = `${NAME}:${tag()}`;
    expect(tagOf(copy)).toBe(image);
    expect(tag()).toBe(tag(spec()));  // the same every time
    // Each input of the image's build moves it.
    const moves: [string, (text: string) => string][] = [
      ["sandbox/template/image.py", (text) => `${text}# a comment is a new image\n`],
      // Another SDK pinned, or another build of a dependency of it, may build another image.
      ["sandbox/template/requirements.txt", (text) => text.replace(`\ne2b==${SDK_RELEASE} `,
                                                                  "\ne2b==0.0.0 ")],
      ["sandbox/template/requirements.txt", (text) => text.replace("--hash=sha256:",
                                                                  "--hash=sha256:0")],
      ["sandbox/template/ta-runner", (text) => `${text}# a new loader\n`],
      ["sources/locks/codex/package-lock.json", (text) => `${text}\n`],
      // A record's field the install reads: how its CLI is checked.
      ["sources/records/claude-code.json", (text) => text.replace('"--version"', '"-v"')],
      // The core's install, bundled into the image's install of its engines.
      ["sandbox/runner/core/install.ts", (text) => text.replace("VERIFY_MS = 60_000",
                                                               "VERIFY_MS = 59_000")],
      ["sandbox/runner/users.ts", (text) => text.replace('"ta-run-"', '"ta-job-"')],
      ["contract/src/control.ts", (text) => text.replace("RUNS_CEILING = 1000",
                                                        "RUNS_CEILING = 999")],
      ["sandbox/template/image.ts", (text) => text.replace('version: "v22.22.0"',
                                                          'version: "v22.22.1"')],
      ["sandbox/runner/sandbox.ts", (text) => text.replace('ENGINE_ROOT = "/opt/ta/engines"',
                                                           'ENGINE_ROOT = "/opt/ta/cli"')],
    ];
    for (const [file, change] of moves) {
      expect(await changed(copy, file, change, () => tagOf(copy)), file).not.toBe(image);
    }
  });

  it("is versioned by each staged file's mode as git holds it, never the checkout's umask",
     () => {
    const copy = copied();
    const image = `${NAME}:${tag()}`;
    const lock = join(copy, "sources", "locks", "codex", "package-lock.json");
    try {
      chmodSync(lock, 0o664);  // an umask-002 checkout's
      expect(tagOf(copy)).toBe(image);
      chmodSync(lock, 0o755);  // git's executable bit: a new mode in the image
      expect(tagOf(copy)).not.toBe(image);
    } finally {
      chmodSync(lock, 0o644);
    }
  });

  it("is versioned by nothing else: the runner, the probes, the checks, the tag's own code",
     async () => {
    const copy = copied();
    const image = `${NAME}:${tag()}`;
    const stays: [string, (text: string) => string][] = [
      ["sandbox/runner/runner.ts", (text) => `${text}export const CHANGED = 1;\n`],
      ["sandbox/runner/probes.ts", (text) => `${text}export const CHANGED = 1;\n`],
      ["sandbox/template/checks.ts", (text) => `${text}export const CHANGED = 1;\n`],
      ["sandbox/template/pair.ts", (text) => `${text}export const CHANGED = 1;\n`],
      ["sandbox/build/bundle.mjs", (text) => `${text}// changed\n`],
      ["sandbox/template/image.ts", (text) => `${text}// a comment is no new image\n`],
      // A record's field the install does not read: a model's change is no new image.
      ["sources/records/claude-code.json", (text) => text.replace('"id": "claude-opus-5-5"',
                                                                  '"id": "claude-opus-5-6"')],
    ];
    for (const [file, change] of stays) {
      expect(await changed(copy, file, change, () => tagOf(copy)), file).toBe(image);
    }
  });
});

describe("the image's install of its engines", () => {
  it("is the core's, carrying no record, catalog or protocol of the runner's", async () => {
    const { inputs } = (await bundler()).engines();
    expect(inputs).toEqual(expect.arrayContaining(["sandbox/runner/core/install.ts",
                                                   "sandbox/template/engines.ts"]));
    expect(inputs.filter((path) => path.startsWith("sources/records/")
      || ["sources/src/catalog.ts", "sources/src/served.ts", "sandbox/runner/protocol.ts",
          "sandbox/runner/core/frames.ts", "sandbox/runner/core/session.ts"].includes(path)))
      .toEqual([]);
  });

  it("carries what it reads of the contract and nothing else of a module its imports reach",
     async () => {
    const copy = copied();
    const { engines } = await bundler();
    const bytes = engines(copy).bytes;
    // A value no code of the install reads, even one esbuild cannot prove free of effects:
    // the same bytes, so the same image.
    const unread: [string, (text: string) => string][] = [
      ["contract/src/limits.ts", (text) => `${text}export const UNREAD = CLIENT_WAIT_MS / 3;\n`],
      ["contract/src/refusal.ts", (text) => `${text}export const UNREAD = Object.freeze([1]);\n`],
    ];
    for (const [file, change] of unread) {
      expect(await changed(copy, file, change, () => engines(copy).bytes.equals(bytes)), file)
        .toBe(true);
    }
    // One it reads: a CLI's check is stopped one heartbeat after its SIGTERM.
    expect(await changed(copy, "contract/src/lease.ts",
                         (text) => text.replace("HEARTBEAT_MS = 20_000", "HEARTBEAT_MS = 19_000"),
                         () => engines(copy).bytes.equals(bytes))).toBe(false);
  });
});

describe("the pair", () => {
  it("ships the runner as built, the same bytes every build, carrying none of the probes",
     async () => {
    const { runner, probes } = bundles();
    expect(bundles().runner.bytes.equals(runner.bytes)).toBe(true);
    // What `src/runner-bytes.ts` imports is this build's own output.
    expect(readFileSync(join(PLATFORM, "sandbox", "dist", BUNDLES.runner)).equals(runner.bytes))
      .toBe(true);
    // The runner's import graph: no probe, and none of the code the probes judge by.
    const { build } = await bundler();
    const built = await build();
    expect(built.runner.sha).toBe(runner.sha);
    expect(built.probes.sha).toBe(probes.sha);
    expect(built.runner.inputs).not.toContain("sandbox/runner/probes.ts");
    expect(built.runner.inputs).not.toContain("sandbox/runner/route.ts");
    // Neither carries the doors' identity, so the doors' host (the live stage's, d3 §H) never
    // moves the pair: the stage runs production's bytes.
    expect(built.runner.inputs).not.toContain("contract/identity.json");
    expect(built.probes.inputs).not.toContain("contract/identity.json");
    const text = built.runner.bytes.toString("utf8");
    for (const name of ["sandboxEnv", "egressBaseUrl", "runEnv", "bundledRecords",
                        "routeVerdict"]) {
      // The name as a declaration of any form (`function`, `const`, an arrow) would bind it,
      // and esbuild renames a clash by a numeric suffix.
      expect(text, name).not.toMatch(new RegExp(`\\b${name}\\d*\\b`));
    }
    // The probes carry the code they judge by, and never the runner's own entry.
    expect(built.probes.inputs).toEqual(expect.arrayContaining(["sandbox/runner/probes.ts",
                                                                "sandbox/runner/route.ts"]));
    expect(built.probes.inputs).not.toContain("sandbox/runner/runner.ts");
    expect(built.probes.bytes.toString("utf8")).toContain(JSON.stringify(runner.sha));
  });

  it("starts each hooked event and decided call on a hook program that checks no record and " +
     "loads only the built-in modules those commands use", async () => {
    // Measured (`runner-start-cost.md`): the records' checks cost about 20 ms a start, and
    // each built-in module only the runner uses a few more.
    const { hooks } = await (await bundler()).build();
    const text = hooks.bytes.toString("utf8");
    for (const name of ["sourceRecord", "checkedTogether", "runCommand"]) {
      expect(text, name).not.toMatch(new RegExp(`\\b${name}\\d*\\b`));
    }
    // `node:net` costs none: `node:child_process` loads it itself.
    expect([...new Set([...text.matchAll(/\brequire\("([^"]+)"\)/g)].map((found) => found[1]))]
      .sort()).toEqual(["node:child_process", "node:fs", "node:net", "node:path"]);
  });

  it("starts each process in the starter, and takes each run user in the run session alone",
     async () => {
    const bundling = await bundler();
    const built = await bundling.build();
    const reached = [...new Set([...built.hooks.inputs, ...built.runner.inputs,
                                 ...built.probes.inputs, ...bundling.engines().inputs])]
      .filter((path) => path.endsWith(".ts"));
    expect(reached).toEqual(expect.arrayContaining([STARTER, SESSION]));
    expect(reached.flatMap((path) => outsideSession(path, readFileSync(join(PLATFORM, path),
                                                                       "utf8")))).toEqual([]);
    // What it sees: either, anywhere but its own module.
    for (const planted of ['import { spawn } from "node:child_process";',
                           'import * as child from "node:child_process";',
                           'import { take as hold } from "./users";']) {
      expect(outsideSession("sandbox/runner/runner.ts", planted), planted).not.toEqual([]);
      expect(outsideSession(planted.includes("take") ? SESSION : STARTER, planted), planted)
        .toEqual([]);
    }
  });

  /** The copy's bundles as they stand, built once. */
  let built: { runner: Built; probes: Built } | null = null;
  const before = async () => {
    built ??= await (await bundler()).build(copied());
    return built;
  };
  const named = (bundled: { runner: Built; probes: Built }) =>
    pairTag(`${NAME}:${tag()}`, bundled.runner.sha, bundled.probes.sha);

  it("is named by the image and both bundles: a probes change alone moves its tag", async () => {
    const was = await before();
    expect(named(was)).toBe(`${NAME}:${tag()}-r${was.runner.sha.slice(0, 16)}-p${
      was.probes.sha.slice(0, 16)}`);
    expect(() => pairTag(`${NAME}:${tag()}`, was.runner.sha, "probes")).toThrow(/SHA-256/);
    const { build } = await bundler();
    const probed = await changed(copied(), "sandbox/runner/probes.ts",
                                 (text) => `${text}export const CHANGED = 1;\n`,
                                 () => build(copied()));
    expect(probed.runner.sha).toBe(was.runner.sha);
    expect(probed.probes.sha).not.toBe(was.probes.sha);
    expect(named(probed)).not.toBe(named(was));
  });

  it("is named anew by a runner change (which moves no image, above)", async () => {
    const was = await before();
    const { build } = await bundler();
    const ran = await changed(copied(), "sandbox/runner/runner.ts",
                              (text) => `${text}export const CHANGED = 1;\n`,
                              () => build(copied()));
    expect(ran.runner.sha).not.toBe(was.runner.sha);
    expect(named(ran)).not.toBe(named(was));
  });

  it("is pinned only once it passed its standing checks, and a passed tree is pinned", () => {
    const passed = JSON.parse(readFileSync(join(TEMPLATE, "passed.json"), "utf8")) as Passed[];
    expect(pinProblems(passed, pinned(), tag())).toEqual([]);
    // What it finds, each on records planted beside the pin's.
    const ok = { logins: [{ ok: true }], routes: [{ ok: true }] };
    const pin = { ...ok, tag: "spinned" };
    const sha64 = "a".repeat(64);
    const found = (records: Passed[], tree = "stree") =>
      pinProblems(records, `${NAME}:spinned`, tree).length;
    expect(found([pin])).toBe(0);
    expect(found([pin], "spinned")).toBe(0);
    expect(found([])).toBe(1);
    expect(found([pin, { ...pin, routes: [{ ok: false }] }])).toBe(1);
    expect(found([{ ...pin, logins: [] }])).toBe(1);
    expect(found([pin, { ...ok, tag: "stree" }])).toBe(1);
    expect(found([pin, { ...ok, tag: "stree", logins: [{ ok: false }] }])).toBe(0);
    expect(found([{ ...pin, runner: sha64, probes: sha64 }])).toBe(0);
    expect(found([{ ...pin, runner: sha64, probes: "probes" }])).toBe(1);
  });
});

/**
 * The scripts under `platform/` (`scripts`, path from the repository root to its text) that
 * name a bundle's file, as a build writes it: the probes', the runner's in the Worker's
 * `dist/`, or the runner's alone in quotes. (The loader's own file in a sandbox, under its
 * digest, is the runner protocol's, `RUNNERS`, and no build's.)
 */
function namingBundles(scripts: ReadonlyMap<string, string>): string[] {
  const names = [BUNDLES.probes, `dist/${BUNDLES.runner}`, ...["\"", "'", "`"].map((quote) =>
    `${quote}${BUNDLES.runner}`)];
  return [...scripts].filter(([path, text]) => path.startsWith("platform/")
    && names.some((name) => text.includes(name))).map(([path]) => path).sort();
}

describe("the bundles' names", () => {
  it("are pair.ts's: beside it only the runner's import as data and its declaration",
     () => {
    expect(namingBundles(repoScripts())).toEqual([
      "platform/sandbox/src/modules.d.ts",
      "platform/sandbox/src/runner-bytes.ts",
      "platform/sandbox/template/pair.ts",
    ]);
    // What it finds: a name spelled anywhere else, as a caller reading a build's output would.
    for (const planted of [`join(out, "${BUNDLES.probes}")`,
                           `readFileSync("dist/${BUNDLES.runner}")`,
                           `join(dir, '${BUNDLES.runner}')`]) {
      expect(namingBundles(new Map([["platform/deploy/deploy.ts", planted]])), planted)
        .toEqual(["platform/deploy/deploy.ts"]);
    }
    expect(namingBundles(new Map([["platform/sandbox/runner/protocol.ts",
                                   `\`\${RUNNERS}/\${sha}/${BUNDLES.runner}\``]]))).toEqual([]);
  });
});

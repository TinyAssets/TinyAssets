/**
 * The desktop's attested release (`docs/decisions/untangle-2026-11/device-root-install.md` §13,
 * `desktop-release.md`) is attested and published by one workflow alone, dispatched on the
 * founder's go, with no key anybody holds, and its attestation can't be skipped:
 * - `platform-desktop-release.yml` runs only by `workflow_dispatch` (publishing is outward: the
 *   files are public), with no input: its version is one above the last `desktop-v` release,
 *   found once before the build and held again before publishing, so no dispatch can set it,
 *   nor freeze every later release by setting it high;
 * - one job attests, by `actions/attest`, with no `if:` and no `continue-on-error`, in the
 *   main-only `production` environment, and it alone may mint the workflow's identity token
 *   (`id-token: write`) or write attestations: the certificate names the workflow, not the job,
 *   so every step that could mint that token could attest as the release;
 * - that job installs nothing and runs no build output: its checker (`check-release.mjs`)
 *   loads only `node:` modules and the repository's own code, never esbuild or the desktop's
 *   build; the release's files are built in a job of its own before it, and verified, as a
 *   device verifies them, in a job of its own after it (`verify-release.mjs`), which the
 *   publishing job needs; the builder and the verifier name none of the trials' overrides, and
 *   the builder builds from each Mac's signed code (`--signed`), never as a dev build;
 * - the app is packaged and signed on a Mac of each system it is built for (`release.ts`
 *   `APP_SYSTEMS`), by jobs that may only read; the signing job is in its kind's environment
 *   (`mac.mjs` `SIGNING`: Developer ID's is `app-store`) and is given exactly the secrets the
 *   kind names, installs nothing, and its signer loads only `node:` modules, so no dependency
 *   runs beside the certificate; the signed app is checked on each Mac, in no environment,
 *   before the release is built from it; the notes name each system's zip as `appFile` does;
 * - the Mac's installer package is signed by a job of its own in the same environment, given
 *   the same secrets alone, installing nothing, its signer loading only `node:` modules, before
 *   the release is attested with it (`device-install-macos-signed.md`);
 * - no job runs code a dependency ships where a token could be taken, as
 *   `desktop-chat-release.yml` holds its own: every action pinned by its commit's SHA, every
 *   checkout keeping no token (`persist-credentials: false`), every `npm ci` with
 *   `--ignore-scripts`, and every artifact kept in the runner's own temporary folder;
 * - no workflow names the release-signing key the keyed design had, and no other workflow
 *   attests a release or publishes a `desktop-v` one. The root trials attest with a stand-in
 *   Sigstore on every pull request, and publish nothing; the app's package check
 *   (`platform-desktop-package.yml`) packages, signs and launches the app on every pull request
 *   that changes a file it is built or checked from (by esbuild's own account of the app's
 *   bundles), signs only by a kind with no secret, may only read, and uploads and publishes
 *   nothing.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, matchesGlob } from "node:path";

import { describe, expect, it } from "vitest";

import { loadsOf } from "../kit/imports";
import { platformFiles, treeFiles } from "../kit/sources";
import { PLATFORM } from "../paths";
import { type Data, workflow, workflowNames, WORKFLOWS } from "../workflows";

/** The systems the app is built for, and each one's zip, as the release names them. */
const { APP_SYSTEMS, appFile, INSTALL_PKG, macFiles } =
  await import(join(PLATFORM, "desktop/install/release.ts")) as
  { APP_SYSTEMS: readonly string[]; appFile: (system: string) => string; INSTALL_PKG: string;
    macFiles: (system: string) => { runtime: string; service: string } };

/** Each kind of the app's signature: its environment, and the secrets it names, or none. */
const { SIGNING } = await import(join(PLATFORM, "desktop/build/mac.mjs")) as {
  SIGNING: Record<string, { environment: string | null;
                            secrets: Record<string, string> | null }>;
};

const RELEASE = "platform-desktop-release.yml";
const PACKAGE_CHECK = "platform-desktop-package.yml";
const PACKAGER = "desktop/build/package.mjs";
const SIGNER = "desktop/build/sign-app.mjs";
const PACKAGE_SIGNER = "desktop/build/sign-install.mjs";
const CHECKED = "desktop/test/packaged.mjs sealed";
const CHECKER = "desktop/install/check-release.mjs";
const BUILDER = "desktop/install/build-release.mjs";
const VERIFIER = "desktop/install/verify-release.mjs";
const PUBLISHER = "gh release create";
const ATTEST = "actions/attest@";
/** The keyed design's secret, which no workflow may name again. */
const OLD_KEY = ["TA", "RELEASE", "SIGNING", "KEY"].join("_");
/** The version one above the last `desktop-v` release, as the workflow's shell finds it. */
const NEXT = "$(( ${latest:-0} + 1 ))";

/** The repository's files under `platform/`, by path from there, read once. */
let TREE: ReadonlyMap<string, string> | undefined;
const tree = (): ReadonlyMap<string, string> => TREE ??= new Map([...treeFiles(["platform"])]
  .map(([path, text]) => [path.slice("platform/".length), text] as const));

/**
 * Every file `entry` (a path from `platform/`) loads, by its path from `platform/`, and every
 * package it names: its own loads and theirs (`loadsOf`), followed through the texts of
 * `files`. A load lands on any file of `files` or under `platform/` (`platformFiles`, a binary
 * one too), which is reached and, with no text, not followed; one that lands on neither fails.
 */
function loaded(entry: string, files: ReadonlyMap<string, string>):
    { files: string[]; packages: string[] } {
  const reached = new Set<string>();
  const packages = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    const text = files.get(file);
    if (text === undefined && !platformFiles().has(file)) {
      throw new Error(`${entry} loads ${file}, which is no file`);
    }
    if (reached.has(file)) {
      continue;
    }
    reached.add(file);
    if (text === undefined) {
      continue;
    }
    const loads = loadsOf(file, text,
                          (path) => files.has(path) || platformFiles().has(path), "platform",
                          "runs");
    if (loads.packages.some((name) => name.startsWith("<computed in "))) {
      throw new Error(`${file} loads a computed module, which no walk can follow`);
    }
    loads.packages.forEach((name) => packages.add(name));
    queue.push(...loads.paths);
  }
  return { files: [...reached].sort(), packages: [...packages].sort() };
}

/** Every job of `data`, by its id. */
function jobs(data: Data): [string, Data][] {
  return Object.entries(data.jobs as Record<string, Data>);
}

/** The one step of `data` whose `run` holds `text`, or whose `uses` starts with it: its job too. */
function oneStep(data: Data, text: string): { id: string; job: Data; step: Data } {
  const found = jobs(data).flatMap(([id, job]) =>
    ((job.steps ?? []) as Data[]).filter((step) => String(step.run ?? "").includes(text)
      || String(step.uses ?? "").startsWith(text)).map((step) => ({ id, job, step })));
  expect(found, text).toHaveLength(1);
  return found[0]!;
}

/** The jobs `job` needs, by their ids. */
function needs(job: Data): string[] {
  return [job.needs ?? []].flat() as string[];
}

/** The steps of `job` whose `run` matches `pattern`. */
function running(job: Data, pattern: RegExp): Data[] {
  return (job.steps as Data[]).filter((step) => pattern.test(String(step.run ?? "")));
}

describe("the desktop's attested release", () => {
  it("is attested by one dispatched workflow, in production, by a step nothing skips", () => {
    const data = workflow(RELEASE);
    expect(Object.keys(data.on)).toEqual(["workflow_dispatch"]);
    const { job, step } = oneStep(data, ATTEST);
    expect(job.environment).toBe("production");
    expect([job["continue-on-error"], step["continue-on-error"], step.if])
      .toEqual([undefined, undefined, undefined]);
    expect(String(step.with?.["subject-path"])).toMatch(/^\$\{\{ runner\.temp \}\}\/release\//);
  });

  it("lets the attesting job alone mint the identity token or write attestations, and the " +
     "signing jobs alone take their kind's environment", () => {
    const data = workflow(RELEASE);
    const attesting = oneStep(data, ATTEST).id;
    const signing = [oneStep(data, SIGNER).id, oneStep(data, PACKAGE_SIGNER).id];
    const kind = SIGNING[String(data.env?.SIGNATURE)]!;
    expect(kind.environment).not.toBe("production");
    expect(data.permissions).toEqual({ contents: "read" });
    for (const [id, job] of jobs(data)) {
      const permissions = (job.permissions ?? {}) as Record<string, string>;
      expect([permissions["id-token"], permissions["attestations"]], id)
        .toEqual(id === attesting ? ["write", "write"] : [undefined, undefined]);
      expect(job.environment, id).toBe(id === attesting ? "production"
        : signing.includes(id) ? kind.environment ?? undefined : undefined);
    }
  });

  it("is built before it is attested, and verified as a device verifies it before it is " +
     "published, the attesting job installing nothing and loading no build tool", () => {
    const data = workflow(RELEASE);
    const attesting = oneStep(data, ATTEST);
    const checking = oneStep(data, CHECKER);
    const building = oneStep(data, BUILDER);
    const verifying = oneStep(data, VERIFIER);
    const publishing = oneStep(data, PUBLISHER);
    expect(checking.id).toBe(attesting.id);
    const steps = attesting.job.steps as Data[];
    expect(steps.indexOf(checking.step)).toBeLessThan(steps.indexOf(attesting.step));
    expect(needs(attesting.job)).toContain(building.id);
    expect(needs(verifying.job)).toContain(attesting.id);
    expect(needs(publishing.job)).toContain(verifying.id);
    expect(new Set([building.id, attesting.id, verifying.id, publishing.id]).size).toBe(4);
    for (const { step } of [building, verifying]) {
      expect(String(step.run)).not.toMatch(/--trusted-root|--base|--node-base|--dev\b/);
    }
    // Built from each Mac's signed code, which the job downloads before it builds.
    expect(String(building.step.run)).toContain('--signed "$RUNNER_TEMP/signed"');
    const buildSteps = building.job.steps as Data[];
    const downloaded = buildSteps.findIndex((step) =>
      step.with?.path === "${{ runner.temp }}/signed");
    expect(downloaded).toBeGreaterThan(-1);
    expect(downloaded).toBeLessThan(buildSteps.indexOf(building.step));
    // The installer package, signed from the built release, is attested with it.
    const packaging = oneStep(data, PACKAGE_SIGNER);
    expect(needs(packaging.job)).toContain(building.id);
    expect(needs(attesting.job)).toContain(packaging.id);
    // The attesting job installs nothing, and runs only GitHub's own actions; the publishing
    // job installs and builds nothing either.
    expect(running(attesting.job, /\b(?:npm|npx|yarn|pnpm)\b/)).toEqual([]);
    expect(steps.flatMap((step) => step.uses === undefined ? []
      : [String(step.uses).split("@")[0]])).toEqual(
      ["actions/checkout", "actions/setup-node", "actions/download-artifact",
       "actions/download-artifact", "actions/attest", "actions/upload-artifact"]);
    expect(running(publishing.job, /\b(?:npm|npx|node)\b/)).toEqual([]);
    const { files, packages } = loaded(CHECKER, tree());
    expect(files).toContain("desktop/install/release.ts");
    expect(files.filter((file) => file.startsWith("desktop/build/")
      || file === "desktop/install/verify.ts")).toEqual([]);
    expect(packages.every((name) => name.startsWith("node:"))).toBe(true);
    // The builder does reach esbuild, through the desktop's build, and the verifier Sigstore's
    // verifier: the walk finds both.
    const built = loaded(BUILDER, tree());
    expect(built.files).toContain("desktop/build/runner.mjs");
    expect(built.packages).toContain("esbuild");
    expect(loaded(VERIFIER, tree()).packages).toContain("@sigstore/verify");
  });

  it("follows the checker's load of the desktop's build by its workspace's package, a " +
     "folder's load to its index alone, reaches a binary file of the tree, not a load of " +
     "types alone, and refuses a computed one", () => {
    const files = new Map([...tree(),
      [CHECKER, `import "@tinyassets/desktop/build/runner.mjs";\nimport "./probe/";\n` +
                tree().get(CHECKER)],
      ["desktop/install/probe.ts", 'import "esbuild";'],
      ["desktop/install/probe/index.ts",
       'import "node:fs";\nimport "../../app/tray/trayTemplate.png";\n' +
       'import type { T } from "../probe-types";'],
      ["desktop/install/probe-types.ts", "export type T = 1;"]]);
    const reached = loaded(CHECKER, files);
    expect(reached.files.filter((file) => file.startsWith("desktop/build/") ||
                                          file.includes("probe") || file.endsWith(".png")))
      .toEqual(["desktop/app/tray/trayTemplate.png", "desktop/build/node.mjs",
                "desktop/build/runner.mjs", "desktop/install/probe/index.ts"]);
    expect(reached.packages).toContain("esbuild");
    expect(() => loaded(CHECKER, new Map([...tree(),
      [CHECKER, `await import(process.env.X);\n${tree().get(CHECKER)}`]])))
      .toThrow(`${CHECKER} loads a computed module`);
  });

  it("takes no version from whoever dispatches it: one above the last desktop-v release, " +
     "held again before it is published", () => {
    const data = workflow(RELEASE);
    expect(data.on.workflow_dispatch ?? null).toBeNull();
    const finding = oneStep(data, `echo "version=${NEXT}" >> "$GITHUB_OUTPUT"`);
    expect(finding.step.id).toBe("version");
    expect(finding.job.outputs?.version).toBe("${{ steps.version.outputs.version }}");
    for (const script of [PACKAGER, BUILDER, CHECKER, VERIFIER, PUBLISHER]) {
      const { job, step } = oneStep(data, script);
      expect(step.env?.VERSION, script).toBe(`\${{ needs.${finding.id}.outputs.version }}`);
      expect(needs(job), script).toContain(finding.id);
    }
    const publishing = oneStep(data, PUBLISHER).job.steps as Data[];
    const held = publishing.findIndex((step) =>
      String(step.run ?? "").includes(`[ "$VERSION" -ne "${NEXT}" ]`));
    expect(held, "the version held one above the last").toBeGreaterThan(-1);
    expect(held).toBeLessThan(publishing.findIndex((step) =>
      String(step.run ?? "").includes(PUBLISHER)));
  });

  it("is made by jobs that run no dependency's scripts, keep no token in their checkouts, and " +
     "keep every artifact in the runner's own temporary folder", () => {
    const steps = jobs(workflow(RELEASE)).flatMap(([, job]) => job.steps as Data[]);
    const actions = steps.filter((step) => step.uses !== undefined);
    expect(actions.length).toBeGreaterThan(0);
    for (const step of actions) {
      expect(String(step.uses), "an action pinned by its commit's SHA")
        .toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
    }
    const checkouts = actions.filter((step) => String(step.uses).startsWith("actions/checkout@"));
    expect(checkouts).toHaveLength(7);
    for (const checkout of checkouts) {
      expect(checkout.with?.["persist-credentials"]).toBe(false);
    }
    const installs = steps.filter((step) => /\bnpm (ci|install|i)\b/.test(String(step.run ?? "")));
    expect(installs.length).toBeGreaterThan(0);
    for (const step of installs) {
      expect(String(step.run), "an install with no scripts").toMatch(/--ignore-scripts\b/);
    }
    const artifacts = actions.filter((step) =>
      /^actions\/(?:up|down)load-artifact@/.test(String(step.uses)));
    expect(artifacts.length).toBeGreaterThan(0);
    for (const step of artifacts) {
      expect(String(step.with?.path)).toMatch(/^\$\{\{ runner\.temp \}\}\//);
    }
  });

  it("packages, signs Developer ID and checks the app on a Mac of each system it is built " +
     "for, by jobs that may only read, the signing job given its kind's secrets alone, " +
     "installing nothing and loading no dependency", () => {
    const data = workflow(RELEASE);
    const packaging = oneStep(data, PACKAGER);
    const signing = oneStep(data, SIGNER);
    const checking = oneStep(data, CHECKED);
    expect(data.env?.SIGNATURE).toBe("developer-id");
    for (const { id, job } of [packaging, signing, checking]) {
      expect(job.permissions, id).toEqual({ contents: "read" });
      expect(((job.strategy?.matrix?.include ?? []) as Data[]).map((row) => row.system), id)
        .toEqual([...APP_SYSTEMS]);
    }
    expect([packaging.job.environment, checking.job.environment]).toEqual([undefined, undefined]);
    expect(needs(signing.job)).toContain(packaging.id);
    expect(needs(checking.job)).toContain(signing.id);
    expect(needs(oneStep(data, BUILDER).job)).toContain(checking.id);
    expect(running(signing.job, /\b(?:npm|npx|yarn|pnpm)\b/)).toEqual([]);
    expect(String(signing.step.run)).toContain('--kind "$SIGNATURE"');
    expect(String(checking.step.run)).toContain('--kind "$SIGNATURE"');
    // The secrets are exactly the kind's, each by its own name, and only in the signing step.
    const secrets = Object.values(SIGNING[String(data.env?.SIGNATURE)]!.secrets ?? {});
    expect(secrets.length).toBeGreaterThan(0);
    const given = Object.fromEntries(secrets.map((name) => [name, `\${{ secrets.${name} }}`]));
    expect(signing.step.env).toEqual({ SYSTEM: "${{ matrix.system }}", ...given });
    // The installer package's signer: the same secrets alone, the same environment, nothing
    // installed, only `node:` modules loaded.
    const installer = oneStep(data, PACKAGE_SIGNER);
    expect(installer.job.permissions).toEqual({ contents: "read" });
    expect(installer.step.env).toEqual({ VERSION: "${{ needs.version.outputs.version }}",
                                         ...given });
    expect(String(installer.step.run)).toContain('--kind "$SIGNATURE"');
    expect(running(installer.job, /\b(?:npm|npx|yarn|pnpm)\b/)).toEqual([]);
    expect(loaded(PACKAGE_SIGNER, tree()).packages.filter((name) => !name.startsWith("node:")))
      .toEqual([]);
    const text = readFileSync(join(WORKFLOWS, RELEASE), "utf8");
    expect(text.match(/\bsecrets\.\w+/g)).toHaveLength(secrets.length * 2);
    // The checking job opens each system's zips, the app's and the service bundle's, by the
    // names the release gives them.
    const opened = String(running(checking.job, /ditto -x -k/)[0]?.run);
    const zips = [...opened.matchAll(/signed\/([^"]+\$SYSTEM\.zip)"/g)].map(([, zip]) => zip!);
    expect(APP_SYSTEMS.map((system) => zips.map((zip) => zip.replace("$SYSTEM", system))))
      .toEqual(APP_SYSTEMS.map((system) => [appFile(system), macFiles(system).service]));
    const { files, packages } = loaded(SIGNER, tree());
    expect(files).toContain("desktop/install/release.ts");
    expect(packages.filter((name) => !name.startsWith("node:"))).toEqual([]);
    // The notes fetch each system's zip by `uname -m`, `x86_64` read as `x64`.
    const notes = String(oneStep(data, PUBLISHER).step.run);
    expect(notes).toContain(`a=$(uname -m); [ "$a" = x86_64 ] && a=x64`);
    const fetched = /curl -fLO "%s\/([^"]+)"/.exec(notes)?.[1] ?? "";
    expect(APP_SYSTEMS.map((system) => fetched.replace("$a", system.split("-")[1]!)))
      .toEqual(APP_SYSTEMS.map(appFile));
    for (const zip of APP_SYSTEMS.map(appFile)) {
      expect(notes, "the browser download names each zip").toContain(`\\\`${zip}\\\``);
    }
    expect(notes, "the notes name the Mac's installer package").toContain(
      `\\\`${INSTALL_PKG}\\\``);
    // An app already installed is removed first: `ditto` merges into it, keeping old files.
    const removed = notes.indexOf("echo 'rm -rf /Applications/TinyAssets.app'");
    expect(removed).toBeGreaterThan(-1);
    expect(removed).toBeLessThan(notes.indexOf("echo 'ditto -x -k "));
  });

  it("checks the app on pull requests by a workflow that may only read, and uploads and " +
     "publishes nothing", () => {
    const data = workflow(PACKAGE_CHECK);
    expect(Object.keys(data.on)).toEqual(["pull_request"]);
    expect(data.permissions).toEqual({ contents: "read" });
    for (const [id, job] of jobs(data)) {
      expect(job.permissions ?? { contents: "read" }, id).toEqual({ contents: "read" });
      expect(job.environment, id).toBeUndefined();
      for (const step of job.steps as Data[]) {
        if (step.uses !== undefined) {
          expect(String(step.uses), "an action pinned by its commit's SHA")
            .toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
        }
        if (String(step.uses).startsWith("actions/checkout@")) {
          expect(step.with?.["persist-credentials"], id).toBe(false);
        }
        if (/\bnpm (ci|install|i)\b/.test(String(step.run ?? ""))) {
          expect(String(step.run), "an install with no scripts").toMatch(/--ignore-scripts\b/);
        }
      }
    }
    const text = readFileSync(join(WORKFLOWS, PACKAGE_CHECK), "utf8");
    expect(text).not.toMatch(/contents:\s*write|gh release|upload-artifact|secrets\./);
    // It signs the app and the installer package, and checks the seal and the service bundle,
    // by a kind that needs no secret.
    const kinds = [...text.matchAll(/--kind (\S+)/g)].map(([, kind]) => kind!);
    expect(kinds).toEqual(["ad-hoc", "ad-hoc", "ad-hoc", "ad-hoc"]);
    expect(kinds.map((kind) => SIGNING[kind]?.secrets)).toEqual([null, null, null, null]);
    expect(text).toContain(CHECKED);
  });

  it("checks the app on every pull request that changes a file it is built or checked from",
     async () => {
    const { stageApp } = await import(join(PLATFORM, "desktop/build/app.mjs")) as
      { stageApp: (o: { version: string; out: string }) => Promise<{ inputs: string[] }> };
    const { ICON } = await import(join(PLATFORM, "desktop/build/mac.mjs")) as { ICON: string };
    const out = mkdtempSync(join(tmpdir(), "ta-staged-"));
    let inputs: string[] = [];
    try {
      ({ inputs } = await stageApp({ version: "0", out }));
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
    // What the app's bundles read reaches past the desktop's workspace, by esbuild's account.
    expect(inputs.filter((file) => !file.startsWith("desktop/"))).toContain(
      "sandbox/runner/protocol.ts");
    const data = workflow(PACKAGE_CHECK);
    // Each script a step runs (from `platform/`), and what it loads.
    const scripts = jobs(data).flatMap(([, job]) => (job.steps as Data[]).flatMap((step) =>
      [...String(step.run ?? "").matchAll(/\bnode (\S+)/g)].map(([, script]) => script!)));
    expect(scripts).toContain(PACKAGER);
    const files = [
      ...[...inputs, ...scripts.flatMap((script) => loaded(script, tree()).files), "package.json",
          "package-lock.json"].map((file) => `platform/${file}`),
      ICON, `.github/workflows/${PACKAGE_CHECK}`];
    const paths = data.on.pull_request.paths as string[];
    expect(files.filter((file) => !paths.some((glob) => matchesGlob(file, glob))),
           "read by the app's build or its check, and in none of its workflow's paths")
      .toEqual([]);
  });

  it("is attested and published by no other workflow, and no workflow names a release key",
     () => {
    const texts = workflowNames().map((name) =>
      [name, readFileSync(join(WORKFLOWS, name), "utf8")] as const);
    expect(texts.filter(([, text]) => text.includes(OLD_KEY)).map(([name]) => name))
      .toEqual([]);
    expect(texts.filter(([name, text]) => name !== RELEASE && (text.includes("check-release")
      || text.includes(ATTEST) || /desktop-v/.test(text))).map(([name]) => name)).toEqual([]);
  });
});

/**
 * The import window's runner (`.github/workflows/import-window.yml`, `window.sh`, `copy.ts`),
 * driven as the workflow drives it, against a fake remote: a synthetic backup in the
 * fixture's shape (`fixture.ts`) behind a fake `rclone`, with the import host's other tools
 * faked (`fake-host.sh`) and the job bundled as it ships. It holds the dispatch's gate (a real
 * run only with rehearsal false and its confirm; offsite never on a rehearsal; a missing
 * secret named, its value never shown), the run step's words and stdin (the kind its
 * rehearsal input says, no secret in an argument, the host key pinned), the host guard (the
 * run's marker, never the old stack's host), the source's read-only key (on stdin, in
 * rclone's environment alone), the copy's refusals (a digest that is not the manifest's, a
 * disk without room for the copy or the bundles, a work folder not the host's own), the run's
 * one Node, what a networked job sees, the host's lock, the off-site copy (the window's alone,
 * read back and held to the manifest, the primary store unchanged), the close (the doors' key
 * deleted after a real window's close alone, with the doors' own token, never the host's),
 * and the output's discipline (counts alone: no principal, no owner key, no path of the copy, and a withheld
 * output never printed).
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  appendFileSync, chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync,
  readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";

import { TIERS } from "../../ci/fixtures";
import { PLATFORM, REPO } from "../../ci/paths";
import { IMPORT_NAMES } from "../../deploy/facts";
import { MOUNT_OPTIONS } from "../backup";
import { STAGE_INPUTS } from "../cli";
import { buildBundles, HELD, PRIVATE_RECORD } from "../bundle";
import { rehearsalName } from "../../contract/src/import-message";
import { checkStores, copyMain, forbidden, released } from "../copy";
import {
  ALICE, ARCHIVE, BOB, deletionJob, DORA, ERASED, ERASING, fixture, FOUNDER, keyOf, NEWBIE,
  NODE_TAG, UIDS,
} from "./fixture";

const HERE = dirname(fileURLToPath(import.meta.url));
const PRINCIPALS = [ALICE, BOB, FOUNDER, DORA, NEWBIE, ERASED, ...Object.values(ERASING)];
const MANIFEST = "tinyassets-platform-2026-11-07T03-00-00Z.json";
const CREDENTIALS = ["CLOUDFLARE_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY",
                     "CLOUDFLARE_API_TOKEN", "IMPORT_KEY"];
/** The source key's stdin, census's and offsite's first two lines. */
const SOURCE_KEY = "spaces-id-value\nspaces-secret-value\n";
/**
 * The primary store's prefix (`window.sh` SOURCE), and the off-site bucket's (the final backup's
 * bucket, read from the configs as `facts.json` hands it to the host), as folders.
 */
const SOURCE_PATH = join("tasrc", "workflow-backups-jonnyton-sfo3", "workflow-backups");
const OFFSITE_PATH = join("taoff", IMPORT_NAMES.final_backup_bucket, "workflow-backups");
/** The one Node the fake registry names (`fake-host.sh`), by `NODE_TAG`. */
const DIGEST = `node@sha256:${"7a".repeat(32)}`;
const WORKFLOW = parse(readFileSync(join(REPO, ".github", "workflows", "import-window.yml"),
                                    "utf8")) as {
  on: { workflow_dispatch: { inputs: Record<string, { default?: unknown }> } };
  concurrency: { group: string };
  jobs: { window: { environment: string; steps: { name?: string; run?: string; env?: Record<string, string> }[] } };
};

const temps: string[] = [];
let stage: string;
let bin: string;

beforeAll(() => {
  // The workflow's own build and stage: the job bundled, the host script, the tiers, the
  // live names and the platform's exact Node.
  stage = mkdtempSync(join(tmpdir(), "ta-window-stage-"));
  temps.push(stage);
  execFileSync(join(PLATFORM, "node_modules", ".bin", "esbuild"),
               [join(PLATFORM, "import", "cli.ts"), "--bundle", "--platform=node",
                "--format=esm", "--target=node22", `--outfile=${join(stage, "import.mjs")}`,
                "--log-level=error"]);
  copyFileSync(join(PLATFORM, "import", "window.sh"), join(stage, "window.sh"));
  writeFileSync(join(stage, "control.json"), JSON.stringify({ tiers: TIERS }));
  writeFileSync(join(stage, "facts.json"), JSON.stringify(IMPORT_NAMES));
  copyFileSync(join(PLATFORM, ".node-version"), join(stage, ".node-version"));
  bin = join(stage, "bin");
  mkdirSync(bin);
  chmodSync(join(HERE, "fake-host.sh"), 0o755);
  for (const tool of ["rclone", "docker", "mount", "umount", "losetup", "df", "ssh", "scp",
                      "ssh-keyscan", "ssh-keygen"]) {
    symlinkSync(join(HERE, "fake-host.sh"), join(bin, tool));
  }
});

afterAll(() => {
  for (const dir of temps.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * An import host: its backup remote (the primary store's folder) made from a fresh fixture,
 * its work root, and its own root for the marker and the old stack's paths.
 */
function host() {
  const f = fixture();
  const dir = mkdtempSync(join(tmpdir(), "ta-window-host-"));
  temps.push(f.work, dir);
  const remotes = join(dir, "remote");
  const remote = join(remotes, SOURCE_PATH);
  const root = join(dir, "var-tmp");
  const hostRoot = join(dir, "host-root");
  mkdirSync(join(remote, "platform"), { recursive: true });
  mkdirSync(join(hostRoot, "etc"), { recursive: true });
  mkdirSync(root);
  const manifest = JSON.parse(readFileSync(join(f.work, "manifest.json"), "utf8")) as
    { snapshots: { uid: number; snapshot_id: string }[]; sha256: string };
  const publish = () => {
    execFileSync("tar", ["-czf", join(remote, ARCHIVE), "-C", join(f.work, "data"), "_data"]);
    manifest.sha256 = execFileSync("sha256sum", [join(remote, ARCHIVE)], { encoding: "utf8" })
      .split(" ")[0]!;
    writeFileSync(join(remote, "platform", MANIFEST), JSON.stringify(manifest));
  };
  publish();
  // An older manifest whose archive is gone: the newest is the one read.
  writeFileSync(join(remote, "platform", "tinyassets-platform-2026-11-01T03-00-00Z.json"),
                JSON.stringify({ ...manifest, archive: "tinyassets-data-2026-11-01T03-00-00Z.tar.gz" }));
  writeFileSync(join(remote, "platform", "notes.txt"), "not a manifest");
  for (const pin of manifest.snapshots) {
    mkdirSync(join(remote, String(pin.uid)), { recursive: true });
    writeFileSync(join(remote, String(pin.uid), `${pin.snapshot_id}.img.gz`),
                  gzipSync(readFileSync(join(f.work, `${pin.uid}.img`))));
  }
  const log = join(dir, "calls.log");
  writeFileSync(log, "");
  const disk = { size: 1_000_000_000_000, avail: 900_000_000_000 };
  const work = (run: string) => join(root, `ta-import-${run}`);
  /**
   * `window.sh <args...>`, as the workflow's SSH session runs it, `input` its stdin (census's
   * source key unless given), on a host whose marker names the run unless `marker` says.
   */
  const lock = join(dir, "lock");
  const window = (args: readonly string[], input?: string,
                  options: { marker?: string | null; flip?: string;
                             env?: Record<string, string> } = {}) => {
    const marker = join(hostRoot, "etc", "tinyassets-import-host");
    rmSync(marker, { force: true });
    const named = options.marker === undefined ? args[1] : options.marker;
    if (named !== null && named !== undefined) {
      writeFileSync(marker, `${named}\n`);
    }
    const result = spawnSync("bash", [join(stage, "window.sh"), ...args], {
      encoding: "utf8", input: input ?? (args[0] === "census" ? SOURCE_KEY : ""),
      env: { PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, TA_IMPORT_ROOT: root,
             TA_IMPORT_LOCK: lock, TA_IMPORT_HOST_ROOT: hostRoot,
             FAKE_REMOTE: remotes, FAKE_LOG: log, FAKE_DF_SIZE: String(disk.size),
             FAKE_DF_AVAIL: String(disk.avail), FAKE_DIGEST: DIGEST, FAKE_TAG: NODE_TAG,
             ...(options.flip === undefined ? {} : { FAKE_FLIP: options.flip }),
             ...options.env } });
    return { status: result.status, out: result.stdout + result.stderr };
  };
  const calls = () => readFileSync(log, "utf8").split("\n").filter(Boolean);
  return { f, dir, remote, remotes, hostRoot, manifest, publish, disk, work, window, calls, lock };
}

/** Text that names no owner of the fixture, by principal or key, and no path of `work`. */
function countsOnly(text: string, work: string): void {
  for (const principal of PRINCIPALS) {
    expect(text).not.toContain(principal);
    expect(text).not.toContain(keyOf(principal));
  }
  expect(text).not.toContain(work);
}

describe("the dispatch's gate, the workflow's first step", () => {
  const workflow = WORKFLOW;
  const steps = workflow.jobs.window.steps;
  const SECRETS = { DO_SSH_KEY: "ssh-key-value-1", IMPORT_DO_TOKEN: "do-token-value-8",
                    IMPORT_RESERVED_IP: "203.0.113.7",
                    IMPORT_SPACES_ACCESS_KEY_ID: "spaces-id-value-9",
                    IMPORT_SPACES_SECRET_ACCESS_KEY: "spaces-secret-value-10",
                    IMPORT_EXCLUSION_LIST: "exclusion-value-2",
                    CLOUDFLARE_ACCOUNT_ID: "3c".repeat(16),
                    IMPORT_R2_ACCESS_KEY_ID: "r2-id-value-4",
                    IMPORT_R2_SECRET_ACCESS_KEY: "r2-secret-value-5",
                    IMPORT_CLOUDFLARE_API_TOKEN: "token-value-6", IMPORT_KEY: "key-value-7" };
  const gate = (inputs: Record<string, string>, secrets: Record<string, string> = SECRETS) => {
    const result = spawnSync("bash", ["-c", steps[0]!.run!], {
      encoding: "utf8",
      env: { PATH: process.env["PATH"], MODE: "census", RUN_ID: "r1", REHEARSAL: "true",
             CONFIRM: "", DELETE_DEAD_LETTERS: "false", ...secrets, ...inputs } });
    return { status: result.status, out: result.stdout + result.stderr };
  };

  it("comes before any other step, in production, and a rehearsal is the default", () => {
    expect(steps[0]!.name).toBe("Refuse a run this dispatch may not make");
    expect(workflow.jobs.window.environment).toBe("production");
    // Every mode in its own group: the observation and host-mutation locks stay free.
    expect(workflow.concurrency.group).toBe("import-window");
    expect(workflow.on.workflow_dispatch.inputs["rehearsal"]!.default).toBe(true);
    expect(workflow.on.workflow_dispatch.inputs["confirm"]!.default).toBe("");
    expect(gate({})).toMatchObject({ status: 0 });
  });

  it("refuses a real run without rehearsal false and its own confirm", () => {
    for (const confirm of ["", "window-r2", "window-r1 ", "r1"]) {
      const run = gate({ REHEARSAL: "false", CONFIRM: confirm });
      expect(run.status).toBe(1);
      expect(run.out).toContain("a real window run needs rehearsal false and confirm window-<run>");
    }
    expect(gate({ REHEARSAL: "true", CONFIRM: "window-r1" }).out)
      .toContain("confirm is for a real window run alone");
    expect(gate({ REHEARSAL: "false", CONFIRM: "window-r1" }).status).toBe(0);
    expect(gate({ RUN_ID: "R1;rm" }).status).toBe(1);
    expect(gate({ MODE: "dlq", DELETE_DEAD_LETTERS: "true" }).status).toBe(0);
    expect(gate({ MODE: "wipe", DELETE_DEAD_LETTERS: "true" }).status).toBe(1);
    // The off-site copy is the real window's final backup alone.
    expect(gate({ MODE: "offsite" }).out)
      .toContain("offsite copies the real window's final backup alone, never a rehearsal's");
    expect(gate({ MODE: "offsite", REHEARSAL: "false", CONFIRM: "window-r1" }).status).toBe(0);
  });

  it("names a mode's missing secret, never a value", () => {
    const without = (...names: string[]) => Object.fromEntries(Object.entries(SECRETS)
      .map(([name, value]) => [name, names.includes(name) ? "" : value]));
    const stage = gate({ MODE: "stage" }, without("IMPORT_KEY", "IMPORT_R2_ACCESS_KEY_ID"));
    expect(stage.status).toBe(1);
    expect(stage.out).toContain("IMPORT_R2_ACCESS_KEY_ID IMPORT_KEY");
    const bundle = gate({ MODE: "bundle" }, without("IMPORT_EXCLUSION_LIST"));
    expect(bundle.out).toContain("needs the secret(s) IMPORT_EXCLUSION_LIST");
    // census takes the source's read-only key and no Cloudflare one; clean the host's alone;
    // bundle no Cloudflare one; every mode the host's three.
    const census = gate({ MODE: "census" }, without("IMPORT_SPACES_SECRET_ACCESS_KEY"));
    expect(census.out).toContain("needs the secret(s) IMPORT_SPACES_SECRET_ACCESS_KEY,");
    // admit reads the current deletion requests too, with the same read-only key.
    expect(gate({ MODE: "admit" }, without("IMPORT_SPACES_ACCESS_KEY_ID")).out)
      .toContain("needs the secret(s) IMPORT_SPACES_ACCESS_KEY_ID,");
    expect(gate({ MODE: "census" }, without("IMPORT_KEY", "IMPORT_EXCLUSION_LIST",
                                            "CLOUDFLARE_ACCOUNT_ID", "IMPORT_R2_ACCESS_KEY_ID"))
      .status).toBe(0);
    expect(gate({ MODE: "clean" }, without("IMPORT_KEY", "IMPORT_EXCLUSION_LIST",
                                           "IMPORT_SPACES_ACCESS_KEY_ID",
                                           "IMPORT_SPACES_SECRET_ACCESS_KEY",
                                           "CLOUDFLARE_ACCOUNT_ID")).status).toBe(0);
    expect(gate({ MODE: "bundle" }, without("IMPORT_KEY")).status).toBe(0);
    for (const name of ["DO_SSH_KEY", "IMPORT_DO_TOKEN", "IMPORT_RESERVED_IP"]) {
      for (const mode of ["census", "bundle", "verify", "clean"]) {
        expect(gate({ MODE: mode }, without(name)).out).toContain(`needs the secret(s) ${name},`);
      }
    }
    // A real window's close needs the doors' token, for the key; a rehearsal's none.
    const shut = { MODE: "close", REHEARSAL: "false", CONFIRM: "window-r1" };
    expect(gate(shut).out).toContain("needs the secret(s) IMPORT_DOORS_API_TOKEN, which");
    expect(gate(shut, { ...SECRETS, IMPORT_DOORS_API_TOKEN: "doors-token-value-11" }).status)
      .toBe(0);
    expect(gate(shut, { ...SECRETS, IMPORT_DOORS_API_TOKEN: "doors-token-value-11 " }).out)
      .toContain("credential(s) IMPORT_DOORS_API_TOKEN hold a space");
    expect(gate({ MODE: "close" }).status).toBe(0);
    expect(gate({ MODE: "close" }, without("IMPORT_KEY")).out)
      .toContain("needs the secret(s) IMPORT_KEY,");
    // The account is the repository variable, held to its shape.
    expect(gate({ MODE: "verify" }, without("CLOUDFLARE_ACCOUNT_ID")).out)
      .toContain("needs the secret(s) CLOUDFLARE_ACCOUNT_ID,");
    expect(gate({ MODE: "verify" }, { ...SECRETS, CLOUDFLARE_ACCOUNT_ID: "not-an-account" }).out)
      .toContain("refused: the repository variable CLOUDFLARE_ACCOUNT_ID is no 32-hex account id");
    expect(steps[0]!.env!["CLOUDFLARE_ACCOUNT_ID"]).toBe("${{ vars.CLOUDFLARE_ACCOUNT_ID }}");
    // No token of the deploy kit's is read; the doors' token by the gate and the key's step.
    expect(JSON.stringify(WORKFLOW)).not.toContain("secrets.CLOUDFLARE_API_TOKEN");
    expect(steps.filter((each) => JSON.stringify(each).includes("secrets.IMPORT_DOORS_API_TOKEN"))
      .map((each) => each.name)).toEqual(["Refuse a run this dispatch may not make",
                                          "Close the window, the doors' IMPORT_KEY deleted"]);
    const offsite = gate({ MODE: "offsite", REHEARSAL: "false", CONFIRM: "window-r1" },
                         without("IMPORT_SPACES_ACCESS_KEY_ID", "IMPORT_R2_SECRET_ACCESS_KEY"));
    expect(offsite.out).toContain(
      "needs the secret(s) IMPORT_SPACES_ACCESS_KEY_ID IMPORT_R2_SECRET_ACCESS_KEY,");
    expect(gate({ MODE: "offsite", REHEARSAL: "false", CONFIRM: "window-r1" },
                without("IMPORT_KEY", "IMPORT_CLOUDFLARE_API_TOKEN")).status).toBe(0);
    for (const run of [stage, bundle, census, offsite]) {
      for (const value of Object.values(SECRETS)) {
        expect(run.out).not.toContain(value);
      }
    }
  });

  it("refuses a mode's credential pasted with a trailing CR or space, or a line break, by name", () => {
    const without = (name: string) => ({ ...SECRETS, [name]: "" });
    const MODES = ["census", "bundle", "stage", "verify", "wipe", "admit", "dlq", "close", "offsite",
                   "clean"];
    const LISTS = ["DO_SSH_KEY", "IMPORT_EXCLUSION_LIST"];
    let checked = 0;
    for (const mode of MODES) {
      const inputs = mode === "offsite" ? { MODE: mode, REHEARSAL: "false", CONFIRM: "window-r1" }
                                        : { MODE: mode };
      expect(gate(inputs).status).toBe(0);
      for (const [name, value] of Object.entries(SECRETS)) {
        // The secrets this mode needs: the ones its gate names when they are missing.
        const needed = gate(inputs, without(name)).out.includes(name);
        const half = Math.floor(value.length / 2);
        for (const bad of [`${value}\r`, `${value} `, `${value.slice(0, half)}\n${value.slice(half)}`]) {
          const run = gate(inputs, { ...SECRETS, [name]: bad });
          if (needed && !LISTS.includes(name)) {
            checked += 1;
            expect(run.status).toBe(1);
            expect(run.out).toBe(`::error::refused: mode ${mode}'s credential(s) ${name} hold a ` +
                                 "space or a control character\n");
          } else if (name === "CLOUDFLARE_ACCOUNT_ID") {
            // The repository variable is held to its own shape in every mode.
            expect(run.out).toContain("CLOUDFLARE_ACCOUNT_ID is no 32-hex account id");
          } else {
            // A secret the mode never hands over, or a list's lines, are not held to one line.
            expect(run.status).toBe(0);
          }
          for (const part of [value.slice(0, half), value.slice(half)]) {
            expect(run.out).not.toContain(part);
          }
        }
      }
    }
    // Every one-line credential of every mode: the DO token and the reserved IP in each, and
    // the modes' own.
    expect(checked).toBe(3 * (2 * MODES.length + 2 * 2 + 5 * 6 + 5));
  });
});

describe("the window's gate, before the real census reaches a host", () => {
  const steps = WORKFLOW.jobs.window.steps as { name?: string; if?: string; run?: string;
                                                uses?: string; env?: Record<string, string> }[];
  const at = steps.findIndex((each) => each.name ===
    "Hold the real census while a row is owed or an entry anchored");

  it("runs ci/window.ts on the checkout, no secret, before any step that reaches a host", () => {
    expect(at).toBeGreaterThan(steps.findIndex((each) => each.uses === "actions/checkout@v4"));
    expect(at).toBeGreaterThan(steps.findIndex((each) => each.uses === "actions/setup-node@v4"));
    // The first step that reaches DigitalOcean or the host: the import hosts' listing.
    expect(at).toBeLessThan(steps.findIndex((each) => each.run?.includes("host.py") ?? false));
    expect(steps[at]!.run)
      .toBe("node --experimental-strip-types --no-warnings platform/ci/window.ts");
    expect(steps[at]!.env).toBeUndefined();
  });

  it("holds the real window's census alone, the runner's backstop inside the open window", () => {
    expect(steps[at]!.if).toBe("inputs.mode == 'census' && inputs.rehearsal == false");
  });
});

describe("the run step, its ssh faked", () => {
  const step = WORKFLOW.jobs.window.steps.find((each) =>
    each.name === "Run the step on the import host")!;
  const SECRETS = { CLOUDFLARE_ACCOUNT_ID: "acct-v", IMPORT_R2_ACCESS_KEY_ID: "r2id-v",
                    IMPORT_R2_SECRET_ACCESS_KEY: "r2sec-v", IMPORT_CLOUDFLARE_API_TOKEN: "tok-v",
                    IMPORT_KEY: "key-v", IMPORT_EXCLUSION_LIST: "excl-v",
                    IMPORT_SPACES_ACCESS_KEY_ID: "spid-v",
                    IMPORT_SPACES_SECRET_ACCESS_KEY: "spsec-v" };
  const run = (inputs: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), "ta-window-step-"));
    temps.push(dir);
    const log = join(dir, "calls.log");
    writeFileSync(log, "");
    const summary = join(dir, "summary");
    const result = spawnSync("bash", ["-c", step.run!], {
      encoding: "utf8", cwd: dir,
      env: { PATH: `${bin}:/usr/bin:/bin`, HOME: dir, RUNNER_TEMP: dir,
             GITHUB_STEP_SUMMARY: summary, FAKE_LOG: log, ADDRESS: "203.0.113.7",
             MODE: "stage", RUN_ID: "r1", REHEARSAL: "true",
             DELETE_DEAD_LETTERS: "false", ...SECRETS, ...inputs } });
    const calls = readFileSync(log, "utf8");
    return { status: result.status, out: result.stdout + result.stderr + readFileSync(summary, "utf8"),
             args: calls.split("\n").filter((line) => line.startsWith("ssh ")).join("\n"),
             stdin: calls.split("\n").filter((line) => !line.startsWith("ssh ")).join("\n") };
  };

  it("hands the host the kind its rehearsal input says, and every secret on stdin alone", () => {
    const rehearsal = run({ REHEARSAL: "true" });
    expect(rehearsal.status).toBe(0);
    expect(rehearsal.args).toMatch(/window\.sh stage r1 rehearsal\s*$/m);
    expect(run({ REHEARSAL: "false" }).args).toMatch(/window\.sh stage r1 window\s*$/m);
    expect(run({ MODE: "dlq", DELETE_DEAD_LETTERS: "true" }).args)
      .toMatch(/window\.sh dlq r1 rehearsal delete\s*$/m);
    expect(rehearsal.stdin).toContain("STDIN acct-v\nr2id-v\nr2sec-v\ntok-v\nkey-v");
    // The stage holds the platform's exact Node, which window.sh pulls.
    expect(rehearsal.stdin).toMatch(/^scp .* platform\/\.node-version root@203\.0\.113\.7:/m);
    // admit reads the current deletion requests with the source key before its job's five.
    expect(run({ MODE: "admit" }).stdin)
      .toContain("STDIN spid-v\nspsec-v\nacct-v\nr2id-v\nr2sec-v\ntok-v\nkey-v");
    expect(run({ MODE: "bundle" }).stdin).toContain("STDIN excl-v");
    expect(run({ MODE: "census" }).stdin).toContain("STDIN spid-v\nspsec-v\n");
    expect(run({ MODE: "offsite", REHEARSAL: "false" }).stdin)
      .toContain("STDIN spid-v\nspsec-v\nacct-v\nr2id-v\nr2sec-v\n");
    expect(run({ MODE: "clean" }).stdin).toMatch(/STDIN \n/);
    expect(run({ MODE: "close" }).stdin).toContain("STDIN acct-v\nr2id-v\nr2sec-v\ntok-v\nkey-v");
    // root on the import host by its reserved IP, its key pinned, never the droplet's sudo.
    for (const line of rehearsal.args.split("\n")) {
      expect(line).toContain("-o StrictHostKeyChecking=yes");
      expect(line).toMatch(/-o UserKnownHostsFile=\S+\/import_known_hosts /);
      expect(line).toContain("root@203.0.113.7");
      expect(line).not.toContain("sudo");
    }
    for (const value of Object.values(SECRETS)) {
      expect(rehearsal.args).not.toContain(value);
      expect(rehearsal.out).not.toContain(value);
    }
  });
});

describe("the key's step, after the host's close", () => {
  const steps = WORKFLOW.jobs.window.steps as { name?: string; if?: string; run?: string;
                                                env?: Record<string, string> }[];
  const at = steps.findIndex((each) => each.name === "Close the window, the doors' IMPORT_KEY deleted");
  const key = steps[at]!;

  it("runs for the real window's close alone, after the host's close passed", () => {
    expect(at).toBeGreaterThan(steps.findIndex((each) =>
      each.name === "Run the step on the import host"));
    expect(key.if!.replace(/\s+/g, " ").trim()).toBe(
      "inputs.mode == 'close' && inputs.rehearsal == false && steps.run.outcome == 'success'");
    expect(key.env).toEqual({ CLOUDFLARE_ACCOUNT_ID: "${{ vars.CLOUDFLARE_ACCOUNT_ID }}",
                              IMPORT_DOORS_API_TOKEN: "${{ secrets.IMPORT_DOORS_API_TOKEN }}" });
  });

  it("hands the job the account and the doors' token on its stdin alone", () => {
    const dir = mkdtempSync(join(tmpdir(), "ta-window-key-"));
    temps.push(dir);
    const log = join(dir, "node.log");
    const fake = join(dir, "bin");
    mkdirSync(fake);
    writeFileSync(join(fake, "node"), "#!/bin/sh\nprintf 'ARGS %s\\n' \"$*\" >> \"$FAKE_LOG\"\n" +
                  "printf 'STDIN %s\\n' \"$(cat)\" >> \"$FAKE_LOG\"\necho closed\n");
    chmodSync(join(fake, "node"), 0o755);
    writeFileSync(join(dir, "summary"), "");
    const result = spawnSync("bash", ["-c", key.run!], {
      encoding: "utf8", cwd: dir,
      env: { PATH: `${fake}:/usr/bin:/bin`, RUNNER_TEMP: dir, GITHUB_STEP_SUMMARY: join(dir, "summary"),
             FAKE_LOG: log, CLOUDFLARE_ACCOUNT_ID: "3c".repeat(16),
             IMPORT_DOORS_API_TOKEN: "doors-token-v" } });
    expect(result.status).toBe(0);
    const calls = readFileSync(log, "utf8");
    expect(calls).toContain(`ARGS platform/import/dist/import.mjs unkey --facts ${dir}/facts.json`);
    expect(calls).toContain(`STDIN ${"3c".repeat(16)}\ndoors-token-v`);
    expect(calls.split("\n").filter((line) => line.startsWith("ARGS")).join("\n"))
      .not.toContain("doors-token-v");
    expect(readFileSync(join(dir, "summary"), "utf8")).toBe("closed\n");
  });
});

describe("the copy, on a fake droplet", () => {
  it("is made from the newest manifest, checked, and its census leaves counts alone", () => {
    const h = host();
    const run = h.window(["census", "r1", "rehearsal"]);
    const work = h.work("r1");
    expect(run.out).toContain("the archive and 4 images match the manifest's digests");
    expect(run.out).toContain("the copy holds the archive and 4 images");
    // Every store of the shared layer passes integrity_check; the images, not mounted by the
    // fake, are left to the census, which refuses them.
    expect(run.out).toMatch(/"not_intact": 0/);
    expect(run.out).toMatch(/"images_unread": 4/);
    expect(run.status).toBe(3);
    expect(run.out).toMatch(/"not_mounted": 3/);
    expect(run.out).toMatch(/"ready": false/);
    countsOnly(run.out, work);
    // A 0700 work folder of the run's; the table 0600; each image sparse and whole.
    expect(lstatSync(work).mode & 0o777).toBe(0o700);
    expect(lstatSync(join(work, "census", "census.private.tsv")).mode & 0o777).toBe(0o600);
    expect(readFileSync(join(work, "census", "census.private.tsv"), "utf8"))
      .toContain(keyOf(ALICE));
    for (const uid of Object.values(UIDS)) {
      expect(readFileSync(join(work, `${uid}.img`)))
        .toEqual(readFileSync(join(h.f.work, `${uid}.img`)));
      expect(existsSync(join(work, `${uid}.img.gz`))).toBe(false);
    }
    expect(existsSync(join(work, "copy.done"))).toBe(true);
    // The run's one Node: its exact tag pulled once, its digest kept, and every job run by it.
    expect(readFileSync(join(work, "image"), "utf8")).toBe(`${DIGEST}\n`);
    // The digest it pinned, printed (public): the rehearsal's and the window's compare.
    expect(run.out).toContain(`the job's Node is ${DIGEST}`);
    const calls = h.calls();
    expect(calls).toContain(
      `rclone cat tasrc:workflow-backups-jonnyton-sfo3/workflow-backups/platform/${MANIFEST}`);
    // The source's key in rclone's environment alone (docker refuses one in its own), its
    // value in no call.
    expect(calls.filter((call) => call.startsWith("rclone-keys")).every((call) =>
      call === "rclone-keys TASRC ")).toBe(true);
    expect(calls.join("\n")).not.toContain("spaces-secret-value");
    // Each image mounted read-only for the job, with the research's line, and unmounted after.
    expect(readFileSync(join(stage, "window.sh"), "utf8"))
      .toContain(`readonly MOUNT_OPTIONS="${MOUNT_OPTIONS}"`);
    for (const uid of Object.values(UIDS)) {
      const mount = calls.indexOf(`mount -t xfs -o ${MOUNT_OPTIONS} ${work}/${uid}.img ` +
                                  `${work}/mnt/${uid}`);
      expect(mount).toBeGreaterThan(-1);
      expect(calls.indexOf(`umount ${work}/mnt/${uid}`)).toBeGreaterThan(mount);
    }
    // Every job without network, the copy read-only, one folder writable at most.
    const jobs = calls.filter((call) => call.startsWith("docker run"));
    expect(jobs.length).toBeGreaterThan(4);
    for (const call of jobs) {
      expect(call).toContain("--network none");
      expect(call).toContain(`-v ${work}:${work}:ro`);
      expect(call).toContain(` ${DIGEST} node `);
      expect(call).not.toMatch(/ -e /);
    }
    expect(jobs.filter((call) => call.includes(" census "))[0])
      .toContain(`-v ${work}/census:${work}/census `);

    // Run again: the same copy, never fetched again.
    const again = h.window(["census", "r1", "rehearsal"]);
    expect(again.status).toBe(3);
    expect(h.calls().filter((call) => call.startsWith("rclone copyto")))
      .toHaveLength(1 + Object.keys(UIDS).length);
    expect(h.calls().filter((call) => call.startsWith("docker pull"))).toEqual(
      [`docker pull -q ${NODE_TAG}`]);
    // A copy that names no Node is refused, never run by another.
    renameSync(join(work, "image"), join(work, "image.gone"));
    expect(h.window(["bundle", "r1", "rehearsal"], `${FOUNDER}\n`).out)
      .toContain("this run's copy names no Node image: run clean, then census");
    renameSync(join(work, "image.gone"), join(work, "image"));
    // A copy made for a rehearsal is never the window's, and clean deletes it.
    expect(h.window(["bundle", "r1", "window"], "user_founder\n").out)
      .toContain("this run's copy was not made for a window run");
    expect(h.window(["clean", "r1", "rehearsal"]).out)
      .toContain("the run's copy is unmounted and deleted");
    expect(existsSync(work)).toBe(false);
  });

  it("refuses a stage whose Node is no exact version, before any pull, copy or work folder", () => {
    const staged = join(stage, ".node-version");
    const exact = readFileSync(staged, "utf8");
    // A NUL byte as well, which bash would drop from what it reads, as host.py refuses it.
    for (const version of ["22\n", "lts/*\n", `${exact.trim()}\u0000\n`, null]) {
      const h = host();
      if (version === null) {
        rmSync(staged);
      } else {
        writeFileSync(staged, version);
      }
      try {
        const run = h.window(["census", "r1", "rehearsal"]);
        expect(run.out).toContain("refused: the stage names no exact Node version (.node-version)");
        expect(h.calls().filter((call) => /^(docker pull|rclone copyto)/.test(call))).toEqual([]);
        // No half-made work folder, which the next census would refuse as left unfinished.
        expect(existsSync(h.work("r1"))).toBe(false);
      } finally {
        writeFileSync(staged, exact);
      }
    }
  });

  it("refuses an archive or an image whose digest is not the manifest's", () => {
    const h = host();
    // The archive published again with other bytes, the manifest's digest left as it was.
    const pinned = h.manifest.sha256;
    appendFileSync(join(h.f.work, "data", "_data", "extra.txt"), "changed after the manifest");
    h.publish();
    h.manifest.sha256 = pinned;
    writeFileSync(join(h.remote, "platform", MANIFEST), JSON.stringify(h.manifest));
    const archive = h.window(["census", "a1", "rehearsal"]);
    expect(archive.status).toBe(2);
    expect(archive.out).toContain("refused: the archive's SHA-256 is not the manifest's");
    expect(existsSync(join(h.work("a1"), "copy.done"))).toBe(false);
    expect(existsSync(join(h.work("a1"), "data"))).toBe(false);
    expect(h.window(["census", "a1", "rehearsal"]).out)
      .toContain("this run's copy was left unfinished: run clean, then census");

    const i = host();
    const second = i.manifest.snapshots[1]!;
    writeFileSync(join(i.remote, String(second.uid), `${second.snapshot_id}.img.gz`),
                  gzipSync(Buffer.from("another image")));
    const image = i.window(["census", "i1", "rehearsal"]);
    expect(image.status).toBe(2);
    expect(image.out).toContain("refused: image 2 of 4's SHA-256 is not its pin");
    countsOnly(archive.out + image.out, i.work("i1"));
    expect(i.calls().some((call) => call.startsWith("mount"))).toBe(false);
  });

  it("refuses to start without room, and again before the images take the disk", () => {
    const h = host();
    h.disk.avail = 200_000_000_000;  // 20% free: any download would pass the disk watch's 80%
    const none = h.window(["census", "d1", "rehearsal"]);
    expect(none.status).toBe(2);
    expect(none.out).toMatch(/refused: the copy needs [0-9]+ bytes for the download; the disk has 200000000000 free of 1000000000000 and keeps 20% free/);
    expect(h.calls().some((call) => call.startsWith("rclone copyto"))).toBe(false);

    // Room for the download, none for what it decompresses to.
    const i = host();
    const downloaded = statSync(join(i.remote, ARCHIVE)).size + i.manifest.snapshots
      .reduce((sum, pin) => sum + statSync(join(i.remote, String(pin.uid),
                                                `${pin.snapshot_id}.img.gz`)).size, 0);
    i.disk.size = 10_000_000;
    i.disk.avail = 2_000_000 + downloaded;
    const late = i.window(["census", "d2", "rehearsal"]);
    expect(late.status).toBe(2);
    expect(late.out).toContain("for the images and the shared layer");
    expect(existsSync(join(i.work("d2"), `${i.manifest.snapshots[0]!.uid}.img`))).toBe(false);
  });

  it("takes credentials on stdin alone, names the one missing, and hands them to the job", () => {
    const h = host();
    const values = CREDENTIALS.map((name, n) => `${name.toLowerCase()}-value-${n}`);
    const missing = h.window(["stage", "s1", "rehearsal"], `${values.slice(0, 4).join("\n")}\n`);
    expect(missing.status).toBe(2);
    expect(missing.out).toContain("refused: the run was handed no IMPORT_KEY");
    // With every one, a run with no copy is refused before any job; no value is ever shown.
    const nocopy = h.window(["stage", "s1", "rehearsal"], `${values.join("\n")}\n`);
    expect(nocopy.out).toContain("this run has no copy: run census first");
    expect(h.calls().some((call) => call.startsWith("docker run"))).toBe(false);
    // On a copy with bundles, the job takes them on its stdin, none in an argument, with the
    // network; this account is no account, so the job refuses before any request.
    h.window(["census", "s1", "rehearsal"]);
    mkdirSync(join(h.work("s1"), "bundle", "out"), { recursive: true });
    const staged = h.window(["stage", "s1", "rehearsal"], `${values.join("\n")}\n`);
    expect(staged.status).toBe(2);
    expect(staged.out).toContain("refused: the account is 32 hex");
    const call = h.calls().filter((each) => each.startsWith("docker run")
                                            && each.includes(" stage "))[0]!;
    expect(call).toContain(`--network bridge -v ${stage}:${stage}:ro`);
    expect(call).toContain(` -i ${DIGEST} node `);
    expect(call).not.toMatch(/ -e /);
    expect(call).toContain("--rehearsal");
    for (const value of values) {
      expect(missing.out + nocopy.out + staged.out + h.calls().join("\n")).not.toContain(value);
    }
  });

  it("bundles from the exclusion list on stdin, into its one writable folder, once", () => {
    const h = host();
    h.window(["census", "b1", "rehearsal"]);
    const work = h.work("b1");
    const bundle = h.window(["bundle", "b1", "rehearsal"], `# start fresh\n${FOUNDER}\n`);
    countsOnly(bundle.out, work);
    const call = h.calls().filter((each) => each.startsWith("docker run")
                                            && each.includes(" bundle "))[0]!;
    expect(call).toContain(`--network none -v ${stage}:${stage}:ro -v ${work}:${work}:ro ` +
                           `-v ${work}/bundle:${work}/bundle -i `);
    expect(call).toContain("--exclude -");
    expect(call).toContain("--rehearsal b1");
    // The list reached the builder (an empty one is its own first refusal), which then
    // refuses a copy whose images the fake never mounts: nothing is bundled, nothing kept.
    expect(bundle.status).toBe(2);
    expect(bundle.out).toContain("refused: the backup copy is refused: erasure_unread");
    expect(bundle.out).toContain("nothing was bundled");
    expect(existsSync(join(work, "bundle"))).toBe(false);
    const empty = h.window(["bundle", "b1", "rehearsal"], "\n");
    expect(empty.out).toContain("refused: the exclusion list names no owner");
    // Bundles once made stand as made.
    mkdirSync(join(work, "bundle"));
    expect(h.window(["bundle", "b1", "rehearsal"], `${FOUNDER}\n`).out)
      .toContain("this run's bundles are made already");
  });
});

describe("the runner's guards, on a fake droplet", () => {
  it("refuses a bundle the disk has no room for, before any is written", () => {
    const h = host();
    h.window(["census", "f1", "rehearsal"]);
    writeFileSync(join(h.work("f1"), "mnt", String(Object.values(UIDS)[0]), "a-file"),
                  "x".repeat(4096));
    h.disk.avail = h.disk.size * 0.2 + 1000;
    const run = h.window(["bundle", "f1", "rehearsal"], `${FOUNDER}\n`);
    expect(run.status).toBe(2);
    expect(run.out).toMatch(/refused: the copy needs [0-9]+ bytes for the bundles/);
    expect(existsSync(join(h.work("f1"), "bundle"))).toBe(false);
    expect(h.calls().some((call) => call.includes(" bundle "))).toBe(false);
  });

  it("lets a networked job see the bundles alone, never the copy", () => {
    const h = host();
    h.window(["census", "f2", "rehearsal"]);
    const work = h.work("f2");
    mkdirSync(join(work, "bundle", "out"), { recursive: true });
    for (const mode of ["stage", "verify", "dlq", "close"]) {
      h.window([mode, "f2", "rehearsal"], "a\nb\nc\nd\ne\n");
    }
    const networked = h.calls().filter((call) => call.startsWith("docker run")
                                                 && call.includes("--network bridge"));
    expect(networked).toHaveLength(4);
    expect(networked[3]).toMatch(/ -i \S+ node \S+ \S+ close --facts \S+\/facts\.json$/);
    for (const call of networked) {
      const mounts = [...call.matchAll(/-v (\S+)/g)].map((match) => match[1]);
      expect(mounts.filter((each) => each !== `${stage}:${stage}:ro`
                                     && each !== `${work}/window:${work}/window`))
        .toEqual([`${work}/bundle/out:${work}/bundle/out:ro`]);
      for (const hidden of ["data", "mnt", "bundle/private", "census", "manifest.json"]) {
        expect(call).not.toContain(`${work}/${hidden}`);
      }
      expect(call).not.toContain(`-v ${work}:`);
    }
  });

  it("refuses the run's close while its bundle held an owner whose published app no door " +
     "serves, before any job", () => {
    const h = host();
    h.window(["census", "f4", "rehearsal"]);
    const work = h.work("f4");
    mkdirSync(join(work, "bundle", "out"), { recursive: true });
    mkdirSync(join(work, "bundle", "private"));
    writeFileSync(join(work, "bundle", "private", HELD), "{}");
    const closing = () => h.calls().filter((call) => call.includes(" close --facts ")).length;
    const shut = h.window(["close", "f4", "rehearsal"], "a\nb\nc\nd\ne\n");
    expect(shut.status).toBe(2);
    expect(shut.out).toContain("refused: this run's bundle held an owner whose published app");
    expect(shut.out).toContain("until untangle/s6-app-serving-2 serves each app");
    expect(closing()).toBe(0);
    rmSync(join(work, "bundle", "private", HELD));
    h.window(["close", "f4", "rehearsal"], "a\nb\nc\nd\ne\n");
    expect(closing()).toBe(1);
  });

  it("withholds a job's output that names a path, and never prints it", () => {
    const h = host();
    h.window(["census", "f6", "rehearsal"]);
    const work = h.work("f6");
    rmSync(join(work, "manifest.json"));
    const run = h.window(["census", "f6", "rehearsal"]);
    expect(run.status).toBe(4);
    expect(run.out).toContain("1 of the job's outputs withheld");
    countsOnly(run.out, work);
    expect(readFileSync(join(work, "job.err.private"), "utf8")).toContain(work);
  });

  it("runs one import window run at a time on the host", async () => {
    const h = host();
    const holder = spawn("flock", [h.lock, "sleep", "20"], { stdio: "ignore" });
    try {
      // Wait until the holder has the lock.
      while (spawnSync("flock", ["-n", h.lock, "true"]).status === 0) {
        await new Promise((done) => setTimeout(done, 20));
      }
      const run = h.window(["clean", "l1", "rehearsal"]);
      expect(run.status).toBe(2);
      expect(run.out).toContain("refused: another import window run holds this host");
    } finally {
      holder.kill();
    }
  });

  it("refuses a work folder that is not this host's own 0700 folder", () => {
    const h = host();
    h.window(["census", "f7", "rehearsal"]);
    chmodSync(h.work("f7"), 0o755);
    for (const mode of ["census", "clean"]) {
      const run = h.window([mode, "f7", "rehearsal"]);
      expect(run.status).toBe(2);
      expect(run.out).toContain("this run's work folder is not this host's own 0700 folder");
    }
    expect(existsSync(h.work("f7"))).toBe(true);
  });
});

describe("the copy's checks", () => {
  it("runs every store through integrity_check, an image's too, and counts one that fails", () => {
    const f = fixture();
    temps.push(f.work);
    const whole = checkStores(f.copy);
    expect(whole).toMatchObject({ not_intact: 0, images_unread: 0 });
    expect(whole.stores).toBeGreaterThan(10);
    const store = join(f.tree(FOUNDER), ".centers.db");
    const bytes = readFileSync(store);
    bytes.fill(0x55, 100, bytes.length);
    writeFileSync(store, bytes);
    expect(checkStores(f.copy)).toMatchObject({ stores: whole.stores, not_intact: 1 });
  });

  it("withholds output that names an owner, an owner's key or a path of the copy", () => {
    const f = fixture();
    temps.push(f.work);
    const names = forbidden(f.work);
    expect(released('{"owners": 7, "problems": {}}', names)).toBe('{"owners": 7, "problems": {}}');
    expect(released(`bundle 1 of 3: ${ALICE}`, names)).toBeNull();
    expect(released(`plans/${keyOf(BOB)}`, names)).toBeNull();
    expect(released(`rehearsal-r1-${keyOf(DORA)}12345678`, names)).toBeNull();
    expect(released(`ENOENT, open '${f.work}/manifest.json'`, names)).toBeNull();
    // Before the shared layer is extracted, the copy's path alone.
    expect(forbidden(join(f.work, "none"))).toEqual([join(f.work, "none")]);
  });

  it("refuses the release whole when the shared layer's identities cannot be read", () => {
    const f = fixture();
    temps.push(f.work);
    const store = join(f.work, "data", "_data", ".broker", "state", "owner-identities.db");
    const out = join(f.work, "job.out.private");
    writeFileSync(out, `owner ${ALICE} differs\n`);
    const printed: string[] = [];
    const release = () => copyMain(["copy", "release", f.work, out],
                                   () => { throw new Error("unused"); },
                                   (line) => printed.push(line));
    expect(release()).toBe(4);
    // The store's header gone: not a database.
    const bytes = readFileSync(store);
    writeFileSync(store, Buffer.concat([Buffer.alloc(100, 0x55), bytes.subarray(100)]));
    expect(() => forbidden(f.work)).toThrow();
    expect(release).toThrow();
    // The store gone, the shared layer still there.
    rmSync(store);
    expect(() => forbidden(f.work)).toThrow();
    expect(release).toThrow();
    expect(printed.join("\n")).not.toContain(ALICE);
  });
});

describe("the host guard, on a fake import host", () => {
  it("runs on this run's import host alone: its marker names the run", () => {
    const h = host();
    for (const marker of [null, "r2", "r1-other", ""]) {
      const run = h.window(["census", "r1", "rehearsal"], undefined, { marker });
      expect(run.status).toBe(2);
      expect(run.out).toContain(
        "refused: this host is not this run's import host (its marker does not name the run)");
    }
    // Refused before the lock, any stdin or any tool.
    expect(h.calls()).toEqual([]);
    expect(existsSync(h.work("r1"))).toBe(false);
    expect(h.window(["clean", "r1", "rehearsal"]).status).toBe(0);
  });

  it("refuses any host that holds the old stack, whatever its marker says", () => {
    for (const path of [["var", "lib", "boxhostd"], ["etc", "tinyassets", "env"]]) {
      const h = host();
      mkdirSync(join(h.hostRoot, ...path.slice(0, -1)), { recursive: true });
      if (path[0] === "var") {
        mkdirSync(join(h.hostRoot, ...path));
      } else {
        writeFileSync(join(h.hostRoot, ...path), "BACKUP_DEST=spaces:anything\n");
      }
      for (const mode of ["census", "clean", "stage"]) {
        const run = h.window([mode, "r1", "rehearsal"]);
        expect(run.status).toBe(2);
        expect(run.out).toContain(`refused: this host holds the old stack (/${path.join("/")})`);
      }
      expect(h.calls()).toEqual([]);
    }
  });

  it("takes the source's read-only key on census's stdin, and refuses a census without it", () => {
    const h = host();
    const none = h.window(["census", "k1", "rehearsal"], "spaces-id-value\n");
    expect(none.status).toBe(2);
    expect(none.out).toContain("refused: the run was handed no SPACES_SECRET_ACCESS_KEY");
    expect(h.calls()).toEqual([]);
    // The script reads no env file: the droplet's own BACKUP_DEST is nothing to it.
    expect(readFileSync(join(stage, "window.sh"), "utf8")).not.toMatch(/BACKUP_DEST=|TA_IMPORT_ENV/);
    // A key pasted with a trailing CR, a space or a tab: refused by its name, before any call,
    // and never shown.
    for (const [input, name] of [["spaces-id-value\r\nspaces-secret-value\n", "SPACES_ACCESS_KEY_ID"],
                                 ["spaces-id-value\nspaces-secret-value \n", "SPACES_SECRET_ACCESS_KEY"],
                                 ["spaces-id-value\nspaces\tsecret\n", "SPACES_SECRET_ACCESS_KEY"]]) {
      const pasted = h.window(["census", "k2", "rehearsal"], input);
      expect(pasted.status).toBe(2);
      expect(pasted.out).toBe(`refused: the run was handed a ${name} that holds a space or a ` +
                              "control character\n");
      expect(h.calls()).toEqual([]);
    }
    // The job's credentials too, on a copy that is otherwise whole.
    h.window(["census", "k3", "rehearsal"]);
    expect(existsSync(join(h.work("k3"), "copy.done"))).toBe(true);
    const job = h.window(["stage", "k3", "rehearsal"],
                         `${"a".repeat(32)}\nr2-id\r\nr2-secret\ntoken\nkey\n`);
    expect(job.out).toContain("refused: the run was handed a R2_ACCESS_KEY_ID that holds a space");
  });

  it("refuses each credential of every mode that takes one, pasted with a CR, a space or a line break", () => {
    const h = host();
    const SOURCE = ["SPACES_ACCESS_KEY_ID", "SPACES_SECRET_ACCESS_KEY"];
    const takes: [string, string, string[]][] = [
      ["census", "rehearsal", SOURCE], ["admit", "rehearsal", [...SOURCE, ...CREDENTIALS]],
      ["offsite", "window", [...SOURCE, "CLOUDFLARE_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"]],
      ...["stage", "verify", "wipe", "dlq", "close"].map((mode): [string, string, string[]] =>
        [mode, "rehearsal", CREDENTIALS])];
    for (const [mode, kind, names] of takes) {
      const values = names.map((name, n) => `${name.toLowerCase()}-value-${n}`);
      const handed = (each: readonly string[]) => h.window([mode, "c1", kind], `${each.join("\n")}\n`);
      names.forEach((name, n) => {
        const value = values[n]!;
        const with_ = (bad: string) => values.map((each, k) => (k === n ? bad : each));
        for (const bad of [`${value}\r`, `${value} `]) {
          const run = handed(with_(bad));
          expect(run.status).toBe(2);
          expect(run.out).toBe(`refused: the run was handed a ${name} that holds a space or a ` +
                               "control character\n");
        }
        // A line break shifts every value after it: the line left over refuses the run.
        const broken = handed(with_(`${value.slice(0, 8)}\n${value.slice(8)}`));
        expect(broken.status).toBe(2);
        expect(broken.out).toBe("refused: the run was handed a line more than its credentials: " +
                                `one of ${names.join(" ")} holds a line break\n`);
      });
      // Clean values pass take: with no copy, the run is refused there instead (census's
      // clean key makes its copy in the test above).
      if (mode !== "census") {
        expect(handed(values).out).toBe("refused: this run has no copy: run census first\n");
      }
      expect(h.calls()).toEqual([]);
    }
  });
});

describe("the admit's own deletion check", () => {
  /** admit's stdin: the source key, then the job's five (an account no account, so the job
   * refuses before any request: the fake world reaches no Cloudflare). */
  const ADMIT = `${SOURCE_KEY}not-hex\nb\nc\nd\ne\n`;

  it.each(["rehearsal", "window"])("reads the current requests right before each admit, " +
                                   "against the original owners in a %s run", (kind) => {
    const h = host();
    const run = "deletion-check";
    const work = h.work(run);
    h.window(["census", run, kind], SOURCE_KEY);
    const out = join(work, "bundle", "out");
    const privateDir = join(work, "bundle", "private");
    mkdirSync(out, { recursive: true });
    mkdirSync(privateDir);
    const rehearsal = kind === "rehearsal" ? run : null;
    const summary = buildBundles(h.f.copy, { out, private: privateDir, tiers: TIERS,
                                             exclude: new Set([FOUNDER]), rehearsal });
    expect(summary.bundled).toBe(3);
    const check = join(work, "window", "deletions.private.json");
    /** The networked admits the runs so far reached, each with its run's check. */
    const admits = () => h.calls().filter((call) => call.startsWith("docker run")
                                                    && call.includes(" admit "));
    const admit = (env?: Record<string, string>) => {
      const before = admits().length;
      const result = h.window(["admit", run, kind], ADMIT, env === undefined ? {} : { env });
      expect(existsSync(join(work, "deletion-scan.private"))).toBe(false);
      expect(existsSync(check)).toBe(false);
      return { ...result, admitted: admits().length - before };
    };
    const refused = "refused: the account is 32 hex\n";
    const incomplete = admit();
    expect(incomplete.status).toBe(2);
    expect(incomplete.out).toContain("the current deletion authority is missing a job");
    expect(incomplete.admitted).toBe(0);
    const remote = join(h.remote, "deletion-jobs");
    mkdirSync(remote);
    const [knownId, knownJob] = deletionJob(DORA, []);
    writeFileSync(join(remote, knownId + ".json"), knownJob);
    const none = admit();
    expect(none).toEqual({ status: 2, admitted: 1, out: "0 of 3 bundles match a deletion " +
                           `record: each is discarded, never admitted\n${refused}` });
    // The comparison runs with no network on the copy; the admit with the network on the
    // bundles alone, handed the check its own run just wrote.
    const compared = h.calls().filter((call) => call.startsWith("docker run")
                                                && call.includes(" deletions "));
    expect(compared.at(-1)).toContain(`--network none -v ${stage}:${stage}:ro -v ${work}:${work}:ro ` +
                                      `-v ${work}/window:${work}/window `);
    expect(compared.at(-1)).toContain(`--run ${run} --check ${check}`);
    expect(admits().at(-1)).toContain("--network bridge");
    expect(admits().at(-1)).toMatch(new RegExp(` --deletions ${check}$`));
    // Requests made after that admit's read: the next admit reads them itself.
    for (const [principal, steps] of [
      [ALICE, []], [BOB, ["withdrawal", "volume", "snapshots", "custody", "billing",
                           "credentials", "identity", "receipt"]], [FOUNDER, []],
    ] as const) {
      const [id, json] = deletionJob(principal, steps);
      const job = JSON.parse(json);
      if (principal === BOB) {
        job.origin = "cutover";
        job.owner = null;
      }
      job.status_token = "private-token-only";
      writeFileSync(join(remote, id + ".json"), JSON.stringify(job));
    }
    const order = [ALICE, BOB, NEWBIE].map(owner => ({
      owner, key: keyOf(rehearsal === null ? owner : rehearsalName(run, owner)),
    })).sort((a, b) => a.key.localeCompare(b.key));
    const expected = order.flatMap(({owner}, i) => owner === NEWBIE ? []
      : [`bundle ${i + 1} of 3: deletion requested, withheld`]);
    expect(admit()).toEqual({
      status: 2, admitted: 1,
      out: [...expected, "2 of 3 bundles match a deletion record: each is discarded, never " +
            "admitted", ""].join("\n") + refused,
    });
    // A read that fails, an invalid record, a listing that fails, a record that no longer
    // covers the bundles: each stops the run before its admit.
    const readFailure = admit({ FAKE_RCLONE_FAIL: "cat tasrc",
                                FAKE_RCLONE_STDERR: "private-token-only" });
    expect(readFailure.status).toBe(2);
    expect(readFailure.out).toContain("a current deletion job could not be read");
    expect(readFailure.out).not.toContain("private-token-only");
    expect(readFailure.admitted).toBe(0);
    const [id, wrong] = deletionJob(NEWBIE, []);
    writeFileSync(join(remote, id + ".json"), wrong.replace(NEWBIE, ALICE));
    const invalid = admit();
    expect(invalid.status).toBe(2);
    expect(invalid.out).toContain("an off-host deletion record does not match its identity");
    expect(invalid.admitted).toBe(0);
    countsOnly(invalid.out, work);
    writeFileSync(join(remote, id + ".json"), wrong);
    const listingFailure = admit({ FAKE_RCLONE_FAIL: "lsf tasrc" });
    expect(listingFailure.status).toBe(2);
    expect(listingFailure.out).toContain("the current deletion jobs could not be listed");
    expect(listingFailure.admitted).toBe(0);
    // A check an earlier run left is never taken for this one's.
    writeFileSync(check, "{}");
    expect(admit().out).toContain("3 of 3 bundles match a deletion record");
    const mappingPath = join(privateDir, PRIVATE_RECORD);
    const mapping = JSON.parse(readFileSync(mappingPath, "utf8"));
    mapping.owners = mapping.owners.filter((row: { owner: string }) => row.owner !== BOB);
    writeFileSync(mappingPath, JSON.stringify(mapping));
    rmSync(join(out, keyOf(rehearsal === null ? BOB : rehearsalName(run, BOB))), { recursive: true });
    const uncovered = admit();
    expect(uncovered.out).toContain("the private cutover record does not cover the saved bundle digests");
    expect(uncovered.admitted).toBe(0);
  });
});

describe("the off-site copy of the window's final backup, on a fake import host", () => {
  const OFFSITE_KEY = `${SOURCE_KEY}${"a".repeat(32)}\nr2-id-value\nr2-secret-value\n`;
  /** Every file under `dir`, by its path, with its bytes' digest. */
  const tree = (dir: string): Record<string, string> => Object.fromEntries(
    execFileSync("find", [dir, "-type", "f"], { encoding: "utf8" }).split("\n").filter(Boolean)
      .sort().map((path) => [path.slice(dir.length),
                             execFileSync("sha256sum", [path], { encoding: "utf8" }).slice(0, 64)]));

  it("refuses a rehearsal before anything else", () => {
    const h = host();
    h.window(["census", "o1", "rehearsal"]);
    const before = h.calls().length;
    const run = h.window(["offsite", "o1", "rehearsal"], OFFSITE_KEY);
    expect(run.status).toBe(2);
    expect(run.out).toContain(
      "refused: offsite copies the real window's final backup alone, never a rehearsal's");
    expect(h.calls().length).toBe(before);
    expect(existsSync(join(h.remotes, "taoff"))).toBe(false);
  });

  it("copies the copy's manifest, archive and every pin to R2, each read back and held to " +
     "the manifest, and changes nothing in the primary store", () => {
    const h = host();
    h.window(["census", "o2", "window"]);
    const primary = tree(h.remote);
    const run = h.window(["offsite", "o2", "window"], OFFSITE_KEY);
    expect(run.status).toBe(0);
    expect(run.out).toContain("the archive and 4 images match the manifest's digests");
    expect(run.out).toContain("the off-site copy holds the manifest, the archive and 4 images, " +
                              "each read back and held to the manifest's digests");
    countsOnly(run.out, h.work("o2"));
    // The same objects at the same keys: the manifest, its archive and every pinned snapshot.
    const offsite = tree(join(h.remotes, OFFSITE_PATH));
    expect(Object.keys(offsite).sort()).toEqual([
      `/${ARCHIVE}`,
      ...h.manifest.snapshots.map((pin) => `/${pin.uid}/${pin.snapshot_id}.img.gz`),
      `/platform/${MANIFEST}`].sort());
    for (const [path, digest] of Object.entries(offsite)) {
      expect(primary[path]).toBe(digest);
    }
    expect(tree(h.remote)).toEqual(primary);
    // The read-back is gone; the copy stays as it was.
    expect(existsSync(join(h.work("o2"), "offsite"))).toBe(false);
    expect(existsSync(join(h.work("o2"), "copy.done"))).toBe(true);
    // Each key in rclone's environment alone: the source's listing holds its own, the copy
    // both, the read-back R2's alone.
    const calls = h.calls();
    const from = calls.findIndex((call) => call.startsWith("rclone copyto tasrc:")
                                           && call.includes(" taoff:"));
    expect(from).toBeGreaterThan(-1);
    expect(calls.slice(0, from).filter((call) => call.startsWith("rclone-keys")).at(-1))
      .toBe("rclone-keys TASRC ");
    const keys = new Set(calls.slice(from).filter((call) => call.startsWith("rclone-keys")));
    expect([...keys].sort()).toEqual(["rclone-keys TAOFF ", "rclone-keys TAOFF TASRC "]);
    expect(calls.filter((call) => call.startsWith("rclone cat taoff:"))).toEqual(
      [`rclone cat taoff:${IMPORT_NAMES.final_backup_bucket}/workflow-backups/platform/` +
       MANIFEST]);
    expect(calls.join("\n")).not.toMatch(/r2-secret-value|spaces-secret-value/);
    // No key in any file the run leaves, anywhere on the fake host (its work root, its own
    // root, the remotes, the call log) or in the stage.
    for (const dir of [h.dir, stage]) {
      const found = spawnSync("grep", ["-rlE", "r2-secret-value|spaces-secret-value", dir],
                              { encoding: "utf8" });
      expect(found.stdout).toBe("");
    }
    // No job of it is networked.
    expect(calls.filter((call) => call.startsWith("docker run") && call.includes("bridge")))
      .toEqual([]);
  });

  it("fails on an object whose read-back is not the manifest's", () => {
    const h = host();
    h.window(["census", "o3", "window"]);
    const second = h.manifest.snapshots[1]!;
    const image = h.window(["offsite", "o3", "window"], OFFSITE_KEY,
                           { flip: `${second.uid}/${second.snapshot_id}.img.gz` });
    expect(image.status).toBe(2);
    expect(image.out).toContain("refused: image 2 of 4's SHA-256 is not its pin");
    expect(image.out).not.toContain("the off-site copy holds");
    const archive = h.window(["offsite", "o3", "window"], OFFSITE_KEY, { flip: ARCHIVE });
    expect(archive.status).toBe(2);
    expect(archive.out).toContain("refused: the archive's SHA-256 is not the manifest's");
    const manifest = h.window(["offsite", "o3", "window"], OFFSITE_KEY, { flip: MANIFEST });
    expect(manifest.status).toBe(2);
    expect(manifest.out).toContain("refused: the off-site manifest read back is not the copy's");
    // Copied again unflipped, it holds.
    expect(h.window(["offsite", "o3", "window"], OFFSITE_KEY).status).toBe(0);
  });

  it("refuses when the store's newest manifest is not the copy's, or the key is short", () => {
    const h = host();
    h.window(["census", "o4", "window"]);
    expect(h.window(["offsite", "o4", "window"], `${SOURCE_KEY}${"a".repeat(32)}\nr2-id\n`).out)
      .toContain("refused: the run was handed no R2_SECRET_ACCESS_KEY");
    writeFileSync(join(h.remote, "platform", "tinyassets-platform-2026-11-08T03-00-00Z.json"),
                  JSON.stringify(h.manifest));
    const newer = h.window(["offsite", "o4", "window"], OFFSITE_KEY);
    expect(newer.status).toBe(2);
    expect(newer.out).toContain(
      "refused: the backup remote's newest manifest is not the one this run's copy was made from");
    expect(existsSync(join(h.remotes, "taoff"))).toBe(false);
  });

  it("refuses a stage whose facts.json names no final backup's bucket, copying nothing", () => {
    const h = host();
    h.window(["census", "o5", "window"]);
    const facts = join(stage, "facts.json");
    renameSync(facts, `${facts}.away`);
    try {
      const run = h.window(["offsite", "o5", "window"], OFFSITE_KEY);
      expect(run.status).toBe(2);
      expect(run.out).toContain("refused: the stage's facts.json names no final-backup bucket");
    } finally {
      renameSync(`${facts}.away`, facts);
    }
    expect(existsSync(join(h.remotes, "taoff"))).toBe(false);
  });
});

describe("a remote's refusal, on a fake import host", () => {
  const OFFSITE_KEY = `${SOURCE_KEY}${"a".repeat(32)}\nr2-id-value\nr2-secret-value\n`;
  /** What a refused request's stderr names (rclone 1.60's own shape): none may be printed. */
  const KEY_ID = "DO00FAKEKEYQ7W2X9ZLM";
  const HOST = "workflow-backups-jonnyton-sfo3.sfo3.digitaloceanspaces.com";
  const PATH = "tasrc:workflow-backups-jonnyton-sfo3/workflow-backups/platform";
  const PRIVATE = [KEY_ID, HOST, PATH, "workflow-backups", "digitaloceanspaces", "tasrc:",
                   "taoff:", "Credential=", "request id", "error listing", "Access Denied"];
  const stderrOf = (cause: string) =>
    `2026/11/09 03:00:15 ERROR : platform: error listing for "${PATH}": ${cause}\n` +
    `2026/11/09 03:00:15 Failed to create file system for "${PATH}" at https://${HOST}/ ` +
    `(Credential=${KEY_ID}/20261109/sfo3/s3/aws4_request): ${cause}`;
  const aws = (code: string, status: number) =>
    `${code}: Access Denied\n\tstatus code: ${status}, request id: tx00-fake, host id: ${HOST}`;
  const CODES = ["AccessDenied", "InvalidAccessKeyId", "SignatureDoesNotMatch", "NoSuchBucket",
                 "NoSuchKey", "AuthorizationHeaderMalformed", "InvalidRequest",
                 "PermanentRedirect", "RequestTimeTooSkewed", "Forbidden"];
  /** A remote's refusal holds fixed words alone: its what, operation, exit, code and status. */
  const SHAPE = new RegExp(`^refused: [a-z0-9' -]+ \\((list|read|size|copy) failed: rclone ` +
                           `exit [0-9]+, code (${CODES.join("|")}|unknown), status ` +
                           "(400|403|404|unknown)\\)$");

  const refusedBy = (h: ReturnType<typeof host>, args: string[], input: string, fail: string,
                     exit: number, stderr: string) => {
    const run = h.window(args, input, { env: { FAKE_RCLONE_FAIL: fail,
                                               FAKE_RCLONE_EXIT: String(exit),
                                               FAKE_RCLONE_STDERR: stderrOf(stderr) } });
    expect(run.status).toBe(2);
    const refusal = run.out.split("\n").filter((line) => line.startsWith("refused: "));
    expect(refusal).toHaveLength(1);
    expect(refusal[0]).toMatch(SHAPE);
    // Nothing of rclone's stderr, which the host's log holds whole.
    for (const text of PRIVATE) {
      expect(run.out).not.toContain(text);
    }
    expect(readFileSync(join(h.work(args[1]!), "host.private.log"), "utf8"))
      .toContain(stderrOf(stderr));
    countsOnly(run.out, h.work(args[1]!));
    expect(released(run.out, forbidden(h.work(args[1]!)))).toBe(run.out);
    return refusal[0];
  };

  it("names the listing's exit code and S3 code, apart from a listing with no manifest", () => {
    const listing = "refused: the backup remote's platform manifests could not be listed";
    const cases: [number, string, string][] = [
      [1, aws("AccessDenied", 403), "rclone exit 1, code AccessDenied, status 403"],
      [1, aws("SignatureDoesNotMatch", 403),
       "rclone exit 1, code SignatureDoesNotMatch, status 403"],
      [1, aws("InvalidAccessKeyId", 403), "rclone exit 1, code InvalidAccessKeyId, status 403"],
      [1, aws("PermanentRedirect", 301), "rclone exit 1, code PermanentRedirect, status unknown"],
      [1, aws("BadRequest", 400), "rclone exit 1, code unknown, status 400"],
      // rclone's word for a bucket that answers 404 NoSuchBucket.
      [3, "directory not found", "rclone exit 3, code unknown, status unknown"],
      [1, `RequestError: send request failed\ncaused by: Get "https://${HOST}/": dial tcp: ` +
          `lookup ${HOST}: no such host`, "rclone exit 1, code unknown, status unknown"],
      // A code or a status only as a whole word.
      [7, "XAccessDeniedHandler: denied\n\tstatus code: 4031",
       "rclone exit 7, code unknown, status unknown"],
    ];
    for (const [exit, stderr, why] of cases) {
      const h = host();
      const refusal = refusedBy(h, ["census", "l1", "rehearsal"], SOURCE_KEY, "lsf tasrc", exit,
                                stderr);
      expect(refusal).toBe(`${listing} (list failed: ${why})`);
      expect(existsSync(join(h.work("l1"), "copy.done"))).toBe(false);
    }

    // A listing that holds no manifest says so, and is no failed listing.
    const h = host();
    for (const name of [MANIFEST, "tinyassets-platform-2026-11-01T03-00-00Z.json"]) {
      rmSync(join(h.remote, "platform", name));
    }
    const other = h.window(["census", "e1", "rehearsal"]);
    expect(other.status).toBe(2);
    expect(other.out).toContain("refused: the backup remote's platform folder was listed and " +
                                "holds no platform manifest (objects listed: 1)");
    expect(other.out).not.toContain("could not be listed");
    rmSync(join(h.remote, "platform", "notes.txt"));
    rmSync(h.work("e1"), { recursive: true });
    expect(h.window(["census", "e1", "rehearsal"]).out).toContain(
      "holds no platform manifest (objects listed: 0)");
  });

  it("names each other read of the source and the off-site bucket by its operation", () => {
    const h = host();
    expect(refusedBy(h, ["census", "c1", "rehearsal"], SOURCE_KEY, "cat tasrc", 1,
                     aws("NoSuchKey", 404))).toBe(
      "refused: the newest manifest could not be read (read failed: rclone exit 1, " +
      "code NoSuchKey, status 404)");
    expect(refusedBy(host(), ["census", "c2", "rehearsal"], SOURCE_KEY, "size tasrc", 1,
                     aws("RequestTimeTooSkewed", 403))).toBe(
      "refused: the archive's size could not be read (size failed: rclone exit 1, " +
      "code RequestTimeTooSkewed, status 403)");
    expect(refusedBy(host(), ["census", "c3", "rehearsal"], SOURCE_KEY, "copyto tasrc", 1,
                     aws("Forbidden", 403))).toBe(
      "refused: the archive could not be copied (copy failed: rclone exit 1, code Forbidden, " +
      "status 403)");

    // The off-site copy: its copy to R2, and its read-back.
    const o = host();
    o.window(["census", "o5", "window"]);
    expect(refusedBy(o, ["offsite", "o5", "window"], OFFSITE_KEY, "copyto taoff", 1,
                     aws("AccessDenied", 403))).toBe(
      "refused: the manifest could not be copied off-site (copy failed: rclone exit 1, " +
      "code AccessDenied, status 403)");
    expect(refusedBy(o, ["offsite", "o5", "window"], OFFSITE_KEY, "cat taoff", 1,
                     aws("NoSuchBucket", 404))).toBe(
      "refused: the off-site manifest could not be read back (read failed: rclone exit 1, " +
      "code NoSuchBucket, status 404)");
    expect(refusedBy(o, ["offsite", "o5", "window"], OFFSITE_KEY, "size taoff", 1,
                     aws("AuthorizationHeaderMalformed", 400))).toBe(
      "refused: the archive's size could not be read (size failed: rclone exit 1, " +
      "code AuthorizationHeaderMalformed, status 400)");
    // No key's value reached the log or the output.
    expect(readFileSync(join(o.work("o5"), "host.private.log"), "utf8"))
      .not.toMatch(/r2-secret-value|spaces-secret-value/);
  });
});

describe("the job's credentials, in window.sh's own order", () => {
  it("are CREDENTIALS, which is STAGE_INPUTS, and verify, wipe and admit take them on stdin", () => {
    const sh = readFileSync(join(stage, "window.sh"), "utf8");
    const listed = /readonly CREDENTIALS=\(([^)]*)\)/.exec(sh)![1]!.split(/\s+/).filter(Boolean);
    expect(listed).toEqual(Object.values(STAGE_INPUTS));
    expect(listed).toEqual(CREDENTIALS);
    // The job's pipe is made from the list, never a second hard-coded order.
    expect(sh).toContain("for name in \"${CREDENTIALS[@]}\"; do printf '%s\\n' \"${!name}\"; done");
    const record = mkdtempSync(join(tmpdir(), "ta-window-record-"));
    temps.push(record);
    for (const step of ["verify", "wipe", "admit"]) {
      const run = spawnSync(process.execPath, [join(stage, "import.mjs"), step, tmpdir(),
                                               "--run", "r1", "--facts", join(stage, "facts.json"),
                                               "--record", join(record, "r")],
                            { input: "not-hex\nb\nc\nd\ne\n", encoding: "utf8",
                              env: { PATH: process.env["PATH"] } });
      expect(run.stderr).toContain("the account is 32 hex");
    }
  });
});

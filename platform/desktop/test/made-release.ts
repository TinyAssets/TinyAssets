/**
 * A release made as the release workflow makes one (`platform-desktop-release.yml`), for the
 * root trials: built (`build-release.mjs`) with the stand-in Sigstore's trusted root in place
 * of the public-good one, the desktop app's zips beside it (stand-ins of the names a release
 * gives them: the app is packaged on a Mac, `platform-desktop-package.yml`), checked
 * (`check-release.mjs`), and attested by the stand-in (`sigstore.ts`) in place of
 * `actions/attest`. Each step is the workflow's own script, run as a process of its own, as the
 * workflow runs it.
 */
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { APP_SYSTEMS, appFile } from "../install/release.ts";
import type { ReleaseSigner } from "../install/verify.ts";

/** `script` (a path from `platform/`) run by this Node on `args` and `env`, or why not. */
function ran(platform: string, script: string, args: readonly string[],
             env: Readonly<Record<string, string>>): void {
  const done = spawnSync(process.execPath, [join(platform, script), ...args],
                         { env, encoding: "utf8" });
  if (done.status !== 0) {
    throw new Error(`${script} ${args.join(" ")} failed: ${done.stderr}`);
  }
}

/** The stand-in Sigstore keyed in `keys`, made there unless it is: its trusted root's path. */
export function standInRoot(platform: string, keys: string,
                            env: Readonly<Record<string, string>>): string {
  ran(platform, "desktop/test/sigstore.ts", ["--keys", keys], env);
  return join(keys, "trusted_root.json");
}

/** `out`'s files attested by the stand-in in `keys`, its certificate naming `signer`'s fields. */
export function attestedBy(platform: string, keys: string, out: string,
                           env: Readonly<Record<string, string>>,
                           signer: Partial<ReleaseSigner> = {}): void {
  ran(platform, "desktop/test/sigstore.ts",
      ["--keys", keys, "--attest", out, "--signer", JSON.stringify(signer)], env);
}

/** What a release is made from, and where. */
export interface Made {
  readonly platform: string;
  /** The stand-in Sigstore's keys (`standInRoot`). */
  readonly keys: string;
  readonly version: number;
  readonly out: string;
  /** Where the release's files, and Node's tarballs, are served. */
  readonly base: string;
  readonly nodeBase: string;
  readonly env: Readonly<Record<string, string>>;
}

/** Release `version`, built into `out`, checked and attested, as the workflow makes it. */
export function madeRelease(o: Made): void {
  const version = String(o.version);
  ran(o.platform, "desktop/install/build-release.mjs",
      ["--version", version, "--trusted-root", standInRoot(o.platform, o.keys, o.env),
       "--base", o.base, "--node-base", o.nodeBase, "--out", o.out, "--dev"], o.env);
  for (const system of APP_SYSTEMS) {
    writeFileSync(join(o.out, appFile(system)), `the desktop app for ${system}, a stand-in\n`);
  }
  ran(o.platform, "desktop/install/check-release.mjs", ["--version", version, "--out", o.out],
      o.env);
  attestedBy(o.platform, o.keys, o.out, o.env);
}

/**
 * Whether the release workflow's verifying step (`verify-release.mjs`) passes release
 * `version` in `out`, against the stand-in's trusted root: null, or what it said.
 */
export function verifyRefused(o: Pick<Made, "platform" | "keys" | "version" | "out" | "env">):
    string | null {
  const done = spawnSync(process.execPath, [
    join(o.platform, "desktop/install/verify-release.mjs"), "--version", String(o.version),
    "--trusted-root", join(o.keys, "trusted_root.json"), "--out", o.out],
  { env: o.env, encoding: "utf8" });
  return done.status === 0 ? null : done.stderr.trim();
}

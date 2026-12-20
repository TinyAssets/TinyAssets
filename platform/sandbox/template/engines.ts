/**
 * The image's engines, installed by its build (`image.py`) as every place installs one: by the
 * core's install (`runner/core/install.ts`), from each record's lock, with no package manager
 * and no install script. Its build runs this as root, so each CLI's check runs as the first run
 * user, on the image's Node, as a run runs it. Bundled on its own (`build/bundle.mjs`
 * `engines`) and staged as `install-engines.mjs` beside what it reads (`image.ts` `stage`):
 * `engines.json` (the spec's `engines_dir`, `engine_check` and each engine's `InstallRecord`)
 * and each lock at `locks/<id>/package-lock.json`. So the image's tag follows the install's
 * code and those records alone, never the runner's. Of the contract and the sources it carries
 * only the modules it reads: their packages declare their `src/` modules free of side effects
 * (`sideEffects`, `ci/guards/side-effects.test.ts`), so the bundler leaves out the rest.
 *
 *   node install-engines.mjs <staged dir>
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { installEngine, type InstallRecord, type Runs } from "../runner/core/install";

/** What the image's build hands this, as `image.ts` stages it. */
export interface EnginesFile {
  readonly engines_dir: string;
  readonly engine_check: { readonly user: string; readonly path: string };
  readonly engines: readonly InstallRecord[];
}

/** `user`'s id by `flag` (`-u`, `-g`), as the image's own account database holds it. */
function idOf(user: string, flag: "-u" | "-g"): number {
  const done = spawnSync("id", [flag, user], { encoding: "utf8" });
  const id = Number(done.stdout);
  if (done.status !== 0 || !Number.isInteger(id) || id <= 0) {
    throw new Error(`${user} has no account of its own in the image (id ${flag})`);
  }
  return id;
}

const [staged] = process.argv.slice(2);
if (staged === undefined) {
  throw new Error("install-engines.mjs <staged dir>");
}
const file = JSON.parse(readFileSync(join(staged, "engines.json"), "utf8")) as EnginesFile;
const { user, path } = file.engine_check;
const runs: Runs = { uid: idOf(user, "-u"), gid: idOf(user, "-g"), path };
for (const record of file.engines) {
  const lock: unknown = JSON.parse(readFileSync(join(staged, "locks", record.id,
                                                     "package-lock.json"), "utf8"));
  await installEngine({ engines: file.engines_dir, record, lock, fetch, runs,
                        progress: () => undefined });
  console.log(`${record.id} ${record.cli.install.version}: installed, and ran as ${user}`);
}

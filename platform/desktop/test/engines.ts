// The package check's engines (`engines.mjs`): each engine a computer installs, installed here
// as the app's runner installs it (`installEngine`, `sandbox/runner/core/install.ts`), from
// its record's lock and registry alone, with no package manager and no install script, then
// run: its `verify_argv` names its pinned version, or the install fails. It runs on the PATH
// the packaged app's host gives its runner (`runnerPath`), whatever PATH the app was opened
// with, so each engine that starts by `#!/usr/bin/env node` runs on the app's own Node. Each
// lands in a temporary folder of its own, gone when this ends.
//
//   engines.mjs --packaged <dir>
import { join, resolve } from "node:path";

import { runnerAt } from "../app/runner-bundle.ts";
// @ts-expect-error: the build's module is plain JavaScript, typed by its use here
import { PRODUCT } from "../build/mac.mjs";
import { runnerPath } from "../install/env.ts";
import { installEngine } from "../../sandbox/runner/core/install.ts";
import { installedAt } from "../../sandbox/runner/core/layout.ts";
import { LOCKS } from "../../sources/src/locks.ts";
import { npmInstalled, served } from "../../sources/src/served.ts";
// @ts-expect-error: the probes' shared module is plain JavaScript, typed by its use here
import { temporaryFolder } from "../../sources/test/temporary.mjs";

const at = process.argv.indexOf("--packaged");
if (at < 0 || process.argv[at + 1] === undefined) {
  console.error("usage: engines.mjs --packaged <dir>");
  process.exit(2);
}
const app = join(resolve(process.argv[at + 1]!), `${PRODUCT}.app`);
const node = runnerAt(join(app, "Contents", "Resources", "app.asar")).node;
// As the app's host sets it for its runner, whose verify of each engine inherits it.
process.env["PATH"] = runnerPath(node);
console.log(`on the app's Node, ${node}`);

const engines = join(temporaryFolder("ta-engines-"), "engines");
const failed: string[] = [];
for (const record of [...served().values()].filter(npmInstalled)) {
  const started = Date.now();
  try {
    await installEngine({ engines, record, lock: LOCKS[record.id], fetch,
                          progress: () => undefined });
    if (!installedAt(engines, record)) {
      throw new Error("installed, yet not counted installed");
    }
    console.log(`${record.id} ${record.cli.install.version}: installed with no script, and ` +
                `ran (${Math.round((Date.now() - started) / 1000)} s)`);
  } catch (error) {
    failed.push(record.id);
    console.error(`${record.id} was not installed:`, error);
  }
}
if (failed.length > 0) {
  console.error(`not installed: ${failed.join(", ")}`);
  process.exit(1);
}

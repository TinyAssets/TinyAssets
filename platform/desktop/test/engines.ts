// The package check's engines (`engines.mjs`): each engine a computer installs, installed here
// as the app's runner installs it (`installEngine`, `sandbox/runner/core/install.ts`), from
// its record's lock and registry alone, with no package manager and no install script, then
// run: its `verify_argv` names its pinned version, or the install fails. Each lands in a
// temporary folder of its own, gone when this ends.
import { join } from "node:path";

import { installedAt, installEngine } from "../../sandbox/runner/core/install.ts";
import { LOCKS } from "../../sources/src/locks.ts";
import { npmInstalled, served } from "../../sources/src/served.ts";
// @ts-expect-error: the probes' shared module is plain JavaScript, typed by its use here
import { temporaryFolder } from "../../sources/test/temporary.mjs";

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

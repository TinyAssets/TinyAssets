// The package check's engines (`engines.ts`), built with the workspace's esbuild, as the app's
// runner is, then run: each engine a computer installs, installed from its record's lock with
// no script, and run. It fetches from each record's registry, so it runs where that is
// reachable (CI's runners; `platform-desktop-package.yml`).
//
//   node desktop/test/engines.mjs --packaged <dir>
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { temporaryFolder } from "../../sources/test/temporary.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const platform = join(here, "..", "..");
const esbuild = createRequire(join(platform, "package.json"))("esbuild");
const bundle = join(temporaryFolder("ta-engines-bundle-"), "engines.mjs");
const built = await esbuild.build({
  entryPoints: [join(here, "engines.ts")], bundle: true, platform: "node", target: "node22",
  format: "esm", absWorkingDir: platform, logLevel: "warning",
  banner: { js: "import { createRequire as __ta } from 'node:module'; " +
                "const require = __ta(import.meta.url);" },
  write: false, outfile: bundle });
writeFileSync(bundle, built.outputFiles[0].contents);
const ran = spawnSync(process.execPath, [bundle, ...process.argv.slice(2)], { stdio: "inherit" });
process.exit(ran.status ?? 1);

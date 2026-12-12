// The protected install's root trials, built with the workspace's esbuild, then run as root (by
// `sudo` where this isn't root: GitHub's runners have it passwordless), by system:
//
// - **Linux** (`root-trials.ts`), in CI's own sandbox or any host: in a mount namespace of
//   their own, its `/mnt` a fresh tmpfs, so the install they write and change, and the engine
//   they fetch for it, are gone when they end and nothing is the machine's. Nothing is skipped:
//   a host that can't give root a namespace fails loudly.
// - **macOS** (`root-macos.ts`), on CI's throwaway macOS runner alone: macOS has no mount
//   namespace, so the trial writes the machine's own paths, and refuses to run anywhere else.
// - **Another entry** of this folder's, named as the one argument (`keychain-probe-macos.ts`,
//   macOS alone), built and run as root the same way.
//
//   node desktop/test/root.mjs [entry]
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { temporaryFolder } from "../../sources/test/temporary.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const platform = join(here, "..", "..");
const mac = process.platform === "darwin";

if (mac && process.env.GITHUB_ACTIONS !== "true") {
  console.error("the macOS root trial writes this Mac's own paths as root, so it runs only on " +
                "CI's throwaway runner");
  process.exit(1);
}
const entry = process.argv[2] ?? (mac ? "root-macos.ts" : "root-trials.ts");
if (!/^[\w-]+\.ts$/.test(entry)) {
  console.error(`usage: root.mjs [entry], an entry in ${here}`);
  process.exit(2);
}
const esbuild = createRequire(join(platform, "package.json"))("esbuild");
// The trials' bundle, gone when this ends, however it ends.
const dir = temporaryFolder("ta-root-trials-");
const bundle = join(dir, "root-trials.mjs");
const built = await esbuild.build({
  entryPoints: [join(here, entry)], bundle: true,
  platform: "node", target: "node22", format: "esm", absWorkingDir: platform,
  logLevel: "warning",
  banner: { js: "import { createRequire as __ta } from 'node:module'; " +
                "const require = __ta(import.meta.url);" },
  write: false, outfile: bundle });
writeFileSync(bundle, built.outputFiles[0].contents);
// npm's cache, temporary files and root's home in the tmpfs too, and this Node's npm first
// (`sudo` resets PATH), for the engine the trials install from its lock.
// `/opt`, `/var/lib` and `/etc` too, each an overlay whose writes land in the tmpfs: the
// installer's real entry writes its real paths (`/opt/tinyassets`, `/var/lib/tinyassets`, the
// build account in `/etc/passwd`) there, never the machine's, which it still reads beneath
// (this Node may live under `/opt`).
const overlay = (path, name) => `mkdir -p /mnt/${name}/up /mnt/${name}/work && ` +
  `mount -t overlay overlay -o lowerdir=${path},upperdir=/mnt/${name}/up,` +
  `workdir=/mnt/${name}/work ${path} && `;
const inner = 'mount -t tmpfs -o size=6g,mode=0755 tmpfs /mnt && ' +
  overlay("/opt", "opt") + overlay("/var/lib", "varlib") + overlay("/etc", "etc") +
  'mkdir -m 0700 /mnt/npm /mnt/tmp /mnt/root && ' +
  'HOME=/mnt/root TMPDIR=/mnt/tmp npm_config_cache=/mnt/npm ' +
  `PATH="${dirname(process.execPath)}:$PATH" TA_PLATFORM="${platform}" ` +
  `exec "${process.execPath}" "${bundle}"`;
const asRoot = process.getuid() === 0 ? [] : ["sudo", "-E"];
const argv = mac
  ? [...asRoot, "env", `PATH=${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`,
     `TA_PLATFORM=${platform}`, process.execPath, bundle]
  : [...asRoot, "unshare", "-m", "--propagation", "private", "sh", "-c", inner];
const done = spawnSync(argv[0], argv.slice(1), { stdio: "inherit" });
if (done.error !== undefined) {
  console.error(`the root trials could not run: ${done.error.message}`);
}
process.exit(done.status ?? 1);

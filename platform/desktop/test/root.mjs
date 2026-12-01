// The protected install's root trials (`root-trials.ts`), in CI's own sandbox: built with the
// workspace's esbuild, then run as root (by `sudo` where this isn't root: GitHub's runner has
// it passwordless) in a mount namespace of their own, its `/mnt` a fresh tmpfs, so the install
// they write and change, and the engine they fetch for it, are gone when they end and nothing
// is the machine's. Nothing is skipped: a host that can't give root a namespace fails loudly.
//
//   node desktop/test/root.mjs
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const platform = join(here, "..", "..");

if (process.env.TA_ROOT_TRIALS === undefined) {
  const esbuild = createRequire(join(platform, "package.json"))("esbuild");
  const dir = mkdtempSync(join(tmpdir(), "ta-root-trials-"));
  const bundle = join(dir, "root-trials.mjs");
  const built = await esbuild.build({
    entryPoints: [join(here, "root-trials.ts")], bundle: true, platform: "node",
    target: "node22", format: "esm", absWorkingDir: platform, logLevel: "warning",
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
  const overlay = (dir, name) => `mkdir -p /mnt/${name}/up /mnt/${name}/work && ` +
    `mount -t overlay overlay -o lowerdir=${dir},upperdir=/mnt/${name}/up,` +
    `workdir=/mnt/${name}/work ${dir} && `;
  const inner = 'mount -t tmpfs -o size=6g,mode=0755 tmpfs /mnt && ' +
    overlay("/opt", "opt") + overlay("/var/lib", "varlib") + overlay("/etc", "etc") +
    'mkdir -m 0700 /mnt/npm /mnt/tmp /mnt/root && ' +
    'HOME=/mnt/root TMPDIR=/mnt/tmp npm_config_cache=/mnt/npm ' +
    `PATH="${dirname(process.execPath)}:$PATH" TA_PLATFORM="${platform}" ` +
    `TA_ROOT_TRIALS=1 exec "${process.execPath}" "${bundle}"`;
  const asRoot = process.getuid() === 0 ? [] : ["sudo", "-E"];
  const argv = [...asRoot, "unshare", "-m", "--propagation", "private", "sh", "-c", inner];
  const done = spawnSync(argv[0], argv.slice(1), { stdio: "inherit" });
  rmSync(dir, { recursive: true, force: true });
  if (done.error !== undefined) {
    console.error(`the root trials could not run: ${done.error.message}`);
  }
  process.exit(done.status ?? 1);
}

/**
 * The one environment everything the protected install runs as root runs on
 * (`docs/decisions/untangle-2026-11/device-root-install.md`, "Slice 1, as built"). The caller's
 * environment never reaches root: under `sudo -E` it is the user's, and a variable steers what
 * root runs (`NODE_OPTIONS` loads code before the installer's own, `TAR_OPTIONS` runs a
 * checkpoint command, `XZ_DEFAULTS` and a `.npmrc`'s settings change what is unpacked and
 * installed). So:
 *
 * - **the entry** (`tinyassets-install`) runs every command, the installer's Node among them, on
 *   a clean environment, and the installer refuses any variable that entry never sets
 *   (`carried`);
 * - **every spawn** of the install and the helper takes `rootEnv` (`system.ts`, with the
 *   system's locale), never `process.env`. This module is the one place on that side that reads
 *   `process.env`, and only by name (`networkEnv`); the desktop guard `root-env.test.ts` holds
 *   both.
 *
 * Of the caller's, only who asked and the network's way out pass: the proxy and its
 * certificates change nothing installed, since each download is checked against its pin.
 */

/**
 * The PATH root's processes run on: the system's own folders alone, never `/usr/local`, which
 * Homebrew gives a Mac's user to write.
 */
export const SYSTEM_PATH = "/usr/sbin:/usr/bin:/sbin:/bin";

/** The caller's variables that pass to root: its proxy and its certificates, nothing else. */
export const NETWORK_ENV = Object.freeze(["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy",
                                          "http_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS",
                                          "SSL_CERT_FILE", "SSL_CERT_DIR"]);

/**
 * Every variable the installer's own environment may hold: what `tinyassets-install` sets on
 * its clean start, and who asked (`SUDO_UID`). The system's own are its entry's
 * (`system.ts` `own`).
 */
export const ENTRY_ENV = Object.freeze(["PATH", "HOME", "LANG", "SUDO_UID", ...NETWORK_ENV]);

/**
 * The variables of `env` the entry never sets, by name (never their values), but `own`, those
 * the system itself puts in every process.
 */
export function carried(own: readonly string[], env: NodeJS.ProcessEnv = process.env):
    string[] {
  return Object.keys(env).filter((name) => !ENTRY_ENV.includes(name) && !own.includes(name))
    .sort();
}

/** Who asked for the install, as root's own prompt says it: sudo's `SUDO_UID`. */
export function askedBy(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env["SUDO_UID"];
}

/** Of `from`, the caller's, only the network's way out, which a root environment takes. */
export function networkEnv(from: NodeJS.ProcessEnv = process.env): Record<string, string> {
  return Object.fromEntries(NETWORK_ENV.filter((name) => from[name] !== undefined)
    .map((name) => [name, from[name]!]));
}

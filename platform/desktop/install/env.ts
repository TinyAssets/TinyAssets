/**
 * The one environment everything the protected install runs as root runs on
 * (`docs/decisions/untangle-2026-11/device-root-install.md`, "Slice 1, as built"). The caller's
 * environment never reaches root: under `sudo -E` it is the user's, and a variable steers what
 * root runs (`NODE_OPTIONS` loads code before the installer's own, `TAR_OPTIONS` runs a
 * checkpoint command, `XZ_DEFAULTS` and a `.npmrc`'s settings change what is unpacked and
 * installed). So:
 *
 * - **the entry** (`installer.sh`) starts the installer's Node on a clean environment, and the
 *   installer refuses any variable that entry never sets (`carried`);
 * - **every spawn** of the install and the helper takes `rootEnv`, never `process.env`. This
 *   module is the one place on that side that reads `process.env`, and only by name; the
 *   desktop guard `root-env.test.ts` holds both.
 *
 * Of the caller's, only who asked and the network's way out pass: the proxy and its
 * certificates change nothing installed, since each download is checked against its pin.
 */

/** The PATH root's processes run on: the system's alone. */
export const SYSTEM_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

/** The caller's variables that pass to root: its proxy and its certificates, nothing else. */
export const NETWORK_ENV = Object.freeze(["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy",
                                          "http_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS",
                                          "SSL_CERT_FILE", "SSL_CERT_DIR"]);

/**
 * Every variable the installer's own environment may hold: what `installer.sh` sets on its
 * clean start, and no more. Who asked (`SUDO_UID`, `PKEXEC_UID`), and the app's binary run as
 * Node (`ELECTRON_RUN_AS_NODE`).
 */
export const ENTRY_ENV = Object.freeze(["PATH", "HOME", "LANG", "SUDO_UID", "PKEXEC_UID",
                                        "ELECTRON_RUN_AS_NODE", ...NETWORK_ENV]);

/** The variables of `env` the entry never sets, by name (never their values). */
export function carried(env: NodeJS.ProcessEnv = process.env): string[] {
  return Object.keys(env).filter((name) => !ENTRY_ENV.includes(name)).sort();
}

/** Who asked for the install, as root's own prompt says it: sudo's `SUDO_UID`, then polkit's. */
export function askedBy(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env["SUDO_UID"] ?? env["PKEXEC_UID"];
}

/**
 * The environment a process root starts runs on: the system's PATH, root's home, and of
 * `from`, only the network's way out; then `extra`, the process's own.
 */
export function rootEnv(extra: Readonly<Record<string, string>> = {},
                        from: NodeJS.ProcessEnv = process.env): Record<string, string> {
  return {
    PATH: SYSTEM_PATH, HOME: "/root", LANG: "C.UTF-8",
    ...Object.fromEntries(NETWORK_ENV.filter((name) => from[name] !== undefined)
      .map((name) => [name, from[name]!])),
    ...extra,
  };
}

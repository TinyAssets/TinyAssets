/**
 * The sandbox as a place the runner's core runs at (`core/layout.ts`): where the template
 * installs each engine, where a run's home and its root-owned folder are made, and the
 * folders the protocol and the users name, gathered as the one layout the sandbox's shell
 * hands the core.
 */
import { WORKSPACE } from "../../contract/src/paths";
import type { Served } from "../../sources/src/served";

import { engineBin, type Layout } from "./core/layout";
import type { Terminal } from "./core/login";
import { hookProgram, STATE_DIR } from "./protocol";

/** Where the template installs each engine's CLI (`template/image.ts`). */
export const ENGINE_ROOT = "/opt/ta/engines";

/**
 * Where one run's own home is made (`{home}`): a fresh directory a run, owned by the run's
 * own user, filled from its engine's store and emptied back into it (`core/session.ts`); and
 * its own root-owned directory (`{system}`), for the files a CLI takes only from a path root
 * owns at every level.
 */
export const HOMES = "/var/lib/ta-homes";
export const SYSTEM = "/etc/ta/runs";
/** The sync agent's own directory (`users.ts` `SYNC_USER`'s, 0700): its mirror, its sessions. */
export const SYNC_HOME = "/var/lib/ta-sync";

/** The engine's CLI, where the template installed it. */
export function binPath(record: Served): string {
  return engineBin(ENGINE_ROOT, record);
}

export const SANDBOX: Layout = Object.freeze({
  workspace: WORKSPACE, state: STATE_DIR, homes: HOMES, systems: SYSTEM, sync: SYNC_HOME,
  scratch: "/scratch", ruleOwner: 0, bin: binPath, hookProgram, place: "sandbox",
  node: [process.execPath], doorsPort: 711,
});

/** The VM's `script`, by which a sign-in runs on a terminal of its own (`onTerminal`). */
export const TERMINAL: Terminal = "util-linux";

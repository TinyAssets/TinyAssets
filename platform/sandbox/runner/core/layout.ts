/**
 * Where a place keeps what the runner's core reads and writes. The core (this folder: the
 * invocation, the projection, the sync, the frames and the session store) runs at every place
 * a run runs on, as whatever user that place runs it as; a place's shell (the sandbox's,
 * `../runner.ts`; the device's, PL5) composes it and hands it one of these, so no core module
 * names a directory of its own. The sandbox's is `../sandbox.ts` `SANDBOX`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { EnginePlace } from "../../../contract/src/sandbox";
import type { CliSpec } from "../../../sources/src/schema";
import type { Served } from "../../../sources/src/served";

// Spelled with its `.ts`: the desktop's scripts load this module in Node as it is
// (`desktop/guards/node.test.ts`).
import { type RunnerOnly, safeWrite } from "./fsafe.ts";

/** What of a record says where its CLI is installed, and which install it is. */
export interface Installs {
  readonly id: string;
  readonly cli: Pick<CliSpec, "install">;
}

export interface Layout {
  /**
   * The owner's files, as synced in: the folder the files plane's `/workspace`
   * (`contract/src/paths.ts` `WORKSPACE`) is here, the agents' folders under it.
   */
  readonly workspace: string;
  /**
   * The runner's own state: the engines' stores, their generations and locks, each home's
   * snapshot, and the sessions as last hashed (`session.ts`, `sync.ts`).
   */
  readonly state: string;
  /** Where each run's home is made, one folder a run (`session.ts` `homeOf`). */
  readonly homes: string;
  /**
   * Where each run's own folder is made, for the files its CLI takes only from there
   * (`{system}`, `session.ts` `systemOf`); the agent's hooks' dispatcher is handed its run's
   * (`engine.ts` `dispatcherCommand`, `hooks.ts` `runDir`).
   */
  readonly systems: string;
  /**
   * Whose a run's rule files are (its folder under `systems`, its hooks' files, a shared rule
   * file), by uid: root in the sandbox, so no run's user may change them; on a device the
   * user, whose agent may (ADR-040 decision 8). The dispatcher reads no other's.
   */
  readonly ruleOwner: number;
  /** The sync agent's own folder: the sessions a resume fetches in and a run stages out. */
  readonly sync: string;
  /**
   * Where each agent's scratch is made, one folder an agent (`scratchOf`, below), where
   * its runs clone, install and build: outside `workspace`, so never synced nor counted in the
   * owner's storage, and kept between its runs as a cache. A run is told it (`engine.ts`
   * `SCRATCH_ENV`).
   */
  readonly scratch: string;
  /** The engine's CLI, as this place has it. */
  readonly bin: (record: Served) => string;
  /** The hook program of the runner of `digest`, which a run's hook files start. */
  readonly hookProgram: (digest: string) => string;
  /** The kind of place, by which a record's hook specs are placed (`DevicePlacement`). */
  readonly place: EnginePlace;
  /**
   * How a hook starts Node for the hook program: the runner's own Node in the sandbox; on a
   * device the release's pinned Node, which the runner's starter names.
   */
  readonly node: readonly string[];
  /**
   * The loopback port the place's door forwarder listens on (`forwarder.ts`), where every run's
   * CLI calls its doors. The sandbox's is fixed, so the decide address in the hook file every
   * run shares is the same for every run, and below `net.ipv4.ip_unprivileged_port_start`, so
   * only root may hold it (`../forward.ts`). A device's is 0, the system's choice: one runner
   * holds its forwarder, and each run reads its `origin`.
   */
  readonly doorsPort: number;
}

/**
 * `layout`'s scratch area or its homes, as the folder only the runner reaches it is
 * (`fsafe.ts` `RunnerOnly`): the one maker of one.
 */
export function runnerOnly(layout: Layout, which: "scratch" | "homes"): RunnerOnly {
  return layout[which] as RunnerOnly;
}

/** `agent`'s scratch at the place (`Layout.scratch`), which each of its runs works in. */
export function scratchOf(layout: Layout, agent: string): string {
  return `${layout.scratch}/${agent}`;
}

/**
 * An engine's CLI as a place installs its record's pinned package under `root`, one folder
 * an engine (`<root>/<id>`): an npm package's `bin` in its `node_modules/.bin`, any other's in
 * its `bin`. The sandbox's template and the device's install both lay it out so.
 */
export function engineBin(root: string, record: Installs): string {
  const install = record.cli.install;
  return install.manager === "npm"
    ? `${root}/${record.id}/node_modules/.bin/${install.bin}`
    : `${root}/${record.id}/bin/${install.bin}`;
}

/**
 * The mark of an engine's install, in its folder (`<root>/<id>/.installed`): the record's whole
 * install, written last by every install of its lock (`install.ts` `installEngine`), so an
 * install of another pin, or a half one, is not this record's.
 */
const MARKER = ".installed";

/** The marker's text: the record's whole install, so any change to it is another install. */
function markerOf(record: Installs): string {
  return `${JSON.stringify(record.cli.install)}\n`;
}

/** The marker of `record`'s install written in `dir`, its engine's folder, last of all. */
export function markInstalled(dir: string, record: Installs): void {
  safeWrite(dir, join(dir, MARKER), new TextEncoder().encode(markerOf(record)), 0o644);
}

/** Whether `record`'s CLI is installed under `engines` as its record pins it now. */
export function installedAt(engines: string, record: Installs): boolean {
  try {
    return readFileSync(join(engines, record.id, MARKER), "utf8") === markerOf(record);
  } catch {
    return false;
  }
}

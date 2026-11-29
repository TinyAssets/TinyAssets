/**
 * Where a place keeps what the runner's core reads and writes. The core (this folder: the
 * invocation, the projection, the sync, the frames and the session store) runs at every place
 * a run runs on, as whatever user that place runs it as; a place's shell (the sandbox's,
 * `../runner.ts`; the device's, PL5) composes it and hands it one of these, so no core module
 * names a directory of its own. The sandbox's is `../sandbox.ts` `SANDBOX`.
 */
import type { Served } from "../../../sources/src/served";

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
   * (`{system}`, `session.ts` `systemOf`); the agent's hooks' dispatcher finds its run's among
   * them (`engine.ts` `dispatcherCommand`).
   */
  readonly systems: string;
  /** The sync agent's own folder: the sessions a resume fetches in and a run stages out. */
  readonly sync: string;
  /** The engine's CLI, as this place has it. */
  readonly bin: (record: Served) => string;
  /** The hook program of the runner of `digest`, which a run's hook files start. */
  readonly hookProgram: (digest: string) => string;
}

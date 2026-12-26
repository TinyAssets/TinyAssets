/**
 * The device runner's hook program (`layout.ts` `hookProgramAt`): the commands a run's CLI runs
 * on its decided calls and its agent's hook events, the decide helper (`core/decide.ts`) and
 * the dispatcher (`core/hooks.ts`), by the core's `hookMain` as the sandbox's `hook-entry.ts`
 * runs them, built into the runner's bundle as CommonJS (`build/runner.mjs`) and written by
 * the runner before each start. It finds the runs' folder from its own path (`systemsOf`),
 * never from the CLI's environment, whose `HOME` is the engine's home; its rule owner is the
 * user it runs as.
 */
import { hookMain } from "../../sandbox/runner/core/hook-main.ts";

import { systemsOf } from "./layout.ts";

hookMain({ systems: systemsOf(__filename), ruleOwner: process.getuid!() }, "ta-device");

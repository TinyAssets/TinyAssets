/**
 * The device runner's hook program (`layout.ts` `hookProgramAt`): the commands a run's CLI runs
 * on its decided calls and its agent's hook events, the decide helper (`core/decide.ts`) and
 * the dispatcher (`core/hooks.ts`), as the sandbox's `hook-entry.ts` runs them, built into the
 * runner's bundle as CommonJS (`build/runner.mjs`) and written by the runner before each start.
 * It finds the runs' folder from its own path (`systemsOf`), never from the CLI's environment,
 * whose `HOME` is the engine's home; its rule owner is the user it runs as.
 */
import { decideCommand } from "../../sandbox/runner/core/decide.ts";
import { hooksCommand } from "../../sandbox/runner/core/hooks.ts";
import { COMMAND, EXIT, type HookCommand } from "../../sandbox/runner/protocol.ts";

import { systemsOf } from "./layout.ts";

const LAYOUT = Object.freeze({ systems: systemsOf(__filename), ruleOwner: process.getuid!() });

const HANDLERS: { readonly [C in HookCommand]: (args: readonly string[]) => Promise<number> } = {
  [COMMAND.decide]: (args) => decideCommand(args, process.env, process.stdin, process.stdout,
                                            process.stderr),
  [COMMAND.hooks]: (args) => hooksCommand(args, LAYOUT, process.env, process.stdin,
                                          process.stdout, process.stderr),
};

const [command, ...args] = process.argv.slice(2);
if (command === undefined || !Object.hasOwn(HANDLERS, command)) {
  process.stderr.write(`ta-device: no hook command ${String(command)}\n`);
  process.exit(EXIT.usage);
}
HANDLERS[command as HookCommand](args).then((code) => process.exit(code), (error: unknown) => {
  process.stderr.write(`ta-device: ${String(error)}\n`);
  process.exit(1);
});

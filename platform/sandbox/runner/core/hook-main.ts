/**
 * The hook program's body, the sandbox's (`runner/hook-entry.ts`) and the device's
 * (`desktop/runner/hook-entry.ts`) alike: the commands a run's CLI runs on its decided calls
 * and its agent's hook events (`HOOK_COMMANDS`), the decide helper (`decide.ts`) and the
 * agent's hooks' dispatcher (`hooks.ts`), at the place's `layout`, `name` on its refusals.
 */
import { COMMAND, EXIT, type HookCommand } from "../protocol";

import { decideCommand } from "./decide";
import { exitDrained } from "./exit";
import { hooksCommand } from "./hooks";
import type { Layout } from "./layout";

export function hookMain(layout: Pick<Layout, "systems" | "ruleOwner">, name: string): void {
  const handlers: { readonly [C in HookCommand]: (args: readonly string[]) => Promise<number> } = {
    [COMMAND.decide]: (args) => decideCommand(args, process.env, process.stdin, process.stdout,
                                              process.stderr),
    [COMMAND.hooks]: (args) => hooksCommand(args, layout, process.env, process.stdin,
                                            process.stdout, process.stderr),
  };
  const [command, ...args] = process.argv.slice(2);
  if (command === undefined || !Object.hasOwn(handlers, command)) {
    process.stderr.write(`${name}: no hook command ${String(command)}\n`);
    exitDrained(EXIT.usage);
    return;
  }
  handlers[command as HookCommand](args).then(exitDrained, (error: unknown) => {
    process.stderr.write(`${name}: ${String(error)}\n`);
    exitDrained(1);
  });
}

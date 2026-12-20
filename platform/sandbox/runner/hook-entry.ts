/**
 * The sandbox runner's hook program (`protocol.ts` `hookProgram`): the commands a run's CLI
 * runs on its events and calls (`HOOK_COMMANDS`), the hook helper (`core/decide.ts`) and the
 * agent's hooks' dispatcher (`core/hooks.ts`) at the sandbox's layout (`sandbox.ts`), by the
 * core's `hookMain` as the device's runs them, as an entry of their own, so each hooked event
 * and decided call starts only what those two use, not the whole runner. The runner's build
 * makes it a CommonJS file (`build/bundle.mjs`), which Node starts without its ES module
 * loader, and builds it into the runner's own bytes, which write it beside the runner at each
 * run's start (`runner.ts` `writeHookProgram`): the digest that names the runner names this
 * program too.
 */
import { hookMain } from "./core/hook-main";
import { SANDBOX } from "./sandbox";

hookMain(SANDBOX, "ta-runner");

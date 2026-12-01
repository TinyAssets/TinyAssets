/**
 * The privileged helper's service entry (`helper.ts`), as its system's service manager starts
 * it (systemd's `tinyassets-helper.service`, launchd's `io.tinyassets.helper`, the
 * installer's): from the install, as root, serving each user the install registered until it is
 * stopped.
 */
import { accountOf, installSystem } from "../install/system.ts";

import { Helper } from "./helper.ts";

if (process.getuid?.() !== 0) {
  console.error("the TinyAssets helper runs as root, from its service");
  process.exit(1);
}
const system = installSystem();
const helper = new Helper({ root: system.root, state: system.state, run: system.run,
                            account: (uid) => accountOf(system, uid) });
await helper.listen();
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    void helper.close().then(() => process.exit(0));
  });
}

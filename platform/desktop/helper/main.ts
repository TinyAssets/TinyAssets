/**
 * The privileged helper's service entry (`helper.ts`), as systemd starts it
 * (`tinyassets-helper.service`, the installer's): from the install, as root, serving each
 * user the install registered until it is stopped.
 */
import { HELPER_STATE } from "../../contract/src/device.ts";
import { INSTALL_ROOT } from "../install/proof.ts";

import { Helper, passwdAccount } from "./helper.ts";
import { HELPER_RUN } from "./paths.ts";

if (process.getuid?.() !== 0) {
  console.error("the TinyAssets helper runs as root, from its service");
  process.exit(1);
}
const helper = new Helper({ root: INSTALL_ROOT.linux, state: HELPER_STATE, run: HELPER_RUN,
                            account: passwdAccount });
await helper.listen();
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    void helper.close().then(() => process.exit(0));
  });
}

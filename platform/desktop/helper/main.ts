/**
 * The privileged helper's service entry (`helper.ts`), as its system's service manager starts
 * it (systemd's `tinyassets-helper.service`, launchd's `io.tinyassets.helper`, the
 * installer's, or the service bundle's `SMAppService` daemon): from the install, as root, serving
 * each user the install registered until it is stopped; on a Developer ID install, only the app
 * its Team ID signs (`peer.ts`).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { type Manifest, MANIFEST, signingOf } from "../install/proof.ts";
import {
  accountOf, clientRequirement, installSystem, serviceTool,
} from "../install/system.ts";

import { Helper } from "./helper.ts";
import { signedClient } from "./peer.ts";

if (process.getuid?.() !== 0) {
  console.error("the TinyAssets helper runs as root, from its service");
  process.exit(1);
}
const system = installSystem();
// How the install it runs from is signed, from its root-owned manifest.
const signing = signingOf(JSON.parse(readFileSync(join(system.root, MANIFEST), "utf8")) as
  Manifest);
const helper = new Helper({
  root: system.root, state: system.state, run: system.run,
  account: (uid) => accountOf(system, uid),
  ...signing.kind === "developer-id"
    ? { client: signedClient(serviceTool(system.root), clientRequirement(signing.team!)) } : {},
});
await helper.listen();
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    void helper.close().then(() => process.exit(0));
  });
}

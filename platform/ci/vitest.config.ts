import { join } from "node:path";

import { defineConfig } from "vitest/config";

import { keyring } from "./fixtures";
import { control, gate, methodsOf, ownerGate } from "./gate";
import { PLATFORM } from "./paths";
import { project } from "./project";
import { auxiliary, workerConfig } from "./workers";

const CI = join(PLATFORM, "ci");
const OWNER = join(PLATFORM, "owner");
const FILES = join(PLATFORM, "files");
/** The gates in front of the files Worker and of the owner's objects. */
const FILES_GATE = "files-gate";
const OWNER_GATE = "owner-gate";

export default defineConfig({
  test: {
    projects: [
      // The repository's own gates that outlive the Python suite: the platform's CI legs,
      // the test-timeout ban, the production-environment rule and the guard kit's own
      // invariants. Static, in Node.
      project("ci", "guards"),
      // The Worker kit's own Workers, in workerd: the owner and files Workers bundled from
      // their real entries (`auxiliary`), with no test class of theirs, and a gate in front
      // of each (`gate.ts`). OWNER is the owner gate, bound by `scriptName` as the doors'
      // config binds the owner, and REAL_OWNER the owner Worker itself; FILES is the files
      // gate, which the owner's own FILES binding reaches too, and REAL_FILES the files
      // Worker itself. The gates' `Control` entrypoints are the test Worker's alone. Every
      // other binding is the owner's config's own (`auxiliary`), so its gateway, codemode and
      // sandbox Workers run beside it, each with the secret its config requires; these tests
      // call none of them. The test Worker is the kit's own (`test/own-worker.ts`), its one
      // object OWN, reached as the pool reaches every workspace's (`test/resolve-once.test.ts`).
      project("ci", "workerd", {
        pool: async () => ({
          main: join(CI, "test", "own-worker.ts"),
          miniflare: {
            compatibilityDate: workerConfig(OWNER).compatibility_date,
            compatibilityFlags: ["nodejs_compat"],
            durableObjects: {
              OWN: { className: "Own", useSQLite: true },
              OWNER: { className: "OwnerDO", scriptName: OWNER_GATE, useSQLite: true },
              REAL_OWNER: { className: "OwnerDO", scriptName: workerConfig(OWNER).name,
                            useSQLite: true },
            },
            serviceBindings: {
              FILES: FILES_GATE, REAL_FILES: workerConfig(FILES).name,
              FILES_GATE: control(FILES_GATE), OWNER_GATE: control(OWNER_GATE),
            },
            workers: [
              await auxiliary(OWNER, {
                bindings: { ROUTING_KEYRING: keyring() },
                serviceBindings: { FILES: FILES_GATE },
              }),
              await auxiliary(FILES, { bindings: { FILES_KEYRING: keyring() } }),
              await auxiliary(join(PLATFORM, "gateway"), {
                bindings: { GATEWAY_KEYRING: keyring() } }),
              await auxiliary(join(PLATFORM, "codemode"), {}),
              await auxiliary(join(PLATFORM, "sandbox"), {
                bindings: { E2B_API_KEY: "e2b_unused_in_kit_tests" } }),
              gate(FILES_GATE, methodsOf(join(PLATFORM, "contract", "src", "files.ts"),
                                           "ChunkStore"), { worker: FILES }),
              ownerGate(OWNER_GATE),
            ],
          },
        }),
      }),
    ],
  },
});

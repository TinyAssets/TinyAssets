import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

import { keyring } from "../ci/fixtures";
import { PLATFORM } from "../ci/paths";
import { project } from "../ci/project";
import { auxiliary, workerConfig } from "../ci/workers";

const POSTMASTER = dirname(fileURLToPath(import.meta.url));
const OWNER = join(PLATFORM, "owner");

/** The owner directory's namespace as the Worker at `dir` binds it, by its config's id. */
function directoryOf(dir: string): string {
  const kv = workerConfig(dir).kv_namespaces?.find((each) => each.binding === "DIRECTORY");
  if (kv === undefined) {
    throw new Error(`${dir} binds no DIRECTORY`);
  }
  return kv.id;
}

// The postmaster Worker, in workerd: the Worker bundled from its own config as a deploy bundles
// it, consuming its queue as deployed, beside the real owner Worker, whose own config produces
// to that queue and which the postmaster's `OWNER` binding names by `script_name`. OWNER, the
// owner's objects bound to the test alone, admits each test's owners, starts their acts and
// reads what a call left. DIRECTORY, the owner directory the postmaster reads, is its own
// config's namespace, bound to the test too, which records the owners the doors would have
// (`contract/src/owner-record.ts`). Every other binding is the owner's config's own (`auxiliary`), so
// its files, gateway, codemode and sandbox Workers run beside it, each with the secret its
// config requires; these tests call none of them. And its static guards.
export default defineConfig({
  test: {
    projects: [
      project("postmaster", "workerd", {
        pool: async () => ({
          miniflare: {
            compatibilityDate: workerConfig(POSTMASTER).compatibility_date,
            compatibilityFlags: ["nodejs_compat"],
            durableObjects: {
              OWNER: { className: "OwnerDO", scriptName: workerConfig(OWNER).name,
                       useSQLite: true },
            },
            kvNamespaces: { DIRECTORY: directoryOf(POSTMASTER) },
            workers: [
              await auxiliary(POSTMASTER, {}),
              await auxiliary(OWNER, { bindings: { ROUTING_KEYRING: keyring() } }),
              await auxiliary(join(PLATFORM, "files"), {
                bindings: { FILES_KEYRING: keyring() } }),
              await auxiliary(join(PLATFORM, "gateway"), {
                bindings: { GATEWAY_KEYRING: keyring() } }),
              await auxiliary(join(PLATFORM, "codemode"), {}),
              await auxiliary(join(PLATFORM, "sandbox"), {
                bindings: { E2B_API_KEY: "e2b_unused_in_postmaster_tests" } }),
            ],
          },
        }),
      }),
      project("postmaster", "guards"),
    ],
  },
});

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

import { keyring } from "../ci/fixtures";
import { PLATFORM } from "../ci/paths";
import { project } from "../ci/project";
import { auxiliary, workerConfig } from "../ci/workers";

const POSTMASTER = dirname(fileURLToPath(import.meta.url));
const OWNER = join(PLATFORM, "owner");

// The postmaster Worker's own door, in workerd: the Worker bundled from its own config as a
// deploy bundles it, reached as a sender's object will reach it, by its default entrypoint
// (`POSTMASTER`), its own `OWNER` binding naming the real owner Worker beside it by
// `script_name`. OWNER, the owner's objects bound to the test alone, admits each test's owners
// and reads what a call left. Every other binding is the owner's config's own (`auxiliary`),
// so its files, gateway, codemode and sandbox Workers run beside it, each with the secret its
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
            serviceBindings: { POSTMASTER: workerConfig(POSTMASTER).name },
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

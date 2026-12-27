/**
 * The import layers: every script under `platform/` and `scripts/` is in exactly one layer, by
 * its path, and each layer names what it may import. This file is data; the checker is
 * `imports.ts`'s `layerProblems`, which `ci/guards/isolation.test.ts` holds over every file,
 * with what each workspace still owes (`owed.ts`) the only exceptions.
 *
 * Patterns are paths from the repository root:
 * - `*` is any part of one name, `**` any folders (none included), `{a,b}` either;
 * - `<worker>` is a Worker's folder (one holding a `wrangler.jsonc`) and `<ws>` any
 *   workspace's (a folder of `platform/`). In `may`, `<ws>` is the importing file's own
 *   workspace, and so is `<worker>` in a layer whose files are named by it; elsewhere
 *   `<worker>` is any Worker's;
 * - `!` before a pattern takes out what the patterns before it took in. The last pattern that
 *   matches a path decides.
 *
 * An import is any way one module names another: an import or re-export (type ones too), a
 * type imported by path, `import()`, `require()` (under any name), a test's module mock and a
 * `/// <reference>` by path. A relative one is held to `may` by the path it lands on, and so
 * is one that names a workspace by its package (`@tinyassets/owner/src/x`). Any other is held
 * to `packages`, which every layer states: the ones it names, or, for a layer that ships
 * nothing on its own, any package (`Unlisted`, with its reason), and nothing that names a place
 * another way (an absolute path, a URL, a `#` name). In a layer whose files are named by
 * `<worker>`, each Worker's files may import, too, what its entry in `also` names.
 * The lists are exact: each package a layer lists, its files import (the name or a subpath);
 * each path of its own `may` but each whole shared list it spreads (`SHARED`), they land on;
 * and each key of `also` is a Worker, whose files import each package and path it names that
 * their layer does not already allow.
 * A module a workflow's step names inline (`node -e "import … from './…'"`) is checked as its
 * own layer, `INLINE`.
 *
 * The cutover layer lies over the table, read from the cutover's manifest (`cutover.ts`): what
 * the manifest deletes may import itself whatever its layer says, and nothing that stays
 * imports it but the imports the manifest names.
 *
 * Over every layer, a module the table names a sole importer for (`SOLE_IMPORTERS`) is
 * imported by those files alone, whatever any layer allows; and a layer that loads `eager`
 * loads every module by name at its top, never by `import()` or `require()` at run time.
 */

/**
 * A layer's packages left unlisted, and why: it ships nothing on its own (a test, a guard, a
 * tool), so it may import any package.
 */
export interface Unlisted {
  readonly unlisted: string;
}

/** What more one Worker's files may import than their layer's `may` and `packages` allow. */
export interface WorkerAlso {
  /** By the path an import lands on. */
  readonly may?: readonly string[];
  /** The specifiers other than a path, each a name and its subpaths. */
  readonly packages?: readonly string[];
}

export interface Layer {
  /** What the layer is, as a problem names it. */
  readonly name: string;
  /** Its files. */
  readonly files: readonly string[];
  /** What it may import, by the path an import lands on. */
  readonly may: readonly string[];
  /** What more one Worker's files may import, by that Worker's folder. */
  readonly also?: Readonly<Record<string, WorkerAlso>>;
  /**
   * The only specifiers other than a path it may import (a package, a runtime module, an
   * absolute path), each a name and its subpaths; or `Unlisted`.
   */
  readonly packages: readonly string[] | Unlisted;
  /** It may import a module named at run time: a guard or a tool loading what it reads. */
  readonly computed?: boolean;
  /**
   * It may import, too, whatever its own workspace's other layers may: a test drives its
   * subject with the subject's own inputs.
   */
  readonly inherits?: boolean;
  /** It loads no module at run time (`import()`, `require()`): what it runs, it imports. */
  readonly eager?: boolean;
  /**
   * Of a module it may import, by its path, the only names it may take from it. Any way of
   * naming that module that takes every name (a default or namespace import, `export *`,
   * `import x = require()`, `import()`, `require()`, a type imported by path) is refused.
   */
  readonly names?: Readonly<Record<string, readonly string[]>>;
}

/**
 * The modules only the files named may import, by any way an import is made, a type one and
 * a test's or a memory leg's included. The widenings' proofs' mint (`owner/src/proof-mint.ts`):
 * the runner mints with it (`owner-do.ts`), and the proofs' check reads its brand (`door.ts`),
 * a private field that only the mint's class body can read.
 */
export const SOLE_IMPORTERS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  "platform/owner/src/proof-mint.ts":
    Object.freeze(["platform/owner/src/owner-do.ts", "platform/owner/src/door.ts"]),
});

/** The contract: its modules and its data files. */
const CONTRACT = Object.freeze(["platform/contract/src/**", "platform/contract/*.json"]);
/** The source records, a contract module beside their files, and the engines' locks. */
const SOURCES = Object.freeze(["platform/sources/src/**", "platform/sources/records/*.json",
                               "platform/sources/locks/*/package-lock.json"]);
/** A workspace's tests, in its `test/` folders or named `*.test.*`, wherever they sit. */
const NOT_TESTS = Object.freeze(["!**/test/**", "!**/*.test.*"]);

/** What a workspace's tests and guards may import, beside what its own layers may. */
const TESTS_MAY = Object.freeze(["platform/<ws>/**", "platform/contract/**", "platform/sources/**",
                                 "platform/ci/**", "!platform/ci/guards/**"]);

/**
 * The lists above, which many layers share: each names more than any one layer imports, by
 * design, so a layer's own `may` is held exact but for each whole one of these it holds.
 */
export const SHARED: readonly (readonly string[])[] =
  Object.freeze([CONTRACT, SOURCES, NOT_TESTS, TESTS_MAY]);

/**
 * How our Node commands end, once their output is written (`runner-exit-drained.md`): of the
 * runner's core, the one module that imports nothing, which the deploy kit, the ci kit and the
 * memory legs may import without the rest of the core (`ci-exit-drained.md`).
 */
export const DRAINED_EXIT = "platform/sandbox/runner/core/exit.ts";

export const LAYERS: readonly Layer[] = Object.freeze([
  {
    name: "the contract",
    files: ["platform/contract/src/**", ...NOT_TESTS],
    may: [...CONTRACT, ...NOT_TESTS],
    packages: ["node:crypto"],
  },
  {
    name: "the source records",
    files: ["platform/sources/src/**", ...NOT_TESTS],
    may: [...SOURCES, ...CONTRACT, ...NOT_TESTS],
    packages: [],
  },
  {
    // A Worker's own data beside its config (`doors/shared-apps.json`) and its build's
    // output (the sandbox's runner in `dist/`, imported as data) are its own folder's.
    // A Worker loads nothing at run time: a module its source could load by `import()` (the
    // owner's runner, its proofs' mint) would reach what its imports do not show.
    name: "a Worker's source",
    files: ["platform/<worker>/src/**", "!platform/owner/src/index.ts", ...NOT_TESTS],
    eager: true,
    // The owner object's module is its entry's alone (`index.ts`): every other owner module
    // is handed what it reaches by the object (`<Module>DoorNeeds`, `LauncherNeeds`).
    may: ["platform/<worker>/src/**", "!platform/owner/src/owner-do.ts",
          "platform/<worker>/*.json", "platform/<worker>/dist/**", ...CONTRACT, ...SOURCES,
          ...NOT_TESTS],
    // Of packages, what wrangler bundles into each Worker, by name and their subpaths: here
    // only those every Worker imports (none today), and each Worker's own in `also`, so no
    // package reaches a Worker that does not bundle it.
    packages: [],
    also: {
      codemode: { packages: ["@earendil-works/pi-codemode", "cloudflare:workers"] },
      doors: { packages: ["@cloudflare/workers-oauth-provider", "@modelcontextprotocol/server",
                          "node:crypto"] },
      files: { packages: ["cloudflare:workers"] },
      gateway: { packages: ["@earendil-works/pi-ai", "cloudflare:workers"] },
      owner: { may: ["platform/starter/starter.json"],
               packages: ["@earendil-works/pi-ai", "@earendil-works/pi-codemode", "agents",
                          "cloudflare:workers", "node:buffer", "node:crypto"] },
      // The Worker↔runner wire: the Worker writes the documents the runner reads. E2B's
      // transport and a bundle's install, never the tools' calls (`admin.ts`). Its objects'
      // migration locks, which a new object is born from (`migrate`).
      sandbox: { may: ["platform/sandbox/runner/protocol.ts",
                       "platform/sandbox/e2b/{transport,install}.ts",
                       "platform/sandbox/migrations/*.json"],
                 packages: ["cloudflare:workers"] },
    },
  },
  {
    // The owner Worker's entry: its one importer of the object's module.
    name: "the owner Worker's entry",
    files: ["platform/owner/src/index.ts"],
    eager: true,
    may: ["platform/owner/src/**", ...CONTRACT, ...SOURCES, ...NOT_TESTS],
    packages: [],
  },
  {
    // The owner app's pages, run in the browser: they import one another by the path the
    // doors serve them at (`doors/src/pages.ts`), and type what the owner surface answers by
    // the doors' routes (`src/app.ts` `AppAnswer`, in JSDoc, which no browser loads).
    name: "the owner app's pages",
    files: ["platform/doors/app/**", ...NOT_TESTS],
    may: ["platform/doors/src/app.ts"],
    packages: ["/app/static"],
  },
  {
    // The desktop app, run by Electron: its main process and its window's own page. It reaches
    // the doors only over the network, by the contract's public identity, on the link the
    // device's runner holds under the helper too (on Chromium's network here), and the helper
    // only at its socket. Of the install, only the release page it opens (`device-root-install.md`
    // §13), and which system's install this is (where its helper's socket and key's file are):
    // it never installs from its own files. Of the runner's layout, only its data folder, which
    // holds the app's own data too (`userData`), so one name decides both
    // (`desktop-release.md`); of the runner itself, only the owner's asks it takes (`Ask`),
    // how long its stop may take before it is killed (`END_MS`, `desktop-quit-settles.md`), and
    // its one-at-a-time order (`Serial`), which orders a kept file's writes and the pairing's
    // record (`pairing-store-order.md`).
    // Of the install's environments, only the PATH its runner runs on,
    // which the helper sets alike (`device-node.md`). Of the source records, only an engine's
    // sign-in page as its record pins it, which it checks again before the owner's browser
    // opens it, and a refusal's words (`device-signin.md`). Of the runner's folders, only which
    // folder may be granted, against TinyAssets' own paths, asked as the owner picks one and
    // again by each run as it starts (`desktop-folders.md`). On a Mac, it runs the protected
    // copy's service tool as the owner (`node:child_process`), the one way to register the
    // helper's daemon and ask for its approval, which `SMAppService` takes only from the
    // service's own bundle (`device-install-macos-signed.md`).
    name: "the desktop app",
    files: ["platform/desktop/app/**", ...NOT_TESTS],
    may: ["platform/desktop/app/**", "platform/desktop/runner/link.ts",
          "platform/desktop/runner/layout.ts", "platform/desktop/runner/device.ts",
          "platform/desktop/runner/stop.ts", "platform/desktop/runner/folders.ts",
          "platform/desktop/runner/serial.ts", "platform/desktop/helper/paths.ts",
          "platform/desktop/install/release.ts", "platform/desktop/install/system.ts",
          "platform/desktop/install/env.ts", "platform/sources/src/signin.ts",
          "platform/sources/src/served.ts", ...CONTRACT, ...NOT_TESTS],
    names: { "platform/desktop/runner/layout.ts": ["cacheFolder", "dataFolder", "deviceLayout",
                                                   "DeviceLayout", "deviceSystem"],
             "platform/desktop/runner/device.ts": ["Ask"],
             "platform/desktop/runner/stop.ts": ["END_MS"],
             "platform/desktop/runner/serial.ts": ["Serial"],
             "platform/desktop/runner/folders.ts": ["grantRefused", "OwnPaths", "ownPaths",
                                                    "runnerOwn"],
             "platform/desktop/install/release.ts": ["RELEASES_PAGE"],
             "platform/desktop/install/system.ts": ["DEVICE_OS", "InstallSystem", "serviceTool",
                                                    "systemOf"],
             "platform/desktop/install/env.ts": ["runnerPath"],
             "platform/sources/src/signin.ts": ["SIGNIN_REFUSALS", "signinShape"],
             "platform/sources/src/served.ts": ["servedRecord"] },
    packages: ["electron", "node:child_process", "node:crypto", "node:events", "node:fs",
               "node:http", "node:net", "node:os", "node:path", "node:url"],
  },
  {
    // The device's protected install and its helper, run as root from the install
    // (`device-root-install.md`): the install's proof, its installer, and the helper that keeps
    // the device key, starts the runner as its user, and holds its link and its pipe (the
    // runner's `link.ts` and `relay.ts`), stopping it within the bound the app's host keeps
    // (`stop.ts` `END_MS`). Of the runner's core, only where an engine's entry
    // sits in a layout, the install every place installs an engine by
    // (`engine-install-one.md`), and the kinds of `script` its system table names for a
    // sign-in's terminal (`device-signin.md`). Its
    // release's builder builds the bundles a release carries, by the desktop's build (§13); its
    // checker, which runs where the release is attested, never.
    name: "the device's install and helper",
    files: ["platform/desktop/install/**", "platform/desktop/helper/**", ...NOT_TESTS],
    may: ["platform/desktop/install/**", "platform/desktop/helper/**",
          "platform/desktop/runner/link.ts", "platform/desktop/runner/relay.ts",
          "platform/desktop/runner/stop.ts", "platform/sandbox/runner/core/layout.ts",
          "platform/sandbox/runner/core/install.ts", "platform/sandbox/runner/core/login.ts",
          "platform/desktop/build/runner.mjs", ...CONTRACT, ...SOURCES, ...NOT_TESTS],
    names: { "platform/desktop/runner/stop.ts": ["END_MS"],
             "platform/sandbox/runner/core/layout.ts": ["engineBin"],
             "platform/sandbox/runner/core/install.ts": ["installEngine", "InstallRecord",
                                                         "removedTree"],
             "platform/sandbox/runner/core/login.ts": ["Terminal"],
             "platform/desktop/build/runner.mjs": ["build"] },
    packages: ["@sigstore/bundle", "@sigstore/protobuf-specs", "@sigstore/verify",
               "node:buffer", "node:child_process", "node:crypto", "node:fs", "node:net",
               "node:path", "node:stream", "node:url"],
  },
  {
    // The device's runner, in the desktop app's utility process (`desktop/runner/main.ts`):
    // the runner's core composed at the device's layout, as the sandbox's shell composes it at
    // the sandbox's. It takes the app's frames by message, so never the app's own modules, and
    // never the sandbox's shell (its root, users and envd commands); of the wire, only what
    // the core may take. Of the install's system table, only each system's entries, whose
    // `script` runs a sign-in's terminal (`device-signin.md`); of its environments, only the
    // PATH a runner runs on, which an engine's install checks its CLI on (`device-node.md`).
    // Of packages, Electron (its
    // `net.fetch`, the app's network it sends by) and Node's own modules, never the sandbox's
    // sender's undici.
    name: "the device's runner",
    files: ["platform/desktop/runner/**", ...NOT_TESTS],
    may: ["platform/desktop/runner/**", "platform/sandbox/runner/core/**",
          "platform/sandbox/runner/protocol.ts", "platform/desktop/install/system.ts",
          "platform/desktop/install/env.ts", ...CONTRACT, ...SOURCES, ...NOT_TESTS],
    names: { "platform/sandbox/runner/protocol.ts": ["COMMAND_MS", "StartDoc"],
             "platform/desktop/install/system.ts": ["SYSTEMS", "keychainPlist"],
             "platform/desktop/install/env.ts": ["runnerPath"] },
    packages: ["electron", "node:child_process", "node:crypto", "node:events", "node:fs",
               "node:net", "node:os", "node:path", "node:stream"],
  },
  {
    // The device runner's bundle, by the workspace's esbuild, from its entry named by path;
    // and the Mac app, staged, packaged and its fuses set by the pinned packager, then signed
    // by `codesign` and zipped by `ditto` (`desktop-release.md`). Of the app, only where its
    // runner's bundle, its SHA-256 and its Node sit; of the release, only the systems the app is
    // built for and their zips' names; of the install, its pinned Node, fetched and checked, and
    // the entitlements that Node is signed with (`device-node.md`). On macOS's signed path
    // (`device-install-macos-signed.md`), the service bundle: its names, its daemon's plist,
    // the install's paths its tool is built with, and the Team ID's shape; the names of each
    // Mac's code in a release, its signing record and its installer package, which holds the
    // release's installer and is signed only by the team the built release's manifest names.
    name: "the desktop's build",
    files: ["platform/desktop/build/**", ...NOT_TESTS],
    may: ["platform/desktop/build/**", "platform/desktop/app/runner-bundle.ts",
          "platform/desktop/install/release.ts", "platform/desktop/install/runtime.ts",
          "platform/desktop/install/system.ts", "platform/desktop/install/proof.ts",
          ...NOT_TESTS],
    names: { "platform/desktop/app/runner-bundle.ts": ["APP_NODE", "digestOf", "RUNNER_BUNDLE",
                                                       "TREE_NODE"],
             "platform/desktop/install/release.ts": ["APP_SYSTEMS", "appFile", "INSTALL_PKG",
                                                     "INSTALLER_SCRIPT", "macFiles",
                                                     "RELEASE_JSON", "releaseOf",
                                                     "signedRecord"],
             "platform/desktop/install/proof.ts": ["PROVEN"],
             "platform/desktop/install/runtime.ts": ["NODE_RELEASE", "nodeSystem",
                                                     "nodeTarball", "pinnedNodeTarball"],
             "platform/desktop/install/system.ts": ["APP_BUNDLE_ID", "DAEMON_LABEL",
                                                    "entitlementsPlist", "RUNTIME_ENTITLEMENTS",
                                                    "SERVICE", "SERVICE_TOOL", "serviceDaemon",
                                                    "SYSTEMS", "TEAM_ID"] },
    packages: ["@electron/fuses", "@electron/packager", "electron", "esbuild",
               "node:child_process", "node:crypto", "node:fs", "node:module", "node:os",
               "node:path", "node:url"],
  },
  {
    // What every place a run runs on runs (`core/layout.ts`), as whatever user it gives: never
    // its shell (the sandbox's root, users, `lockDown` and envd commands), and of the wire
    // only the documents and verbs any place's runner reads, never the sandbox's root-only
    // paths beside them (`STATE_DIR`, `INBOX`, `RUNNERS` and the rest). Of packages, only
    // Node's own modules, never one a place's shell brings, such as the sandbox's sender's
    // undici (`runner/send.ts`).
    name: "the runner's core",
    files: ["platform/sandbox/runner/core/**", ...NOT_TESTS],
    may: ["platform/sandbox/runner/core/**", "platform/sandbox/runner/protocol.ts", ...CONTRACT,
          ...SOURCES, ...NOT_TESTS],
    names: { "platform/sandbox/runner/protocol.ts": ["COMMAND", "COMMAND_MS", "EXIT",
                                                     "HookCommand", "StartDoc", "DocHook",
                                                     "DocMcpServer"] },
    packages: ["node:child_process", "node:crypto", "node:fs", "node:http", "node:net",
               "node:path", "node:sqlite", "node:stream", "node:zlib"],
  },
  {
    // The sandbox's shell, bundled into the runner the Worker ships. Of packages, Node's own
    // modules and the sandbox's sender's undici (`send.ts`) alone.
    name: "the runner",
    files: ["platform/sandbox/runner/**", "!platform/sandbox/runner/core/**",
            "!platform/sandbox/runner/{probes,route,door-probe,egress-probe}.ts", ...NOT_TESTS],
    may: ["platform/sandbox/runner/**",
          "!platform/sandbox/runner/{probes,route,door-probe,egress-probe}.ts", ...CONTRACT,
          ...SOURCES, ...NOT_TESTS],
    packages: ["node:child_process", "node:fs", "node:net", "node:path", "node:tls", "undici"],
  },
  {
    // The plan names each sealed API's model from the gateway's own catalog, the one the
    // same tree's gateway lists connections by. Of packages, Node's own modules only.
    name: "the probes",
    files: ["platform/sandbox/runner/{probes,route,door-probe,egress-probe}.ts"],
    may: ["platform/sandbox/runner/**", "platform/gateway/src/catalog.ts", ...CONTRACT,
          ...SOURCES, ...NOT_TESTS],
    packages: ["node:child_process", "node:crypto", "node:dgram", "node:dns", "node:fs",
               "node:http", "node:net", "node:path", "node:stream", "node:tls"],
  },
  {
    // E2B's client outside a Worker's runtime: the transport, the tools' calls and a
    // bundle's install, shared by the sandbox Worker, the template and the deploy kit. It
    // runs in workerd and in Node, so it imports no package.
    name: "the E2B client",
    files: ["platform/sandbox/e2b/**", ...NOT_TESTS],
    may: ["platform/sandbox/e2b/**", "platform/sandbox/runner/protocol.ts", ...CONTRACT,
          ...NOT_TESTS],
    packages: [],
  },
  {
    // The pin's one reader (`pair.ts`) reads the sandbox's config by `ci/wrangler.ts`. Of
    // packages, Node's own modules only.
    name: "the template",
    files: ["platform/sandbox/template/**", ...NOT_TESTS],
    may: ["platform/sandbox/template/**", "platform/sandbox/runner/**",
          "platform/sandbox/e2b/**", "platform/ci/wrangler.ts",
          "platform/sandbox/build/bundle.mjs", ...CONTRACT, ...SOURCES, ...NOT_TESTS],
    // Of the sandbox's build, only the image's install of its engines, which it stages.
    names: { "platform/sandbox/build/bundle.mjs": ["engines"] },
    packages: ["node:child_process", "node:crypto", "node:fs", "node:module", "node:os",
               "node:path", "node:url", "node:util"],
  },
  {
    // The sandbox Worker's build (`wrangler.jsonc`'s `build.command`): the runner and
    // the probes, and the template's install of its engines (`image.ts`), by the workspace's
    // esbuild, from entries it names by path, not by import.
    name: "the sandbox's build",
    files: ["platform/sandbox/build/**", ...NOT_TESTS],
    may: [],
    packages: ["esbuild", "node:crypto", "node:fs", "node:module", "node:path", "node:url"],
  },
  {
    // The runner protocols the sandbox speaks are the deploy kit's to read: it holds the
    // owner to their records. The migration locks' kit names the Workers whose locks it runs,
    // from the contract and the wrangler module alone, which the deploy kit may already
    // import. A file at an earlier commit (`ci/history.ts`) is what its plan reads of the
    // versions the stage serves. Its commands end as the runner's do, once their output is
    // written (`runner-exit-drained.md`).
    name: "the deploy kit",
    files: ["platform/deploy/**", "!platform/deploy/guards/**",
            "!platform/deploy/vitest.config.ts", ...NOT_TESTS],
    may: ["platform/deploy/**", "!platform/deploy/guards/**", ...CONTRACT, ...SOURCES,
          "platform/sandbox/e2b/**", "platform/sandbox/template/pair.ts",
          DRAINED_EXIT,
          "platform/ci/{paths,wrangler,history}.ts", "platform/ci/kit/locks.ts",
          "platform/sandbox/runner/{protocol,speaks,runner-speaks}.json",
          ...NOT_TESTS],
    packages: { unlisted: "it runs in CI's deploy jobs and on a host, never shipped" },
  },
  {
    // The starter's package, to count what it seeds, as the owner reads it; and the owner's
    // files plane, bodies and collections, its schema and lock, and its index's ceiling, which
    // the census writes each owner's rows and tree through, so what they take of the index is
    // the object's own measure and never a copy of its charge (`shapes-census.md`).
    name: "the importer",
    files: ["platform/import/**", "!platform/import/guards/**",
            "!platform/import/vitest.config.ts", ...NOT_TESTS],
    may: ["platform/import/**", "!platform/import/guards/**", ...CONTRACT,
          "platform/deploy/cloudflare.ts",
          "platform/owner/src/starter-package.ts",
          "platform/owner/src/{authority,bodies,collections,files,gate,manifest}.ts",
          "platform/owner/src/{schema,storage-full}.ts", "platform/owner/migrations.json",
          ...NOT_TESTS],
    // Node's file system and SQLite: no process, no socket, no package.
    packages: ["node:crypto", "node:fs", "node:os", "node:path", "node:sqlite"],
    names: { "platform/owner/src/authority.ts": ["OWNER"],
             "platform/owner/src/bodies.ts": ["Bodies"],
             "platform/owner/src/collections.ts": ["Collections"],
             "platform/owner/src/files.ts": ["FILE_INDEX_FULL", "Files"],
             "platform/owner/src/gate.ts": ["OwnerStorage"],
             "platform/owner/src/manifest.ts": ["INDEX_BYTES"],
             "platform/owner/src/schema.ts": ["MIGRATIONS"],
             "platform/owner/src/storage-full.ts": ["STORAGE_FULL"] },
  },
  {
    // What the deploy kit and the generators take of the ci kit: where things are, and the
    // Workers' configs as wrangler reads them. Node's own modules and the contract's checks
    // alone, so the deploy kit never loads TypeScript or miniflare.
    name: "the wrangler module",
    files: ["platform/ci/{paths,wrangler}.ts"],
    may: ["platform/ci/paths.ts", "platform/contract/src/checks.ts"],
    packages: ["node:fs", "node:module", "node:path", "node:url"],
  },
  {
    name: "the ci kit",
    files: ["platform/ci/**", "!platform/ci/guards/**", "!platform/ci/{paths,wrangler}.ts"],
    may: ["platform/ci/**", "!platform/ci/guards/**", ...CONTRACT, "platform/deploy/control.json",
          "platform/cutover.json", DRAINED_EXIT],
    computed: true,
    packages: { unlisted: "it runs the tests and checks in CI, never shipped" },
  },
  {
    // They read what they guard as files, or load it by a computed path; they import the kit.
    name: "the ci guards",
    files: ["platform/ci/guards/**"],
    may: ["platform/ci/**", ...CONTRACT],
    computed: true,
    packages: { unlisted: "they are tests, run in CI, never shipped" },
  },
  {
    // A workspace's tools are the scripts at its top but its test configs (d2 §G14, d3 §O6):
    // its generators and builds, run in Node. They take their own workspace, the contract and
    // the records, never the test kit.
    name: "a workspace's tools",
    files: ["platform/<ws>/*.{ts,mts,cts,js,mjs,cjs}", "!platform/{ci,deploy,import}/*",
            "!platform/<ws>/vitest.config.ts", "!platform/sandbox/root-tests.mjs"],
    may: ["platform/<ws>/**", "!platform/<ws>/guards/**", ...CONTRACT, ...SOURCES, ...NOT_TESTS],
    packages: { unlisted: "generators and builds, run at a build, never shipped" },
  },
  {
    // A workspace's test configs and its test runner sit at its top beside its tools.
    name: "a workspace's tests and memory legs",
    files: ["platform/<ws>/vitest.config.ts", "!platform/ci/*",
            "platform/sandbox/root-tests.mjs",
            "platform/<ws>/**/test/**", "platform/<ws>/**/*.test.*",
            "platform/<ws>/memory/**", "!platform/<ws>/guards/**", "!platform/ci/**",
            "!platform/desktop/test/**", "!platform/desktop/runner/**/*.test.*"],
    may: [...TESTS_MAY, DRAINED_EXIT],
    inherits: true,
    packages: { unlisted: "they are tests, never shipped" },
  },
  {
    // The desktop app signs in at the real doors in its test, as the owner's web app's does:
    // the doors in workerd are the doors' own harness.
    name: "the desktop app's tests",
    files: ["platform/desktop/test/**"],
    may: [...TESTS_MAY, "platform/doors/test/e2e-doors.mjs"],
    inherits: true,
    packages: { unlisted: "they are tests, never shipped" },
  },
  {
    // The device's runner syncs on folding disks only a Mac has (`runner/fold.test.ts`),
    // against the sync agent's own stand-in owner, moved there for both disks' tests; its hooks
    // are held to their run's end by the core's tests' own hook (`held.ts`).
    name: "the device runner's tests",
    files: ["platform/desktop/runner/**/*.test.*"],
    may: [...TESTS_MAY, "platform/sandbox/runner/test/{sync-door,held}.ts"],
    inherits: true,
    packages: { unlisted: "they are tests, never shipped" },
  },
  {
    // The importer's guards hold its stage and window to the names the deploy kit writes to
    // the window's facts (`deploy/facts.ts --import`), which the importer itself only reads.
    name: "the importer's guards",
    files: ["platform/import/guards/**"],
    may: [...TESTS_MAY, "platform/deploy/facts.ts"],
    computed: true,
    inherits: true,
    packages: { unlisted: "they are tests, never shipped" },
  },
  {
    // A guard loads what it reads (a page's module, a built bundle) by a computed path.
    name: "a workspace's guards",
    files: ["platform/<ws>/guards/**", "!platform/ci/**", "!platform/import/guards/**"],
    may: TESTS_MAY,
    computed: true,
    inherits: true,
    packages: { unlisted: "they are tests, never shipped" },
  },
  {
    name: "the repository's scripts",
    files: ["scripts/**"],
    may: [],
    computed: true,
    packages: { unlisted: "the repository's own tooling, run by hand or in CI" },
  },
]);

/**
 * A module a workflow's or a composite action's step names inline, however the step runs it:
 * none of the platform's by a path (a workflow reads what it needs from data, or runs a
 * script that is in a layer). The repository's scripts it may load, as two workflows'
 * `github-script` steps do: they hold nothing of the platform's.
 */
export const INLINE: Layer = Object.freeze({
  name: "a workflow's inline module",
  files: [".github/workflows/*.{yml,yaml}", ".github/actions/*/action.{yml,yaml}"],
  may: ["scripts/**"],
  packages: { unlisted: "a workflow step's own module, run in CI, never shipped" },
});

/** The scripts the layers hold: every file with one of these extensions. */
export const SCRIPT = /\.(?:[cm]?[jt]s|tsx|jsx)$/;

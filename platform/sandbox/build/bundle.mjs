// The sandbox Worker's build (`wrangler.jsonc`'s `build.command`): the runner it ships, and the
// template's probes beside it, two ES modules for Node, built with the workspace's own esbuild
// (wrangler's), each from its own entry (`runner/runner.ts`, `runner/probes.ts`) in a build of
// its own, so neither output depends on the other. The probes are given the runner's SHA-256
// (`TA_RUNNER_SHA`), so they run only beside the runner they were built with. The pair the
// deploy looks for names both digests (`template/pair.ts`, which names both files). The
// runner carries its hook program (`TA_HOOK_PROGRAM`), a CommonJS file built first from its
// own entry (`runner/hook-entry.ts`), which the runner writes beside itself. The template's
// install of its engines (`template/engines.ts`) is a bundle of its own too, which the image
// stages (`template/image.ts` imports `engines`, built in its own process), so the image's tag
// follows its bytes and nothing else.
//
//   node sandbox/build/bundle.mjs <runner> <probes>   writes the runner to <runner> and the
//                                                      probes to <probes>
import { createHash } from "node:crypto";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const platform = join(here, "..", "..");
const require = createRequire(join(platform, "package.json"));
const esbuild = require("esbuild");

/** Each bundle's entry. */
const ENTRIES = Object.freeze({ hooks: "sandbox/runner/hook-entry.ts",
                                runner: "sandbox/runner/runner.ts",
                                probes: "sandbox/runner/probes.ts",
                                engines: "sandbox/template/engines.ts" });

/**
 * One bundle's build: the same options for each, `define` the runner's hook program or the
 * probes' runner digest. An ES module but the hook program, which is CommonJS: Node starts
 * one without its ES module loader, about 7 ms sooner on each event and call that runs it.
 */
async function one(root, entry, define, format = "esm") {
  return built(await esbuild.build(options(root, entry, define, format)));
}

/** A bundle's options: one for every build (`one`, `engines`). */
function options(root, entry, define, format = "esm") {
  return {
    entryPoints: [join(root, entry)],
    bundle: true,
    platform: "node",
    target: "node22",
    format,
    // An ES module's `require`, for the CommonJS code it bundles; CommonJS has its own.
    banner: format === "esm" ? { js: "import { createRequire as __ta } from 'node:module'; " +
                                     "const require = __ta(import.meta.url);" } : {},
    legalComments: "none",
    define,
    // Paths in the bundle's comments from the workspace root, whoever runs it, so its digest
    // (the pair's tag) is the same everywhere.
    absWorkingDir: root,
    logLevel: "warning",
    write: false,
    outfile: join(root, "bundle.mjs"),
    metafile: true,
  };
}

/** A build's one output: its bytes, their SHA-256 and the source files it was built from. */
function built(result) {
  const bytes = Buffer.from(result.outputFiles[0].contents);
  return { bytes, sha: createHash("sha256").update(bytes).digest("hex"),
           inputs: Object.keys(result.metafile.inputs).sort() };
}

/**
 * Both bundles of the platform tree at `root` (this one by default), and the hook program the
 * runner carries, in memory: each one's bytes, SHA-256 and the source files it was built from.
 */
export async function build(root = platform) {
  const hooks = await one(root, ENTRIES.hooks, {}, "cjs");
  const runner = await one(root, ENTRIES.runner,
                           { TA_HOOK_PROGRAM: JSON.stringify(hooks.bytes.toString("utf8")) });
  const probes = await one(root, ENTRIES.probes,
                           { TA_RUNNER_SHA: JSON.stringify(runner.sha) });
  return { hooks, runner, probes };
}

/**
 * The template's install of its engines, of the platform tree at `root`, in memory: built at
 * once (esbuild's `buildSync`), so the image's tag, which is no promise, takes it in-process.
 */
export function engines(root = platform) {
  return built(esbuild.buildSync(options(root, ENTRIES.engines, {})));
}

if (process.argv[1] !== undefined
    && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [first, second, ...rest] = process.argv.slice(2);
  if (first === undefined || second === undefined || rest.length > 0) {
    throw new Error("bundle.mjs <runner> <probes>");
  }
  const { runner, probes } = await build();
  for (const [file, bundle] of [[resolve(first), runner], [resolve(second), probes]]) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bundle.bytes);
  }
}

/**
 * The guard kit's and the Worker kit's own invariants (`ci/kit/`, `ci/workers.ts`), held once
 * for every workspace that uses them: every config file is found and no dependency's is,
 * every Worker's every source is what the source guards scan, a config that does not parse
 * fails loudly, a fake is built at its Worker's own date, an auxiliary Worker has a namespace
 * of every class it defines and every binding its config declares, a test's bindings merge
 * into its config's by name, a test pool's own Worker is built the same way with every secret
 * stated by the test, no test's Workers carry a host secret or read a config through the
 * pool, a gate is built from a contract's methods, and a job's own
 * sources are the scripts in its folder. The gate and the auxiliary Workers run in
 * `ci/test/gate.test.ts`.
 */
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { PLATFORM } from "../paths";
import { gate, methodsOf } from "../gate";
import { bucketTypeProblems, type ConfigRules, dateProblems, everyWorkerProblems }
  from "../kit/config";
import { unreachedProblems } from "../kit/imports";
import { ruleLists } from "../kit/owed";
import { configFiles, platformConfigs, scriptsIn, workerSources } from "../kit/sources";
import { configBindings, declaredSecrets, fake, hostSecrets, main, objectBindings, once,
         pool, withChanges, type WorkerConfig, workerConfig } from "../workers";
import { parseWrangler, readWrangler, workerFolders } from "../wrangler";

describe("the guard kit", () => {
  it("lets a Worker name an R2 type only where its rules allow a bucket", async () => {
    const rules = await ruleLists<ConfigRules>("CONFIG");
    expect([...rules].filter(([, each]) => each.buckets !== undefined).map(([worker]) => worker))
      .toEqual(["doors", "files"]);
    expect(bucketTypeProblems(workerSources(), rules)).toEqual([]);
    for (const [path, source] of [["owner/src/probe.ts", "type B = R2Bucket;"],
                                  ["gateway/src/env.ts", "interface E { B: R2ObjectBody }"]] as
                                 const) {
      expect(bucketTypeProblems(new Map([[path, source]]), rules)).toEqual(
        [expect.stringMatching(/ names R2\w+, and its Worker's rules allow no bucket$/)]);
    }
    expect(bucketTypeProblems(new Map([["files/src/a.ts", "type B = R2Bucket;"]]), rules))
      .toEqual([]);
  });

  it("refuses a module a workspace never reaches that is no file: a folder, or no path",
     () => {
    expect(unreachedProblems({
      worker: "postmaster", called: "the postmaster", banned: [],
      unreached: [{ path: "contract/src", reason: "a folder" },
                  { path: "contract/src/filez.ts", reason: "no path" },
                  { path: "contract/src/files.ts", reason: "a file" }],
    })).toEqual(["contract/src, which the postmaster never reaches, is no file",
                 "contract/src/filez.ts, which the postmaster never reaches, is no file"]);
  });

  it("holds every Worker's config to Workers Logs on", () => {
    const configs = platformConfigs();
    expect(configs.size).toBe(workerFolders().length);
    for (const [worker, config] of configs) {
      expect([worker, everyWorkerProblems(config)]).toEqual([worker, []]);
      const { observability: _on, ...off } = config;
      expect(everyWorkerProblems(off)).toEqual(["observability are not set"]);
      expect(everyWorkerProblems({ ...config, observability: { enabled: false } }))
        .toEqual(['observability are not {"enabled":true}']);
    }
  });

  it("holds every Worker at one compatibility date", () => {
    const configs = platformConfigs();
    expect(configs.size).toBe(workerFolders().length);
    expect(dateProblems(configs)).toEqual([]);
    const [name, config] = [...configs][0]!;
    configs.set(name, { ...config, compatibility_date: "2027-01-01" });
    expect(dateProblems(configs)).toEqual([expect.stringMatching(
      new RegExp(`^the Workers' compatibility dates differ: .*${name} 2027-01-01`))]);
  });

  it("finds every wrangler config under a root, in order, and none of a dependency's", () => {
    const root = mkdtempSync(join(tmpdir(), "kit-config-"));
    try {
      mkdirSync(join(root, "src"), { recursive: true });
      mkdirSync(join(root, "node_modules", "dep"), { recursive: true });
      mkdirSync(join(root, ".wrangler", "tmp"), { recursive: true });
      // A dependency's, and wrangler's own local state's, are none of the Worker's.
      for (const path of ["wrangler.jsonc", "wrangler.toml", "src/wrangler.json",
                          "src/wrangler.toml", "node_modules/dep/wrangler.toml",
                          ".wrangler/tmp/wrangler.json"]) {
        writeFileSync(join(root, path), "");
      }
      expect(configFiles(root)).toEqual(["src/wrangler.json", "src/wrangler.toml",
                                         "wrangler.jsonc", "wrangler.toml"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("holds every Worker's every file, a source the source guards scan unless it is data " +
     "(JSON, which a source imports and the guards check by its import's path)", () => {
    const sources = [...workerSources().keys()];
    const workers = readdirSync(PLATFORM, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== "node_modules")
      .map((entry) => entry.name)
      .filter((name) => readdirSync(join(PLATFORM, name)).includes("src"));
    expect(workers).toEqual(expect.arrayContaining(["codemode", "doors", "files", "gateway",
                                                    "owner", "sandbox"]));
    const files = workers.flatMap((worker) =>
      readdirSync(join(PLATFORM, worker, "src"), { recursive: true, encoding: "utf8" })
        .filter((path) => extname(path) !== "")
        .map((path) => `${worker}/src/${path.split("\\").join("/")}`));
    expect([...sources].sort())
      .toEqual(files.filter((path) => extname(path) !== ".json").sort());
  });
});

/**
 * What the entry at `path` exports that workerd cannot serve, which fails the Worker's start:
 * workerd takes every named export of an entry as a handler or an entrypoint, so the entry
 * exports its default and classes alone (a re-export, a class its module declares).
 */
function unservable(path: string): string[] {
  const parsed = (at: string) =>
    ts.createSourceFile(at, readFileSync(at, "utf8"), ts.ScriptTarget.Latest, true);
  const classes = (file: ts.SourceFile) =>
    new Set(file.statements.filter(ts.isClassDeclaration).map((node) => node.name?.text));
  const file = parsed(path);
  return file.statements.flatMap((node): string[] => {
    if (ts.isExportDeclaration(node) && !node.isTypeOnly) {
      const from = node.moduleSpecifier as ts.StringLiteral | undefined;
      const declared = classes(from === undefined ? file
        : parsed(join(dirname(path), `${from.text}.ts`)));
      return node.exportClause !== undefined && ts.isNamedExports(node.exportClause)
        ? node.exportClause.elements.filter((each) => !each.isTypeOnly)
          .map((each) => (each.propertyName ?? each.name).text)
          .filter((name) => !declared.has(name))
        : [node.getText(file)];
    }
    const exported = ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((modifier) =>
      modifier.kind === ts.SyntaxKind.ExportKeyword) === true;
    return exported && !ts.isClassDeclaration(node) && !ts.isInterfaceDeclaration(node)
      && !ts.isTypeAliasDeclaration(node) ? [node.getText(file).split("\n")[0]!] : [];
  });
}

describe("the Worker kit", () => {
  it("has every Worker's entry export its default and classes alone, which workerd serves",
     () => {
    for (const worker of workerFolders()) {
      const entry = readWrangler(join(PLATFORM, worker))["main"] as string;
      expect(unservable(join(PLATFORM, worker, entry)), worker).toEqual([]);
    }
    const dir = mkdtempSync(join(tmpdir(), "entry-"));
    try {
      writeFileSync(join(dir, "other.ts"), "export class A {}\nexport const B = 1;\n");
      writeFileSync(join(dir, "index.ts"), 'export { A, B } from "./other";\n' +
        'export const HEADER = "x";\nexport type T = 1;\nexport default {};\n');
      expect(unservable(join(dir, "index.ts"))).toEqual(["B", 'export const HEADER = "x";']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reads a Worker's config by its folder or its file, and fails loudly on one that does " +
     "not parse", () => {
    expect(readWrangler(join(PLATFORM, "gateway")))
      .toEqual(readWrangler(join(PLATFORM, "gateway", "wrangler.jsonc")));
    expect(parseWrangler('{ // a comment\n "name": "x", }')).toEqual({ name: "x" });
    expect(parseWrangler('{ "a": "b, ]//c/*\\"", /* d */ "e": [1, /* f */ ], }'))
      .toEqual({ a: 'b, ]//c/*"', e: [1] });
    expect(() => parseWrangler('{ "name": ', "broken.jsonc")).toThrow(/broken\.jsonc/);
    expect(() => parseWrangler('{ /* "name": "x" }', "open.jsonc")).toThrow(/open\.jsonc/);
    expect(() => parseWrangler("[]", "list.jsonc")).toThrow(/list\.jsonc/);
  });

  it("builds a fake at the Workers' one compatibility date, named as its file", () => {
    const built = fake(join(PLATFORM, "gateway", "test", "fake-upstream.ts"), { extra: 1 });
    expect(built.name).toBe("fake-upstream");
    expect(built.compatibilityDate).toBe(workerConfig(join(PLATFORM, "gateway")).compatibility_date);
    expect(built.modules[0]!.contents).not.toMatch(/: Request\b/);
    expect(built.extra).toBe(1);
  });

  it("gives a Worker a namespace of each class it defines that it does not bind itself, and " +
     "binds another script's class by its script name", () => {
    const owner = workerConfig(join(PLATFORM, "owner"));
    expect(objectBindings(owner))
      .toEqual({ OwnerDO: { className: "OwnerDO", useSQLite: true } });
    expect(objectBindings(workerConfig(join(PLATFORM, "codemode"))))
      .toEqual({ CODEMODE: { className: "CodemodeSandbox", useSQLite: true } });
    expect(objectBindings(workerConfig(join(PLATFORM, "doors")))).toEqual({
      OWNER: { className: "OwnerDO", scriptName: owner.name, useSQLite: true } });
    expect(objectBindings(workerConfig(join(PLATFORM, "files")))).toEqual({});
    const renamed = { name: "x", compatibility_date: "2026-10-23", migrations: [
      { tag: "v2", renamed_classes: [{ from: "A", to: "B" }] }] } as WorkerConfig;
    expect(() => objectBindings(renamed)).toThrow(/x: migration v2 has renamed_classes/);
  });

  it("merges a test's bindings into its config's by name, and keeps every other", () => {
    const config = { name: "x", compatibility_date: "2026-10-23",
                     vars: { A: "config", B: "config" },
                     kv_namespaces: [{ binding: "K", id: "k-id" }],
                     services: [{ binding: "S", service: "s" },
                                { binding: "T", service: "t", entrypoint: "E" }],
                     queues: { producers: [{ binding: "Q", queue: "q" }] },
                     r2_buckets: [{ binding: "R" }] } as WorkerConfig;
    expect(withChanges(config, {})).toEqual({
      bindings: { A: "config", B: "config" }, kvNamespaces: { K: { id: "k-id" } },
      queueProducers: { Q: { queueName: "q" } },
      serviceBindings: { S: { name: "s" }, T: { name: "t", entrypoint: "E" } },
      r2Buckets: ["R"] });
    expect(withChanges(config, { bindings: { B: "test", SECRET: "s" }, kvNamespaces: ["L"],
                                 serviceBindings: { S: "gate" }, r2Buckets: ["R2"],
                                 outboundService: "fake" })).toEqual({
      bindings: { A: "config", B: "test", SECRET: "s" },
      kvNamespaces: { K: { id: "k-id" }, L: "L" },
      queueProducers: { Q: { queueName: "q" } },
      serviceBindings: { S: "gate", T: { name: "t", entrypoint: "E" } },
      r2Buckets: { R: "R", R2: "R2" } });
    // A kind the config has none of is the test's alone (`auxiliary` keeps it as given).
    expect(withChanges({ name: "y", compatibility_date: "2026-10-23" }, { bindings: { A: "a" } }))
      .toEqual({});
  });

  it("builds a test pool's own Worker with every binding its config declares, a test's " +
     "binding replacing the config's of its name", () => {
    const dir = mkdtempSync(join(tmpdir(), "kit-main-"));
    try {
      writeFileSync(join(dir, "wrangler.jsonc"), JSON.stringify({
        name: "x", main: "src/a.ts", compatibility_date: "2026-10-23",
        compatibility_flags: ["nodejs_compat"],
        rules: [{ type: "Data", globs: ["**/x.bin"], fallthrough: false }],
        vars: { A: "config", B: "config" },
        secrets: { required: ["SECRET"] },
        kv_namespaces: [{ binding: "K", id: "k-id" }],
        services: [{ binding: "S", service: "s" }, { binding: "T", service: "t", entrypoint: "E" }],
        queues: { producers: [{ binding: "Q", queue: "q" }],
                  consumers: [{ queue: "in", max_batch_size: 1, dead_letter_queue: "dlq" }] },
        r2_buckets: [{ binding: "R", bucket_name: "r" }],
        durable_objects: { bindings: [{ name: "O", class_name: "Obj" }] },
        migrations: [{ tag: "v1", new_sqlite_classes: ["Obj"] }],
        assets: { directory: "./app", binding: "ASSETS", run_worker_first: true,
                  html_handling: "none" },
      }));
      const built = main(dir, { bindings: { B: "test", SECRET: "stated" },
                                serviceBindings: { S: "gate" }, outboundService: "fake" });
      expect(built).toEqual({
        main: join(dir, "src/a.ts"),
        miniflare: {
          rootPath: dir, compatibilityDate: "2026-10-23", compatibilityFlags: ["nodejs_compat"],
          modulesRules: [{ type: "Data", include: ["**/x.bin"], fallthrough: false }],
          bindings: { A: "config", B: "test", SECRET: "stated" },
          kvNamespaces: { K: { id: "k-id" } },
          serviceBindings: { S: "gate", T: { name: "t", entrypoint: "E" } },
          queueProducers: { Q: { queueName: "q" } },
          queueConsumers: { in: { maxBatchSize: 1, deadLetterQueue: "dlq" } },
          r2Buckets: ["R"],
          durableObjects: { O: { className: "Obj", useSQLite: true } },
          assets: { directory: join(dir, "app"), binding: "ASSETS", run_worker_first: true,
                    routerConfig: { has_user_worker: true,
                                    invoke_user_worker_ahead_of_assets: true },
                    assetConfig: { html_handling: "none", compatibility_date: "2026-10-23",
                                   compatibility_flags: ["nodejs_compat"] } },
          outboundService: "fake",
        },
      });
      expect(() => main(dir, { bindings: { B: "test" } }))
        .toThrow("x: a test states each secret its config requires, and SECRET is not stated");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses every Worker whose config requires a secret the test does not state", () => {
    for (const folder of workerFolders()) {
      const dir = join(PLATFORM, folder);
      const config = workerConfig(dir);
      const secrets = config.secrets?.required ?? [];
      const stated = Object.fromEntries(secrets.map((name) => [name, `test-${name}`]));
      expect(() => main(dir, { bindings: stated }), folder).not.toThrow();
      for (const name of secrets) {
        const short = Object.fromEntries(Object.entries(stated).filter(([key]) => key !== name));
        expect(() => main(dir, { bindings: short }), folder)
          .toThrow(`${config.name}: a test states each secret its config requires, and ` +
                   `${name} is not stated`);
      }
    }
  });

  it("fails loudly on a config key, queue field or assets field the kit does not carry", () => {
    const base = { name: "x", compatibility_date: "2026-10-23" };
    expect(() => configBindings({ ...base, ratelimits: [] } as WorkerConfig))
      .toThrow("x: the Worker kit does not carry ratelimits");
    expect(() => configBindings({ ...base, queues: { other: [] } } as unknown as WorkerConfig))
      .toThrow("x: the Worker kit does not carry queues.other");
    expect(() => configBindings({ ...base, queues: { consumers: [{ queue: "q", odd: 1 }] } }))
      .toThrow("x: the Worker kit does not carry queues.consumers[].odd");
    expect(configBindings({ ...base, queues: { consumers: [
      { queue: "q", max_batch_size: 1, max_concurrency: 4, dead_letter_queue: "d" }] } }))
      .toEqual({ queueConsumers: { q: { maxBatchSize: 1, deadLetterQueue: "d" } } });
    const dir = mkdtempSync(join(tmpdir(), "kit-assets-"));
    try {
      writeFileSync(join(dir, "wrangler.jsonc"), JSON.stringify({ ...base, main: "a.ts",
        assets: { directory: "./app", binding: "A", run_worker_first: true, headers: {} } }));
      expect(() => main(dir, {})).toThrow(/x: the Worker kit reads assets'.*not headers/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses a test's Workers that carry a host secret or read a config through the pool",
     () => {
    const name = declaredSecrets()[0]!;
    expect(name).toMatch(/^[A-Z][A-Z0-9_]+$/);
    // A dummy value, set for this test alone: never a real secret, and never printed.
    const dummy = `dummy-${randomBytes(12).toString("hex")}`;
    const before = process.env[name];
    process.env[name] = dummy;
    try {
      const options = { miniflare: { bindings: { X: dummy, Y: "test" },
                                     workers: [{ name: "w", bindings: { Z: [dummy] } }] } };
      expect(hostSecrets(options)).toEqual([`miniflare.bindings.X is the host's ${name}`,
                                            `miniflare.workers[0].bindings.Z[0] is the host's ${name}`]);
      let refused = "";
      try {
        pool(options);
      } catch (error) {
        refused = String(error);
      }
      expect(refused).toContain(`a test's Workers carry a host secret: miniflare.bindings.X`);
      expect(refused).not.toContain(dummy);
      const clean = { miniflare: { bindings: { X: "test" } } };
      expect(pool(clean)).toBe(clean);
      process.env[name] = "";
      expect(hostSecrets({ bindings: { X: "" } })).toEqual([]);
    } finally {
      if (before === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = before;
      }
    }
    expect(() => pool({ wrangler: {} })).toThrow(/a test pool reads no config itself/);
    expect(() => pool({ experimental: { newConfig: true } }))
      .toThrow(/a test pool reads no config itself \(its experimental option/);
  });

  it("builds every test's Workers through the kit: no config read by the pool or wrangler, " +
     "and every pool checked", () => {
    // The pool's own config options, and wrangler as a module: its conversions and its dev
    // servers (`unstable_dev`, `unstable_startWorker`, `getPlatformProxy`) each fill a
    // Worker's secrets and vars from `.dev.vars`, `.env` and `process.env`. The kit runs only
    // wrangler's command line, to bundle.
    const forbidden: readonly (readonly [string, RegExp])[] = [
      ["configPath", /configPath/], ["newConfig", /newConfig/],
      ["the wrangler module", /(?:\bfrom|\bimport\s*\(|\brequire\s*\()\s*["']wrangler["']/],
    ];
    const problems: string[] = [];
    const walk = (dir: string, at: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = at === "" ? entry.name : `${at}/${entry.name}`;
        if (entry.isDirectory()) {
          if (!["node_modules", ".wrangler", "dist"].includes(entry.name)) {
            walk(join(dir, entry.name), path);
          }
          continue;
        }
        if (!/\.(?:[cm]?[jt]s)$/.test(entry.name) || path === "ci/guards/kit.test.ts") {
          continue;
        }
        const text = readFileSync(join(dir, entry.name), "utf8");
        for (const [word] of forbidden.filter(([, pattern]) => pattern.test(text))) {
          problems.push(`${path} names ${word}`);
        }
        // A workerd project's pool is project()'s, checked there (`pool()`), and no other.
        if (text.includes("cloudflareTest(") && path !== "ci/project.ts") {
          problems.push(`${path} builds a test pool outside project()`);
        }
        const made = text.split("new Miniflare(").length - 1;
        const madeChecked = text.split("new Miniflare(convertV4MiniflareOptions(pool(").length - 1;
        if (made !== madeChecked) {
          problems.push(`${path} starts a Miniflare without pool()`);
        }
      }
    };
    walk(PLATFORM, "");
    expect(problems).toEqual([]);
  });

  it("builds a gate before a service or before objects, with a contract's methods", () => {
    const store = methodsOf(join(PLATFORM, "contract", "src", "files.ts"), "ChunkStore");
    expect(store).toEqual(expect.arrayContaining(["mintKey", "putChunks", "getChunks",
                                                  "sweepManifests"]));
    expect(() => methodsOf(join(PLATFORM, "contract", "src", "files.ts"), "NoSuch"))
      .toThrow(/declares no interface NoSuch/);
    const files = gate("files-gate", store, { worker: join(PLATFORM, "files"),
                                              entrypoint: "FilesUpload" });
    const real = workerConfig(join(PLATFORM, "files"));
    expect([files.name, files.compatibilityDate, files.bindings,
            "serviceBindings" in files ? files.serviceBindings : null]).toEqual([
      "files-gate", real.compatibility_date,
      { GATE: JSON.stringify({ methods: store, object: false }) },
      { REAL: { name: real.name, entrypoint: "FilesUpload" } }]);
    const owner = gate("owner-gate", ["policyRead"], { worker: join(PLATFORM, "owner"),
                                                       className: "OwnerDO" });
    expect("durableObjects" in owner ? owner.durableObjects : null).toEqual({
      REAL: { className: "OwnerDO", scriptName: workerConfig(join(PLATFORM, "owner")).name,
              useSQLite: true },
      OwnerDO: { className: "OwnerDO", useSQLite: true } });
    expect(owner.modules[0]!.contents).toMatch(/export \{ GatedObject as OwnerDO \};\s*$/);
    expect(() => gate("g", [], { worker: join(PLATFORM, "files") })).toThrow(/one or more/);
    expect(() => gate("g", ["a", "a"], { worker: join(PLATFORM, "files") })).toThrow(/each once/);
    expect(() => gate("g", ["a", "alarm"], { worker: join(PLATFORM, "files") }))
      .toThrow(/none reserved/);
    expect(() => gate("g", ["a"], { worker: join(PLATFORM, "owner"), className: "a-b" }))
      .toThrow(/no class name/);
  });

  it("builds a test pool's Workers once, when first asked", () => {
    let made = 0;
    const options = once(() => ({ made: ++made }));
    expect(made).toBe(0);
    expect(options()).toBe(options());
    expect(made).toBe(1);
  });
});

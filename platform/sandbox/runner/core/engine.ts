/**
 * One run's invocation, from its engine's source record as data (ADR-034 decision 4.3;
 * `sources/src/schema.ts`'s `CliSpec`): the argv, stdin, environment, cwd and the files
 * the record's templates make. It reads, never writes: the runner (`../runner.ts`) does the
 * rest of the I/O. No provider is named here; every difference is the record's.
 *
 * - The environment is the run's allow-list alone (`config.env`, the lease's `runEnv` and
 *   `sandboxEnv`), its templates filled, and the process basics it keeps (`config.inherit`)
 *   from the runner's own; nothing else of the sandbox's environment reaches the CLI. Beside
 *   them, the folders it is handed, as JSON (`FOLDERS_ENV`, `[]` none), its home's temporary
 *   folder (`TMPDIR`) and its agent's scratch (`SCRATCH_ENV`, at the place's `scratchOf`). A
 *   variable the run's credential forbids (`forbid_env`) fails the run loudly.
 * - The argv, each argument as the record writes it, one a value made start with `-` refused
 *   (`argOf`): the binary, then the credential's own arguments, the model (`--model={model}`
 *   where the engine takes that form, pi's `--model {model}`), the unattended flags on an
 *   unattended run, what keeps the engine's own layers out
 *   (`definition.native.argv`, every run), the agent's skills where the engine
 *   takes each by its argv (`definition.skills.argv_each`), the MCP arguments, the update
 *   switch, then the record's `argv`, or `resume_argv` past its binary (`fork_argv` where the
 *   start says its session moved and the record has one), its session named by its id
 *   (`{sid}`) or by its one file in the run's home (`{session_file}`, `sessionFile`). The
 *   prompt goes on stdin where the record says so, or joined to its option
 *   (`--prompt={prompt}`), never bare.
 * - The run's MCP servers (`cli.mcp`): its door, `urls.mcp` (or `urls.mcp_bare` where the
 *   record's template sends the run's secret as a header, `{run_secret}`, so the secret is out
 *   of the URL), then the agent's own as its admission kept them (`mcp_servers`), each in the
 *   record's entry for its transport, in the record's MCP file or as its flag's pairs.
 * - Files: the record's own templates, the credential's, the MCP servers and their file's
 *   template, each filled (a `.json`, `.toml` or `.mjs` file's values escaped as a quoted
 *   string's; a `.json` file's `"{fallbacks}"` the run's fallbacks as a JSON value, the body
 *   its key's vendor reads them in, and `"{model_record}"` a declared endpoint's model
 *   record, as `sandboxEnv` carries it), its key provider's own files after the record's and
 *   the credential's, several parts of one file joined (`joined`: a JSON
 *   file's merged, its lists one after the other; any other's texts one after the other).
 * - The CLI's own pre-tool hook (R5 P-hooks), where its record has one: the run's decide
 *   credential in its environment (`DECIDE_ENV`), and, when the owner's rules name tools it
 *   matches (`hook.tools`), its file filled from the record's template (`{matcher}` those
 *   tools; the door's address, its header and the credential's variable; the helper's command
 *   line and its argv, the door their argument), and what the record adds to its argv.
 * - The agent's own hooks (D5, `definition.hooks`), where its record has a decide hook: the
 *   run's own file of them for each event its agent has hooks on (`hooksFile`, `runHooks`),
 *   and the dispatcher's entries in the hook file (`{dispatcher}` its command line, each
 *   event's entry its own), after the decide hook's: a file every run shares carries every
 *   event, a run's own the events the agent has hooks on (and is loaded by the record's argv),
 *   none without one. The dispatcher is handed its run's directory: a run's own file names it
 *   (`{dispatcher}`, and `{dispatcher_argv}` for a file that starts it by its argv), and a
 *   file every run shares, which names no run, finds it by the shell's group
 *   (`dispatcherCommand`), which only the sandbox's users tell apart.
 * - A file every run of the engine shares (under `/etc`) is the runner's to write, as
 *   `shared`, the decide hook's part and the dispatcher's joined, so the latest run's start
 *   leaves the owner's latest rules there; null text when it holds neither, null for a call
 *   given no hook.
 */
import { lstatSync, readdirSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

import type {
  CliSpec, DevicePlacement, Engine, Mcp, SessionFolder,
} from "../../../sources/src/schema";
import { pluginFiles } from "./plugin";
import { bundledSources, providerVendor } from "../../../sources/src/catalog";
import { mcpFileAt, runFiles } from "../../../sources/src/run-files";
import type { Served } from "../../../sources/src/served";
import { type HookKind, toolPatterns, type ToolNames } from "../../../contract/src/acts";
import {
  HOOK_EVENTS, type HookEvent, RUN_DOOR_SERVER,
} from "../../../contract/src/agent-definition";
import { object } from "../../../contract/src/checks";
import { FOLDERS_ENV } from "../../../contract/src/device";
import {
  DECIDE_HEADER, DECLARED_MODEL_ENV, decideDoor, egressDoor, envStem,
} from "../../../contract/src/egress";
import { SESSION_ID } from "../../../contract/src/run-events";
import type { EnginePlace } from "../../../contract/src/sandbox";
import { forbids } from "../../../contract/src/text";

import { COMMAND, type DocHook, type DocMcpServer, type StartDoc } from "../protocol";

import { DECIDE_ENV, helperArgv, helperCommand, matcherOf } from "./decide";
import { homeTmp } from "./engine-env";
import { safeRead, walkFiles } from "./fsafe";
import { type Layout, scratchOf } from "./layout";
import { agentFolder } from "./project";

/**
 * Where a run is told its agent's scratch is (`TA_SCRATCH`, which the starter's `scratch` skill
 * reads), and its tools' caches pointed into it: their own names, as data.
 */
export const SCRATCH_ENV: Readonly<Record<string, string>> = Object.freeze({
  TA_SCRATCH: "{scratch}",
  XDG_CACHE_HOME: "{scratch}/.cache",
  npm_config_cache: "{scratch}/.cache/npm",
  PIP_CACHE_DIR: "{scratch}/.cache/pip",
});

/** The run's own hooks on `event`, in its system directory; none there, it has none on it. */
export function hooksFile(event: string): string {
  return `hooks.${event}.json`;
}

/**
 * The dispatcher's argv before its run's directory and its event, as a hook file names it:
 * the hook program of the runner of `digest` at `layout`, by the Node the runner runs on,
 * Node's own warnings off.
 */
export function dispatcherArgv(layout: Layout, digest: string): string[] {
  return [...layout.node, "--no-warnings", layout.hookProgram(digest), COMMAND.hooks];
}

/** `word` as one word of a shell's command line: bare where it may be, else single-quoted. */
export function shellWord(word: string): string {
  return /^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`;
}

/** The dispatcher's argv and command line before its event in a run's own hook file. */
function ownDispatcher(layout: Layout, digest: string, system: string):
    { dispatcher: string; dispatcher_argv: string } {
  const argv = [...dispatcherArgv(layout, digest), system];
  return { dispatcher: argv.map(shellWord).join(" "), dispatcher_argv: JSON.stringify(argv) };
}

/**
 * The dispatcher's command line before its event in a file every run shares, as a shell runs
 * it (`sh` and `bash` alike, by their builtins alone): it finds the run's directory as the one
 * of `layout.systems` of the shell's group (`[ -G ]`; in the sandbox only root makes one, its
 * `systems` being root's alone to write, and each run's user is its own group's). Where that
 * directory holds no file of the event's hooks (`hooksFile`, the whole of the run's written
 * before its CLI starts), it exits 0 at once, no decision, having started nothing; anywhere
 * else (that file there, or no one such directory) it starts the dispatcher, handed what it
 * found (nothing, or `/` for several), which reads that file or fails loudly. So a file every
 * run shares carries every event, and a run starts a dispatcher only on the events its own
 * agent has hooks on.
 */
export function dispatcherCommand(layout: Layout, digest: string): string {
  return `ta_hooks() { run=; for dir in ${layout.systems}/*/; do if [ -G "$dir" ]; then ` +
    `if [ -z "$run" ]; then run=$dir; else run=/; fi; fi; done; ` +
    `if [ -n "$run" ] && [ "$run" != / ] && [ -x "$run" ] && ` +
    `[ ! -e "$run"${hooksFile("$1")} ]; then exit 0; fi; ` +
    `exec ${dispatcherArgv(layout, digest).map(shellWord).join(" ")} "$run" "$1"; }; ta_hooks`;
}

/** One hook, as the run's file holds it: its argv, its timeout, the calls it matches. */
export interface RunHook {
  readonly run: readonly string[];
  /** Its own `timeout_s`; null, none (`hooks.ts`). */
  readonly timeout_s: number | null;
  /** The anchored pattern of the CLI's tool names it runs on; null, every call. */
  readonly matcher: string | null;
}

/** The run's own hooks on one event (`hooksFile`): its engine, the agent's directory, the kinds. */
export interface RunHooks {
  readonly engine: string;
  /**
   * Its engine's cut of the dispatcher's entry, whole seconds (its record's `cut_s`), before
   * which the dispatcher answers (`hooks.ts`); null, the engine has none.
   */
  readonly cut_s: number | null;
  readonly cwd: string;
  /** The kind of each of the CLI's tools that is one (`decide.kinds`, by name). */
  readonly kinds: Readonly<Record<string, HookKind>>;
  readonly hooks: readonly RunHook[];
}

/**
 * The run's own hooks files, one for each event its start has hooks on (`hooks`), from its
 * CLI's tool names (`names`, its decide hook's): a hook's `match` made the anchored pattern of
 * the CLI's own names of its kinds and tools (`toolPatterns`, the one rule a rule's tools take
 * too), its timeout its own, or none; its engine's cut of the dispatcher (`cut_s`) its record's.
 */
export function runHooks(engine: string, names: ToolNames, cut_s: number | null, cwd: string,
                         hooks: Readonly<Record<string, readonly DocHook[]>>):
    Partial<Record<HookEvent, RunHooks>> {
  const kinds = Object.fromEntries(Object.entries(names.kinds).flatMap(([kind, tools]) =>
    (tools ?? []).map((tool) => [tool, kind as HookKind])));
  return Object.fromEntries((Object.keys(HOOK_EVENTS) as HookEvent[]).flatMap((event) => {
    const own = hooks[event] ?? [];
    return own.length === 0 ? [] : [[event, {
      engine, cut_s, cwd, kinds,
      hooks: own.map((hook) => ({
        run: hook.run, timeout_s: hook.timeout_s ?? null,
        matcher: hook.match === undefined ? null : matcherOf(toolPatterns(
          names, (hook.match.kinds ?? []) as HookKind[], hook.match.tools ?? [])),
      })) }]];
  }));
}

/**
 * `{name}` filled from `values`, each escaped as a JSON string's inside when `quoted` (which a
 * TOML or a JavaScript string takes too); a placeholder with no value fails loudly. In a JSON
 * file (`quoted`), a whole string `"{name}"` of `json`'s is that JSON value, quotes and all.
 */
export function fill(text: string, values: Readonly<Record<string, string>>,
                     quoted = false, json: Readonly<Record<string, string>> = {}): string {
  const one = (name: string) => {
    if (!Object.hasOwn(values, name)) {
      throw new Error(`the record's {${name}} has no value in this run`);
    }
    const value = values[name]!;
    return quoted ? JSON.stringify(value).slice(1, -1) : value;
  };
  return text.replace(/"\{([a-z_]+)\}"|\{([a-z_]+)\}/g, (_, whole?: string, name?: string) =>
    whole === undefined ? one(name!)
      : quoted && Object.hasOwn(json, whole) ? json[whole]! : `"${one(whole)}"`);
}

/**
 * The run's fallbacks as the request body its key's vendor reads them in (`{fallbacks}`, a
 * JSON value): the list at its source's `fallbacks.path`; none (`{}`) for a run given none, or
 * on a provider whose source names no place. Its length is the owner's, by the source's
 * `fallbacks.most` (`runs.ts` `fallbacksOf`), which the gateway holds each call's list to;
 * the start's check (`startFallbacks`) holds no count, so this writes whatever the start
 * carries.
 */
function fallbackBody(start: StartDoc, provider: string | null): string {
  const place = provider === null ? undefined
    : providerVendor(bundledSources(), provider).fallbacks;
  return JSON.stringify(place === undefined || start.fallbacks.length === 0 ? {}
    : place.path.reduceRight<unknown>((inner, key) => ({ [key]: inner }), start.fallbacks));
}

/** The run's own secret, as its MCP URL's path carries it (`/r/<run>/<secret>/mcp`). */
function runSecret(mcpUrl: string): string {
  const door = egressDoor(new URL(mcpUrl).pathname);
  const secret = door?.door === "mcp" ? door.secret : undefined;
  if (secret === undefined) {
    throw new Error("a run's MCP URL carries its secret");
  }
  return secret;
}

/**
 * The provider an API-key run's connection is of: the one of the record's key providers
 * whose base-URL variable the run's environment sets (`<PROVIDER>_BASE_URL`, as
 * `sandboxEnv` names it), and that URL.
 */
function keyProvider(cli: CliSpec, env: Readonly<Record<string, string>>):
    { provider: string; base_url: string } | null {
  const found = Object.keys(cli.api_key_env ?? {}).filter((provider) =>
    Object.hasOwn(env, `${envStem(provider)}_BASE_URL`));
  if (found.length > 1) {
    throw new Error("an API-key run is on one provider's connection");
  }
  if (found.length === 0) {
    return null;
  }
  const provider = found[0]!;
  return { provider, base_url: env[`${envStem(provider)}_BASE_URL`]! };
}

/**
 * One argument of the argv, filled as the record writes it, refused when a value made it
 * start with `-`: a CLI would read it as a flag (a session id `--dangerously-skip-permissions`
 * after `--resume`). An option joined to its value (`--model={model}`) takes any value.
 */
function argOf(template: string, values: Readonly<Record<string, string>>): string {
  const filled = fill(template, values);
  if (filled.startsWith("-") && !template.startsWith("-")) {
    throw new Error("a value that reads as a flag is never a bare argument");
  }
  return filled;
}

/**
 * One granted folder's arguments as its record hands them (`cli.folders`), none where it needs
 * none; one whose path holds the character the CLI splits them at is refused loudly, as the
 * device refuses its grant (`desktop/runner/folders.ts` `grantRefused`).
 */
function folderArgv(folders: Served["cli"]["folders"], folder: string,
                    values: Readonly<Record<string, string>>): string[] {
  if (!("argv_each" in folders)) {
    return [];
  }
  if (folders.split !== undefined && folder.includes(folders.split)) {
    throw new Error(`a granted folder's path holds "${folders.split}", which its CLI splits at`);
  }
  return folders.argv_each.map((arg) => argOf(arg, { ...values, folder }));
}

/**
 * The run's MCP servers by name: its door (`url`, an `http` server), then the agent's own, as
 * its admission kept them; no agent server takes the door's name.
 */
function runServers(start: StartDoc, url: string): [string, DocMcpServer][] {
  if (Object.hasOwn(start.mcp_servers, RUN_DOOR_SERVER)) {
    throw new Error(`no agent server is named ${RUN_DOOR_SERVER}, the run's own door`);
  }
  return [[RUN_DOOR_SERVER, { url }], ...Object.entries(start.mcp_servers)];
}

/**
 * `server`'s entry in the engine's own keys: its transport's, its own values in their places,
 * and, for the run's own door (`name`), the record's `door` keys, which no other server takes.
 */
function entryOf(mcp: Mcp, name: string, server: DocMcpServer): Record<string, unknown> {
  const own: Readonly<Record<string, unknown>> = "url" in server ? { "{url}": server.url }
    : { "{command}": server.command, "{args}": server.args, "{env}": server.env };
  return { ...Object.fromEntries(Object.entries("url" in server ? mcp.http : mcp.stdio).map(
    ([key, value]) => [key, Object.hasOwn(own, value) ? own[value] : value])),
           ...name === RUN_DOOR_SERVER ? mcp.door : undefined };
}

/** `value` at the dotted `path` in `into`, its objects made on the way. */
function setAt(into: Record<string, unknown>, path: string, value: unknown): void {
  const keys = path.split(".");
  let at = into;
  for (const key of keys.slice(0, -1)) {
    at = (at[key] ??= {}) as Record<string, unknown>;
  }
  at[keys.at(-1)!] = value;
}

/** The servers as the record's file holds them: under `servers`, every name on `names`'s list. */
function serversFile(mcp: Mcp, servers: readonly [string, DocMcpServer][]):
    Record<string, unknown> {
  const file: Record<string, unknown> = {};
  setAt(file, mcp.servers, Object.fromEntries(servers.map(([name, server]) =>
    [name, entryOf(mcp, name, server)])));
  if (mcp.names !== undefined) {
    setAt(file, mcp.names, servers.map(([name]) => name));
  }
  return file;
}

/**
 * The servers as the record's flag gives them (none without one): one
 * `<flag> <servers>.<name>.<key>=<JSON>` pair a value, a map's one an entry.
 */
function serverPairs(mcp: Mcp, servers: readonly [string, DocMcpServer][]): string[] {
  const flag = mcp.flag;
  return flag === undefined ? [] : servers.flatMap(([name, server]) =>
    Object.entries(entryOf(mcp, name, server)).flatMap(([key, value]) => object(value)
      ? Object.entries(value).flatMap(([entry, each]) =>
        [flag, `${mcp.servers}.${name}.${key}.${entry}=${JSON.stringify(each)}`])
      : [flag, `${mcp.servers}.${name}.${key}=${JSON.stringify(value)}`]));
}

/** Deep merge of JSON values, `b` over `a`: objects key by key, lists one after the other. */
function merged(a: unknown, b: unknown): unknown {
  if (Array.isArray(a) && Array.isArray(b)) {
    return [...a, ...b];
  }
  if (typeof a === "object" && a !== null && !Array.isArray(a)
      && typeof b === "object" && b !== null && !Array.isArray(b)) {
    const out: Record<string, unknown> = { ...a as Record<string, unknown> };
    for (const [key, value] of Object.entries(b)) {
      out[key] = merged(out[key], value);
    }
    return out;
  }
  return b;
}

/** Two parts of the file at `path` as one: a JSON file's merged (`merged`), another's joined. */
function joined(path: string, a: string, b: string): string {
  return path.endsWith(".json") ? JSON.stringify(merged(JSON.parse(a), JSON.parse(b)))
    : `${a}${b}`;
}

export interface Invocation {
  readonly argv: readonly string[];
  readonly stdin: string | null;
  readonly env: Readonly<Record<string, string>>;
  readonly cwd: string;
  /** Files to write before the CLI runs, by absolute path, owned by its user. */
  readonly files: ReadonlyMap<string, string>;
  /**
   * The agent's skills copied byte for byte into the run's own plugin (`pluginFiles`), by
   * absolute path under the run's `{system}`: written beside `files`, as they are.
   */
  readonly copies: ReadonlyMap<string, Uint8Array>;
  /** Whether it resumes the conversation (its `resume_argv`, or its `fork_argv`). */
  readonly resumed: boolean;
  /** The hook file every run of the engine shares, by path, and its text (null: none). */
  readonly shared: { readonly path: string; readonly text: string | null } | null;
}

/**
 * The run's invocation. `inherited` is the runner's own environment, read only for the
 * basics the run keeps; `prompt` the input (a recovery's continuation, or the start's own).
 */
export function invocation(record: Served, start: StartDoc,
                           inherited: Readonly<Record<string, string | undefined>>,
                           options: { readonly prompt?: string;
                                      /** Where the run's place keeps what it names. */
                                      readonly layout: Layout;
                                      /** The run's own home and system directory. */
                                      readonly home: string; readonly system: string;
                                      /**
                                       * The run's session home: where its session's files are
                                       * as the invocation is made (a store, or the engine's
                                       * home a vendor run or a live run writes), its home
                                       * holding them at the same paths once made.
                                       */
                                      readonly sessions: string;
                                      /** The agent's skills' directories (`skillsOf`). */
                                      readonly skills: readonly string[];
                                      /**
                                       * The folders its owner granted the run beyond their
                                       * files, each handed as its record says
                                       * (`cli.folders`) and all named in `FOLDERS_ENV`: a
                                       * device's alone, none in a sandbox.
                                       */
                                      readonly folders: readonly string[];
                                      /**
                                       * A run's hook, where its record has one: the patterns
                                       * of the tools it matches (none: no hook) and the
                                       * helper's runner, by its digest. Absent, none is
                                       * written.
                                       */
                                      readonly hook?: { readonly tools: readonly string[];
                                                        readonly digest: string } }):
    Invocation {
  const cli = record.cli;
  const place = options.layout.place;
  const decide = "unsupported" in cli.decide ? null : placed(cli.decide, place);
  const hooked = decide !== null && options.hook !== undefined && options.hook.tools.length > 0;
  if (!cli.credential.includes(start.credential)) {
    throw new Error(`engine ${record.id} does not run on ${start.credential}`);
  }
  const home = options.home;
  const system = options.system;
  const agentDir = agentFolder(options.layout.workspace, start.agent);
  const mcp = cli.mcp;
  const servers = runServers(start, mcp.template?.includes("{run_secret}") === true
    ? start.urls.mcp_bare : start.urls.mcp);
  const values: Record<string, string> = {
    bin: options.layout.bin(record), home, system, agent: start.agent, inline: INLINE_FILE,
    run_secret: runSecret(start.urls.mcp), model: start.model,
  };
  // At a device the MCP file is the run's own where the record says so (`device_file`).
  const mcpFile = mcpFileAt(cli, place);
  if (mcpFile !== undefined) {
    values["mcp_config"] = fill(mcpFile, values);
  }
  if (start.session_id !== null) {
    values["sid"] = start.session_id;
  }
  const key = start.credential === "api_key" ? keyProvider(cli, start.config.env) : null;
  if (key !== null) {
    values["provider"] = key.provider;
    values["base_url"] = key.base_url;
  }
  // A declared endpoint's model record (`sandboxEnv`), for the engine's file of its provider.
  const declared = start.config.env[DECLARED_MODEL_ENV];
  const json = { fallbacks: fallbackBody(start, key?.provider ?? null),
                 ...(declared === undefined ? {}
                   : { model_record: Buffer.from(declared, "base64").toString("utf8") }) };
  // The environment: the allow-list, filled, and the basics kept; nothing else.
  const forbidden = cli.per_credential?.[start.credential]?.forbid_env ?? [];
  const env: Record<string, string> = {};
  for (const name of start.config.inherit) {
    const value = inherited[name];
    if (value !== undefined) {
      env[name] = value;
    }
  }
  for (const [name, value] of Object.entries(start.config.env)) {
    env[name] = fill(value, values);
  }
  const door = decide === null ? null : decideDoor(start.urls.mcp);
  if (door !== null) {
    env[DECIDE_ENV] = door.credential;
  }
  // The folders handed below, named to the agent alike on every engine (`AGENTS.md` reads it).
  env[FOLDERS_ENV] = JSON.stringify(options.folders);
  // Its temporary files in its home, and its working files and its tools' caches in its agent's
  // scratch, at every place alike, over the runner's own.
  env["TMPDIR"] = homeTmp(home);
  const scratch = scratchOf(options.layout, start.agent);
  for (const [name, value] of Object.entries(SCRATCH_ENV)) {
    env[name] = value.replaceAll("{scratch}", scratch);
  }
  const banned = Object.keys(env).find((name) => forbids(forbidden, name));
  if (banned !== undefined) {
    throw new Error(`the run's credential forbids ${banned}`);
  }
  if (env["HOME"] !== home) {
    throw new Error("a run's HOME is its engine home");
  }
  // The agent's own hooks: the events the hook file carries (a shared file every one, the
  // run's own those the agent has a hook on).
  const hooks = "unsupported" in cli.definition.hooks ? null
    : placed(cli.definition.hooks, place);
  const used = (Object.keys(HOOK_EVENTS) as HookEvent[]).filter((event) =>
    (start.hooks[event] ?? []).length > 0);
  if (used.length > 0 && (hooks === null || options.hook === undefined)) {
    throw new Error(`engine ${record.id} runs no hooks of the agent's here`);
  }
  const ownHooks = hooks !== null && ownFile(hooks.file);
  const carried = hooks === null || options.hook === undefined ? []
    : ownHooks ? used : Object.keys(HOOK_EVENTS) as HookEvent[];
  const resumed = start.session_id !== null;
  // A session written at another place resumes by the record's fork where it has one: pi's
  // `--session` would ask on stdin whether to fork it (`device-sync.md`).
  const base = !resumed ? cli.engine.argv
    : start.session_moved ? cli.engine.fork_argv ?? cli.engine.resume_argv
      : cli.engine.resume_argv;
  if (base.some((arg) => arg.includes("{session_file}"))) {
    values["session_file"] = sessionFile(record, options.sessions, home,
                                         start.session_id!);
  }
  const prompt = asText(options.prompt ?? start.prompt, cli.engine.commands);
  const promptValues = { ...values, prompt };
  const credential = cli.per_credential?.[start.credential];
  const each = (args: readonly string[]) => args.map((arg) => argOf(arg, values));
  const argv = [
    values["bin"]!,
    ...each(credential?.argv ?? []),
    ...each(cli.engine.model_argv),
    ...each(start.unattended ? cli.unattended_argv : []),
    ...options.folders.flatMap((folder) => folderArgv(cli.folders, folder, values)),
    ...each(cli.definition.native.argv ?? []),
    // The engine's own sources, narrowed alike on every run at its place: the definition
    // reaches it by argv alone (`ruled-skills.md`).
    ...each(cli.definition.native.sources?.[place] ?? []),
    // Its instructions, the agent's file verbatim, where it has one.
    ...instructionsArgv(cli, agentDir),
    ...options.skills.flatMap((skill) => (cli.definition.skills.argv_each ?? [])
      .map((arg) => argOf(arg, { ...values, skill }))),
    ...each(cli.definition.skills.plugin?.argv ?? []),
    ...serverPairs(mcp, servers),
    ...each(mcp.argv),
    ...servers.flatMap(([name]) => (mcp.argv_each ?? []).map((arg) =>
      argOf(arg, { ...values, name }))),
    // A placement two specs share (their one inline settings) is given once.
    ...[...new Set([...(hooked ? [decide!.argv ?? []] : []),
                    ...(carried.length > 0 ? [hooks!.argv ?? []] : [])]
      .map((args) => JSON.stringify(args)))].flatMap((args) => each(JSON.parse(args) as string[])),
    ...each("argv" in cli.no_update ? cli.no_update.argv ?? [] : []),
    ...base.slice(1).map((arg) => argOf(arg, promptValues)),
  ];
  const refusedArgs = credential?.forbid_argv ?? [];
  const bad = argv.find((arg) => refusedArgs.includes(arg));
  if (bad !== undefined) {
    throw new Error(`the run's credential forbids ${bad}`);
  }
  const hookValues = options.hook === undefined || door === null ? values : {
    ...values, matcher: matcherOf(options.hook.tools), decide_url: door.url,
    decide_header: DECIDE_HEADER, decide_env: DECIDE_ENV,
    decide: helperCommand(options.layout, options.hook.digest, door.url),
    decide_argv: JSON.stringify(helperArgv(options.layout, options.hook.digest, door.url)) };
  const dispatchValues = options.hook === undefined ? hookValues : {
    ...hookValues, hook_events: JSON.stringify(used),
    ...(ownHooks ? ownDispatcher(options.layout, options.hook.digest, system)
      : { dispatcher: dispatcherCommand(options.layout, options.hook.digest) }) };
  // The files: the record's, the credential's, the MCP servers and their file's template,
  // then the run's own hook, then the dispatcher's entries; one file's parts joined in that
  // order (`joined`).
  const files = new Map<string, string>();
  const put = (path: string, text: string) => {
    files.set(path, files.has(path) ? joined(path, files.get(path)!, text)
      : path.endsWith(".json") ? JSON.stringify(JSON.parse(text)) : text);
  };
  const quoted = (path: string) => /\.(?:json|toml|mjs)$/.test(path);
  const write = (pathTemplate: string, template: string) => {
    const path = fill(pathTemplate, values);
    put(path, fill(template, hookValues, quoted(path), path.endsWith(".json") ? json : {}));
  };
  const hookPath = hooks === null ? null : fill(hooks.file, values);
  const hookParts = carried.length === 0 ? [] : [
    ...(hooks!.template === undefined ? []
      : [fill(hooks!.template, dispatchValues, quoted(hookPath!))]),
    ...(hooks!.each === undefined ? [] : carried.map((event) => fill(hooks!.each!, {
      ...dispatchValues, event, native: hooks!.events[event],
      on_failure: HOOK_EVENTS[event].block ? "block" : "continue",
      ...(hooks!.cut_s === undefined ? {}
        : { cut_s: String(hooks!.cut_s), cut_ms: String(hooks!.cut_s * 1000) }) },
      quoted(hookPath!))))];
  // The record's files, the credential's, the key provider's, then the MCP servers and their
  // file's template: the one list the record check holds a device's fence to (`runFiles`).
  for (const file of runFiles(cli, place, start.credential, key?.provider ?? null)) {
    if (file.template === null) {
      put(fill(file.path, values), JSON.stringify(serversFile(mcp, servers)));
    } else {
      write(file.path, file.template);
    }
  }
  const own = decide !== null && ownFile(decide.file);
  if (hooked && own) {
    write(decide!.file, decide!.template);
  }
  if (hooks !== null && options.hook !== undefined) {
    for (const [event, file] of Object.entries(runHooks(record.id, decide!,
                                                        hooks.cut_s ?? null, agentDir,
                                                        start.hooks))) {
      put(`${system}/${hooksFile(event)}`, JSON.stringify(file));
    }
  }
  for (const part of ownHooks ? hookParts : []) {
    put(hookPath!, part);
  }
  const sharedParts = [...(hooked && !own ? [fill(decide!.template, hookValues, true)] : []),
                       ...(ownHooks ? [] : hookParts)];
  const shared = decide === null || own || options.hook === undefined ? null : {
    path: decide.file, text: sharedParts.length === 0 ? null
      : sharedParts.reduce((a, b) => joined(decide.file, a, b)) };
  // An inline file's text is its argument, never a file (`DevicePlacement`).
  const inline = files.get(INLINE_FILE);
  files.delete(INLINE_FILE);
  const args = argv.map((arg) => arg !== INLINE_FILE ? arg : inline ?? (() => {
    throw new Error("an inline placement's argument has no file to carry");
  })());
  for (const path of files.keys()) {
    if (!path.startsWith(`${home}/`) && !path.startsWith(`${system}/`)) {
      throw new Error("a record's files are under the run's home or its system directory");
    }
  }
  // The agent's skills, as the plugin of the run's own its record names, every run alike.
  const plugin = cli.definition.skills.plugin;
  const copies = plugin === undefined ? new Map<string, Uint8Array>()
    : pluginFiles(plugin, fill(plugin.dir, values), start.agent, options.skills);
  return { argv: args, stdin: cli.engine.stdin === undefined ? null : prompt, env,
           cwd: agentDir, files, copies, resumed, shared };
}

/**
 * `prompt` as the engine reads text, never as one of its own commands (`Engine.commands`): one
 * that starts with the command lead goes with the record's pad before it. A slash command may
 * run a bundled skill's inline shell commands, which no decide hook sees
 * (`sandbox-bundled-skills.md`).
 */
export function asText(prompt: string, commands: Engine["commands"]): string {
  return commands !== undefined && prompt.startsWith(commands.lead)
    ? `${commands.pad}${prompt}` : prompt;
}

/**
 * The arguments that hand the engine the agent's instructions file itself
 * (`Instructions.argv`, `{instructions}` its path in the agent's directory), read by the
 * engine as it stands: no import in it followed. None where the record hands them no other
 * way, or the agent has no such regular file.
 */
function instructionsArgv(cli: CliSpec, agentDir: string): string[] {
  const { argv, file } = cli.definition.instructions;
  const path = join(agentDir, file);
  if (argv === undefined || lstatSync(path, { throwIfNoEntry: false })?.isFile() !== true) {
    return [];
  }
  return argv.map((arg) => arg.replaceAll("{instructions}", path));
}

/** The name an inline file's text is gathered under, never a path; `{inline}` in an argv. */
const INLINE_FILE = "\u0000inline.json";

/** A hook spec as `place` takes it: its device placement there, else as every place does. */
function placed<Spec extends { readonly file: string; readonly argv?: readonly string[];
                               readonly device?: DevicePlacement }>(spec: Spec,
                                                                    place: EnginePlace): Spec {
  const policy = spec.device?.policy;
  // Its policy tier rides with it, so no device run of it starts without (`policy-probe.mjs`).
  return place === "device" && spec.device !== undefined
    ? { ...spec, file: INLINE_FILE, argv: [...spec.device.argv, ...(policy === undefined ? []
      : [policy.flag, JSON.stringify(policy.settings)])] } : spec;
}

/** Whether a placed hook file is the run's own: under its `{system}` folder, or inline. */
function ownFile(file: string): boolean {
  return file.startsWith("{system}/") || file === INLINE_FILE;
}

/** A record's `secret_paths` and `session_paths`, each from its home (`a/b`, `a/` a tree). */
export function keptPaths(record: Served): { secrets: string[]; sessions: string[] } {
  const rel = (path: string) => path.slice("{home}/".length);
  return { secrets: record.cli.secret_paths.map(rel),
           sessions: record.cli.session_paths.map(rel) };
}

/**
 * The store files a resume of `session` reads (the record's `resume_paths`, `{sid}` filled
 * with the id, `{sid:N}` with its first N characters), each from its home; none for a new
 * conversation (null). One outside `SESSION_ID`'s shape (a `/` or a `*` would reach past its
 * own files) fails loudly.
 */
export function resumePaths(record: Served, session: string | null): string[] {
  if (session === null) {
    return [];
  }
  if (!SESSION_ID.test(session)) {
    throw new Error(`the session id ${JSON.stringify(session)} is not one name`);
  }
  return record.cli.resume_paths.map((path) => path.slice("{home}/".length)
    .replace(/\{sid(?::(\d+))?\}/g, (_, n?: string) =>
      n === undefined ? session : session.slice(0, Number(n))));
}

/** Where `spec` names its folders, as segments under a home. */
const underOf = (spec: SessionFolder) => spec.under.slice("{home}/".length, -1).split("/");
const inHome = (home: string, path: string) => join(home, path.slice("{home}/".length));

/** A fresh home's id for `folder` (`SessionFolder.slug`): the one the owner's files hold. */
export function freshId(spec: SessionFolder, folder: string): string {
  const { keep, join: by, empty } = spec.slug;
  const sep = by.replace(".", "\\.");
  return basename(folder).toLowerCase().replace(new RegExp(`[^${keep}]`, "gu"), by)
    .replace(new RegExp(`${sep}+`, "gu"), by)
    .replace(new RegExp(`^${sep}|${sep}$`, "gu"), "") || empty;
}

/**
 * The home's registry of working folders (`SessionFolder.registry`), each its id: none where
 * it is missing, not JSON, or holds an id outside the slug's characters, as the CLI reads it
 * then (Gemini CLI resets it to empty).
 */
function registryOf(spec: SessionFolder, home: string): Map<string, string> {
  const at = inHome(home, spec.registry.path);
  const bytes = safeRead(dirname(at), at);
  const ids = new RegExp(`^[${spec.slug.join}${spec.slug.keep}]+$`, "u");
  try {
    const listed = bytes === null ? null : (JSON.parse(bytes.toString("utf8")) as
      Record<string, unknown>)[spec.registry.key];
    if (typeof listed === "object" && listed !== null && !Array.isArray(listed)
        && Object.values(listed).every((id) => typeof id === "string" && ids.test(id))) {
      return new Map(Object.entries(listed as Record<string, string>)
        .map(([folder, id]) => [resolve(folder), id]));
    }
  } catch {
    // Not JSON: the CLI reads it as empty.
  }
  return new Map();
}

/**
 * The working folders the markers name for `id` (`SessionFolder.markers`), one a marker dir;
 * one that is there but no regular file reads as another's (`""`), as the CLI judges it.
 */
function markedFor(spec: SessionFolder, home: string, id: string): string[] {
  return spec.markers.dirs.flatMap((dir) => {
    const at = join(inHome(home, dir), id, spec.markers.file);
    if (lstatSync(at, { throwIfNoEntry: false }) === undefined) {
      return [];
    }
    const bytes = safeRead(dirname(at), at);
    return [bytes === null ? "" : resolve(bytes.toString("utf8").trim())];
  });
}

/**
 * The id `record`'s CLI gives `folder`, a working folder, in `home`, as it decides it at its
 * start (`cli.session_folder`; Gemini CLI's `ProjectRegistry.getShortId`): the registry's,
 * where no marker names another folder for it; else one a marker names `folder` for; else a
 * new one, a fresh home's (`freshId`) or the first after it no other folder holds, in the
 * registry or by a marker. Null for a CLI that names no session folder by its working folder.
 */
export function folderId(record: Served, home: string, folder: string): string | null {
  const spec = record.cli.session_folder;
  if (spec === undefined) {
    return null;
  }
  const own = resolve(folder);
  const registry = registryOf(spec, home);
  const ours = (id: string) => markedFor(spec, home, id).every((owner) => owner === own);
  const listed = registry.get(own);
  if (listed !== undefined && ours(listed)) {
    return listed;
  }
  for (const dir of spec.markers.dirs) {
    const there = inHome(home, dir);
    const ids = lstatSync(there, { throwIfNoEntry: false })?.isDirectory() === true
      ? readdirSync(there).sort() : [];
    const found = ids.find((id) => markedFor(spec, home, id).includes(own));
    if (found !== undefined) {
      return found;
    }
  }
  const taken = new Set([...registry].filter(([each]) => each !== own).map(([, id]) => id));
  const fresh = freshId(spec, own);
  for (let n = 0; ; n += 1) {
    const id = n === 0 ? fresh : `${fresh}${spec.slug.join}${n}`;
    if (!taken.has(id) && ours(id)) {
      return id;
    }
  }
}

/** `rel`, a session's path in a home, with `id` for its folder's; one outside it as it is. */
function withId(spec: SessionFolder, rel: string, id: (at: string) => string | null): string {
  const under = underOf(spec);
  const parts = rel.split("/");
  if (parts.length <= under.length || !under.every((segment, i) => parts[i] === segment)) {
    return rel;
  }
  const named = id(parts[under.length]!);
  return named === null ? rel
    : [...parts.slice(0, under.length), named, ...parts.slice(under.length + 1)].join("/");
}

/**
 * A session's path in `home` (`rel`) as the owner's files hold it: its folder's id a fresh
 * home's for the working folder `home` gives it to (by its registry, or a marker), so one
 * session is one path at the owner whichever home wrote it. One whose id names no working
 * folder there is as it is: a fresh home's own, or another folder's.
 */
export function ownerRel(record: Served, home: string, rel: string): string {
  const spec = record.cli.session_folder;
  return spec === undefined ? rel : withId(spec, rel, (id) => {
    const listed = [...registryOf(spec, home)].find(([, each]) => each === id)?.[0];
    const owner = listed ?? markedFor(spec, home, id).find((each) => each !== "");
    return owner === undefined ? null : freshId(spec, owner);
  });
}

/**
 * A session's path as the owner's files hold it (`owned`) where `home`'s CLI reads it for
 * the working folder `folder`: under the id that home gives the folder (`folderId`), never
 * the id of the home it came from.
 */
export function homeRel(record: Served, home: string, folder: string, owned: string): string {
  const spec = record.cli.session_folder;
  return spec === undefined ? owned : withId(spec, owned, () => folderId(record, home, folder));
}

/**
 * The markers `home`'s CLI would write claiming the id `rel` names for `folder`, each missing
 * (`SessionFolder.markers`), where that id is not a fresh home's: written beside a session
 * placed there, they name the folder the id is for, so the CLI keeps it (Gemini CLI's
 * `findExistingSlugForPath`) and its copy maps back to the owner's path (`ownerRel`).
 */
export function folderMarks(record: Served, home: string, folder: string, rel: string):
    string[] {
  const spec = record.cli.session_folder;
  const id = spec === undefined ? null : rel.split("/")[underOf(spec).length];
  if (spec === undefined || id === undefined || id === freshId(spec, folder)) {
    return [];
  }
  return spec.markers.dirs.map((dir) => join(inHome(home, dir), id!, spec.markers.file))
    .filter((at) => lstatSync(at, { throwIfNoEntry: false }) === undefined);
}

/**
 * The one file a resume of `session` reads (`{session_file}`), found in the run's session
 * home (`sessions`) and named where the run's `home` holds it: a CLI handed a path opens that
 * file and never searches for the id elsewhere, so a session written at another place fails
 * loudly instead of meeting pi's question on stdin (`device-sync.md`). None, or more than
 * one, fails the run loudly.
 */
function sessionFile(record: Served, sessions: string, home: string, session: string): string {
  const found = [...keptFiles(sessions, resumePaths(record, session))];
  if (found.length !== 1) {
    throw new Error(`the resume of ${session} finds ${found.length} session files in its ` +
                    "session home, not one");
  }
  return join(home, found[0]!);
}

/**
 * Whether `rel`, a path in a home, is one of `kept`: that file, or under that tree (`a/`),
 * a `*` matching any run of characters within one segment.
 */
export function isKept(kept: readonly string[], rel: string): boolean {
  const parts = rel.split("/");
  return kept.some((path) => {
    const { tree, want } = shapeOf(path);
    if (tree ? parts.length <= want.length : parts.length !== want.length) {
      return false;
    }
    return want.every((segment, i) => matches(segment, parts[i]!));
  });
}

/** The files of `kept` in `dir` (`isKept`), no folder walked that none of them is under. */
export function* keptFiles(dir: string, kept: readonly string[]): Generator<string> {
  const holds = (rel: string) => {
    const parts = rel.split("/");
    return kept.some((path) => {
      const { tree, want } = shapeOf(path);
      return (tree || parts.length < want.length) && want.slice(0, parts.length)
        .every((segment, i) => matches(segment, parts[i]!));
    });
  };
  for (const rel of walkFiles(dir, { sorted: true, skip: (rel, isDir) => isDir && !holds(rel) })) {
    if (isKept(kept, rel)) {
      yield rel;
    }
  }
}

/** A kept path's segments, and whether it names a tree (`a/`). */
function shapeOf(path: string): { tree: boolean; want: string[] } {
  const tree = path.endsWith("/");
  return { tree, want: (tree ? path.slice(0, -1) : path).split("/") };
}

/** Whether a path's `part` is `segment`'s, a `*` any run of characters within it. */
function matches(segment: string, part: string): boolean {
  return segment.includes("*")
    ? new RegExp(`^${segment.split("*").map((piece) =>
      piece.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")}$`, "su").test(part)
    : segment === part;
}

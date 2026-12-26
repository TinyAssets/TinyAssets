/**
 * An agent's definition (ADR-034 decision 2; the founder's calls 1 to 3 of 2026-11-21): the files
 * under `/workspace/agents/<agent>/` that make the agent, the same for every engine, and the one
 * reading of each of its JSON files. Each engine's source record says, as data, how each part
 * reaches that engine (`sources/src/schema.ts` `Definition`), so no engine is named here.
 *
 * - `agent.json`: its engine, model and run scopes (`agentFile`).
 * - `AGENTS.md`: its instructions, and `SOUL.md`, which they name.
 * - `.agents/skills/<name>/SKILL.md`: its own skills (the Agent Skills layout), which with the
 *   owner's shared ones make its skills (`skillUnion`).
 * - `mcp.json`: its own MCP servers (`agentMcp`), each a URL or a command, never a credential:
 *   a server's credential comes through the owner's connection, as a connector's does.
 * - `hooks.json`: its own hooks (`agentHooks`), each an argv run on an engine-neutral event. A
 *   hook can block a call or add context and nothing else: the format has no way to allow a
 *   call or rewrite its input, so R5's root-owned hook decides every call on every engine.
 * - `manifest.json`: what a package is, its folder being its name (ADR-039 decision 3); which
 *   folders are packages is `folderPackage`'s one rule. Installing one copies the folder as a
 *   new agent (`package_copy`); no engine reads it.
 *
 * An absent `mcp.json` or `hooks.json` is an agent with no servers or no hooks; an absent
 * `agent.json` is no agent (`AGENT_UNDEFINED`). A file that does not fit is refused whole
 * (`agent_file_invalid`, naming the file), never half-read (Fact 8).
 */
import { isHookKind, type HookKind, SERVER_NAME_UNITS, TOOL_MATCHER } from "./acts.ts";
import { RENAMED_CAPABILITIES, RUN_CAPABILITIES, type RunCapability } from "./capabilities.ts";
import { CAN, type Can, canList } from "./can.ts";
import { DEFAULT_NEEDS } from "./placement.ts";
import { keyed, object, whole } from "./checks.ts";
import { TIMER_MOST_MS } from "./deadline.ts";
import { MODEL_ID, NAME_UNITS } from "./model-record.ts";
import { MAX_LIST } from "./limits.ts";
import { ABILITIES_DIR, AGENTS_DIR, nameOf, PUBLISHED, SKILLS_DIR } from "./paths.ts";
import { Refusal } from "./refusal.ts";
import {
  AGENT_ID, CREDENTIAL_NAME, isPrintable, SOURCE_ID_CHARS, utf8Bytes, utf8Text,
} from "./text.ts";

/** The definition's files, by part, relative to the agent's directory. */
export const AGENT_FILES = Object.freeze({
  agent: "agent.json",
  instructions: "AGENTS.md",
  soul: "SOUL.md",
  skills: ".agents/skills",
  mcp: "mcp.json",
  hooks: "hooks.json",
  package: "manifest.json",
});

export const AUTO = "auto";
export const AGENT_UNDEFINED = "agent_undefined: the agent has no agent.json";
export const AGENT_DISABLED = "agent_disabled: the agent is disabled in its agent.json";
/** The run's own TinyAssets door among an engine's MCP servers: no agent server takes it. */
export const RUN_DOOR_SERVER = "tinyassets";

/**
 * The MCP prompt that carries the definition (`doors/src/definition.ts`): its name, title and
 * description, platform text a user picks it by.
 */
export const AGENT_PROMPT = Object.freeze({
  name: "agent",
  title: "Agent definition",
  description: "The user's TinyAssets agent: its AGENTS.md and SOUL.md, and a link to each of " +
    "its skills.",
});

/** The path of `agent`'s definition file `name` (`AGENT_FILES`). */
export function agentPath(agent: string, name: string): string {
  return `${AGENTS_DIR}/${agent}/${name}`;
}

/**
 * The agent whose `agent.json` is at `path`, or null for any other path: an agent exists
 * while that file does, so whatever follows an agent's life follows this path.
 */
export function agentOfFile(path: string): string | null {
  const prefix = `${AGENTS_DIR}/`;
  const name = path.startsWith(prefix) ? path.slice(prefix.length) : "";
  const at = name.indexOf("/");
  return at > 0 && name.slice(at + 1) === AGENT_FILES.agent ? name.slice(0, at) : null;
}

// ---- the skills ----

/** The file that makes a directory a skill (the Agent Skills layout). */
const SKILL_FILE = "SKILL.md";

/** The owner's files as the skill union reads them, at their `/workspace` paths. */
export interface SkillTree {
  /** The names of the directories directly in `dir`; none when it is no directory. */
  dirs(dir: string): readonly string[];
  /** Whether `path` is a file. */
  file(path: string): boolean;
}

/**
 * `agent`'s skills, each name once with the directory it is served from: the agent's own
 * (`.agents/skills` in its directory), then the owner's shared abilities
 * (`/workspace/.agents/skills`), then the owner's skills (`/workspace/skills`), the first that
 * holds a name winning it, in name order within each source. A skill is a directory, its name
 * not hidden, holding `SKILL.md`. The runner projects these into each engine's skills paths (or
 * its argv, in this order) and the doors serve them to a main agent, so both read one union.
 */
export function skillUnion(agent: string, tree: SkillTree): ReadonlyMap<string, string> {
  const chosen = new Map<string, string>();
  for (const source of [agentPath(agent, AGENT_FILES.skills), `${ABILITIES_DIR}/skills`,
                        SKILLS_DIR]) {
    for (const name of [...tree.dirs(source)].sort()) {
      if (!name.startsWith(".") && !chosen.has(name)
          && tree.file(`${source}/${name}/${SKILL_FILE}`)) {
        chosen.set(name, `${source}/${name}`);
      }
    }
  }
  return chosen;
}

/**
 * An agent's definition as the owner answers the doors (`definitionRead`), which serve it to a
 * main agent as MCP resources, the `agent` prompt and the Skills extension: its instructions
 * and soul (null when absent), and each skill of its union (`skillUnion`) with every file's
 * bytes by its path in the skill's directory. The bytes are as stored (Fact 9), never run.
 */
export interface ServedDefinition {
  readonly agent: string;
  readonly instructions: Uint8Array | null;
  readonly soul: Uint8Array | null;
  readonly skills: readonly ServedSkill[];
}

export interface ServedSkill {
  readonly name: string;
  readonly files: Readonly<Record<string, Uint8Array>>;
}

function refuse(name: string, what: string): never {
  throw new Refusal("agent_file_invalid", `${name}: ${what}`);
}

/** A definition file's bytes at `path` as text: strict UTF-8, or refused naming it. */
export function definitionText(path: string, bytes: Uint8Array): string {
  try {
    return utf8Text(bytes, "strip");
  } catch {
    throw new Refusal("agent_file_invalid", `${path} is not UTF-8 text`);
  }
}

function parsed(text: string, name: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return refuse(name, "not JSON");
  }
  return object(value) ? value : refuse(name, "a JSON object");
}

// ---- agent.json ----

const AGENT_KEYS: readonly string[] = Object.freeze(["enabled", "engine", "model", "needs",
                                                     "scopes"]);
/**
 * `agent.json`'s retired keys: a pin to one source or one key, which any full-grant run could
 * write. Which source an agent runs on is the owner's own choice, the owner policy's pin
 * (`places.sources`, ADR-040 decision 3), which only the owner writes.
 */
const RETIRED_KEYS: readonly string[] = Object.freeze(["connection", "credential"]);
/** An engine's source record's id, as wide as `SOURCE_ID`'s. */
const RECORD = new RegExp(`^(?=.{1,${SOURCE_ID_CHARS}}$)[a-z0-9][a-z0-9_-]*$`);

/**
 * `agent.json`:
 * - `engine`: a CLI source record's id (`claude-code`, `codex`, `pi`, ...), or `auto`: the
 *   engine its definition is written for, a preference among the sources the owner's policy
 *   makes acceptable, never a pin (ADR-040 decision 3, `owner/src/runs.ts` `choose`);
 * - `model` (optional): the model it is written for, a preference the same way; absent, or
 *   not run, the run is given its source's strongest by the ranking, never left to the
 *   engine's own default;
 * - `needs` (optional, `["tinyassets"]` by default): what its work needs of the place it runs
 *   at, from `placement.ts` `CAN`, matched against what each place can do; it names no place;
 * - `scopes`: the capabilities its runs' MCP door holds (`RUN_CAPABILITIES`), which an
 *   owner-started or scheduled run gets whole and a client-started run only where that
 *   client's grant holds them too (ADR-034 decision 6);
 * - `enabled` (optional, true by default): false refuses every run (`AGENT_DISABLED`).
 *
 * A file naming `credential` or `connection` (`RETIRED_KEYS`) is refused, naming the owner's
 * pin that replaced them.
 */
export interface AgentFile {
  readonly engine: string;
  readonly model: string | null;
  readonly needs: readonly Can[];
  readonly scopes: readonly RunCapability[];
  readonly enabled: boolean;
}

/** `agent.json`'s text, checked whole. */
export function agentFile(text: string): AgentFile {
  const name = AGENT_FILES.agent;
  const file = parsed(text, name);
  const retired = RETIRED_KEYS.filter((key) => Object.hasOwn(file, key));
  if (retired.length > 0) {
    refuse(name, `${retired.join(" and ")} ${retired.length === 1 ? "is" : "are"} retired: ` +
                 "the source an agent runs on is the owner's own pin, set in the owner app " +
                 "(the owner policy's places.sources)");
  }
  if (!keyed(file, [], AGENT_KEYS)) {
    refuse(name, `holds only ${AGENT_KEYS.join(", ")}`);
  }
  const { engine, model, needs, scopes, enabled } = file;
  if (typeof engine !== "string" || !RECORD.test(engine)) {
    refuse(name, "its engine is a source record's id, or auto");
  }
  // A model id as every vendor's listing names one (`MODEL_ID`): a run's model is shown in the
  // owner's app inside its own words, and a full grant's runs may write this file.
  if (model !== undefined && (typeof model !== "string" || !MODEL_ID.test(model))) {
    refuse(name, `its model is a model id: 1 to ${NAME_UNITS} printable ASCII characters, no ` +
                 "space");
  }
  if (!Array.isArray(scopes) || new Set(scopes).size !== scopes.length
      || !scopes.every((scope) => (RUN_CAPABILITIES as readonly unknown[]).includes(scope))) {
    const renamed = (Array.isArray(scopes) ? scopes : []).filter(isRenamed)
      .map((scope) => `${scope} is now ${RENAMED_CAPABILITIES[scope]}`);
    refuse(name, `its scopes are distinct capabilities of ${RUN_CAPABILITIES.join(", ")}${
      renamed.length === 0 ? "" : ` (${renamed.join(", ")})`}`);
  }
  if (enabled !== undefined && typeof enabled !== "boolean") {
    refuse(name, "its enabled is true or false");
  }
  if (needs !== undefined && !canList(needs)) {
    refuse(name, `its needs are distinct kinds of ${CAN.join(", ")}`);
  }
  return Object.freeze({
    engine: engine as string,
    model: (model as string | undefined) ?? null,
    needs: needs === undefined ? DEFAULT_NEEDS : Object.freeze([...needs as Can[]]),
    scopes: Object.freeze([...scopes] as RunCapability[]),
    enabled: (enabled as boolean | undefined) ?? true,
  });
}

function isRenamed(scope: unknown): scope is string {
  return typeof scope === "string" && Object.hasOwn(RENAMED_CAPABILITIES, scope);
}

/**
 * `agent.json`'s text with each old name in its scopes as its new one (`RENAMED_CAPABILITIES`),
 * for comparing a file from before the rename with its update; any other text as it is.
 */
function renamedScopes(text: string): string {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return text;
  }
  if (!object(file) || !Array.isArray(file["scopes"])) {
    return text;
  }
  return JSON.stringify({ ...file, scopes: file["scopes"].map((scope: unknown) =>
    isRenamed(scope) ? RENAMED_CAPABILITIES[scope] : scope) });
}

// ---- values every engine takes as they are ----

/**
 * A value an engine reads literally: printable (`isPrintable`), so no NUL, which no argument,
 * variable or C string can carry, and nothing a TOML string cannot (Codex reads a server's
 * values as TOML, and a lone surrogate or a control character fails there into another value);
 * no `${NAME}` or `$NAME`, which Claude Code's and Gemini CLI's MCP config expand from the
 * environment; and no leading `!`, which pi runs as a command for the value. So a value is the
 * same on every engine, and none reads anything from the sandbox.
 */
function literal(value: unknown, name: string, what: string): string {
  if (typeof value !== "string" || !isPrintable(value) || /\$(?:\{|[A-Za-z_])/.test(value)
      || value.startsWith("!")) {
    refuse(name, `${what} is printable text the engine takes as it is: no control character, ` +
                 "no $NAME or ${NAME}, no leading !");
  }
  return value as string;
}

function literals(value: unknown, name: string, what: string): readonly string[] {
  if (!Array.isArray(value)) {
    refuse(name, `${what} is a list of strings`);
  }
  return Object.freeze((value as unknown[]).map((item) => literal(item, name, what)));
}

// ---- mcp.json ----

/** A server the engine reaches by URL: streamable HTTP. */
export interface McpHttp {
  readonly url: string;
}

/** A server the engine starts as the run's user, by its command. */
export interface McpStdio {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

export type McpServer = McpHttp | McpStdio;

/** `mcp.json`: the agent's own servers, by name. */
export interface AgentMcp {
  readonly servers: Readonly<Record<string, McpServer>>;
}

/** A name the shell and every engine take for a variable (POSIX). */
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Whether `name` is a server's name: one an owner's rule and a hook can name its tools by
 * (`mcp:<server>:<tool>`, `TOOL_MATCHER`), with no wildcard.
 */
function serverName(name: string): boolean {
  return !name.includes("*") && TOOL_MATCHER.test(`mcp:${name}:tool`);
}

/**
 * `mcp.json`'s text, checked whole: `{"mcpServers": {<name>: <server>}}`, the shape the CLIs
 * share, each server either `{"url"}` (https, with no user or password in it) or
 * `{"command", "args"?, "env"?}`, every value literal (`literal`), no name shaped like a
 * credential (`credentialShaped`: a variable, a URL's query parameter or an argument's option),
 * and no server named as the run's own door.
 */
export function agentMcp(text: string): AgentMcp {
  const name = AGENT_FILES.mcp;
  const file = parsed(text, name);
  if (!keyed(file, ["mcpServers"]) || !object(file["mcpServers"])) {
    refuse(name, "holds only mcpServers, an object of servers by name");
  }
  const servers: Record<string, McpServer> = {};
  for (const [server, entry] of Object.entries(file["mcpServers"] as Record<string, unknown>)) {
    const what = `server ${JSON.stringify(server)}`;
    if (!serverName(server) || server === RUN_DOOR_SERVER) {
      refuse(name, `${what}: a name is letters, digits, _ and -, at most ` +
                   `${SERVER_NAME_UNITS}, and not ` +
                   `${RUN_DOOR_SERVER}, the run's own door`);
    }
    if (keyed(entry, ["url"])) {
      servers[server] = Object.freeze({ url: httpsUrl(entry["url"], name, what) });
    } else if (keyed(entry, ["command"], ["args", "env"])) {
      const command = literal(entry["command"], name, `${what}'s command`);
      if (command === "") {
        refuse(name, `${what}'s command is a program`);
      }
      servers[server] = Object.freeze({
        command,
        args: entry["args"] === undefined ? Object.freeze([])
          : optionsOf(literals(entry["args"], name, `${what}'s args`), name, what),
        env: serverEnv(entry["env"] ?? {}, name, what),
      });
    } else {
      refuse(name, `${what} is {"url"} or {"command", "args", "env"}: a credential comes ` +
                   "through a connection, never in the file");
    }
  }
  return Object.freeze({ servers: Object.freeze(servers) });
}

function httpsUrl(value: unknown, name: string, what: string): string {
  let url: URL | null = null;
  try {
    url = new URL(literal(value, name, `${what}'s url`));
  } catch {
    url = null;
  }
  if (url === null || url.protocol !== "https:" || url.username !== ""
      || url.password !== "" || url.hash !== ""
      || [...url.searchParams.keys()].some(credentialShaped)) {
    refuse(name, `${what}'s url is https, with no user, password, fragment or query ` +
                 "parameter shaped like a credential");
  }
  return value as string;
}

/**
 * Whether a variable's, a query parameter's or an option's `name` is shaped like a credential,
 * an endpoint or a proxy (`CREDENTIAL_NAME`, `-` read as `_`): a credential comes through a
 * connection, never in the file.
 */
function credentialShaped(name: string): boolean {
  return CREDENTIAL_NAME.test(name.toUpperCase().replaceAll("-", "_"));
}

/** `args`, none an option (`-x`, `--x`, `--x=v`) whose name is `credentialShaped`. */
function optionsOf(args: readonly string[], name: string, what: string): readonly string[] {
  const option = args.find((arg) => credentialShaped(/^--?([^=]*)/.exec(arg)?.[1] ?? ""));
  if (option !== undefined) {
    refuse(name, `${what}'s args give ${JSON.stringify(option)}: an option is never one ` +
                 "shaped like a credential, an endpoint or a proxy");
  }
  return args;
}

function serverEnv(value: unknown, name: string, what: string):
    Readonly<Record<string, string>> {
  if (!object(value)) {
    refuse(name, `${what}'s env is an object of variables`);
  }
  const env: Record<string, string> = {};
  for (const [variable, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!ENV_NAME.test(variable) || credentialShaped(variable)) {
      refuse(name, `${what}'s env sets ${JSON.stringify(variable)}: a variable is a name, ` +
                   "never one shaped like a credential, an endpoint or a proxy");
    }
    env[variable] = literal(entry, name, `${what}'s env ${variable}`);
  }
  return Object.freeze(env);
}

// ---- hooks.json ----

/**
 * The engine-neutral events a hook runs on: whether each is a tool call's, which a hook's
 * `match` narrows, and what a hook's answer may do on it, which the dispatcher reads
 * (`sandbox/runner/core/hooks.ts`): `block` it (the call, or the prompt), or add `context` for the
 * model. Nothing else: on every other event a hook only sees what happened, so no engine's
 * own reading of an answer there (a stop refused, a compaction blocked, a result replaced)
 * is ever reached.
 */
export const HOOK_EVENTS = Object.freeze({
  pre_tool: Object.freeze({ tool: true, block: true, context: false }),
  post_tool: Object.freeze({ tool: true, block: false, context: false }),
  prompt: Object.freeze({ tool: false, block: true, context: true }),
  session_start: Object.freeze({ tool: false, block: false, context: true }),
  stop: Object.freeze({ tool: false, block: false, context: false }),
  session_end: Object.freeze({ tool: false, block: false, context: false }),
  pre_compact: Object.freeze({ tool: false, block: false, context: false }),
});

export type HookEvent = keyof typeof HOOK_EVENTS;

/** Whether `name` is one of `HOOK_EVENTS`. */
export function isHookEvent(name: unknown): name is HookEvent {
  return typeof name === "string" && Object.hasOwn(HOOK_EVENTS, name);
}

/**
 * The tool calls a hook runs on: any call of one of the kinds (`acts.json`, each engine's own
 * names in its record's `decide.kinds`), or of one of the tools (`mcp:<server>:<tool>`, as a
 * rule names them). Absent, every call.
 */
export interface HookMatch {
  readonly kinds?: readonly HookKind[];
  readonly tools?: readonly string[];
}

/**
 * The most whole seconds a hook's timer may run, its own `timeout_s` or its engine's cut of the
 * dispatcher (a record's `cut_s`): `TIMER_MOST_MS` in whole seconds, the dispatcher's own timer
 * and Gemini CLI's (each Node's).
 */
export const CUT_MOST_S = (TIMER_MOST_MS - TIMER_MOST_MS % 1000) / 1000;

/**
 * How long before its engine's cut (a record's `cut_s`, so longer than this) the dispatcher
 * answers: its start after the engine's timer, and its answer, fit in it.
 */
export const CUT_MARGIN_MS = 10_000;

/** One hook: what it runs (an argv, never a shell line), on which calls, for how long. */
export interface Hook {
  readonly match?: HookMatch;
  readonly run: readonly string[];
  /**
   * Whole seconds up to `CUT_MOST_S`, the owner's own setting; absent, none: the hook runs
   * until it ends, the run ends or its engine's cut of the dispatcher nears (each record's
   * `cut_s`, the most Node's timer takes, about 24.8 days), where the dispatcher stops it and
   * fails, so a call it would block is held on every engine. On `session_end` its engine's own
   * shorter hold ends it first: Codex's 3 s, Claude Code's 60 s.
   */
  readonly timeout_s?: number;
}

/** `hooks.json`: the agent's hooks, by event, every event listed. */
export interface AgentHooks {
  readonly hooks: Readonly<Record<HookEvent, readonly Hook[]>>;
}

/**
 * `hooks.json`'s text, checked whole: `{"hooks": {<event>: [<hook>]}}`, each event one of
 * `HOOK_EVENTS`, each hook its `run` (a program and its arguments), a `match` on a tool
 * event's only, and a `timeout_s`. There is no field to allow a call or change its input.
 */
export function agentHooks(text: string): AgentHooks {
  const name = AGENT_FILES.hooks;
  const file = parsed(text, name);
  if (!keyed(file, ["hooks"]) || !object(file["hooks"])) {
    refuse(name, "holds only hooks, an object of hooks by event");
  }
  const events = file["hooks"] as Record<string, unknown>;
  const unknown = Object.keys(events).find((event) => !isHookEvent(event));
  if (unknown !== undefined) {
    refuse(name, `${JSON.stringify(unknown)} is not an event; the events are ` +
                 Object.keys(HOOK_EVENTS).join(", "));
  }
  const hooks = Object.fromEntries(Object.keys(HOOK_EVENTS).map((event) => {
    const list = events[event] ?? [];
    if (!Array.isArray(list)) {
      refuse(name, `${event} is a list of hooks`);
    }
    return [event, Object.freeze((list as unknown[]).map((entry, index) =>
      hook(entry, event as HookEvent, name, `${event}[${index}]`)))];
  }));
  return Object.freeze({ hooks: Object.freeze(hooks) as AgentHooks["hooks"] });
}

/** Whether `hooks` holds any hook: a run of it carries hooks, which not every place does. */
export function carriesHooks(hooks: AgentHooks): boolean {
  return Object.values(hooks.hooks).some((list) => list.length > 0);
}

function hook(entry: unknown, event: HookEvent, name: string, what: string): Hook {
  if (!keyed(entry, ["run"], ["match", "timeout_s"])) {
    refuse(name, `${what} is its run, and optionally match and timeout_s: a hook blocks or ` +
                 "adds context, never allows or changes a call");
  }
  if (!Array.isArray(entry["run"]) || entry["run"].length === 0 || entry["run"][0] === "") {
    refuse(name, `${what}'s run is a program and its arguments, a list, never a shell line`);
  }
  const run = (entry["run"] as unknown[]).map((arg) => {
    if (typeof arg !== "string" || arg.includes("\0")) {
      refuse(name, `${what}'s run is strings with no NUL`);
    }
    return arg as string;
  });
  const timeout = entry["timeout_s"];
  if (timeout !== undefined && !whole(timeout, 1, CUT_MOST_S)) {
    refuse(name, `${what}'s timeout_s is whole seconds from 1 to ${CUT_MOST_S}, ` +
                 "the most Node's timer takes");
  }
  const match = entry["match"];
  if (match !== undefined && !HOOK_EVENTS[event].tool) {
    refuse(name, `${what}: only a tool event's hook has a match`);
  }
  return Object.freeze({
    ...(match === undefined ? {} : { match: hookMatch(match, name, what) }),
    run: Object.freeze(run),
    ...(timeout === undefined ? {} : { timeout_s: timeout as number }),
  });
}

function hookMatch(value: unknown, name: string, what: string): HookMatch {
  const distinct = (list: unknown, test: (item: unknown) => boolean) =>
    Array.isArray(list) && list.length > 0 && new Set(list).size === list.length
    && list.every(test);
  if (!keyed(value, [], ["kinds", "tools"]) || Object.keys(value).length === 0
      || (value["kinds"] !== undefined && !distinct(value["kinds"], isHookKind))
      || (value["tools"] !== undefined && !distinct(value["tools"], (tool) =>
        typeof tool === "string" && TOOL_MATCHER.test(tool)))) {
    refuse(name, `${what}'s match is kinds (tool kinds acts.json names) or tools ` +
                 "(mcp:<server>:<tool>, * matching any run), each distinct, at least one");
  }
  return Object.freeze({
    ...(value["kinds"] === undefined ? {}
      : { kinds: Object.freeze([...value["kinds"] as HookKind[]]) }),
    ...(value["tools"] === undefined ? {}
      : { tools: Object.freeze([...value["tools"] as string[]]) }),
  });
}

// ---- manifest.json ----

/**
 * `manifest.json`: what a package is, the words the owner app's New agent picker shows beside
 * its folder's name (`doors/src/app.ts` `packageList`).
 */
export interface AgentPackage {
  readonly description: string;
}

/**
 * The most bytes a `manifest.json`'s text holds, a technical ceiling (`limits-audit.md`): a
 * description of Agent Skills' most, 1,024 characters, fits written at its widest (a six-byte
 * escape each), and the app's list of packages reads at most `MAX_LIST` manifests a draw.
 */
export const PACKAGE_MANIFEST_MAX = 8 * 1024;
/**
 * The most bytes a `manifest.json` file holds whose text can fit: the text and a byte-order
 * mark (U+FEFF, three bytes in UTF-8), which `definitionText` drops before the reader reads.
 */
export const PACKAGE_FILE_MAX = PACKAGE_MANIFEST_MAX + 3;

/** How a manifest past `PACKAGE_MANIFEST_MAX` is refused, its text read or its file unread. */
const PACKAGE_PAST = `is past ${PACKAGE_MANIFEST_MAX} bytes, the most a manifest holds`;

/**
 * `manifest.json`'s text, checked whole: `{"description": <text>}`, and nothing else, within
 * `PACKAGE_MANIFEST_MAX`. No name: the folder is the package's name, as it is the agent's, so a
 * copy needs no second one kept equal to its new folder. No version and no list of files: a copy
 * is never updated from its package, and the folder's layout is its list.
 */
export function agentPackage(text: string): AgentPackage {
  const name = AGENT_FILES.package;
  if (utf8Bytes(text) > PACKAGE_MANIFEST_MAX) {
    refuse(name, PACKAGE_PAST);
  }
  const file = parsed(text, name);
  if (!keyed(file, ["description"])) {
    refuse(name, "holds only a description");
  }
  const { description } = file;
  if (typeof description !== "string" || description === "" || !isPrintable(description)) {
    refuse(name, "its description is printable text, not empty");
  }
  return Object.freeze({ description: description as string });
}

/** What a package is, as every refusal of a folder that is none says it. */
const PACKAGE_IS = `a package is an agent's folder holding its ${AGENT_FILES.agent} and a ` +
  `${AGENT_FILES.package}`;

/** A folder's entry for one of a package's two files, as `Files.stat` answers it. */
export interface PackageEntry {
  readonly kind: string;
  readonly size: number;
}

/** What a folder holds of a package, as its reader found it (`folderPackage`). */
export interface PackageHeld {
  /** Its `agent.json` entry, or null where nothing is. */
  readonly agent: PackageEntry | null;
  /** Its `manifest.json` entry, or null where nothing is. */
  readonly manifest: PackageEntry | null;
  /** The manifest's bytes, read only where `packageRead` says, else null. */
  readonly bytes: Uint8Array | null;
}

/** Whether a reader reads a manifest's bytes: a file within `PACKAGE_FILE_MAX`. */
export function packageRead(manifest: PackageEntry | null): boolean {
  return manifest?.kind === "file" && manifest.size <= PACKAGE_FILE_MAX;
}

/**
 * The package `folder` is, the one rule both its readers keep: the owner app's list
 * (`doors/src/app.ts` `packageList`) and the install (`owner/src/packages.ts`). A folder whose
 * `manifest.json` is no file is no package (`not_found`); one with a manifest is one only
 * holding an `agent.json` file (`invalid`) and a manifest within `PACKAGE_MANIFEST_MAX`, told
 * from its size where its bytes are unread past `PACKAGE_FILE_MAX`, that its reader takes
 * (`agentPackage`).
 */
export function folderPackage(folder: string, held: PackageHeld): AgentPackage {
  const { agent, manifest, bytes } = held;
  if (manifest?.kind !== "file") {
    throw new Refusal("not_found", `${folder} holds no ${AGENT_FILES.package}: ${PACKAGE_IS}`);
  }
  if (agent?.kind !== "file") {
    throw new Refusal("invalid", `${folder} holds no ${AGENT_FILES.agent}: ${PACKAGE_IS}`);
  }
  if (bytes === null) {
    if (!packageRead(manifest)) {
      refuse(AGENT_FILES.package, PACKAGE_PAST);
    }
    throw new Error(`${folder}'s ${AGENT_FILES.package} is within its bound and was not read`);
  }
  return agentPackage(definitionText(`${folder}/${AGENT_FILES.package}`, bytes));
}

// ---- published.json ----

/**
 * The owner's `published.json` (`PUBLISHED`), checked whole: `{"packages": [<folder>, ...]}`, the
 * folders of `/workspace/agents/` another owner may find and install (`owner/src/packages.ts`),
 * each an agent's id, named once, and nothing else. At most `MAX_LIST`, the files plane's one
 * page: the directory reads each one's manifest in one answer, as the app's list does a page.
 * The owner publishes by naming a folder and withdraws by taking it out.
 */
export function publishedPackages(text: string): readonly string[] {
  const name = nameOf(PUBLISHED);
  const file = parsed(text, name);
  const { packages } = file;
  if (!keyed(file, ["packages"]) || !Array.isArray(packages)) {
    refuse(name, "holds only packages, a list of folders of /workspace/agents");
  }
  const listed = packages as unknown[];
  if (listed.length > MAX_LIST) {
    refuse(name, `names at most ${MAX_LIST} packages`);
  }
  if (!listed.every((each) => typeof each === "string" && AGENT_ID.test(each))
      || new Set(listed).size !== listed.length) {
    refuse(name, "names each package once, by its folder's name: an agent's id");
  }
  return Object.freeze(listed as string[]);
}

// ---- the definition's files ----

/** The reader of the definition's JSON file `file`, or null for any other name. */
function readerOf(file: string): ((text: string) => unknown) | null {
  return file === AGENT_FILES.agent ? agentFile : file === AGENT_FILES.mcp ? agentMcp
    : file === AGENT_FILES.hooks ? agentHooks : file === AGENT_FILES.package ? agentPackage
      : null;
}

/** Which of the definition's JSON files a stored path is, or null for any other path. */
export function definitionFileOf(path: string): string | null {
  const prefix = `${AGENTS_DIR}/`;
  const [agent, file, ...rest] = path.startsWith(prefix)
    ? path.slice(prefix.length).split("/") : [];
  return agent !== undefined && AGENT_ID.test(agent) && rest.length === 0
    && file !== undefined && readerOf(file) !== null ? file : null;
}

/** The text of a definition file at `path`, checked whole by its reader; any other, as it is. */
export function checkDefinitionFile(path: string, text: string): void {
  const file = definitionFileOf(path);
  if (file !== null) {
    readerOf(file)!(text);
  }
}

/**
 * What replacing a definition file's `before` (null when there was none, and so when it does not
 * read) with `after` adds to what the agent may do, or null: scopes `agent.json` adds (a
 * renamed scope in `before` read as its new name, the same consent), servers `mcp.json` adds
 * or changes, hooks `hooks.json` adds or changes.
 */
export function definitionWidening(file: string, before: string | null, after: string):
    string | null {
  const read = <T>(reader: (text: string) => T, none: T): T => {
    try {
      return before === null ? none : reader(before);
    } catch {
      return none;
    }
  };
  const added = (had: readonly string[], has: readonly string[]) =>
    has.filter((item) => !had.includes(item));
  if (file === AGENT_FILES.agent) {
    const scopes = added(read((text) => agentFile(renamedScopes(text)), null)?.scopes ?? [],
                         agentFile(after).scopes);
    return scopes.length === 0 ? null : `agent.json adds the scopes ${scopes.join(", ")}`;
  }
  if (file === AGENT_FILES.mcp) {
    const had = read(agentMcp, { servers: {} }).servers;
    const servers = Object.entries(agentMcp(after).servers).filter(([name, server]) =>
      JSON.stringify(had[name]) !== JSON.stringify(server)).map(([name]) => name);
    return servers.length === 0 ? null
      : `mcp.json adds or changes the servers ${servers.join(", ")}`;
  }
  if (file === AGENT_FILES.hooks) {
    const had = read(agentHooks, null)?.hooks;
    const events = Object.entries(agentHooks(after).hooks).filter(([event, hooks]) =>
      added((had?.[event as HookEvent] ?? []).map((hook) => JSON.stringify(hook)),
            hooks.map((hook) => JSON.stringify(hook))).length > 0).map(([event]) => event);
    return events.length === 0 ? null
      : `hooks.json adds or changes hooks on ${events.join(", ")}`;
  }
  return null;
}

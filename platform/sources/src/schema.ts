/**
 * Model source records: what an owner can connect, as data. Each is an editable JSON file
 * (`platform/sources/records/`, Direction 3), ported from the Python's
 * `tinyassets/providers/source_records/`, and checked whole (`check.ts`), so a record that
 * does not fit fails loudly where it is used and in the tests, never half-read.
 *
 * A record names how it connects (`connect`):
 * - `api_key`: a pasted key, sealed by the gateway (`doors/src/connect.ts`).
 * - `oauth`: an authorization-code flow with PKCE, its code exchanged by the gateway:
 *   `rfc6749` (RFC 6749 and 7636, tokens) or `pkce_key_exchange` (a key exchange,
 *   OpenRouter's: the code buys an API key).
 * - `cli`: an engine (ADR-033 decision 2, ADR-034 decisions 1 and 5): a provider's own
 *   unmodified command-line agent, run whole in the owner's sandbox, never a backend of
 *   ours, so it has no single-inference `invoke`. It never enters the gateway, so it names
 *   no upstream. Its record is everything the sandbox runner needs, as data (`CliSpec`):
 *   install, sign-in, the new-run and resume invocations and their event matchers, how the
 *   agent's definition reaches it, the MCP template, tool filters and unattended flags, its
 *   home, the credentials it runs on, whether each may run unattended (with the vendor
 *   page that says so), its `session_paths`, which sync to the owner's files, and its
 *   `secret_paths`, which never leave the sandbox (ADR-039 decision 2.20). Every path is
 *   under `{home}`, the runner's engine home, which is sandbox-only and outside
 *   `/workspace`, so secret and session paths compare in one namespace. A prompt goes on
 *   stdin or joined to its option (`--prompt={prompt}`), never bare; no value configures
 *   the engine to nothing (an empty argument, list or map); a run on the vendor's own
 *   sign-in carries none of the variables its `forbid_env` lists, its API-key variables
 *   among them. The checker holds shape only: no vendor is named there.
 *
 * A CLI's own pre-tool hook (`decide`, R5 P-hooks; d3 §N3) is data too: where its root-owned
 * config goes, its template, the CLI's own names for each tool kind and for an MCP tool, and
 * whether a hook that cannot start lets the call through; or why none holds.
 *
 * A gateway source (`api_key`, `oauth`) names the pi-ai provider (`custom` for a declared
 * endpoint), the APIs its models speak, each at its base URL (`apis`, all at one origin), how
 * the secret is sent (`auth`), the setup check (`verify_url`), the only endpoints the secret
 * may reach, and its `engines`: the CLI records that can run on it through the egress door.
 * One connection serves every API of its source: a run is given the base of its model's API
 * (`contract/src/egress.ts` `sealedBase`), the owner naming every run's model and the route
 * probe each API's (`sandbox/runner/probes.ts`), so the APIs' order means nothing. pi-ai's
 * catalog supplies a known
 * provider's base URLs and models, and a record of one restates them (the sources guard holds
 * each API's base equal to its models'); only a `custom` record declares its own models.
 * Those values are what the gateway seals with the secret. They are checked by the
 * gateway's own `source` (so its API table, its endpoint and URL grammar are the
 * one rule), in the checker and again in the gateway when it seals.
 *
 * A record from outside the platform's own is marked `curated: false`, and sends its key to one
 * origin: the owner's own, an endpoint it declares in its files (`catalog.ts` `ownerRecord`),
 * and, none yet, an MCP server's authorization server or a source from an owner's package.
 */
import type { HookKind } from "../../contract/src/acts.ts";
import type { HookEvent } from "../../contract/src/agent-definition.ts";
import type {
  CreditRead, Endpoint, ListingRead, Upstream,
} from "../../contract/src/egress-scope.ts";
import type { Refusal } from "../../contract/src/refusal.ts";
import type { EngineEvents } from "../../contract/src/run-events.ts";
import type { CredentialKind, EnginePlace } from "../../contract/src/sandbox.ts";

export type ConnectMethod = "api_key" | "oauth" | "cli";

/** An RFC 6749 authorization-code source (`protocol: "rfc6749"`). */
export interface Rfc6749 {
  readonly protocol: "rfc6749";
  readonly authorization_endpoint: string;
  readonly authorize_params: Readonly<Record<string, string>>;
  readonly scope?: string;
  readonly client_id: string;
  readonly token_endpoint: string;
  readonly revocation_endpoint?: string;
  readonly resource?: string;
  /** The authorization server's issuer (RFC 8414), which an `iss` response must name. */
  readonly issuer?: string;
  /** Its metadata's RFC 9207 flag: every authorization response then carries `iss`. */
  readonly authorization_response_iss_parameter_supported?: true;
}

/** A key exchange (OpenRouter's): the code buys an API key. */
export interface UserKey {
  readonly protocol: "pkce_key_exchange";
  readonly authorization_endpoint: string;
  readonly authorize_params: Readonly<Record<string, string>>;
  readonly exchange_endpoint: string;
}

export type OAuthSpec = Rfc6749 | UserKey;

/**
 * How the engine binary is installed into the sandbox template, pinned: an npm package by
 * version, integrity and the digest of its committed lock (`platform/sources/locks/<id>/`),
 * a pip package by version and the digest of its committed hashed requirements, or a
 * binary by its https URL and SHA-256.
 *
 * An npm package installs with no script too (`sandbox/runner/core/install.ts`), so each lock
 * package with an install script says what its script does there, as data: the one file a
 * script places (`placed`), or why the script changes nothing the CLI runs on
 * (`inert_scripts`); the sources guard holds every scripted package to one of them.
 */
export type Install =
  | { readonly manager: "npm"; readonly package: string; readonly version: string;
      readonly integrity: string; readonly lock_sha256: string; readonly bin: string;
      readonly verify_argv: readonly string[]; readonly placed?: Placed;
      readonly inert_scripts?: readonly InertScript[] }
  | { readonly manager: "pip"; readonly package: string; readonly version: string;
      readonly lock_sha256: string; readonly bin: string; readonly verify_argv: readonly string[] }
  | { readonly manager: "binary"; readonly url: string; readonly sha256: string;
      readonly version: string; readonly bin: string; readonly verify_argv: readonly string[] };

/**
 * The file an npm package's install script puts in place, done by the install with no script:
 * `from`, with `{system}` this computer's `<os>-<cpu>` (one of `systems`), hard-linked (or
 * copied) over `to`, both paths in the engine's folder. It stands in for the script of the
 * package `to` is in, and names the one platform package of `from` this system installs, so
 * no other platform package (a musl twin of a glibc one) is fetched. From the script's own
 * source (`cite`, read on `read`).
 */
export interface Placed {
  readonly from: string;
  readonly to: string;
  readonly systems: readonly string[];
  readonly why: string;
  readonly cite: string;
  readonly read: string;
}

/**
 * A lock package (its path in the lock, `node_modules/…`) whose install script the install
 * with no script skips, and why that changes nothing the CLI runs on, from its source at the
 * lock's version of it (`version`, which `cite` names), so another version is read again.
 */
export interface InertScript {
  readonly package: string;
  readonly version: string;
  readonly why: string;
  readonly cite: string;
  readonly read: string;
}

/**
 * One run of the engine (ADR-034 decision 4.3): a new conversation's argv, and the argv
 * that resumes one by its session id (`{sid}`).
 */
export interface Engine {
  readonly argv: readonly string[];
  readonly resume_argv: readonly string[];
  /**
   * The argv that resumes a session written at another place (`StartDoc.session_moved`), by
   * its id, where the engine resumes one there only as a new session of its own (pi's
   * `--fork`, whose new id its events report); absent, `resume_argv` resumes it anywhere.
   */
  readonly fork_argv?: readonly string[];
  readonly stdin?: "{prompt}";
  /**
   * How the engine reads a prompt as one of its own commands: one that starts with `lead` (a
   * slash command, which may run a bundled skill's inline shell commands outside the decide
   * hook), which the runner never hands it, so a prompt that starts so goes with `pad` before
   * it, which the engine reads as text; probed (`desktop/test/policy-probe.mjs`).
   */
  readonly commands?: { readonly lead: string; readonly pad: string; readonly why: string;
                        readonly cite: string; readonly read: string };
  /** The run's model, `{model}` (every run names one). */
  readonly model_argv: readonly string[];
  readonly events: EngineEvents;
}

/**
 * Where the agent's canonical `AGENTS.md` is read, and what would shadow it: a run is refused
 * while one of `shadowed_by` is in its cwd or an ancestor under `/workspace`, or while the
 * `file`s there hold more than `max_bytes` together, which the engine would cut or skip; from
 * the vendor's page (`cite`, read on `read`).
 */
export interface Instructions {
  readonly file: string;
  /**
   * Instruction files the engine reads in place of `file`, or beside it where a directory has
   * none (pi's `CLAUDE.md`): any of them, anywhere on the path, refuses the run.
   */
  readonly shadowed_by: readonly string[];
  /** The engine's cap on the instructions it reads, whole bytes; absent, none. */
  readonly max_bytes?: number;
  /** The engine's own words for `max_bytes`, from `cite`, where the cap is the engine's. */
  readonly said?: string;
  /** Where `max_bytes` comes from, when it is the model's (its context window), not the CLI's. */
  readonly limit?: { readonly why: string; readonly cite: string; readonly read: string };
  /**
   * The arguments that hand the engine `file` itself, every run alike (`{instructions}`, its
   * path in the agent's directory, verbatim, no import followed), where no project source of
   * the engine's reads it (`DefinitionNative.sources`); none while the agent has no such file.
   */
  readonly argv?: readonly string[];
  /** The record's file whose template makes the engine read `file`. */
  readonly setting?: string;
  readonly cite: string;
  readonly read: string;
}

/**
 * How the agent's own hooks (`hooks.json`) reach the engine: through the runner's dispatcher
 * (`sandbox/runner/core/hooks.ts`, `<runner> hooks <event>`), which the engine runs from a file in
 * the root-owned layer its `decide` hook is in, and which runs each of the agent's hooks the
 * event's call matches from the run's own file of the event's (`{system}/hooks.<event>.json`,
 * there only where its agent has hooks on it). The dispatcher answers in the
 * one shape every engine here reads: exit 2 and the reason on stderr blocks, exit 0 and
 * `hookSpecificOutput.additionalContext` (under the event's `hookEventName`) adds context.
 * - `events`: the engine's own name of each engine-neutral event (`HOOK_EVENTS`), every one.
 * - `file`: where the dispatcher's entries go: `decide.file` (a shared one is that alone), or
 *   another file of the run's own under `{system}`.
 * - `template`: what the file holds once; `each`: what it holds for each event it carries,
 *   `{event}` the event, `{native}` the engine's name of it, `{on_failure}` what a dispatcher
 *   that fails does to it (`block` where the event takes a block, else `continue`, by
 *   `HOOK_EVENTS`). A file every run shares carries
 *   every event (any run's agent may have a hook on it); a run's own carries the events the
 *   run's agent has hooks on, and is written only when there is one. `{dispatcher}` is the
 *   dispatcher's shell command line before its event, which starts the dispatcher only where
 *   the run has hooks on the event (`dispatcherCommand`), `{dispatcher_argv}` its argv as JSON, and
 *   `{hook_events}` the run's events as JSON. Several parts of one JSON file merge, lists
 *   joined; of any other file, their texts are joined.
 * - `cut_s`: where the engine ends a hook entry past a timeout, the one `each` sets on the
 *   dispatcher's (`{cut_s}` in seconds, `{cut_ms}` in milliseconds), whole seconds; the
 *   dispatcher answers before it (`sandbox/runner/core/hooks.ts`), so no engine's own reading
 *   of a timed-out hook (Codex's and Gemini CLI's let the call through) is ever reached.
 * - `argv`: what loads a file of the run's own, added whenever the file is written.
 * - `runs`: how the engine runs the dispatcher (a shell and its arguments, or `exec`, the
 *   record's own file starting it by its argv), which its start check runs it through.
 * - `fails`: whether a dispatcher that cannot start lets the call through (`open`) or blocks it.
 * - `alterable`: how the agent can change what the dispatcher does, where it can (the owner's
 *   note says its hooks are not held there).
 * - `cite`, `read`: the vendor's hooks page, and when it was read.
 * An engine with no root-owned layer has none (`unsupported`), as its `decide` has none.
 */
/**
 * Where a device's run takes a hook file every run of a place would otherwise share: `file`
 * `{inline}`, its text put into `argv` where `{inline}` stands, never on disk, so nothing the
 * agent writes changes it once the CLI started (`device-hooks.md` §3, §4). A record names it
 * once per file: a hooks spec sharing the decide hook's file takes the decide hook's.
 */
export interface DevicePlacement {
  readonly file: "{inline}";
  readonly argv: readonly string[];
  /**
   * The kinds of the owner's rules a device's run holds by it (`acts.json` `kinds`): a kind
   * the CLI also runs by a way only its policy tier closes (Claude Code's `shell`) is the
   * tier's (`policy.holds`), held only where the device reports the tier holds (`placesAt`).
   */
  readonly holds: readonly HookKind[];
  /**
   * The files in the engine's home the CLI loads hooks, skills or settings from, which the
   * device's fence watches with the run's own (`desktop/runner/fence.ts`).
   */
  readonly fence: readonly string[];
  /**
   * The engine's own policy tier for one process, handed by its flag (Claude Code's
   * `--managed-settings`, the SDK's parent tier), and the rule kinds it holds besides `holds`.
   * An admin source of the machine's own (`admin_sources`, by system), or one its sign-in
   * may draw from a server (`signin`), sets that tier aside and may turn the placement's hook
   * off, so where the device can't report the tier held, the placement holds no kind at all
   * (`placesAt`); each probed (`desktop/test/policy-probe.mjs`).
   */
  readonly policy?: {
    readonly flag: string;
    readonly settings: Readonly<Record<string, unknown>>;
    readonly holds: readonly HookKind[];
    readonly admin_sources: Readonly<Record<"darwin" | "linux", readonly string[]>>;
    readonly merge: { readonly key: string; readonly value: string };
    /**
     * The runs and sign-ins no server-managed policy can reach: a run on one of `credentials`
     * (the device's own sign-in, never a key), whose sign-in there, by the record's own login
     * status check (`login.status_argv`), matches its `status_equals`, names one of `plans` by
     * `key`, and names none of `absent`. Any other run, answer, or none, holds nothing there.
     */
    readonly signin: { readonly credentials: readonly CredentialKind[];
                       readonly key: string; readonly plans: readonly string[];
                       readonly absent: readonly string[];
                       /**
                        * Who is signed in, read at once from the engine's own file (`file`,
                        * under `{home}`, its dotted `keys`) at each change a run sees: another
                        * account or organization, even for a moment, stops a run (`Recheck`).
                        */
                       readonly who: { readonly file: string; readonly keys: readonly string[] };
                       readonly why: string; readonly cite: string; readonly read: string };
    readonly why: string;
    readonly cite: string;
    readonly read: string;
  };
}

export type DefinitionHooks =
  | { readonly events: Readonly<Record<HookEvent, string>>; readonly file: string;
      readonly template?: string; readonly each?: string; readonly argv?: readonly string[];
      readonly cut_s?: number; readonly device?: DevicePlacement;
      readonly runs: { readonly shell: readonly string[] } | { readonly exec: true };
      readonly fails: "open" | "closed"; readonly alterable?: string;
      readonly cite: string; readonly read: string }
  | { readonly unsupported: string };

/**
 * How the agent's skills reach the engine: `paths`, the folders in the agent's directory each
 * skill is linked into (the projection); `argv_each`, the arguments the run adds for each
 * skill, `{skill}` its directory.
 */
export interface DefinitionSkills {
  readonly paths: readonly string[];
  readonly argv_each?: readonly string[];
  /**
   * The agent's skills as a plugin of the run's own, every run's one path to them
   * (`ruled-skills.md`): each skill copied, never linked, into `dir`'s `skills/` (a folder
   * under the run's `{system}`), beside a manifest the runner writes at `manifest` (its path
   * in `dir`, the engine's plugin format's) naming the plugin `name` (`{agent}`) and nothing
   * else, handed to the engine by `argv`. A skill whose frontmatter holds a top-level key of
   * `refuses`, or that can't be read, refuses the run.
   */
  readonly plugin?: { readonly dir: string; readonly argv: readonly string[];
                      readonly manifest: string;
                      readonly name: string; readonly refuses: readonly string[];
                      readonly why: string; readonly cite: string; readonly read: string };
}

/**
 * The engine's own layers an agent's folder could hold beside its definition (its settings,
 * custom commands, subagents, extensions), which the definition never renders: `refuses`, the
 * paths the engine loads them from, relative to its cwd and each ancestor under `/workspace`,
 * a run refused while one is there (Fact 8: never a file loaded beside the definition, nor one
 * silently ignored); `argv`, what keeps the engine from loading the rest, or from starting
 * what a part of the definition names for it alone, on every run; from the vendor's page
 * (`cite`, read on `read`).
 */
export interface DefinitionNative {
  readonly refuses: readonly string[];
  readonly argv?: readonly string[];
  /**
   * The engine's own setting sources, narrowed alike on every run at each place (`sandbox`,
   * `device`), so no project source of the engine's loads anything, and the definition reaches
   * it by argv alone (`ruled-skills.md`); with the source that says so.
   */
  readonly sources?: { readonly sandbox: readonly string[]; readonly device: readonly string[];
                       readonly why: string; readonly cite: string; readonly read: string };
  readonly cite: string;
  readonly read: string;
}

/**
 * How the agent's definition (`contract/src/agent-definition.ts`) reaches the engine, part by
 * part: its instructions, its skills, the engine's own layers kept out and its own hooks. Its
 * own MCP servers go where the run's door does (`Mcp`).
 */
export interface Definition {
  readonly instructions: Instructions;
  readonly skills: DefinitionSkills;
  readonly native: DefinitionNative;
  readonly hooks: DefinitionHooks;
}

/**
 * How a run's MCP servers reach the engine, each the same way: TinyAssets' run-scoped door
 * (`RUN_DOOR_SERVER`, an `http` server), which every engine's run takes, and the agent's own
 * (`mcp.json`, as its run's admission kept them).
 * - `servers`: the dotted key every server goes under, in `file` (JSON), or with `flag` as one
 *   `<flag> <servers>.<name>.<key>=<value>` pair a value (a map one pair an entry,
 *   `.<key>.<entry>`), each value JSON, which TOML reads as its own.
 * - `http`, `stdio`: a server's entry in the engine's own keys, each value a fixed text or the
 *   server's own (`{url}`; `{command}`, `{args}`, `{env}`).
 * - `template`: what else `file` holds, merged over the servers (the door's own header, the
 *   file's other settings); `names`, a dotted key of `file` whose list names every server.
 * - `argv`: what makes the engine read them (`{mcp_config}` is `file`); `argv_each`, what each
 *   server adds, `{name}` its name.
 * - `door`: fixed keys the run's own door's entry adds to `http`, and no other server's: what
 *   the engine is told of TinyAssets' door alone (Codex: its tools run unasked, where the
 *   agent's own servers keep the engine's default). None is a key `http` or the `template`'s
 *   door entry sets: the template is merged over the servers, and would win.
 * - `trust`: why the engine runs them with no prompt, and loads no other.
 * - `via`: where the engine takes no direct call of a server's tool by its name (`decide.mcp`),
 *   the engine's own tool a model calls instead, free-form, with `input` (`{tool}` the tool's
 *   name). The route probe calls the run's door's tool this way.
 */
export interface Mcp {
  readonly servers: string;
  readonly file?: string;
  /**
   * Where a device's run takes the file instead: the run's own, under `{system}`, where every
   * run of a vendor sign-in shares the engine's one home (`device-hooks.md` §6).
   */
  readonly device_file?: string;
  readonly template?: string;
  readonly flag?: string;
  readonly http: Readonly<Record<string, string>>;
  readonly stdio: Readonly<Record<string, string>>;
  readonly names?: string;
  readonly argv: readonly string[];
  readonly argv_each?: readonly string[];
  readonly door?: Readonly<Record<string, string>>;
  readonly trust: string;
  readonly via?: { readonly tool: string; readonly input: string };
}

/** A tool filter: joined into `{tools}`, one argv per tool (`{tool}`), or a file's key. */
export type ToolFilter =
  | { readonly argv: readonly string[]; readonly join: string }
  | { readonly argv: readonly string[]; readonly each: true }
  | { readonly file: string; readonly key: string };

/** Whether unattended runs on one credential at one place are allowed, with the vendor page. */
export type Unattended =
  | { readonly allowed: true; readonly cite: string; readonly read: string }
  | { readonly allowed: false; readonly reason: string; readonly cite?: string;
      readonly read?: string };

/** The variables a CLI reads its egress base URL and placeholder key from, for a provider. */
export interface ApiKeyEnv {
  /**
   * Null when a file template or an API-key argv (`cli.per_credential.api_key.argv`) carries
   * `{base_url}`: the CLI takes its base URL from there, not from a variable.
   */
  readonly base_url: string | null;
  readonly api_key: string;
  /** The door, the connection and the sealed base path, or the door and connection alone. */
  readonly base: "sealed" | "connection";
  /**
   * Files a run on this provider's key writes beside the record's own (`run-files.ts`), parts
   * of one path joined: what the engine is told of a provider it does not ship (pi's
   * `models.json` entry of a declared endpoint, `{model_record}`).
   */
  readonly files?: Readonly<Record<string, string>>;
}

/** What differs by the credential a run is on. */
export interface PerCredential {
  readonly argv?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly files?: Readonly<Record<string, string>>;
  /** Arguments no argv of the record may hold on this credential. */
  readonly forbid_argv?: readonly string[];
  /**
   * Variables a run on this credential never carries (the runner unsets them): on the
   * vendor's own sign-in, every variable that would move the run onto a key or another
   * endpoint, its `api_key_env` names among them.
   */
  readonly forbid_env?: readonly string[];
}

/** The verdicts on the vendor's terms for its CLI's sign-in at a place. */
export type UseVerdict = "allowed" | "unclear" | "forbidden";

/** A credential file the sign-in writes, and the fields it holds once signed in. */
export interface StateCheck {
  readonly path: string;
  readonly present: readonly string[];
}

/**
 * What a sign-in runs and shows the owner: its command, what of its output is shown
 * (`url_pattern` on the record's login hosts, its page pinned by `url`, `code_pattern`),
 * whether it takes a pasted code, and the vendor's code's lifetime (`expires`, cited: the
 * sign-in's deadline).
 */
export interface LoginPrompt {
  readonly argv: readonly string[];
  readonly url_pattern: string;
  /**
   * The vendor's sign-in page exactly: its hosts (among the login hosts), its path, its fixed
   * parameters (each one value, or one of a few), its free ones.
   */
  readonly url: { readonly hosts: readonly string[]; readonly path: string;
                  readonly params: Readonly<Record<string, string | readonly string[]>>;
                  readonly free: readonly string[] };
  readonly code_pattern?: string;
  readonly accepts_code?: true;
  /** The vendor's code's lifetime, whole seconds, and where that is documented or measured. */
  readonly expires: { readonly s: number; readonly citation: string };
}

/**
 * The vendor's own sign-in, as a runner drives it (always on a terminal of its own): what it
 * runs and shows (`LoginPrompt`), the device's own where it differs (`device`), its status
 * (`status_argv` and `status_equals`, or `state_checks` over its store), its sign-out
 * (`logout_argv`, the vendor's own, before its secrets are deleted), and the verdict on the
 * vendor's terms for its use at each place an engine runs (`use`, cited, ADR-040 decision 9):
 * the sandbox's sets whether the platform offers it there unless the control record says
 * otherwise.
 */
export interface LoginSpec extends LoginPrompt {
  /**
   * The device's own sign-in, where the sandbox's would not serve its owner as well (Codex's
   * device code needs a ChatGPT setting; on the owner's own computer its browser flow, its
   * loopback completing it, needs none): each of its prompt's fields the device's, none
   * taken from the sandbox's (`loginAt`).
   */
  readonly device?: LoginPrompt;
  readonly use: Readonly<Record<EnginePlace, { readonly verdict: UseVerdict;
                                                readonly citation: string }>>;
  /**
   * The model a run on the sign-in is given: the vendor's default for a plan on the pinned
   * version, as `engine.model_argv`'s `{model}` takes it, and where that is documented or
   * read. `auto` ranks the plan by it, and the run passes it.
   */
  readonly model: { readonly id: string; readonly citation: string };
  readonly status_argv?: readonly string[];
  readonly status_equals?: Readonly<Record<string, string | number | boolean>>;
  readonly state_checks?: readonly StateCheck[];
  /** The sign-in is complete once its `state_checks` hold, though the CLI stays up. */
  readonly complete_on_state?: true;
  readonly logout_argv?: readonly string[];
}

/**
 * The CLI's own pre-tool hook, written only for a run whose owner has a rule it can hold. It
 * asks the runs' decide door (`contract/src/egress.ts` `decideDoor`) of each tool call it
 * matches: the door's address is the hook file's, which root owns, and the run's credential
 * the run's environment's (`DECIDE_ENV`), so all an agent could forge is a credential the door
 * refuses. How the CLI runs it (`runs`):
 * - `http`: the CLI posts the call to the door itself, no process started, and the door answers
 *   in the CLI's own words: an empty object lets it be, `deny` (a JSON template, `{reason}`
 *   the door's) refuses it.
 * - `shell`: the CLI runs the hook helper's command line (`sandbox/runner/core/decide.ts`) through
 *   this shell and its arguments, which the runner's start check runs it through as well.
 * - `exec`: the record's own file starts the helper by its argv, with no shell.
 * The helper reads the call as every CLI here hands it (`tool_name`, `tool_input`) and
 * answers exit 0 and `{}` to let it be, exit 2 with the reason on stderr to refuse it.
 * - `file`: where the config goes. Under `{system}`, the run's own (merged into the record's
 *   file of that path, if any); else a root path under `/etc` every run of the engine shares
 *   (a managed settings file), which the latest run's start writes for the owner's rules.
 * - `template`: the file, `{matcher}` the anchored pattern of the CLI's tool names to match;
 *   `{decide_url}`, `{decide_header}` and `{decide_env}` the door, its credential's header and
 *   the variable it is in (`http`); `{decide}` the helper's command line, `{decide_argv}` its
 *   argv as JSON. Each is filled as its quoted value.
 * - `argv`: what a hooked run adds to the CLI's command line: what loads a file of the run's
 *   own, and what keeps the CLI from loading a settings layer the agent can write. A layer it
 *   still loads in the home is one of the record's `files`, root's in every run and never
 *   replaceable by the run's user, so it is never the agent's (Claude Code's user layer).
 * - `kinds`: the CLI's own names of the tools that are each kind (`acts.json` `kinds`); a kind
 *   it lacks, no rule holds at its hook.
 * - `mcp`: how it names an MCP server's tool: `prefix`, the server, `join`, the tool.
 * - `fails`: whether a hook that cannot start lets the call through (`open`, closed by the
 *   runner's start check alone) or blocks it.
 * - `alterable`: how the agent can change what the hook answers, where it can, from files it
 *   writes: the hook is written all the same, and the owner's note says no rule holds there.
 * - `cite`, `read`: the vendor's page for all of it, and when it was read.
 */
export type HookRuns =
  | { readonly http: { readonly deny: string } }
  | { readonly shell: readonly string[] }
  | { readonly exec: true };

export type Decide =
  | { readonly file: string; readonly template: string; readonly argv?: readonly string[];
      readonly device?: DevicePlacement;
      readonly runs: HookRuns;
      readonly kinds: Readonly<Partial<Record<HookKind, readonly string[]>>>;
      readonly mcp: { readonly prefix: string; readonly join: string };
      readonly fails: "open" | "closed"; readonly alterable?: string;
      readonly cite: string; readonly read: string }
  | { readonly unsupported: string };

/** An engine (`connect: ["cli"]`): a provider's own CLI, run whole in the sandbox. */
export interface CliSpec {
  readonly install: Install;
  readonly credential: readonly CredentialKind[];
  readonly login?: LoginSpec;
  readonly api_key_env?: Readonly<Record<string, ApiKeyEnv>>;
  /** Each place's unattended verdict on each credential the record runs on. */
  readonly unattended: Readonly<Record<EnginePlace,
                                       Readonly<Partial<Record<CredentialKind, Unattended>>>>>;
  readonly per_credential?: Readonly<Partial<Record<CredentialKind, PerCredential>>>;
  readonly engine: Engine;
  readonly definition: Definition;
  readonly mcp: Mcp;
  readonly decide: Decide;
  /**
   * Where the CLI's model calls carry the run's own secret as a header (`x-ta-run`) rather
   * than in their base URL's path: the variable it reads extra headers from, and the
   * value, `{run_secret}` in it. Absent, the base URL's path carries it (the fallback).
   */
  readonly run_secret_env?: { readonly env: string; readonly value: string };
  /**
   * How the route probe makes the CLI compact its context at its next turn (`argv`, put
   * after its binary on a resumed turn), and the text its compaction request carries
   * (`marker`, its compact prompt's): the probe holds a compaction's requests to the door's
   * rules as a turn's. Absent for a CLI the probe does not compact.
   */
  readonly compaction?: { readonly argv: readonly string[]; readonly marker: string };
  readonly tools: { readonly allow?: ToolFilter; readonly deny?: ToolFilter };
  readonly unattended_argv: readonly string[];
  /**
   * How the CLI is handed each folder its owner granted a run on their computer
   * (`docs/decisions/untangle-2026-11/desktop-folders.md`), so its own tools take it as they
   * take its working folder: `argv_each`, the arguments for each, a flag and `{folder}` its
   * path (one argument or two), and `split`, a character the CLI splits that argument at, which
   * no granted folder's path may then hold (`desktop/runner/folders.ts` `grantRefused`); or
   * `reason`, why it needs none. The device's confinement, not this, keeps a run off every
   * folder not granted (`desktop/runner/confine.ts`).
   */
  readonly folders: ({ readonly argv_each: readonly string[]; readonly split?: string }
    | { readonly reason: string }) & { readonly cite: string; readonly read: string };
  readonly home_env: Readonly<Record<string, string>>;
  readonly env?: Readonly<Record<string, string>>;
  readonly files?: Readonly<Record<string, string>>;
  readonly no_update: { readonly env?: Readonly<Record<string, string>>;
                        readonly argv?: readonly string[]; readonly file?: string }
    | { readonly reason: string };
  readonly secret_paths: readonly string[];
  readonly session_paths: readonly string[];
  /**
   * The files of its sessions a resume of `{sid}` reads, each under one of its
   * `session_paths` (a `*` any run of characters within a segment, `{sid:N}` the id's first N
   * characters, a trailing `/` a tree):
   * all a resumed run's home holds of its store, fetched from the owner's files first where
   * the store lacks them.
   */
  readonly resume_paths: readonly string[];
  /** Where its session's folder is named by its working folder in its home, if it is. */
  readonly session_folder?: SessionFolder;
  readonly hosts: Readonly<Record<"registry" | "login" | "provider", readonly string[]>>;
}

/**
 * A CLI that names a session's folder by an id its home gives the working folder (Gemini
 * CLI's `tmp/<id>/`, from its `projects.json`): a home's copy is under that home's id, and
 * the owner's files hold it under a fresh home's, the working folder's name as a slug
 * (`folderId`, `ownerRel`, `homeRel`), so a session is one path at the owner whichever home
 * wrote it and lands where each home's CLI reads it.
 */
export interface SessionFolder {
  /** The folder whose each segment is an id's folder (`{home}/.gemini/tmp/`). */
  readonly under: string;
  /** The home's registry: a JSON file whose `key` object maps a working folder to its id. */
  readonly registry: { readonly path: string; readonly key: string };
  /** The folders whose `<id>/<file>` names the working folder that owns the id. */
  readonly markers: { readonly dirs: readonly string[]; readonly file: string };
  /**
   * A new id: the working folder's name lowercased, each run of characters outside `keep`
   * one `join`, trimmed of it, `empty` where nothing is left; where another folder holds it
   * (in the registry, or by a marker), `<id><join>1`, `<id><join>2`, ...
   */
  readonly slug: { readonly keep: string; readonly join: string; readonly empty: string };
  /** The CLI's source that names its folders so, at its pinned version. */
  readonly cite: string;
}

export interface SourceRecord {
  readonly id: string;
  readonly display_name: string;
  readonly help_url?: string;
  readonly suggested: boolean;
  readonly connect: readonly ConnectMethod[];
  /** A record the platform does not curate; absent for the platform's own. */
  readonly curated?: false;
  /** What the gateway seals with the secret: every source but a CLI's. */
  readonly upstream?: Upstream;
  readonly endpoints?: readonly Endpoint[];
  readonly oauth?: OAuthSpec;
  /** A gateway source's: the CLI records that can run on its key, through the egress door. */
  readonly engines?: readonly string[];
  /**
   * A gateway source's model patterns, a ranking's (`ranking.ts`), of the models its catalog
   * lists that answer no interactive call (a vendor's batch-priced variants): `auto` picks
   * none of them unless the agent names one (`pickable`).
   */
  readonly not_interactive?: readonly string[];
  /** A gateway source's: how a key of it reports what it can pay for. */
  readonly credit?: Credit;
  /** A gateway source's: where its vendor lists the models it serves a key, and their scores. */
  readonly listing?: Listing;
  /** A gateway source's: the models its vendor bills as the model each call is routed to. */
  readonly routers?: readonly Router[];
  /** A gateway source's: where its vendor reads a request's fallback models. */
  readonly fallbacks?: Fallbacks;
  /** A gateway source's: where its vendor states when the limit it refused a call for resets. */
  readonly limit_reset?: LimitReset;
  /** A gateway source's: where its vendor states whose limit it refused a call for. */
  readonly limit_class?: LimitClass;
  readonly cli?: CliSpec;
}

/**
 * The fields a gateway source's vendor states the same for every record of its provider
 * (`check.ts` `checkedTogether`), read by the provider alone (`catalog.ts` `providerVendor`).
 */
export const VENDOR_KEYS = Object.freeze(["fallbacks", "limit_reset", "limit_class"] as const);
export type Vendor = Pick<SourceRecord, (typeof VENDOR_KEYS)[number]>;

/**
 * Where a gateway source's vendor states, on a model call it refused for its own limit, when
 * that limit resets, from the vendor's page (`cite`): `header`, the response header that
 * carries it, `path`, the field of its JSON answer that carries it, read where no header
 * states one, at least one of the two; and `unit`, what its number counts since the Unix
 * epoch, seconds (`s`) or milliseconds (`ms`). The gateway reads it on a refused call and
 * settles the call failed with that reset in seconds (`contract/src/gateway.ts`
 * `MeterOutcome`), which the owner holds the run's schedules to (`owner/src/runs.ts`
 * `vendorReset`). A source naming none states none.
 */
export interface LimitReset {
  readonly header?: string;
  readonly path?: readonly string[];
  readonly unit: "s" | "ms";
  readonly cite: string;
}

/**
 * Where a gateway source's vendor states, on a model call it refused for a limit, whose limit
 * it was, from the vendor's page (`cite`): `path`, the field of its JSON answer that names the
 * limiter (by the gateway's answer-path rule), and the values there that name the key's own
 * account's limits (`account`) and an upstream provider's (`upstream`), each value in one
 * class. The gateway reads it on a refused call and settles the call failed with the class,
 * never the value (`contract/src/gateway.ts` `MeterOutcome`'s `limit`); any other value, or
 * none, is no class. The owner holds a run's schedules by it (`owner/src/runs.ts` `#limited`):
 * an upstream provider's holds none. A source naming none states none.
 */
export interface LimitClass {
  readonly path: readonly string[];
  readonly account: readonly string[];
  readonly upstream: readonly string[];
  readonly cite: string;
}

/**
 * Where a gateway source's vendor reads a request's fallback models, from the vendor's page
 * (`cite`): `path`, the body field it takes an ordered list of model ids in, tried in order
 * when the request's own model is refused, one of the fields every API the source speaks
 * lists fallbacks in (`contract/src/api-rules.ts` `fallbacks`, which the gateway meters by
 * the model that served); and `most`, the most ids that list may hold, past which the vendor
 * refuses the whole request (a vendor limit, in its own words `said`). The owner hands a run
 * at most `most` (`owner/src/runs.ts` `#pick`), a run's engine record writes them there
 * (`{fallbacks}`), and the egress door's reserve and the gateway hold each call's list to it
 * (`catalog.ts` `fallbacksMost`); a source naming none is handed and sent none.
 */
export interface Fallbacks {
  readonly path: readonly string[];
  readonly most: number;
  /** The vendor's own words for `most`, from `cite`, read on `read`. */
  readonly said: string;
  readonly cite: string;
  readonly read: string;
}

/**
 * A gateway source's routers, from the vendor's page (`cite`): `models`, the patterns (a
 * ranking's, `ranking.ts`) of the models its catalog lists at a price of zero that its vendor
 * bills as the model it routes each call to, and `to`, the patterns of the models it may route
 * one to; and `alone`, whether its vendor's page says a request naming one of these models
 * names no other router model, of any entry (`routers.ts` `joins`). A source that names
 * routers says its vendor's zero is no price of its own: a model its catalog prices at zero is
 * metered only as one of its routers or one of its `credit.free` models, and no other is
 * (`routers.ts` `pricedBy`).
 */
export interface Router {
  readonly models: readonly string[];
  readonly to: readonly string[];
  readonly alone: boolean;
  readonly cite: string;
}

/**
 * How a gateway source's key reports what it can pay for, from the vendor's page (`cite`):
 * - `url`, `none_when`: the read (`contract/src/egress-scope.ts` `CreditRead`), a `GET`
 *   among the record's endpoints, whose answer says the key can pay for nothing when a test
 *   holds;
 * - `refused`: the statuses a model call is refused with when the key cannot pay for it,
 *   which mark the connection as paying for nothing as a read would (a connection sealed
 *   before its record named the read learns it so);
 * - `free`: the model patterns, a ranking's (`ranking.ts`), of the models the vendor serves a
 *   key that pays for nothing, each one its catalog prices at zero (the sources guard): on such
 *   a connection `auto` picks only these unless the agent names a model (`pickable`).
 */
export interface Credit {
  readonly url: string;
  readonly none_when: CreditRead["none_when"];
  readonly refused: readonly number[];
  readonly free: readonly string[];
  readonly cite: string;
}

/**
 * Where a gateway source's vendor lists the models it serves a key, from the vendor's page
 * (`cite`): the read (`contract/src/egress-scope.ts` `ListingRead`), a `GET` among the
 * record's endpoints, whose answer's rows give each model's id and, where the vendor gives
 * one, its score, higher stronger. A connection's models are its catalog's that the listing
 * lists (`owner/src/connections.ts`), and `auto` orders the models no ranking entry places by
 * their scores (`owner/src/auto.ts`). Named only once the listing's ids were read against the
 * catalog's, so a spelling the catalog does not share drops no model it serves.
 */
export interface Listing extends ListingRead {
  readonly cite: string;
}

/** A record that does not fit: a bug in a data file, never a request to act on. */
export class SourceRecordError extends Error {
  override readonly name = "SourceRecordError";
}

/** The records a catalog serves, by id. */
export interface Sources {
  /** The record, checked whole; undefined for an id no record has, or one `refused` holds. */
  get(id: string): SourceRecord | undefined;
  /**
   * Why an owner's record of `id` is held apart: its file no longer fits, so the one reader
   * that would run its key refuses that run, saying why (`owner/src/runs.ts` `#pick`).
   */
  refused(id: string): Refusal | undefined;
  /** Every record's id: each one `get` answers. */
  ids(): readonly string[];
}

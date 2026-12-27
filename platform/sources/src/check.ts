/**
 * The one checker of a source record (`schema.ts`): `sourceRecord` takes a record as its
 * file holds it and gives it back checked whole, a frozen copy, or a `SourceRecordError`
 * naming the record and the field. The catalog runs it on every record it serves
 * (`catalog.ts`). Its gateway part is the gateway's own check (`contract/src/egress-scope.ts`),
 * and `sealedSource` is what the doors hand the gateway to seal.
 */
import { type HookKind, isHookKind } from "../../contract/src/acts.ts";
import {
  CUT_MARGIN_MS, CUT_MOST_S, HOOK_EVENTS, type HookEvent, RUN_DOOR_SERVER,
} from "../../contract/src/agent-definition.ts";
import { apiRules } from "../../contract/src/api-rules.ts";
import { object, valueAtPath, whole } from "../../contract/src/checks.ts";
import { RUN_HEADER } from "../../contract/src/egress.ts";
import {
  allows, answerPath, CLIENT_ID_MAX, type CreditRead, creditRead, DECLARED_PROVIDER, HEADER,
  ID as PROVIDER,
  keyExchangeSource,
  type Source,
  type ListingRead, listingRead, source as gatewaySource, URL_MAX,
} from "../../contract/src/egress-scope.ts";
import { HEX64 } from "../../contract/src/ids.ts";
import { HTTP_STATUS_MOST } from "../../contract/src/refusal.ts";
import { DNS_LABEL_MAX, HOST_MAX } from "../../contract/src/limits.ts";
import { MODEL_ID as MODEL_PATTERN, NAME_UNITS } from "../../contract/src/model-record.ts";
import {
  type EngineEvents, type EventMatcher, MATCH_TEXT_MAX, PATTERN_FLAGS,
} from "../../contract/src/run-events.ts";
import { CREDENTIAL_NAME, forbids, SOURCE_ID } from "../../contract/src/text.ts";

import { citesAt, PACKAGE_PATH } from "./lock.ts";
import { CODE_LOADING_ENV, RUN_BASICS } from "./run-env.ts";
import { runFiles } from "./run-files.ts";
import {
  type ApiKeyEnv, type CliSpec, type ConnectMethod, type Credit, type Decide, type Definition,
  type Fallbacks, type LimitClass, type LimitReset,
  type DefinitionHooks, type DefinitionNative, type DefinitionSkills,
  type Engine, type UseVerdict,
  type InertScript, type Install, type Instructions, type LoginSpec, type Mcp, type OAuthSpec,
  type PerCredential, type Placed, type Listing, type Router, type SessionFolder,
  type SourceRecord, SourceRecordError,
  type ToolFilter,
  type Unattended, type DevicePlacement, VENDOR_KEYS,
} from "./schema.ts";
import { type CredentialKind, ENGINE_PLACES } from "../../contract/src/sandbox.ts";

const FLOW_PARAMS: readonly string[] = Object.freeze([
  "response_type", "client_id", "redirect_uri", "state", "code_challenge",
  "code_challenge_method", "callback_url", "scope", "resource",
]);
const GATEWAY_KEYS: readonly string[] = Object.freeze([
  "provider", "apis", "auth", "verify_url", "endpoints", "models",
]);
/**
 * The widths (in characters) and counts of the fields only the platform's own records carry:
 * a CLI's (`cli`), an OAuth client's (`oauth`) and a login page's. `catalog.ts` `ownerRecord`
 * refuses an owner's record that carries any of them (an owner's is a declared endpoint), so
 * each is room for what the platform's records write and refuses no owner: the audit's
 * operator kind (`limits-audit.md`, `limits-literals-rest-2.md`). Each is named by the field it
 * bounds; a field of the same kind shares its name.
 */
export const RECORD_BOUNDS = Object.freeze({
  /** A URL parameter's name: an authorize param's, a login page's. */
  param: 64,
  /** An OAuth client's `authorize_params`. */
  authorizeParams: 8,
  /** An environment variable's name, and a `forbid_env` name or prefix. */
  envName: 64,
  /** One argument, an environment variable's value, a fence's or an admin source's path. */
  arg: 4096,
  /** The keys of a dotted path into JSON (an event's field, a settings file's key). */
  dottedKeys: 8,
  /** A path's segment: under `{home}`, a resume path's, a shared hook file's under `/etc`. */
  segment: 128,
  /** A path under `{home}`, its `{home}/` among it. */
  homePath: 512,
  /** A CLI's secret, session and resume paths, its skills' paths and its own layers'. */
  paths: 16,
  /** A path relative to the agent's directory or the engine's working folder. */
  relativePath: 256,
  /** What shadows an instruction file. */
  shadows: 8,
  /** A session folder's registry key, its marker folders, file and slug. */
  registryKey: 32,
  markerDirs: 4,
  markerFile: 64,
  slugKeep: 16,
  slugEmpty: 32,
  /** An engine's own run's argv. */
  argv: 64,
  /** A command's argv: an install's check, a login's, a status, a logout, a compaction. */
  commandArgv: 16,
  /** What one part of a run adds: a model, a server's entry, a hook, the decide hook. */
  partArgv: 8,
  /** What one item adds: an instruction file, a skill, a plugin, a place's sources. */
  itemArgv: 4,
  /** A CLI's environment, the variables its home sets, and per credential. */
  envVars: 32,
  homeEnv: 8,
  forbidEnv: 64,
  forbidArgv: 16,
  forbidArg: 256,
  /** A compaction's marker, its least and most. */
  markerLeast: 8,
  marker: 256,
  /** The pi-ai providers an API-key record names variables for. */
  providers: 32,
  /** A CLI's registry, login and provider hosts each, and a login page's. */
  hosts: 16,
  loginHosts: 8,
  /** A binary's name, a pip package's, and the systems a placed file is built for. */
  bin: 64,
  pipPackage: 128,
  systems: 8,
  /** The whitespace a command's lead pads with. */
  pad: 4,
  /** A key of an engine's own config, a server's entry's and the door's. */
  nativeKey: 64,
  serverEntry: 16,
  doorEntry: 8,
  /** A hook's shell and its arguments. */
  shellArgs: 4,
  shellArg: 64,
  /** A CLI's names of a kind's tools, and an MCP name's prefix and join. */
  kindNames: 8,
  toolName: 64,
  namePart: 16,
  /** A shared hook file's segments under `/etc`. */
  sharedPathSegments: 4,
  /** A device's fence, and each system's admin sources. */
  fence: 16,
  adminSources: 8,
  /** A list of dotted keys: a plugin's refusals, a sign-in's plans, absences, who and checks. */
  keys: 8,
  /** What joins a tool list's names. */
  join: 4,
  /** A login page's path, its fixed parameters, each value, its choices and free ones. */
  pagePath: 256,
  params: 16,
  paramValue: 1024,
  paramChoices: 4,
  free: 8,
  /** A login's state checks. */
  stateChecks: 4,
});
/** An HTTP error status's least (RFC 9110 §15: 4xx and 5xx); its most, any status's. */
export const HTTP_ERROR_LEAST = 400;
/**
 * A host name: `HOST_MAX` at most, labels of letters, digits and interior hyphens of
 * `DNS_LABEL_MAX` at most (RFC 1035), its top-level one two letters or more.
 */
const HOST_LABEL = `(?=[a-z0-9-]{1,${DNS_LABEL_MAX}}\\.)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.`;
const HOST = new RegExp(
  `^(?=.{1,${HOST_MAX}}$)(?:${HOST_LABEL})+(?=[a-z]{1,${DNS_LABEL_MAX}}$)[a-z][a-z]+$`);
const PARAM = new RegExp(`^[A-Za-z0-9_.-]{1,${RECORD_BOUNDS.param}}$`);
/**
 * A record's short text, its display name among it: 1 to `TEXT_MAX` code points, none a
 * control character. An owner's record holds only what `catalog.ts` `ownerRecord` admits, so
 * a text it holds is a share of `SOURCE_RECORD_MAX` (`limits-audit.md`).
 */
export const TEXT_MAX = 128;
/** A CLI's login citation: where it was read, and what it says, in code points. */
export const CITATION_MAX = 1024;
/** Text of 1 to `max` code points, none a control character: a name, a reason, a citation. */
const prose = (max: number): RegExp => new RegExp(`^[^\\p{Cc}]{1,${max}}$`, "u");
const SCOPE = /^[\x21-\x7e]+(?: [\x21-\x7e]+)*$/;
/** An OAuth client's id, as wide as the gateway's own check seals one. */
const CLIENT_ID = new RegExp(`^[\\x21-\\x7e]{1,${CLIENT_ID_MAX}}$`);

/** The record's checks, each failing with the record and the field it is about. */
function checker(id: string) {
  const fail = (what: string): never => {
    throw new SourceRecordError(`source record ${JSON.stringify(id)}: ${what}`);
  };
  const keys = (value: unknown, what: string, required: readonly string[],
                optional: readonly string[] = []): Record<string, unknown> => {
    if (!object(value)) {
      return fail(`${what} is an object`);
    }
    const present = Object.keys(value);
    const missing = required.filter((key) => !present.includes(key));
    const extra = present.filter((key) => !required.includes(key) && !optional.includes(key));
    if (missing.length > 0 || extra.length > 0) {
      fail(`${what} has exactly ${required.join(", ")}${optional.length > 0
        ? ` (and optionally ${optional.join(", ")})` : ""}; missing ${JSON.stringify(missing)}, ` +
           `extra ${JSON.stringify(extra)}`);
    }
    return value;
  };
  const text = (value: unknown, pattern: RegExp, what: string): string =>
    typeof value === "string" && pattern.test(value) ? value : fail(`${what} is invalid`);
  /** `value` as `prose(max)` holds it, the refusal naming `max`. */
  const chars = (value: unknown, max: number, what: string): string =>
    typeof value === "string" && prose(max).test(value) ? value
      : fail(`${what} is 1 to ${max} characters, none a control character`);
  const https = (value: unknown, what: string): string => {
    let url: URL | null = null;
    try {
      url = typeof value === "string" ? new URL(value) : null;
    } catch {
      url = null;
    }
    if (url === null || url.protocol !== "https:" || url.href !== value || url.hash !== ""
        || url.search !== "" || url.username !== "" || url.password !== ""
        || url.href.length > URL_MAX) {
      fail(`${what} is a canonical https URL without a query, of at most ${URL_MAX} characters`);
    }
    return value as string;
  };
  /** A list of strings `pattern` takes, at most `max` of them where a count bounds it. */
  const strings = (value: unknown, what: string, pattern: RegExp, max?: number): string[] =>
    Array.isArray(value) && (max === undefined || value.length <= max)
      && value.every((item) => typeof item === "string" && pattern.test(item))
      ? value as string[]
      : fail(`${what} is a list of ${max === undefined ? "" : `at most ${max} `}valid strings`);
  const stringMap = (value: unknown, what: string, keyPattern: RegExp, max: number):
      Record<string, string> => {
    if (!object(value) || Object.keys(value).length > max
        || Object.entries(value).some(([key, item]) => !keyPattern.test(key)
                                                       || typeof item !== "string")) {
      fail(`${what} maps at most ${max} names to strings`);
    }
    return value as Record<string, string>;
  };
  return { fail, keys, text, chars, https, strings, stringMap };
}

function authorizeParams(check: ReturnType<typeof checker>, value: unknown):
    Readonly<Record<string, string>> {
  const params = check.stringMap(value ?? {}, "oauth.authorize_params", PARAM,
                                    RECORD_BOUNDS.authorizeParams);
  for (const [key, item] of Object.entries(params)) {
    // A value is a record's text, 1 to `TEXT_MAX` code points, short and printable.
    if (FLOW_PARAMS.includes(key) || !prose(TEXT_MAX).test(item)) {
      check.fail(`oauth.authorize_params may not set ${key}, and each value is 1 to ` +
                 `${TEXT_MAX} printable characters`);
    }
  }
  return Object.freeze({ ...params });
}

function oauthSpec(check: ReturnType<typeof checker>, value: unknown): OAuthSpec {
  const protocol = object(value) ? value["protocol"] : undefined;
  if (protocol === "pkce_key_exchange") {
    const fields = check.keys(value, "oauth", ["protocol", "authorization_endpoint",
                                               "exchange_endpoint"], ["authorize_params"]);
    return Object.freeze({
      protocol,
      authorization_endpoint: check.https(fields["authorization_endpoint"],
                                          "oauth.authorization_endpoint"),
      authorize_params: authorizeParams(check, fields["authorize_params"]),
      exchange_endpoint: check.https(fields["exchange_endpoint"], "oauth.exchange_endpoint"),
    });
  }
  if (protocol !== "rfc6749") {
    return check.fail("oauth.protocol is rfc6749 or pkce_key_exchange");
  }
  const fields = check.keys(value, "oauth", [
    "protocol", "authorization_endpoint", "token_endpoint", "client_id", "client_auth"],
    ["authorize_params", "scope", "revocation_endpoint", "resource", "issuer",
     "authorization_response_iss_parameter_supported"]);
  const issuer = fields["issuer"];
  const iss = fields["authorization_response_iss_parameter_supported"];
  if (issuer !== undefined) {
    // RFC 8414 §2: an https URL with no query or fragment, compared as a string; a bare
    // origin is written without its root's `/`.
    const bare = typeof issuer === "string" && /^https:\/\/[^/]+$/.test(issuer);
    check.https(typeof issuer === "string" ? `${issuer}${bare ? "/" : ""}` : null,
                "oauth.issuer");
  }
  if (iss !== undefined && (iss !== true || issuer === undefined)) {
    check.fail("oauth.authorization_response_iss_parameter_supported is true, with the issuer");
  }
  // A client secret is never data: a confidential client's would need a secret binding.
  if (JSON.stringify(fields["client_auth"]) !== JSON.stringify({ method: "none" })) {
    check.fail("oauth.client_auth is {\"method\": \"none\"}: a record holds no secret");
  }
  const optional = (key: string, read: (item: unknown) => string) =>
    fields[key] === undefined ? {} : Object.fromEntries([[key, read(fields[key])]]);
  return Object.freeze({
    protocol,
    authorization_endpoint: check.https(fields["authorization_endpoint"],
                                        "oauth.authorization_endpoint"),
    authorize_params: authorizeParams(check, fields["authorize_params"]),
    token_endpoint: check.https(fields["token_endpoint"], "oauth.token_endpoint"),
    client_id: check.text(fields["client_id"], CLIENT_ID, "oauth.client_id"),
    ...optional("scope", (item) => check.text(item, SCOPE, "oauth.scope")),
    ...optional("revocation_endpoint",
                (item) => check.https(item, "oauth.revocation_endpoint")),
    ...optional("resource", (item) => check.https(item, "oauth.resource")),
    ...(issuer === undefined ? {} : { issuer: issuer as string }),
    ...(iss === undefined ? {} : { authorization_response_iss_parameter_supported: true }),
  });
}

/** An environment variable's name. */
const ENV_NAME = new RegExp(`^(?=.{1,${RECORD_BOUNDS.envName}}$)[A-Z][A-Z0-9_]*$`);
/** One argument: any text, a placeholder being `{name}` among `PLACEHOLDERS`. */
const ARG = new RegExp(`^.{0,${RECORD_BOUNDS.arg}}$`, "su");
/** The placeholders the runner fills, in an argv, an env value or a file template. */
const PLACEHOLDERS: readonly string[] = Object.freeze([
  "{bin}", "{prompt}", "{sid}", "{model}", "{provider}", "{home}", "{agent}", "{name}",
  "{mcp_config}", "{base_url}", "{tools}", "{tool}", "{run_secret}", "{system}",
  "{matcher}", "{decide}", "{decide_argv}", "{decide_url}", "{decide_header}", "{decide_env}",
  "{skill}", "{dispatcher}", "{dispatcher_argv}", "{hook_events}", "{event}", "{native}",
  "{on_failure}", "{inline}", "{instructions}", "{fallbacks}", "{session_file}", "{folder}",
  "{cut_s}", "{cut_ms}", "{model_record}",
]);
/** The placeholders only the hook's template takes (`cli.decide.template`). */
const HOOK_PLACEHOLDERS: readonly string[] = Object.freeze([
  "{matcher}", "{decide}", "{decide_argv}", "{decide_url}", "{decide_header}", "{decide_env}"]);
/**
 * The placeholders only the dispatcher's file takes (`cli.definition.hooks`), `EACH_PLACEHOLDERS`
 * only its `each`.
 */
const DISPATCH_PLACEHOLDERS: readonly string[] = Object.freeze([
  "{dispatcher}", "{dispatcher_argv}", "{hook_events}", "{event}", "{native}", "{on_failure}",
  "{cut_s}", "{cut_ms}"]);
/** The placeholders only the dispatcher's `each` takes. */
const EACH_PLACEHOLDERS: readonly string[] = Object.freeze([
  "{event}", "{native}", "{on_failure}", "{cut_s}", "{cut_ms}"]);
/** What each way a CLI runs its hook carries in its template, beside `{matcher}`. */
const RUNS_CARRY = Object.freeze({
  http: Object.freeze(["{decide_url}", "{decide_header}", "{decide_env}"]),
  shell: Object.freeze(["{decide}"]),
  exec: Object.freeze(["{decide_argv}", "{decide_env}"]),
});
/**
 * The one shape `{prompt}` may take in an argv: joined to its option (`--prompt={prompt}`),
 * so no prompt is ever read as an option or a file include (`-x`, `@file`). Where the CLI
 * reads stdin, the prompt goes there instead (`engine.stdin`).
 */
const PROMPT_ARG = /^--[A-Za-z0-9][A-Za-z0-9-]*=\{prompt\}$/;
/**
 * The argvs that go on with a session, by its id (`{sid}`) or its one file in the run's home
 * (`{session_file}`): in its place, or moved.
 */
const RESUMES: readonly string[] = Object.freeze(["cli.engine.resume_argv",
                                                  "cli.engine.fork_argv"]);
/**
 * The one shape `{name}` takes, for the same reason: an agent's server may be named `-y`. Fixed
 * text may go before it (Claude Code's `--allowedTools=mcp__{name}`).
 */
const NAME_ARG = /^--[A-Za-z0-9][A-Za-z0-9-]*=[A-Za-z0-9_]*\{name\}$/;
/**
 * The one shape an empty value may take where it loads less rather than turns an engine to
 * nothing: an option ending in `=`, and only in `cli.definition.native.sources`, each place's
 * narrowed sources, which its own source cites; any other argv holding one is refused as an
 * empty value.
 */
const NARROWING_ARG = /^--[a-z][a-z0-9-]*=$/;
/** A value that turns a setting off: nothing, bare quotes, or an empty list or map. */
const EMPTY_VALUE = /^\s*(?:""|''|\[\s*\]|\{\s*\})?\s*$/;
/** An empty list or map anywhere in a text (`tools.core: []`, `mcp_servers={}`). */
const EMPTY_COLLECTION = /\[\s*\]|\{\s*\}/;
/** A variable `forbid_env` names: a name, or every name with a prefix (`OPENAI_*`). */
const FORBID = new RegExp(`^(?=[^*]{1,${RECORD_BOUNDS.envName}}\\*?$)[A-Z][A-Z0-9_]*\\*?$`);
/** A settings key shaped like a credential, a credential helper or an environment block. */
const CREDENTIAL_KEY = /^(?:env|environment)$|api_?key|token|secret|password|credential|helper/i;
/**
 * A settings key that moves where a run's calls go, onto another model provider, or through
 * a proxy: never in a signed-in run's files.
 */
const ENDPOINT_KEY = /base_?url|endpoint|provider|proxy/i;
/**
 * An argument that moves where a run's calls go, onto another model provider (Codex's
 * `--oss` names its local ones) or through a proxy: never in an argv a signed-in run gets
 * (the argv twin of `ENDPOINT_KEY`), so no `-c openai_base_url=...` sends a vendor sign-in's
 * tokens elsewhere.
 */
const ENDPOINT_ARG = /base_?url|endpoint|provider|proxy|^--oss(?:=|$)/i;
/**
 * The shapes `{base_url}` may take in an argv: joined to its key, as an option's value
 * (`--base-url={base_url}`) or a config override's quoted value (`a.b="{base_url}"`), never
 * a bare argument.
 */
const BASE_URL_ARG = /^(?:--[A-Za-z0-9][A-Za-z0-9-]*=\{base_url\}|[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*="\{base_url\}")$/;
/** A bare key, dotted or not, as a line of a settings template that is not JSON writes it. */
const BARE_KEY = /^[A-Za-z0-9_{}-]+(?:\.[A-Za-z0-9_{}-]+)*$/;
/**
 * The path of the settings file a template (`what`) is the text of: the record's files', the
 * credential's, a key provider's, or the MCP file's template's; null for any other template.
 */
function settingsPath(what: string, mcp: { readonly file?: string }): string | null {
  return what === "cli.mcp.template" ? mcp.file ?? ""
    : what.startsWith("cli.files.")
      || /^cli\.(?:per_credential|api_key_env)\.[^.]+\.files\./.test(what)
      ? what.slice(what.indexOf(".files.") + ".files.".length) : null;
}

/**
 * Whether every `placeholder` in `text`, a settings file's at `path`, is a whole string value
 * of a `.json` file, spelled as itself: the runner puts a JSON value in its place.
 */
function wholeJsonValue(path: string | null, text: string, placeholder: string): boolean {
  const read = path?.endsWith(".json") === true ? settingsOf(path, text) : null;
  const count = (within: string, what: string) => within.split(what).length - 1;
  const whole = count(text, `"${placeholder}"`);
  return read !== null && !read.keys.some((key) => key.includes(placeholder))
    && count(text, placeholder) === whole
    && read.values.filter((value) => value === placeholder).length === whole;
}

/**
 * A settings template's real keys and string values, and each key beside its value
 * (`entries`), so no spelling hides one: a `.json`
 * file's from its parse (escapes decoded), walked whole; any other file's from its lines,
 * which may each be blank, a `#` comment, a table header or a `key = value` pair whose key
 * is bare and whose value holds no `=` (no inline table) and no backslash (no escape).
 * There is no TOML parser in the lock, so a quoted key, an escape or any other line is
 * refused (null), never read past.
 */
function settingsOf(path: string, text: string):
    { readonly keys: readonly string[]; readonly values: readonly string[];
      readonly entries: readonly { readonly key: string; readonly value: unknown }[] } | null {
  const keys: string[] = [];
  const values: string[] = [];
  const entries: { key: string; value: unknown }[] = [];
  if (path.endsWith(".json")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return null;
    }
    const walk = (node: unknown): void => {
      if (typeof node === "string") {
        values.push(node);
      } else if (Array.isArray(node)) {
        node.forEach(walk);
      } else if (object(node)) {
        for (const [key, item] of Object.entries(node)) {
          keys.push(key);
          entries.push({ key, value: item });
          walk(item);
        }
      }
    };
    walk(parsed);
    return { keys, values, entries };
  }
  if (text.includes("\\")) {
    return null;
  }
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) {
      continue;
    }
    const table = /^\[\[?([^\]]*)\]\]?$/.exec(line);
    const pair = /^([^=]*?)\s*=\s*([^=]*)$/.exec(line);
    const key = table?.[1] ?? pair?.[1];
    if (key === undefined || !BARE_KEY.test(key)) {
      return null;
    }
    const segments = key.split(".");
    keys.push(...segments);
    const last = pair !== null && table === null ? pair[2] : undefined;
    entries.push(...segments.map((segment, at) => ({
      key: segment, value: at === segments.length - 1 ? last : undefined })));
    if (pair !== null && table === null) {
      values.push(pair[2]!);
    }
  }
  return { keys, values, entries };
}


/** A dotted path into a JSON value (an event's field, a settings file's key). */
const DOTTED_KEY = "[A-Za-z_][A-Za-z0-9_]*";
const DOTTED = new RegExp(
  `^(?!(?:[^.]*\\.){${RECORD_BOUNDS.dottedKeys}})${DOTTED_KEY}(?:\\.${DOTTED_KEY})*$`);
/** A path segment: no `.` or `..`, a `*` only whole (any one segment). */
const SEGMENT = new RegExp(`^(?:\\*|(?!\\.\\.?$)[A-Za-z0-9._-]{1,${RECORD_BOUNDS.segment}})$`);
/**
 * A resume path's segment: a name's characters, `*`, `{sid}` and `{sid:N}` (the id's first N
 * characters), never `.` or `..`.
 */
const RESUME_UNIT = "(?:[A-Za-z0-9._*-]|\\{sid(?::[1-9][0-9]?)?\\})";
const RESUME_SEGMENT = new RegExp(`^(?!\\.\\.?$)${RESUME_UNIT}{1,${RECORD_BOUNDS.segment}}$`);
/** A path under `{home}` as a record lists it, before `homePath` reads its segments. */
const HOME_PATH = new RegExp(`^.{1,${RECORD_BOUNDS.homePath}}$`, "su");
/** A path relative to the agent's directory or the engine's working folder. */
const RELATIVE_PATH = new RegExp(`^.{1,${RECORD_BOUNDS.relativePath}}$`, "su");
const DATE = /^20\d\d-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
/**
 * One line of a record's fixed text, in code points, none a control character: any string a
 * record writes as it stands, to be read or handed to an engine with only its slots filled
 * (`{tool}`), that is no name, id, path, pattern, URL or file's template (`TEMPLATE_MAX`).
 * Every such field is one only the platform's records carry (a `cli`'s, or a `VENDOR_KEYS`
 * field's; `catalog.ts` `ownerRecord` admits neither), so the width bounds no owner: it is
 * room for the longest line those records write, a sentence or two.
 */
export const REASON_MAX = 512;
const TEMPLATE_MAX = 64 * 1024;
/** The sandbox paths a CLI record's `files` maps to templates, its own or a part's. */
const CLI_FILES_MAX = 16;
/** The packages a CLI record's `install.inert_scripts` names. */
const INERT_SCRIPTS_MAX = 16;

/**
 * A path's segments under `{home}`, the runner's engine home (sandbox-only, outside
 * `/workspace`), or null. Every path a record names is under it: any other root (`/`,
 * `/proc`, `/workspace`, `~`, a relative path) is refused, as are `.` and `..` segments, a
 * `*` as the first segment (it would hold every other path in the home), and `{home}`
 * itself. A `*` elsewhere matches any one segment, where `wildcards` allows it; a trailing
 * `/` names a directory.
 */
function homePath(value: unknown, wildcards: boolean): string[] | null {
  if (typeof value !== "string" || value.length > RECORD_BOUNDS.homePath
      || !value.startsWith("{home}/")) {
    return null;
  }
  const rest = value.slice("{home}/".length);
  const segments = (rest.endsWith("/") ? rest.slice(0, -1) : rest).split("/");
  return segments[0] !== "*" && segments.every((segment) => SEGMENT.test(segment)
    && (wildcards || segment !== "*")) ? segments : null;
}

/**
 * A file the runner writes for one run: under `{home}`, or under `{system}`, the run's own
 * directory outside the home that root owns at every level (`/etc/ta/runs/<run>`, readable
 * by the run's user alone), for a file a CLI takes only from a root-owned path (Gemini
 * CLI's system settings: it skips one any of whose ancestors another user owns). Never a
 * secret or session path, which live in the home.
 */
function runFilePath(value: unknown): string[] | null {
  if (typeof value === "string" && value.startsWith("{system}/")) {
    return homePath(`{home}/${value.slice("{system}/".length)}`, false);
  }
  return homePath(value, false);
}

/** Whether one path is the other or under it (by segments), a `*` segment matching any one. */
function overlaps(a: readonly string[], b: readonly string[]): boolean {
  const shorter = Math.min(a.length, b.length);
  for (let i = 0; i < shorter; i += 1) {
    if (a[i] !== b[i] && a[i] !== "*" && b[i] !== "*") {
      return false;
    }
  }
  return true;
}

/**
 * A CLI's session folder named by its working folder (`SessionFolder`): every session path a
 * tree of `under`'s ids (its next segment `*`), the registry and the markers read in the home
 * and outside every session and secret path (never synced), the slug's characters plain.
 */
function folderSpec(check: ReturnType<typeof checker>, value: unknown,
                    sessions: readonly string[][], secrets: readonly string[][]): SessionFolder {
  const fields = check.keys(value, "cli.session_folder",
                            ["under", "registry", "markers", "slug", "cite"]);
  const outside = (segments: string[] | null, what: string): void => {
    if (segments === null || [...sessions, ...secrets].some((each) => overlaps(each, segments))) {
      check.fail(`${what} is a path under {home}, outside every session and secret path`);
    }
  };
  const under = homePath(fields["under"], false);
  if (under === null || !fields["under"]!.toString().endsWith("/")
      || !sessions.every((session) => session.length > under.length
        && under.every((segment, i) => session[i] === segment) && session[under.length] === "*")) {
    check.fail("cli.session_folder.under is the folder of every session path's id, a `*`");
  }
  const registry = check.keys(fields["registry"], "cli.session_folder.registry", ["path", "key"]);
  outside(homePath(registry["path"], false), "cli.session_folder.registry.path");
  check.text(registry["key"], new RegExp(`^[a-z_]{1,${RECORD_BOUNDS.registryKey}}$`, "u"),
             "cli.session_folder.registry.key");
  const markers = check.keys(fields["markers"], "cli.session_folder.markers", ["dirs", "file"]);
  const file = check.text(markers["file"],
                          new RegExp(`^(?!\\.\\.?$)[A-Za-z0-9._-]{1,${RECORD_BOUNDS.markerFile}}$`,
                                     "u"),
                          "cli.session_folder.markers.file");
  for (const dir of check.strings(markers["dirs"], "cli.session_folder.markers.dirs",
                                  /^\{home\}\/.+\/$/su, RECORD_BOUNDS.markerDirs)) {
    const segments = homePath(dir, false);
    outside(segments === null ? null : [...segments, "*", file],
            "cli.session_folder.markers.dirs' each <id>/<file>");
  }
  const slug = check.keys(fields["slug"], "cli.session_folder.slug", ["keep", "join", "empty"]);
  check.text(slug["keep"],
             new RegExp(`^(?:[a-z]-[a-z]|[0-9]-[0-9]|[a-z0-9]){1,${RECORD_BOUNDS.slugKeep}}$`, "u"),
             "cli.session_folder.slug.keep");
  check.text(slug["join"], /^[-_.]$/u, "cli.session_folder.slug.join");
  check.text(slug["empty"], new RegExp(`^[a-z0-9]{1,${RECORD_BOUNDS.slugEmpty}}$`, "u"),
             "cli.session_folder.slug.empty");
  check.https(fields["cite"], "cli.session_folder.cite");
  return Object.freeze({ ...fields, registry: Object.freeze(registry),
                         markers: Object.freeze({ ...markers,
                                                  dirs: Object.freeze(markers["dirs"]) }),
                         slug: Object.freeze(slug) }) as unknown as SessionFolder;
}

function cliSpec(check: ReturnType<typeof checker>, value: unknown): CliSpec {
  if (object(value) && "invoke" in value) {
    check.fail("cli has no invoke: a CLI is an engine, never a backend (ADR-033 decision 2)");
  }
  const fields = check.keys(value, "cli", [
    "install", "credential", "unattended", "engine", "definition", "mcp", "decide", "tools",
    "unattended_argv", "folders", "home_env", "no_update", "secret_paths", "session_paths",
    "resume_paths", "hosts"], ["login", "api_key_env", "per_credential", "env", "files",
               "run_secret_env", "compaction", "session_folder"]);
  const argvs: [string, string[]][] = [];
  const argv = (item: unknown, what: string, max: number = RECORD_BOUNDS.argv,
                narrowing: readonly string[] = []): string[] => {
    const list = check.strings(item, what, ARG, max);
    for (const arg of list.filter((each) => !narrowing.includes(each))) {
      // An engine is never configured to nothing: no empty argument (`--tools ""`), no
      // option set to an empty value (`--tools=`), and no empty list or map
      // (`mcp_servers={}`), which would turn its tools or its servers off (ADR-033 D2).
      const equals = arg.indexOf("=");
      if (EMPTY_VALUE.test(arg) || (equals >= 0 && EMPTY_VALUE.test(arg.slice(equals + 1)))
          || EMPTY_COLLECTION.test(arg)) {
        check.fail(`${what} holds an empty value: an engine is never configured to nothing, ` +
                   "never a backend (ADR-033 decision 2)");
      }
    }
    argvs.push([what, list]);
    return list;
  };
  const templates: [string, string][] = [];
  const template = (item: unknown, what: string): string => {
    if (typeof item !== "string" || item.length === 0 || item.length > TEMPLATE_MAX) {
      check.fail(`${what} is a template of 1 to ${TEMPLATE_MAX} characters`);
    }
    if (EMPTY_COLLECTION.test(item as string)) {
      check.fail(`${what} holds an empty list or map (\`tools.core: []\`): an engine is ` +
                 "never configured to nothing, never a backend (ADR-033 decision 2)");
    }
    templates.push([what, item as string]);
    return item as string;
  };
  const envMap = (item: unknown, what: string): Record<string, string> => {
    const map = check.stringMap(item, what, ENV_NAME, RECORD_BOUNDS.envVars);
    for (const [name, entry] of Object.entries(map)) {
      if (!new RegExp(`^[^\\p{Cc}]{0,${RECORD_BOUNDS.arg}}$`, "u").test(entry)) {
        check.fail(`${what}.${name} is at most ${RECORD_BOUNDS.arg} characters, none a ` +
                   "control character");
      }
      if (EMPTY_COLLECTION.test(entry)) {
        check.fail(`${what}.${name} holds an empty list or map: an engine is never ` +
                   "configured to nothing, never a backend (ADR-033 decision 2)");
      }
      templates.push([`${what}.${name}`, entry]);
    }
    return map;
  };
  /** A file the record writes: under `{home}` or `{system}`, no wildcard. */
  const sandboxPath = (item: unknown, what: string): string[] => {
    const segments = runFilePath(item);
    return segments ?? check.fail(`${what} is a path under {home} or {system}, with no *, . ` +
                                  "or .. segment");
  };
  const declared: string[] = [];
  const fileMap = (item: unknown, what: string): Record<string, string> => {
    if (!object(item) || Object.keys(item).length > CLI_FILES_MAX) {
      check.fail(`${what} maps at most ${CLI_FILES_MAX} sandbox paths to templates`);
    }
    for (const [path, entry] of Object.entries(item as Record<string, unknown>)) {
      sandboxPath(path, `${what} path ${JSON.stringify(path)}`);
      template(entry, `${what}.${path}`);
      declared.push(path);
    }
    return item as Record<string, string>;
  };

  const install = installSpec(check, fields["install"], argv);

  // The credentials it runs on, and each one's unattended verdict at each place an engine
  // runs (ADR-040 decision 9).
  const credential = check.strings(fields["credential"], "cli.credential",
                                   /^(?:vendor_login|api_key)$/) as CredentialKind[];
  if (credential.length === 0 || new Set(credential).size !== credential.length) {
    check.fail("cli.credential lists vendor_login and api_key, at least one, each once");
  }
  const unattended = check.keys(fields["unattended"], "cli.unattended", ENGINE_PLACES);
  for (const place of ENGINE_PLACES) {
    const at = check.keys(unattended[place], `cli.unattended.${place}`, credential);
    for (const kind of credential) {
      at[kind] = verdict(check, at[kind], `cli.unattended.${place}.${kind}`);
    }
    unattended[place] = Object.freeze(at);
  }
  const signsIn = credential.includes("vendor_login");
  if ((fields["login"] !== undefined) !== signsIn) {
    check.fail("cli.login is present exactly when the record signs in with the vendor's own " +
               "flow");
  }
  const keyed = credential.includes("api_key");
  if ((fields["api_key_env"] !== undefined) !== keyed) {
    check.fail("cli.api_key_env is present exactly when the record runs on an API key");
  }
  let runSecretEnv: { env: string; value: string } | undefined;
  if (fields["run_secret_env"] !== undefined) {
    const header = check.keys(fields["run_secret_env"], "cli.run_secret_env", ["env", "value"]);
    if (!keyed || !ENV_NAME.test(String(header["env"])) || typeof header["value"] !== "string"
        || header["value"] !== `${RUN_HEADER}: {run_secret}`) {
      check.fail("cli.run_secret_env names the variable an API-key run reads extra headers " +
                 `from, and the value ${RUN_HEADER}: {run_secret}`);
    }
    runSecretEnv = { env: header["env"] as string, value: header["value"] as string };
  }
  let compaction: { argv: readonly string[]; marker: string } | undefined;
  if (fields["compaction"] !== undefined) {
    const spec = check.keys(fields["compaction"], "cli.compaction", ["argv", "marker"]);
    compaction = { argv: Object.freeze(argv(spec["argv"], "cli.compaction.argv",
                                            RECORD_BOUNDS.commandArgv)),
                   marker: check.text(spec["marker"],
                                      new RegExp(`^[^\\p{Cc}]{${RECORD_BOUNDS.markerLeast},` +
                                                 `${RECORD_BOUNDS.marker}}$`, "u"),
                                      "cli.compaction.marker") };
  }

  const homeEnv = check.stringMap(fields["home_env"], "cli.home_env", ENV_NAME,
                                  RECORD_BOUNDS.homeEnv);
  if (Object.keys(homeEnv).length === 0 || Object.values(homeEnv).some((path) =>
    path !== "{home}" && homePath(path, false) === null)) {
    check.fail("cli.home_env sets at least one variable, each to {home} or a path under it");
  }
  const env = fields["env"] === undefined ? undefined : envMap(fields["env"], "cli.env");
  const files = fields["files"] === undefined ? undefined : fileMap(fields["files"], "cli.files");

  const perCredential = fields["per_credential"] === undefined ? undefined
    : check.keys(fields["per_credential"], "cli.per_credential", [], credential);
  const forbidden: [CredentialKind, string[]][] = [];
  const forbidEnv: Partial<Record<CredentialKind, string[]>> = {};
  for (const [kind, entry] of Object.entries(perCredential ?? {})) {
    const what = `cli.per_credential.${kind}`;
    const part = check.keys(entry, what, [], ["argv", "env", "files", "forbid_argv",
                                              "forbid_env"]);
    if (part["forbid_env"] !== undefined) {
      forbidEnv[kind as CredentialKind] = check.strings(part["forbid_env"],
                                                        `${what}.forbid_env`, FORBID,
                                                        RECORD_BOUNDS.forbidEnv);
    }
    perCredential![kind] = Object.freeze({
      ...(part["argv"] === undefined ? {} : { argv: Object.freeze(argv(part["argv"], `${what}.argv`)) }),
      ...(part["env"] === undefined ? {} : { env: Object.freeze(envMap(part["env"], `${what}.env`)) }),
      ...(part["files"] === undefined ? {}
        : { files: Object.freeze(fileMap(part["files"], `${what}.files`)) }),
      ...(part["forbid_argv"] === undefined ? {} : { forbid_argv: Object.freeze(
        check.strings(part["forbid_argv"], `${what}.forbid_argv`,
                      new RegExp(`^.{1,${RECORD_BOUNDS.forbidArg}}$`, "su"),
                      RECORD_BOUNDS.forbidArgv)) }),
      ...(part["forbid_env"] === undefined ? {}
        : { forbid_env: Object.freeze(forbidEnv[kind as CredentialKind]!) }),
    });
    if (part["forbid_argv"] !== undefined) {
      forbidden.push([kind as CredentialKind, part["forbid_argv"] as string[]]);
    }
  }

  const mcp = mcpSpec(check, fields["mcp"], argv, template, sandboxPath, declared);
  // The CLI's own pre-tool hook.
  const decide = decideSpec(check, fields["decide"], argv, template, declared);

  const engine = engineSpec(check, fields["engine"], argv);
  const definition = definitionSpec(check, fields["definition"], argv, template, decide);
  const tools = check.keys(fields["tools"], "cli.tools", [], ["allow", "deny"]);
  for (const side of ["allow", "deny"] as const) {
    if (tools[side] !== undefined) {
      tools[side] = toolFilter(check, tools[side], `cli.tools.${side}`, argv);
    }
  }
  const unattendedArgv = argv(fields["unattended_argv"], "cli.unattended_argv");
  const folders = foldersSpec(check, fields["folders"], argv);
  const noUpdate = noUpdateSpec(check, fields["no_update"], argv, envMap);

  // Every file a part names is one the record writes.
  const named: [string, string | undefined][] = [
    ["cli.definition.instructions.setting", definition.instructions.setting],
    ["cli.no_update.file", "file" in noUpdate ? noUpdate.file : undefined],
    ...(["allow", "deny"] as const).map((side): [string, string | undefined] => [
      `cli.tools.${side}.file`,
      object(tools[side]) ? (tools[side] as { file?: string }).file : undefined]),
  ];
  for (const [what, path] of named) {
    if (path !== undefined && !declared.includes(path)) {
      check.fail(`${what} names a file the record writes (cli.files, cli.mcp.file or ` +
                 "cli.per_credential's files)");
    }
  }

  // An API key's variables, each provider's (`sandboxEnv` sets them).
  let apiKeyEnv: Record<string, ApiKeyEnv> | undefined;
  if (keyed) {
    const map = fields["api_key_env"];
    if (!object(map) || Object.keys(map).length === 0
        || Object.keys(map).length > RECORD_BOUNDS.providers
        || !Object.keys(map).every((provider) => PROVIDER.test(provider))) {
      check.fail(`cli.api_key_env maps 1 to ${RECORD_BOUNDS.providers} pi-ai provider ids to ` +
               "their variables");
    }
    apiKeyEnv = {};
    for (const [provider, entry] of Object.entries(map as Record<string, unknown>)) {
      const what = `cli.api_key_env.${provider}`;
      const vars = check.keys(entry, what, ["base_url", "api_key", "base"], ["files"]);
      if ((vars["base_url"] !== null && !ENV_NAME.test(String(vars["base_url"])))
          || !ENV_NAME.test(String(vars["api_key"]))
          || (vars["base"] !== "sealed" && vars["base"] !== "connection")) {
        check.fail(`${what} names its base-URL variable (or null) and its key variable, and ` +
                   "a base of sealed or connection");
      }
      if (vars["files"] !== undefined) {
        vars["files"] = Object.freeze(fileMap(vars["files"], `${what}.files`));
      }
      apiKeyEnv[provider] = Object.freeze(vars as unknown as ApiKeyEnv);
    }
    // A declared channel: no base-URL variable, so a file template or the API-key
    // run's own argv carries `{base_url}`.
    const keyArgv = argvs.find(([what]) => what === "cli.per_credential.api_key.argv")?.[1] ?? [];
    if (Object.values(apiKeyEnv).some((vars) => vars.base_url === null)
        && !templates.some(([, text]) => text.includes("{base_url}"))
        && !keyArgv.some((arg) => arg.includes("{base_url}"))) {
      check.fail("cli.api_key_env names no base-URL variable, so a file template or " +
                 "cli.per_credential.api_key.argv carries {base_url}");
    }
  }

  // A run's environment carries only its own credential: a run on the vendor's own
  // sign-in never carries a variable that would move it onto a key or another endpoint,
  // the record's own API-key variables first among them, and nothing the record sets for
  // a run on a credential is a variable that credential forbids.
  if (signsIn) {
    const owned = Object.values(apiKeyEnv ?? {}).flatMap((vars) =>
      vars.base_url === null ? [vars.api_key] : [vars.base_url, vars.api_key]);
    const listed = forbidEnv.vendor_login ?? [];
    if (listed.length === 0 || owned.some((name) => !forbids(listed, name))) {
      check.fail("cli.per_credential.vendor_login.forbid_env lists every " +
                 "variable that would move a signed-in run onto a key or another endpoint, " +
                 "each of its cli.api_key_env names among them");
    }
  }
  for (const kind of credential) {
    const sets = [...Object.keys(homeEnv), ...Object.keys(env ?? {}),
                  ...Object.keys(("env" in noUpdate ? noUpdate.env : undefined) ?? {}),
                  ...Object.keys((perCredential?.[kind] as PerCredential | undefined)?.env ?? {})];
    const set = sets.find((name) => forbids(forbidEnv[kind] ?? [], name));
    if (set !== undefined) {
      check.fail(`the record sets ${set}, which the ${kind} credential forbids`);
    }
    // The record's own variables are the run's allow-list (`runEnv`): none is shaped like
    // a credential or an endpoint, and none is HOME or a basic, which the runner sets.
    const loading = sets.find((name) => forbids(CODE_LOADING_ENV, name));
    if (loading !== undefined) {
      check.fail(`the record sets ${loading}, which loads code into the CLI's process`);
    }
    const shaped = sets.find((name) => CREDENTIAL_NAME.test(name) || name === "HOME"
      || RUN_BASICS.includes(name));
    if (shaped !== undefined) {
      check.fail(`the record sets ${shaped}: a record's own variables carry no credential ` +
                 "or endpoint, and the runner alone sets HOME and the process basics");
    }
  }

  // Its settings files carry no credential either: no environment block, no key shaped
  // like a credential or a credential helper, no variable a credential forbids, and, in a
  // file a signed-in run gets, no key that moves where its calls go.
  // A credential-shaped key in a provider's own file whose value is exactly a reference to
  // that provider's key variable (`$NAME`) carries none: it points the engine at the run's
  // placeholder, which `sandboxEnv` sets, as pi reads a provider it does not ship (`apiKey`).
  const settings = templates.filter(([what]) => settingsPath(what, mcp) !== null);
  for (const [what, text] of settings) {
    const provider = what.startsWith("cli.api_key_env.") ? what.split(".")[2]! : null;
    const ownKey = provider === null ? null : `$${apiKeyEnv![provider]!.api_key}`;
    const kinds = what.startsWith("cli.per_credential.")
      ? [what.split(".")[2] as CredentialKind]
      : provider !== null ? ["api_key" as const] : credential;
    const read = settingsOf(settingsPath(what, mcp)!, text);
    if (read === null) {
      return check.fail(`${what} is a settings file read whole: a .json file that parses, or ` +
                        "lines of bare keys (no quoted key, escape or inline table)");
    }
    for (const { key, value } of read.entries) {
      if (CREDENTIAL_KEY.test(key) && (ownKey === null || value !== ownKey)) {
        check.fail(`${what} sets ${key}: a settings file carries no credential, credential ` +
                   "helper or environment block");
      }
      if (kinds.includes("vendor_login") && ENDPOINT_KEY.test(key)) {
        check.fail(`${what} sets ${key}, which would move a signed-in run's calls`);
      }
    }
    for (const kind of kinds) {
      const named = (forbidEnv[kind] ?? []).find((entry) => new RegExp(
        `(?<![A-Z0-9_])${entry.endsWith("*") ? entry.slice(0, -1) : `${entry}(?![A-Z0-9_])`}`)
        .test([text, ...read.keys, ...read.values].join("\n")));
      if (named !== undefined) {
        check.fail(`${what} names ${named}, which the ${kind} credential forbids`);
      }
    }
  }

  // Secrets never leave the sandbox: outside /workspace, and outside every synced path.
  const secrets = check.strings(fields["secret_paths"], "cli.secret_paths", HOME_PATH,
                                RECORD_BOUNDS.paths);
  const sessions = check.strings(fields["session_paths"], "cli.session_paths", HOME_PATH,
                                 RECORD_BOUNDS.paths);
  if (secrets.length === 0 || sessions.length === 0) {
    check.fail("cli.secret_paths and cli.session_paths each list at least one path");
  }
  // Both lists are under {home}, so the two compare in one namespace: no absolute path
  // (`/*/`, `/root/`, `/proc/self/cwd/...`) can sweep a secret into a sync unseen.
  const underHome = (what: string) => (path: string) => homePath(path, true)
    ?? check.fail(`${what} ${path} is a path under {home}, not {home} itself, with no . or ` +
                  ".. segment and no * as its first segment");
  const secretSegments = secrets.map(underHome("cli.secret_paths"));
  const sessionSegments = sessions.map(underHome("cli.session_paths"));
  for (const [index, secret] of secretSegments.entries()) {
    if (sessionSegments.some((session) => overlaps(secret, session))) {
      check.fail(`cli.secret_paths ${secrets[index]} is outside every session path: a ` +
                 "secret never syncs (ADR-039 decision 2.20)");
    }
  }
  // What a resume reads is some of the sessions, so never a secret: under a session path, a
  // segment's `*` a run of characters in it, `{sid}` the session id, `{sid:N}` its first N.
  const resumes = check.strings(fields["resume_paths"], "cli.resume_paths", HOME_PATH,
                                RECORD_BOUNDS.paths);
  if (resumes.length === 0) {
    check.fail("cli.resume_paths lists at least one path: every engine resumes");
  }
  for (const path of resumes) {
    const segments = path.startsWith("{home}/")
      ? (path.endsWith("/") ? path.slice(0, -1) : path).slice("{home}/".length).split("/") : [];
    if (segments.length === 0 || !segments.every((segment) => RESUME_SEGMENT.test(segment))
        || !sessionSegments.some((session) => session.length <= segments.length
          && session.every((segment, i) => segment === segments[i]))) {
      check.fail(`cli.resume_paths ${path} is under one of cli.session_paths, each segment ` +
                 "names, *, {sid} and {sid:N} alone, with no . or .. segment");
    }
  }
  const sessionFolder = fields["session_folder"] === undefined ? undefined
    : folderSpec(check, fields["session_folder"], sessionSegments, secretSegments);
  const login = signsIn ? loginSpec(check, fields["login"], argv) : undefined;
  if (login !== undefined) {
    for (const state of login.state_checks ?? []) {
      const segments = homePath(state.path, false);
      if (segments === null || !secretSegments.some((secret) =>
        secret.length <= segments.length && overlaps(secret, segments))) {
        check.fail(`cli.login.state_checks ${state.path} is a credential file among the ` +
                   "secret paths");
      }
    }
  }

  // Placeholders the runner knows, `{sid}` only where a run resumes, and `{mcp_config}`
  // only beside the file it names. `{sid:N}` is seen too: only resume paths carry it, and
  // the runner fills no argv's or template's (it would hand the CLI the text).
  for (const [what, text] of [...argvs.flatMap(([what, list]) =>
    list.map((item): [string, string] => [what, item])), ...templates]) {
    for (const found of text.match(/\{[a-z_]+(?::\d+)?\}/g) ?? []) {
      if (!PLACEHOLDERS.includes(found)) {
        check.fail(`${what} uses ${found}, which is not a placeholder the runner fills`);
      }
      if ((found === "{sid}" || found === "{session_file}") && !RESUMES.includes(what)) {
        check.fail(`${what} uses ${found}, which only the resume and fork argvs carry`);
      }
      // A prompt is read as text, never as an option or a file include: on stdin, or
      // joined to its option in the engine's own argv.
      if (found === "{prompt}" && (!["cli.engine.argv", ...RESUMES].includes(what)
                                   || !PROMPT_ARG.test(text))) {
        check.fail(`${what} carries {prompt} other than as --option={prompt} in the engine's ` +
                   "argv: a prompt goes on stdin, or joined to its option, never bare");
      }
      // The run's own secret only in its MCP file's header, never an argument.
      if (found === "{run_secret}" && what !== "cli.mcp.template") {
        check.fail(`${what} uses {run_secret}, which only cli.mcp.template's header carries`);
      }
      if (found === "{name}" && what !== "cli.mcp.argv_each") {
        check.fail(`${what} uses {name}, which only cli.mcp.argv_each carries`);
      }
      if (found === "{instructions}" && what !== "cli.definition.instructions.argv") {
        check.fail(`${what} uses {instructions}, which only cli.definition.instructions.argv ` +
                   "carries");
      }
      if (found === "{skill}" && what !== "cli.definition.skills.argv_each") {
        check.fail(`${what} uses {skill}, which only cli.definition.skills.argv_each carries`);
      }
      if (found === "{folder}" && what !== "cli.folders.argv_each") {
        check.fail(`${what} uses {folder}, which only cli.folders.argv_each carries`);
      }
      if (HOOK_PLACEHOLDERS.includes(found) && what !== "cli.decide.template") {
        check.fail(`${what} uses ${found}, which only cli.decide.template carries`);
      }
      if (DISPATCH_PLACEHOLDERS.includes(found) && (!["cli.definition.hooks.template",
        "cli.definition.hooks.each"].includes(what) || (EACH_PLACEHOLDERS.includes(found)
          && what !== "cli.definition.hooks.each"))) {
        check.fail(`${what} uses ${found}, which only cli.definition.hooks's file carries`);
      }
      // A JSON value (`engine.ts` `fill`), never text: a whole string value of a .json file the
      // record writes, which the runner fills with the run's fallbacks as its key's vendor
      // reads them (`Fallbacks`).
      if (found === "{fallbacks}" && !wholeJsonValue(settingsPath(what, mcp), text, found)) {
        check.fail(`${what} uses {fallbacks}, which only a .json file the record writes ` +
                   "carries, as a whole string value (\"{fallbacks}\")");
      }
      // The run's declared model (`engine.ts`), a JSON value too, which only a declared
      // endpoint's run carries: so only that provider's own file names it.
      if (found === "{model_record}"
          && (!what.startsWith(`cli.api_key_env.${DECLARED_PROVIDER}.files.`)
              || !wholeJsonValue(settingsPath(what, mcp), text, found))) {
        check.fail(`${what} uses {model_record}, which only ` +
                   `cli.api_key_env.${DECLARED_PROVIDER}.files carries, as a whole string value ` +
                   "of a .json file (\"{model_record}\")");
      }
      if (found === "{mcp_config}" && mcp.file === undefined) {
        check.fail(`${what} uses {mcp_config}, which names cli.mcp.file, and there is none`);
      }
    }
  }
  // `{base_url}` only where only an API-key run reads it: the API-key run's own
  // argv, env or files, or anywhere in a record that runs on nothing but a key; and in an
  // argv joined to its key, never bare.
  const keyOnly = credential.length === 1 && credential[0] === "api_key";
  for (const [what, text] of [...argvs.flatMap(([what, list]) =>
    list.map((item): [string, string] => [what, item])), ...templates]) {
    if (!text.includes("{base_url}")) {
      continue;
    }
    if (!keyOnly && !what.startsWith("cli.per_credential.api_key.")
        && !what.startsWith("cli.api_key_env.")) {
      check.fail(`${what} carries {base_url}, which only an API-key run reads: put it under ` +
                 "cli.per_credential.api_key");
    }
    if (argvs.some(([name]) => name === what) && !BASE_URL_ARG.test(text)) {
      check.fail(`${what} carries {base_url} other than joined to its key ` +
                 "(--option={base_url}, key=\"{base_url}\"), never bare");
    }
  }
  // No argument a signed-in run gets moves where its calls go: every argv of a
  // record that signs in but the API-key run's own and the install's check.
  if (signsIn) {
    for (const [what, list] of argvs) {
      if (what.startsWith("cli.per_credential.api_key.") || what.startsWith("cli.install.")) {
        continue;
      }
      const moved = list.find((arg) => ENDPOINT_ARG.test(arg));
      if (moved !== undefined) {
        check.fail(`${what} holds ${JSON.stringify(moved)}, which would move a signed-in ` +
                   "run's calls to another endpoint or provider");
      }
    }
  }
  // A credential's forbidden arguments are in no argv of the record.
  for (const [kind, words] of forbidden) {
    for (const [what, list] of argvs) {
      const other = what.startsWith("cli.per_credential.") && !what.startsWith(
        `cli.per_credential.${kind}.`);
      if (!other && list.some((item) => words.includes(item))) {
        check.fail(`${what} holds an argument the ${kind} credential forbids`);
      }
    }
  }

  // A run's sources are narrowed in one place: no other argv passes the narrowing's option.
  const sources = definition.native.sources;
  const narrowing = sources === undefined ? []
    : narrowingOptions(sources.sandbox, sources.device);
  for (const [what, list] of argvs) {
    const again = what.startsWith("cli.definition.native.sources.") ? undefined
      : list.find((arg) => narrowing.includes(optionOf(arg) ?? ""));
    if (again !== undefined) {
      check.fail(`${what} holds ${JSON.stringify(again)}: a run's sources are narrowed by ` +
                 "cli.definition.native.sources alone");
    }
  }

  const hosts = check.keys(fields["hosts"], "cli.hosts", ["registry", "login", "provider"]);
  for (const kind of ["registry", "login", "provider"] as const) {
    check.strings(hosts[kind], `cli.hosts.${kind}`, HOST, RECORD_BOUNDS.hosts);
  }
  const spec = Object.freeze({
    install,
    credential: Object.freeze(credential),
    ...(login === undefined ? {} : { login }),
    ...(apiKeyEnv === undefined ? {} : { api_key_env: Object.freeze(apiKeyEnv) }),
    unattended: Object.freeze(unattended),
    ...(perCredential === undefined ? {} : { per_credential: Object.freeze(perCredential) }),
    engine,
    definition,
    mcp,
    decide,
    ...(runSecretEnv === undefined ? {} : { run_secret_env: Object.freeze(runSecretEnv) }),
    ...(compaction === undefined ? {} : { compaction: Object.freeze(compaction) }),
    tools: Object.freeze(tools),
    unattended_argv: Object.freeze(unattendedArgv),
    folders,
    home_env: Object.freeze(homeEnv),
    ...(env === undefined ? {} : { env: Object.freeze(env) }),
    ...(files === undefined ? {} : { files: Object.freeze(files) }),
    no_update: noUpdate,
    secret_paths: Object.freeze(secrets),
    session_paths: Object.freeze(sessions),
    resume_paths: Object.freeze(resumes),
    ...(sessionFolder === undefined ? {} : { session_folder: sessionFolder }),
    hosts: Object.freeze(hosts as unknown as CliSpec["hosts"]),
  }) as CliSpec;
  // A file a device's run writes into the engine's home at every start is one the run could
  // change before the CLI reads it again: the device's fence watches each (`device-hooks.md`
  // §3), so what the record writes is what the run's CLI reads. The files are the writer's
  // own list (`runFiles`), for every credential the record runs on, and every provider's key.
  const fence = "unsupported" in decide ? undefined : decide.device?.fence;
  const runs = fence === undefined ? [] : spec.credential.flatMap(
    (kind): [CredentialKind, string | null][] => kind === "api_key"
      ? Object.keys(spec.api_key_env ?? {}).map((provider) => [kind, provider])
      : [[kind, null]]);
  for (const [kind, provider] of runs) {
    for (const file of runFiles(spec, "device", kind, provider)) {
      if (file.path.startsWith("{home}/")
          && !fence!.some((watched) => file.path === watched
                                     || file.path.startsWith(`${watched}/`))) {
        check.fail(`cli.decide.device.fence watches no ${file.path}, which ${file.what} ` +
                   "writes");
      }
    }
  }
  return spec;
}

/** Whether a path is relative to the agent's directory, with no `.` or `..` segment. */
function relative(path: string): boolean {
  return !path.startsWith("/") && path.split("/").filter((part, i, all) =>
    !(i === all.length - 1 && part === "")).every((part) => SEGMENT.test(part) && part !== "*");
}

type Argv = (item: unknown, what: string, max?: number,
             narrowing?: readonly string[]) => string[];

function installSpec(check: ReturnType<typeof checker>, value: unknown, argv: Argv): Install {
  const manager = object(value) ? value["manager"] : undefined;
  const pinned = (fields: Record<string, unknown>, what: string) => {
    if (!/^\d+\.\d+\.\d+$/.test(String(fields["version"]))
        || !new RegExp(`^(?=.{1,${RECORD_BOUNDS.bin}}$)[a-z0-9][a-z0-9._-]*$`)
          .test(String(fields["bin"]))) {
      check.fail(`cli.install ${what}, its exact version and its binary's name`);
    }
    argv(fields["verify_argv"], "cli.install.verify_argv", RECORD_BOUNDS.commandArgv);
  };
  if (manager === "npm") {
    const fields = check.keys(value, "cli.install", ["manager", "package", "version",
      "integrity", "bin", "verify_argv", "lock_sha256"],
      ["placed", "inert_scripts"]);
    if (!/^(?:@[a-z0-9-]+\/)?[a-z0-9-]+$/.test(String(fields["package"]))
        || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(String(fields["integrity"]))
        || !HEX64.test(String(fields["lock_sha256"]))) {
      check.fail("cli.install pins an npm package by exact version, integrity and lock digest");
    }
    pinned(fields, "pins an npm package");
    return Object.freeze({
      ...fields,
      ...fields["placed"] === undefined ? {} : { placed: placedSpec(check, fields["placed"]) },
      ...fields["inert_scripts"] === undefined ? {}
        : { inert_scripts: inertScripts(check, fields["inert_scripts"]) },
    }) as unknown as Install;
  }
  if (manager === "pip") {
    const fields = check.keys(value, "cli.install", ["manager", "package", "version", "bin",
                                                     "verify_argv", "lock_sha256"]);
    if (!new RegExp(`^(?=.{1,${RECORD_BOUNDS.pipPackage}}$)[A-Za-z0-9][A-Za-z0-9._-]*$`)
          .test(String(fields["package"]))
        || !HEX64.test(String(fields["lock_sha256"]))) {
      check.fail("cli.install pins a pip package by exact version and hashed-lock digest");
    }
    pinned(fields, "pins a pip package");
    return Object.freeze(fields) as unknown as Install;
  }
  if (manager === "binary") {
    const fields = check.keys(value, "cli.install", ["manager", "url", "sha256", "version",
                                                     "bin", "verify_argv"]);
    check.https(fields["url"], "cli.install.url");
    if (!HEX64.test(String(fields["sha256"]))) {
      check.fail("cli.install pins a binary by its https URL and SHA-256");
    }
    pinned(fields, "pins a binary");
    return Object.freeze(fields) as unknown as Install;
  }
  return check.fail("cli.install.manager is npm, pip or binary");
}

/**
 * `cli.install.placed`: two paths in the engine's folder, `from` naming `{system}` once, each
 * of `systems` an os-cpu.
 */
function placedSpec(check: ReturnType<typeof checker>, value: unknown): Placed {
  const what = "cli.install.placed";
  const fields = check.keys(value, what, ["from", "to", "systems", "why", "cite", "read"]);
  const from = check.text(fields["from"], /^[^{}]*\{system\}[^{}]*$/, `${what}.from`);
  check.text(from.replace("{system}", "os-cpu"), PACKAGE_PATH, `${what}.from`);
  check.text(fields["to"], PACKAGE_PATH, `${what}.to`);
  const systems = check.strings(fields["systems"], `${what}.systems`, /^[a-z0-9]+-[a-z0-9]+$/,
                                  RECORD_BOUNDS.systems);
  if (systems.length === 0) {
    check.fail(`${what}.systems names at least one system`);
  }
  check.chars(fields["why"], REASON_MAX, `${what}.why`);
  check.https(fields["cite"], `${what}.cite`);
  check.text(fields["read"], DATE, `${what}.read`);
  return Object.freeze({ ...fields, systems: Object.freeze([...systems]) }) as unknown as Placed;
}

/**
 * `cli.install.inert_scripts`: each a lock package once, at its exact version, why its script
 * is inert, and its cite, whose path starts with that package at that version
 * (`/<name>@<version>/`, as unpkg's do).
 */
function inertScripts(check: ReturnType<typeof checker>,
                      value: unknown): readonly InertScript[] {
  const what = "cli.install.inert_scripts";
  if (!Array.isArray(value) || value.length === 0 || value.length > INERT_SCRIPTS_MAX) {
    return check.fail(`${what} is a list of 1 to ${INERT_SCRIPTS_MAX} packages`);
  }
  const out = value.map((item: unknown, at) => {
    const fields = check.keys(item, `${what}[${at}]`,
                              ["package", "version", "why", "cite", "read"]);
    check.text(fields["package"], PACKAGE_PATH, `${what}[${at}].package`);
    check.text(fields["version"], /^\d+\.\d+\.\d+$/, `${what}[${at}].version`);
    check.chars(fields["why"], REASON_MAX, `${what}[${at}].why`);
    check.https(fields["cite"], `${what}[${at}].cite`);
    check.text(fields["read"], DATE, `${what}[${at}].read`);
    if (!citesAt(String(fields["cite"]), String(fields["package"]),
                 String(fields["version"]))) {
      check.fail(`${what}[${at}].cite is the script's source at its version`);
    }
    return Object.freeze({ ...fields }) as unknown as InertScript;
  });
  if (new Set(out.map((item) => item.package)).size !== out.length) {
    check.fail(`${what} names each package once`);
  }
  return Object.freeze(out);
}

/** An unattended verdict: allowed only with the vendor page and the day it was read. */
function verdict(check: ReturnType<typeof checker>, value: unknown, what: string): Unattended {
  const allowed = object(value) ? value["allowed"] : undefined;
  if (allowed === true) {
    const fields = check.keys(value, what, ["allowed", "cite", "read"]);
    check.https(fields["cite"], `${what}.cite`);
    check.text(fields["read"], DATE, `${what}.read`);
    return Object.freeze(fields) as unknown as Unattended;
  }
  if (allowed === false) {
    const fields = check.keys(value, what, ["allowed", "reason"], ["cite", "read"]);
    check.chars(fields["reason"], REASON_MAX, `${what}.reason`);
    if ((fields["cite"] === undefined) !== (fields["read"] === undefined)) {
      check.fail(`${what} cites a page together with the day it was read`);
    }
    if (fields["cite"] !== undefined) {
      check.https(fields["cite"], `${what}.cite`);
      check.text(fields["read"], DATE, `${what}.read`);
    }
    return Object.freeze(fields) as unknown as Unattended;
  }
  return check.fail(`${what}.allowed is true, with the vendor page that permits it and the ` +
                    "day it was read (ADR-033 decision 3), or false, with the reason");
}

/** A CLI record's event pattern, in UTF-16 units. */
export const PATTERN_MAX = 512;
/** The matchers a CLI record lists for one kind of engine event. */
const MATCHERS_MAX = 8;
/** The dotted paths one matcher's `match` or `pattern` maps. */
const MATCH_PATHS_MAX = 8;

/** Whether `pattern` is a regular expression of 1 to `PATTERN_MAX` units, under `flags`. */
function compiles(pattern: unknown, flags: string): boolean {
  if (typeof pattern !== "string" || pattern.length < 1 || pattern.length > PATTERN_MAX) {
    return false;
  }
  try {
    new RegExp(pattern, flags);
    return true;
  } catch {
    return false;
  }
}

function matchers(check: ReturnType<typeof checker>, value: unknown, what: string):
    readonly EventMatcher[] {
  if (!Array.isArray(value) || value.length > MATCHERS_MAX) {
    return check.fail(`${what} is a list of at most ${MATCHERS_MAX} matchers`);
  }
  return Object.freeze(value.map((entry, index) => {
    const fields = check.keys(entry, `${what}[${index}]`, ["match", "path"],
                              ["accumulate", "pattern"]);
    const match = fields["match"];
    if (!object(match) || Object.keys(match).length === 0
        || Object.keys(match).length > MATCH_PATHS_MAX
        || !Object.entries(match).every(([key, item]) => DOTTED.test(key)
          && (item === null || ["number", "boolean"].includes(typeof item)
            || (typeof item === "string" && item.length <= MATCH_TEXT_MAX)))) {
      check.fail(`${what}[${index}].match maps 1 to ${MATCH_PATHS_MAX} dotted paths to scalars ` +
                 `or null, each string at most ${MATCH_TEXT_MAX} units`);
    }
    const pattern = fields["pattern"];
    if (pattern !== undefined && (!object(pattern) || Object.keys(pattern).length === 0
        || Object.keys(pattern).length > MATCH_PATHS_MAX
        || !Object.entries(pattern).every(([key, item]) => DOTTED.test(key)
          && compiles(item, PATTERN_FLAGS)))) {
      check.fail(`${what}[${index}].pattern maps 1 to ${MATCH_PATHS_MAX} dotted paths to ` +
                 `regular expressions of 1 to ${PATTERN_MAX} units`);
    }
    if (fields["path"] !== "" && !DOTTED.test(String(fields["path"]))) {
      check.fail(`${what}[${index}].path is a dotted path, or empty for the event itself`);
    }
    if (fields["accumulate"] !== undefined && fields["accumulate"] !== true) {
      check.fail(`${what}[${index}].accumulate is true or absent`);
    }
    return Object.freeze({ ...fields, match: Object.freeze({ ...match as object }),
                           ...(pattern === undefined ? {}
                             : { pattern: Object.freeze({ ...pattern as object }) }) }) as
      unknown as EventMatcher;
  }));
}

/** `cli.engine.commands`: one lead character, padded by whitespace the engine reads as text. */
function engineCommands(check: ReturnType<typeof checker>,
                        value: unknown): NonNullable<Engine["commands"]> {
  const fields = check.keys(value, "cli.engine.commands", ["lead", "pad", "why", "cite", "read"]);
  const lead = fields["lead"];
  const pad = fields["pad"];
  if (typeof lead !== "string" || [...lead].length !== 1 || /\s/.test(lead)) {
    check.fail("cli.engine.commands.lead is one character, not whitespace");
  }
  if (typeof pad !== "string" || !new RegExp(`^[ \\t\\n]{1,${RECORD_BOUNDS.pad}}$`).test(pad)) {
    check.fail("cli.engine.commands.pad is a little whitespace the engine reads as text");
  }
  check.chars(fields["why"], REASON_MAX, "cli.engine.commands.why");
  check.https(fields["cite"], "cli.engine.commands.cite");
  check.text(fields["read"], DATE, "cli.engine.commands.read");
  return Object.freeze({ lead: lead as string, pad: pad as string, why: fields["why"] as string,
                         cite: fields["cite"] as string, read: fields["read"] as string });
}

function engineSpec(check: ReturnType<typeof checker>, value: unknown, argv: Argv): Engine {
  if (object(value) && "invoke" in value) {
    check.fail("cli.engine has no invoke: a CLI is an engine, never a backend (ADR-033 " +
               "decision 2)");
  }
  const fields = check.keys(value, "cli.engine", ["argv", "resume_argv", "model_argv", "events"],
                            ["stdin", "commands", "fork_argv"]);
  const run = argv(fields["argv"], "cli.engine.argv");
  const resume = argv(fields["resume_argv"], "cli.engine.resume_argv");
  const fork = fields["fork_argv"] === undefined ? undefined
    : argv(fields["fork_argv"], "cli.engine.fork_argv");
  if ([run, resume, fork ?? run].some((list) => list[0] !== "{bin}")) {
    check.fail("cli.engine's argv, resume_argv and fork_argv each run {bin}");
  }
  const named = (list: readonly string[]) =>
    list.some((item) => item.includes("{sid}") || item.includes("{session_file}"));
  if (!named(resume)) {
    check.fail("cli.engine.resume_argv carries {sid} or {session_file}: a run resumes its " +
               "session");
  }
  if (fork !== undefined && !named(fork)) {
    check.fail("cli.engine.fork_argv carries {sid} or {session_file}: a run forks the session " +
               "it moved with");
  }
  if (fields["stdin"] !== undefined && fields["stdin"] !== "{prompt}") {
    check.fail("cli.engine.stdin is {prompt} or absent");
  }
  const prompted = fields["stdin"] !== undefined;
  const lists: [string, readonly string[]][] = [["argv", run], ["resume_argv", resume]];
  if (fork !== undefined) {
    lists.push(["fork_argv", fork]);
  }
  for (const [what, list] of lists) {
    if (prompted === list.some((item) => item.includes("{prompt}"))) {
      check.fail(`cli.engine.${what} carries {prompt} exactly when the prompt is not on stdin`);
    }
  }
  const model = argv(fields["model_argv"], "cli.engine.model_argv", RECORD_BOUNDS.partArgv);
  if (!model.some((item) => item.includes("{model}"))) {
    check.fail("cli.engine.model_argv carries {model}: every run names its model");
  }
  // Every matcher kind `EngineEvents` names, each once: the type refuses one missing or extra,
  // since the record is read as `EngineEvents` below.
  const kinds = Object.keys({ session_id: 0, final_text: 0, finished: 0, request: 0, error: 0,
                              usage: 0, tool_call: 0, deferred: 0, vendor_limit: 0,
                              retry: 0 } satisfies
    Record<Exclude<keyof EngineEvents, "format">, 0>);
  const events = check.keys(fields["events"], "cli.engine.events", ["format", ...kinds]);
  if (events["format"] !== "jsonl" && events["format"] !== "json") {
    check.fail("cli.engine.events.format is jsonl or json");
  }
  for (const kind of kinds) {
    events[kind] = matchers(check, events[kind], `cli.engine.events.${kind}`);
  }
  if ((events["final_text"] as unknown[]).length === 0) {
    check.fail("cli.engine.events.final_text has at least one matcher");
  }
  if ((events["finished"] as unknown[]).length === 0) {
    check.fail("cli.engine.events.finished has at least one matcher: an answer stands once its " +
               "engine says it finished");
  }
  if ((events["request"] as unknown[]).length === 0) {
    check.fail("cli.engine.events.request has at least one matcher: a finished word stands for " +
               "a pause between its model's requests only until the next is sent");
  }
  if ((events["session_id"] as unknown[]).length === 0) {
    check.fail("cli.engine.events.session_id has at least one matcher: a run resumes by it");
  }
  const commands = fields["commands"] === undefined ? undefined
    : engineCommands(check, fields["commands"]);
  return Object.freeze({
    argv: Object.freeze(run), resume_argv: Object.freeze(resume),
    ...(fork === undefined ? {} : { fork_argv: Object.freeze(fork) }),
    ...(prompted ? { stdin: "{prompt}" as const } : {}),
    ...(commands === undefined ? {} : { commands }),
    model_argv: Object.freeze(model),
    events: Object.freeze(events) as unknown as EngineEvents,
  });
}

function instructionsSpec(check: ReturnType<typeof checker>, value: unknown,
                          argv: Argv): Instructions {
  const what = "cli.definition.instructions";
  const fields = check.keys(value, what, ["file", "shadowed_by", "cite", "read"],
                           ["max_bytes", "said", "setting", "limit", "argv"]);
  if (fields["argv"] !== undefined) {
    const loads = argv(fields["argv"], `${what}.argv`, RECORD_BOUNDS.itemArgv);
    if (loads.join(" ").split("{instructions}").length !== 2) {
      check.fail(`${what}.argv carries {instructions}, the file's path, once`);
    }
    fields["argv"] = Object.freeze(loads);
  }
  if (fields["limit"] !== undefined) {
    const limit = check.keys(fields["limit"], `${what}.limit`, ["why", "cite", "read"]);
    if (fields["max_bytes"] === undefined) {
      check.fail(`${what}.limit cites a max_bytes`);
    }
    check.chars(limit["why"], REASON_MAX, `${what}.limit.why`);
    check.https(limit["cite"], `${what}.limit.cite`);
    check.text(limit["read"], DATE, `${what}.limit.read`);
    fields["limit"] = Object.freeze({ ...limit });
  }
  const names = check.strings(fields["shadowed_by"], `${what}.shadowed_by`, RELATIVE_PATH,
                              RECORD_BOUNDS.shadows);
  if (typeof fields["file"] !== "string" || !relative(fields["file"])
      || !names.every(relative) || names.includes(fields["file"])) {
    check.fail(`${what} names its file, and what shadows it, relative to the agent's directory`);
  }
  const max = fields["max_bytes"];
  if (max !== undefined && !whole(max, 1)) {
    check.fail(`${what}.max_bytes is a whole number from 1`);
  }
  if ((fields["said"] !== undefined) !== (max !== undefined && fields["limit"] === undefined)) {
    check.fail(`${what}.said quotes the engine's own words for its max_bytes, where its limit ` +
               "is the engine's and not the model's (limit)");
  }
  if (fields["said"] !== undefined) {
    check.chars(fields["said"], REASON_MAX, `${what}.said`);
  }
  if (fields["setting"] !== undefined && runFilePath(fields["setting"]) === null) {
    check.fail(`${what}.setting is a path under {home} or {system}`);
  }
  check.https(fields["cite"], `${what}.cite`);
  check.text(fields["read"], DATE, `${what}.read`);
  return Object.freeze({ ...fields, shadowed_by: Object.freeze(names) }) as unknown as
    Instructions;
}

/** A key of an engine's own config: a server entry's, or a hook event's name. */
const NATIVE_KEY = new RegExp(`^(?=.{1,${RECORD_BOUNDS.nativeKey}}$)[A-Za-z_][A-Za-z0-9_]*$`);
/** What a server's entry carries of the server's own, by transport (`Mcp`). */
const SERVER_CARRY = Object.freeze({
  http: Object.freeze(["{url}"]),
  stdio: Object.freeze(["{command}", "{args}", "{env}"]),
});

/**
 * How the agent's definition reaches the engine (`Definition`): its instructions; its skills,
 * linked into folders relative to the agent's directory or given one argv a skill; the engine's
 * own layers it keeps out, none of them a path the definition renders; and its hooks'
 * dispatcher, held to the `decide` hook's root-owned layer, so present exactly when that hook
 * is (`definitionHooks`). Its own MCP servers go where the run's door does (`mcpSpec`).
 */
function definitionSpec(check: ReturnType<typeof checker>, value: unknown, argv: Argv,
                        template: (item: unknown, what: string) => string,
                        decide: Decide): Definition {
  const fields = check.keys(value, "cli.definition", ["instructions", "skills", "native",
                                                      "hooks"]);
  const instructions = instructionsSpec(check, fields["instructions"], argv);
  const skills = definitionSkills(check, fields["skills"], argv);
  return Object.freeze({
    instructions, skills,
    native: definitionNative(check, fields["native"], argv,
                             [instructions.file, ...instructions.shadowed_by, ...skills.paths]),
    hooks: definitionHooks(check, fields["hooks"], argv, template, decide),
  });
}

function definitionSkills(check: ReturnType<typeof checker>, value: unknown, argv: Argv):
    DefinitionSkills {
  const what = "cli.definition.skills";
  const fields = check.keys(value, what, ["paths"], ["argv_each", "plugin"]);
  const paths = check.strings(fields["paths"], `${what}.paths`, RELATIVE_PATH, RECORD_BOUNDS.paths);
  const each = fields["argv_each"] === undefined ? undefined
    : argv(fields["argv_each"], `${what}.argv_each`, RECORD_BOUNDS.itemArgv);
  const plugin = fields["plugin"] === undefined ? undefined
    : skillsPlugin(check, fields["plugin"], argv);
  if (!paths.every(relative)
      || (paths.length === 0 && each === undefined && plugin === undefined)) {
    check.fail(`${what} links each skill into paths relative to the agent's directory, or ` +
               "gives it argv_each, or a plugin of the run's own");
  }
  if (plugin !== undefined && (paths.length > 0 || each !== undefined)) {
    check.fail(`${what}.plugin is the engine's one path to the skills: no paths or argv_each ` +
               "beside it");
  }
  if (each !== undefined && each.join(" ").split("{skill}").length !== 2) {
    check.fail(`${what}.argv_each carries {skill}, the skill's directory, once`);
  }
  return Object.freeze({ paths: Object.freeze(paths),
                         ...(each === undefined ? {} : { argv_each: Object.freeze(each) }),
                         ...(plugin === undefined ? {} : { plugin }) });
}

/** `cli.definition.skills.plugin`: a folder of the run's own, handed by its argv. */
function skillsPlugin(check: ReturnType<typeof checker>, value: unknown,
                      argv: Argv): NonNullable<DefinitionSkills["plugin"]> {
  const what = "cli.definition.skills.plugin";
  const fields = check.keys(value, what, ["dir", "argv", "manifest", "name", "refuses", "why",
                                          "cite", "read"]);
  const dir = fields["dir"];
  if (typeof dir !== "string" || !/^\{system\}\/[A-Za-z0-9._-]+$/.test(dir)) {
    check.fail(`${what}.dir is one folder under the run's own {system}`);
  }
  const args = argv(fields["argv"], `${what}.argv`, RECORD_BOUNDS.itemArgv);
  if (!args.includes(dir as string)) {
    check.fail(`${what}.argv hands the engine its dir`);
  }
  const manifest = fields["manifest"];
  if (typeof manifest !== "string" || !relative(manifest) || manifest.endsWith("/")
      || manifest.split("/")[0] === "skills") {
    check.fail(`${what}.manifest is a file in its dir, outside the skills' folder`);
  }
  if (fields["name"] !== "{agent}") {
    check.fail(`${what}.name is {agent}: the plugin, and so its skills' namespace, is the agent's`);
  }
  const refuses = check.strings(fields["refuses"], `${what}.refuses`, DOTTED, RECORD_BOUNDS.keys);
  if (refuses.length === 0) {
    check.fail(`${what}.refuses names the frontmatter keys the engine would run outside the ` +
               "owner's rules");
  }
  check.chars(fields["why"], REASON_MAX, `${what}.why`);
  check.https(fields["cite"], `${what}.cite`);
  check.text(fields["read"], DATE, `${what}.read`);
  return Object.freeze({ dir: dir as string, argv: Object.freeze(args),
                         manifest: manifest as string, name: "{agent}",
                         refuses: Object.freeze([...refuses]), why: fields["why"] as string,
                         cite: fields["cite"] as string, read: fields["read"] as string });
}

/**
 * `cli.definition.native.sources`: each place's narrowed setting sources, the device's empty
 * value (`--option=`) cited by the field's own source. The option both places pass is the
 * narrowing, which no other argv of the record may pass (`cliSpec`), so a run's sources are
 * narrowed in one place.
 */
function nativeSources(check: ReturnType<typeof checker>, value: unknown,
                       argv: Argv): NonNullable<DefinitionNative["sources"]> {
  const what = "cli.definition.native.sources";
  const fields = check.keys(value, what, ["sandbox", "device", "why", "cite", "read"]);
  const narrowing = (list: unknown) => Array.isArray(list)
    ? list.filter((arg): arg is string => typeof arg === "string" && NARROWING_ARG.test(arg))
    : [];
  const sandbox = argv(fields["sandbox"], `${what}.sandbox`, RECORD_BOUNDS.itemArgv,
                       narrowing(fields["sandbox"]));
  const device = argv(fields["device"], `${what}.device`, RECORD_BOUNDS.itemArgv,
                      narrowing(fields["device"]));
  if (narrowingOptions(sandbox, device).length === 0) {
    check.fail(`${what} narrows the engine's sources at each place, by one option both pass`);
  }
  check.chars(fields["why"], REASON_MAX, `${what}.why`);
  check.https(fields["cite"], `${what}.cite`);
  check.text(fields["read"], DATE, `${what}.read`);
  return Object.freeze({ sandbox: Object.freeze(sandbox), device: Object.freeze(device),
                         why: fields["why"] as string, cite: fields["cite"] as string,
                         read: fields["read"] as string });
}

/** An argument's option (`--a=b`'s `--a`), or null for a value. */
const optionOf = (arg: string): string | null =>
  arg.startsWith("-") ? arg.split("=")[0]! : null;

/** The options each place's sources both pass: the narrowing. */
function narrowingOptions(sandbox: readonly string[], device: readonly string[]): string[] {
  const options = (list: readonly string[]) =>
    new Set(list.map(optionOf).filter((option) => option !== null));
  const theirs = options(device);
  return [...options(sandbox)].filter((option) => theirs.has(option!)) as string[];
}

function definitionNative(check: ReturnType<typeof checker>, value: unknown, argv: Argv,
                          rendered: readonly string[]): DefinitionNative {
  const what = "cli.definition.native";
  const fields = check.keys(value, what, ["refuses", "cite", "read"], ["argv", "sources"]);
  const refuses = check.strings(fields["refuses"], `${what}.refuses`, RELATIVE_PATH,
                                RECORD_BOUNDS.paths);
  if (refuses.length === 0 || !refuses.every(relative) || new Set(refuses).size !== refuses.length
      || refuses.some((path) => rendered.some((own) =>
        overlaps(path.split("/"), own.split("/"))))) {
    check.fail(`${what}.refuses lists the engine's own layers' paths, distinct and relative ` +
               "to its cwd, none of them one the definition renders (its instructions, what " +
               "shadows them, its skills folders)");
  }
  const loads = fields["argv"] === undefined ? undefined
    : argv(fields["argv"], `${what}.argv`, RECORD_BOUNDS.partArgv);
  const sources = fields["sources"] === undefined ? undefined
    : nativeSources(check, fields["sources"], argv);
  check.https(fields["cite"], `${what}.cite`);
  check.text(fields["read"], DATE, `${what}.read`);
  return Object.freeze({
    refuses: Object.freeze(refuses), ...(loads === undefined ? {} : { argv: Object.freeze(loads) }),
    ...(sources === undefined ? {} : { sources }),
    cite: fields["cite"] as string, read: fields["read"] as string,
  });
}

/**
 * The agent's hooks' dispatcher (`DefinitionHooks`): the engine's own distinct name of every
 * event; its file, the decide hook's (its only shared one) or another of the run's own under
 * `{system}`, a `.json`, `.toml` or `.mjs` one; a settings file's `template` and `each` (each
 * event's entry, `{event}` and `{native}` in it) read whole once filled, with no credential key,
 * carrying `{dispatcher}`; an `.mjs` file's `template` carrying `{dispatcher_argv}` and
 * `{hook_events}` and naming each event's own name; `argv` only for a file of the run's own, and
 * loading it; how the engine runs it, whether it fails open, how the agent can alter it, and
 * the page it was read from.
 */
function definitionHooks(check: ReturnType<typeof checker>, value: unknown, argv: Argv,
                         template: (item: unknown, what: string) => string, decide: Decide):
    DefinitionHooks {
  const what = "cli.definition.hooks";
  if (object(value) && "unsupported" in value) {
    const fields = check.keys(value, what, ["unsupported"]);
    if (!("unsupported" in decide)) {
      check.fail(`${what} is unsupported only where cli.decide is: its hooks go in that layer`);
    }
    return Object.freeze({ unsupported: check.chars(fields["unsupported"], REASON_MAX,
                                                   `${what}.unsupported`) });
  }
  if ("unsupported" in decide) {
    check.fail(`${what} is unsupported where cli.decide is: no root-owned layer holds them`);
  }
  const fields = check.keys(value, what, ["events", "file", "runs", "fails", "cite", "read"],
                            ["template", "each", "argv", "cut_s", "alterable", "device"]);
  const events = check.keys(fields["events"], `${what}.events`, Object.keys(HOOK_EVENTS));
  const names = Object.values(events) as string[];
  if (!names.every((name) => typeof name === "string" && NATIVE_KEY.test(name))
      || new Set(names).size !== names.length) {
    check.fail(`${what}.events names each event by the engine's own distinct name`);
  }
  const file = fields["file"];
  const own = typeof file === "string" && file.startsWith("{system}/")
    && runFilePath(file) !== null;
  if (typeof file !== "string" || (!own && ("unsupported" in decide || file !== decide.file))
      || !/\.(?:json|toml|mjs)$/.test(file)) {
    check.fail(`${what}.file is cli.decide.file, or a .json, .toml or .mjs file of the run's ` +
               "own under {system}");
  }
  const text = fields["template"] === undefined ? undefined
    : template(fields["template"], `${what}.template`);
  const each = fields["each"] === undefined ? undefined
    : template(fields["each"], `${what}.each`);
  if (String(file).endsWith(".mjs")) {
    if (each !== undefined || text === undefined || !text.includes("{dispatcher_argv}")
        || !text.includes("{hook_events}")
        || names.some((name) => !text.includes(JSON.stringify(name)))) {
      check.fail(`${what}.template is the .mjs file whole, carrying {dispatcher_argv} and ` +
                 "{hook_events} and naming each event's own name");
    }
  } else {
    const settings = [...(text === undefined ? [] : [text]),
                      ...names.map((name, at) => each === undefined ? ""
                        : each.replaceAll("{native}", name)
                          .replaceAll("{event}", Object.keys(events)[at]!)
                          .replaceAll("{cut_s}", "1").replaceAll("{cut_ms}", "1000"))];
    if (each === undefined || !each.includes("{dispatcher}") || settings.some((part) => {
      const read = settingsOf(String(file), part);
      return read === null || read.keys.some((key) => CREDENTIAL_KEY.test(key));
    })) {
      check.fail(`${what}.template and each are settings read whole, each event's entry ` +
                 "carrying {dispatcher}, with no credential key");
    }
  }
  const loads = fields["argv"] === undefined ? undefined
    : argv(fields["argv"], `${what}.argv`, RECORD_BOUNDS.partArgv);
  if (loads !== undefined && (!own || !loads.includes(file as string))) {
    check.fail(`${what}.argv loads the run's own file, under {system}`);
  }
  const runs = (object(fields["runs"]) ? fields["runs"] : {}) as Record<string, unknown>;
  const shell = runs["shell"];
  const exec = Object.keys(runs).length === 1 && runs["exec"] === true;
  if (!exec && !(Object.keys(runs).length === 1 && Array.isArray(shell) && shell.length >= 1
      && shell.length <= RECORD_BOUNDS.shellArgs && shell.every((arg) => typeof arg === "string"
        && SHELL_ARG.test(arg)))) {
    check.fail(`${what}.runs is a shell and its arguments, or exec`);
  }
  if (exec !== String(file).endsWith(".mjs")) {
    check.fail(`${what}.runs is exec exactly where its file is the record's own .mjs`);
  }
  if (fields["fails"] !== "open" && fields["fails"] !== "closed") {
    check.fail(`${what}.fails is open or closed`);
  }
  const cut = fields["cut_s"];
  const cuts = (each ?? "").includes("{cut_s}") !== (each ?? "").includes("{cut_ms}");
  if (cut === undefined ? /\{cut_(?:s|ms)\}/.test(each ?? "")
      : !cuts || !Number.isInteger(cut) || (cut as number) * 1000 <= CUT_MARGIN_MS
        || (cut as number) > CUT_MOST_S) {
    check.fail(`${what}.cut_s is the whole seconds past the dispatcher's margin ` +
               `(${CUT_MARGIN_MS} ms) up to ${CUT_MOST_S} each sets on the dispatcher's entry ` +
               "by {cut_s} or {cut_ms}, exactly where it sets one");
  }
  if (fields["alterable"] !== undefined) {
    check.chars(fields["alterable"], REASON_MAX, `${what}.alterable`);
  }
  check.https(fields["cite"], `${what}.cite`);
  check.text(fields["read"], DATE, `${what}.read`);
  return Object.freeze({
    events: Object.freeze({ ...events }) as Readonly<Record<HookEvent, string>>,
    file: file as string,
    ...(text === undefined ? {} : { template: text }),
    ...(each === undefined ? {} : { each }),
    ...(loads === undefined ? {} : { argv: Object.freeze(loads) }),
    ...(cut === undefined ? {} : { cut_s: cut as number }),
    ...placedAtDevice(check, fields["device"], what, String(file), argv,
                      "unsupported" in decide || decide.file !== file ? null
                        : decide.device ?? "none"),
    runs: Object.freeze(exec ? { exec: true as const }
      : { shell: Object.freeze([...(shell as string[])]) }),
    fails: fields["fails"] as "open" | "closed",
    ...(fields["alterable"] === undefined ? {} : { alterable: fields["alterable"] as string }),
    cite: fields["cite"] as string, read: fields["read"] as string,
  });
}

/**
 * Where a run's MCP servers go (`Mcp`), the run's door and the agent's own alike: under
 * `servers` in the record's JSON file (its template, if any, holding nothing of the servers but
 * the door's own keys, and nothing at `names`) or as `flag` pairs, exactly one of the two; each
 * transport's entry carrying the server's own values once each; `argv_each` carrying `{name}`,
 * joined to its option (`NAME_ARG`).
 */
function mcpSpec(check: ReturnType<typeof checker>, value: unknown, argv: Argv,
                 template: (item: unknown, what: string) => string,
                 sandboxPath: (item: unknown, what: string) => string[],
                 declared: string[]): Mcp {
  const what = "cli.mcp";
  const fields = check.keys(value, what, ["servers", "http", "stdio", "argv", "trust"],
                            ["file", "template", "flag", "names", "argv_each", "device_file",
                             "door", "via"]);
  const servers = check.text(fields["servers"], DOTTED, `${what}.servers`);
  const deviceFile = fields["device_file"];
  if (deviceFile !== undefined && (fields["file"] === undefined || typeof deviceFile !== "string"
      || !deviceFile.startsWith("{system}/") || runFilePath(deviceFile) === null
      || !deviceFile.endsWith(".json"))) {
    check.fail(`${what}.device_file is a .json file of the run's own under {system}, beside ` +
               `${what}.file`);
  }
  const entries = Object.fromEntries((["http", "stdio"] as const).map((transport) => {
    const entry = check.stringMap(fields[transport], `${what}.${transport}`, NATIVE_KEY,
                                      RECORD_BOUNDS.serverEntry);
    const carried = Object.values(entry).filter((item) => item.includes("{"));
    if (carried.length !== SERVER_CARRY[transport].length
        || !SERVER_CARRY[transport].every((item) => carried.includes(item))
        || Object.values(entry).some((item) => !prose(REASON_MAX).test(item))) {
      check.fail(`${what}.${transport} carries ${SERVER_CARRY[transport].join(", ")} once ` +
                 `each, and otherwise fixed text of 1 to ${REASON_MAX} characters, none a ` +
                 "control character");
    }
    return [transport, Object.freeze({ ...entry })];
  })) as Record<"http" | "stdio", Readonly<Record<string, string>>>;
  if ((fields["file"] === undefined) === (fields["flag"] === undefined)
      || (fields["file"] === undefined
          && (fields["template"] !== undefined || fields["names"] !== undefined))) {
    check.fail(`${what} puts its servers in a file (with its template and names, if any) or ` +
               "by a flag, one of the two");
  }
  if (fields["flag"] !== undefined) {
    check.text(fields["flag"], /^--?[A-Za-z0-9][A-Za-z0-9-]*$/, `${what}.flag`);
  }
  const names = fields["names"] === undefined ? undefined
    : check.text(fields["names"], DOTTED, `${what}.names`);
  let text: string | undefined;
  /** The keys the template already sets on the door's entry, which win over rendered ones. */
  let doorTemplate: readonly string[] = [];
  if (fields["file"] !== undefined) {
    sandboxPath(fields["file"], `${what}.file`);
    if (!(fields["file"] as string).endsWith(".json")) {
      check.fail(`${what}.file is a .json file, which the servers are rendered into`);
    }
    declared.push(fields["file"] as string);
  }
  if (fields["template"] !== undefined) {
    text = template(fields["template"], `${what}.template`);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = undefined;
    }
    const held = valueAtPath(parsed, servers.split("."));
    if (!object(parsed) || (held !== undefined && (!object(held)
        || Object.keys(held).some((name) => name !== RUN_DOOR_SERVER)))
        || (names !== undefined && valueAtPath(parsed, names.split(".")) !== undefined)) {
      check.fail(`${what}.template is a JSON object holding no server but the door's own ` +
                 `keys (${RUN_DOOR_SERVER}), and nothing at names: the servers are rendered`);
    }
    const door = object(held) ? held[RUN_DOOR_SERVER] : undefined;
    doorTemplate = object(door) ? Object.keys(door) : [];
  }
  const each = fields["argv_each"] === undefined ? undefined
    : argv(fields["argv_each"], `${what}.argv_each`, RECORD_BOUNDS.partArgv);
  if (each !== undefined && (!each.some((arg) => arg.includes("{name}"))
      || each.some((arg) => arg.includes("{name}") && !NAME_ARG.test(arg)))) {
    check.fail(`${what}.argv_each carries {name}, the server's name, joined to its option ` +
               "(--option={name}, or fixed text before it)");
  }
  let door: Readonly<Record<string, string>> | undefined;
  if (fields["door"] !== undefined) {
    const entry = check.stringMap(fields["door"], `${what}.door`, NATIVE_KEY,
                                  RECORD_BOUNDS.doorEntry);
    if (Object.keys(entry).length === 0
        || Object.values(entry).some((item) => item.includes("{")
                                              || !prose(REASON_MAX).test(item))
        || Object.keys(entry).some((key) => Object.hasOwn(entries.http, key)
                                            || doorTemplate.includes(key))) {
      check.fail(`${what}.door adds fixed text, 1 to ${REASON_MAX} characters, none a control ` +
                 "character, under keys of its own to the door's http entry, none its template " +
                 "sets: the template's would win");
    }
    door = Object.freeze({ ...entry });
  }
  let via: { tool: string; input: string } | undefined;
  if (fields["via"] !== undefined) {
    const spec = check.keys(fields["via"], `${what}.via`, ["tool", "input"]);
    const input = check.chars(spec["input"], REASON_MAX, `${what}.via.input`);
    if (input.split("{tool}").length !== 2) {
      check.fail(`${what}.via.input carries {tool}, the tool's name, once`);
    }
    via = { tool: check.text(spec["tool"], TOOL_NAME, `${what}.via.tool`), input };
  }
  return Object.freeze({
    servers, ...entries,
    ...(fields["file"] === undefined ? {} : { file: fields["file"] as string }),
    ...(deviceFile === undefined ? {} : { device_file: deviceFile as string }),
    ...(text === undefined ? {} : { template: text }),
    ...(fields["flag"] === undefined ? {} : { flag: fields["flag"] as string }),
    ...(names === undefined ? {} : { names }),
    argv: Object.freeze(argv(fields["argv"], `${what}.argv`, RECORD_BOUNDS.commandArgv)),
    ...(each === undefined ? {} : { argv_each: Object.freeze(each) }),
    ...(door === undefined ? {} : { door }),
    trust: check.chars(fields["trust"], REASON_MAX, `${what}.trust`),
    ...(via === undefined ? {} : { via: Object.freeze(via) }),
  });
}

/** A tool's name as a CLI calls it, and an MCP name's prefix and join. */
const TOOL_NAME = new RegExp(`^[A-Za-z0-9_.-]{1,${RECORD_BOUNDS.toolName}}$`);
const NAME_PART = new RegExp(`^[A-Za-z0-9_]{1,${RECORD_BOUNDS.namePart}}$`);
/** A hook's shell's argument: a program's path or a plain word. */
const SHELL_ARG = new RegExp(`^[A-Za-z0-9/_.-]{1,${RECORD_BOUNDS.shellArg}}$`);
/** A shared hook file's path: under `/etc`, no `.` or `..` segment. */
const SHARED_SEGMENT = `\\/(?!\\.\\.?(?:\\/|$))[A-Za-z0-9._-]{1,${RECORD_BOUNDS.segment}}`;
const SHARED_PATH = new RegExp(
  `^\\/etc(?:${SHARED_SEGMENT}){1,${RECORD_BOUNDS.sharedPathSegments}}$`);

/**
 * The CLI's own pre-tool hook (`Decide`): its file under `{system}` (merged into the record's
 * JSON file of that path, if it writes one) or a shared root path under `/etc`, a `.json`,
 * `.toml` or `.mjs` file whose template carries `{matcher}` and what its way of running
 * carries (`RUNS_CARRY`), and no credential key; how the CLI runs it (an `http` hook's refusal
 * a JSON template whose one `{reason}` the door fills, a shell its program and arguments, or
 * `exec`); its argv, only for a file of the run's own; its kinds' tool names; its MCP names;
 * whether it fails open, and how the agent can alter it, if it can; and the page it was read
 * from. Or why no hook holds.
 */
function decideSpec(check: ReturnType<typeof checker>, value: unknown, argv: Argv,
                    template: (item: unknown, what: string) => string,
                    declared: readonly string[]): Decide {
  if (object(value) && "unsupported" in value) {
    const fields = check.keys(value, "cli.decide", ["unsupported"]);
    return Object.freeze({ unsupported: check.chars(fields["unsupported"], REASON_MAX,
                                                   "cli.decide.unsupported") });
  }
  const fields = check.keys(value, "cli.decide", ["file", "template", "runs", "kinds", "mcp",
                                                  "fails", "cite", "read"],
                            ["argv", "alterable", "device"]);
  const runs = (object(fields["runs"]) ? fields["runs"] : {}) as Record<string, unknown>;
  const way = Object.keys(runs).length === 1 ? Object.keys(runs)[0] : undefined;
  const http = runs["http"];
  const deny = way === "http" && object(http) && Object.keys(http).length === 1
    ? http["deny"] : undefined;
  let denyParses = false;
  try {
    denyParses = typeof deny === "string" && object(JSON.parse(deny))
      && deny.split("{reason}").length === 2;
  } catch {
    denyParses = false;
  }
  const shell = runs["shell"];
  if (!(way === "http" ? denyParses
    : way === "shell" ? Array.isArray(shell) && shell.length >= 1
      && shell.length <= RECORD_BOUNDS.shellArgs
      && shell.every((arg) => typeof arg === "string" && SHELL_ARG.test(arg))
      : way === "exec" && runs["exec"] === true)) {
    check.fail("cli.decide.runs is http (its deny a JSON object with one {reason}), a shell " +
               "and its arguments, or exec");
  }
  const file = fields["file"];
  const own = typeof file === "string" && file.startsWith("{system}/")
    && runFilePath(file) !== null;
  if (typeof file !== "string" || (!own && !SHARED_PATH.test(file))
      || !/\.(?:json|toml|mjs)$/.test(file)
      || (declared.includes(file) && !file.endsWith(".json"))) {
    check.fail("cli.decide.file is a .json, .toml or .mjs path under {system}, or under /etc " +
               "shared by every run, and only a .json file the record writes besides");
  }
  const text = template(fields["template"], "cli.decide.template");
  const carries = ["{matcher}", ...RUNS_CARRY[way as keyof typeof RUNS_CARRY]];
  if (!HOOK_PLACEHOLDERS.every((placeholder) => text.includes(placeholder)
                                                === carries.includes(placeholder))) {
    check.fail(`cli.decide.template carries ${carries.join(", ")}, and no other hook ` +
               "placeholder");
  }
  if (!String(file).endsWith(".mjs")) {
    const read = settingsOf(String(file), text);
    if (read === null || read.keys.some((key) => CREDENTIAL_KEY.test(key))) {
      check.fail("cli.decide.template is a settings file read whole, with no credential key");
    }
  }
  const loads = fields["argv"] === undefined ? undefined
    : argv(fields["argv"], "cli.decide.argv", RECORD_BOUNDS.partArgv);
  if (loads !== undefined && own && !loads.includes(file as string)) {
    check.fail("cli.decide.argv loads the run's own hook file, under {system}");
  }
  const kinds = fields["kinds"];
  if (!object(kinds) || Object.keys(kinds).length === 0 || !Object.entries(kinds).every(
    ([kind, names]) => isHookKind(kind) && Array.isArray(names) && names.length > 0
      && names.length <= RECORD_BOUNDS.kindNames && names.every((name) => typeof name === "string"
        && TOOL_NAME.test(name)))) {
    check.fail("cli.decide.kinds maps tool kinds (acts.json) to the CLI's names of their tools");
  }
  const mcp = check.keys(fields["mcp"], "cli.decide.mcp", ["prefix", "join"]);
  check.text(mcp["prefix"], NAME_PART, "cli.decide.mcp.prefix");
  check.text(mcp["join"], NAME_PART, "cli.decide.mcp.join");
  if (fields["fails"] !== "open" && fields["fails"] !== "closed") {
    check.fail("cli.decide.fails is open or closed");
  }
  if (fields["alterable"] !== undefined) {
    check.chars(fields["alterable"], REASON_MAX, "cli.decide.alterable");
  }
  check.https(fields["cite"], "cli.decide.cite");
  check.text(fields["read"], DATE, "cli.decide.read");
  return Object.freeze({
    ...fields, ...(loads === undefined ? {} : { argv: Object.freeze(loads) }),
    ...placedAtDevice(check, fields["device"], "cli.decide", String(file), argv, null),
    kinds: Object.freeze(Object.fromEntries(Object.entries(kinds as Record<string, string[]>)
      .map(([kind, names]) => [kind, Object.freeze([...names])]))),
    mcp: Object.freeze(mcp),
    runs: Object.freeze(way === "http" ? { http: Object.freeze({ deny }) }
      : way === "shell" ? { shell: Object.freeze([...(shell as string[])]) }
      : { exec: true }),
  }) as unknown as Decide;
}

/**
 * A hook spec's device placement (`DevicePlacement`), or none: only for a file every run of a
 * place shares (one under `{system}` is the run's own at every place), its text inline in its
 * argv at `{inline}`, once. A hooks spec sharing the decide hook's file (`decide`, its
 * placement or `"none"`; null where it shares none) names no placement of its own: it takes
 * the decide hook's, policy tier and all, so the record holds the one block both name.
 */
function placedAtDevice(check: ReturnType<typeof checker>, value: unknown, what: string,
                        file: string, argv: Argv, decide: DevicePlacement | "none" | null):
    { device?: DevicePlacement } {
  if (decide !== null) {
    if (value !== undefined) {
      check.fail(`${what}.device is cli.decide.device, whose file it shares: the record ` +
                 "names it once, there");
    }
    return decide === "none" ? {} : { device: decide };
  }
  if (value === undefined) {
    return {};
  }
  const fields = check.keys(value, `${what}.device`, ["file", "argv", "holds", "fence"],
                            ["policy"]);
  const loads = argv(fields["argv"], `${what}.device.argv`, RECORD_BOUNDS.partArgv);
  const policy = fields["policy"] === undefined ? undefined
    : devicePolicy(check, fields["policy"], `${what}.device.policy`, loads);
  const holds = fields["holds"];
  if (!Array.isArray(holds) || !holds.every((kind) => isHookKind(kind))
      || new Set(holds).size !== holds.length) {
    check.fail(`${what}.device.holds lists distinct kinds of acts.json`);
  }
  const fence = check.strings(fields["fence"], `${what}.device.fence`, ARG, RECORD_BOUNDS.fence);
  if (fence.some((path) => !path.startsWith("{home}/") || runFilePath(path) === null)) {
    check.fail(`${what}.device.fence names paths under {home}`);
  }
  if (fields["file"] !== "{inline}" || file.startsWith("{system}/")
      || loads.filter((arg) => arg.includes("{inline}")).length !== 1
      || loads.some((arg) => arg.includes("{inline}") && arg !== "{inline}")) {
    check.fail(`${what}.device places a shared file inline: its file {inline}, its argv ` +
               "carrying {inline} once, as a whole argument");
  }
  return { device: Object.freeze({ file: "{inline}" as const, argv: Object.freeze(loads),
                                   holds: Object.freeze([...holds as HookKind[]]),
                                   fence: Object.freeze(fence),
                                   ...(policy === undefined ? {} : { policy }),
                                 }) };
}

/**
 * A device placement's policy tier (`DevicePlacement.policy`): a flag of the engine's own, not
 * in the placement's argv (the runner adds it with its settings), a settings object, the kinds
 * it holds, each system's policy sources by absolute path, the key and value by which such a
 * source lets the tier merge, and its source.
 */
function devicePolicy(check: ReturnType<typeof checker>, value: unknown, what: string,
                      argv: readonly string[]): NonNullable<DevicePlacement["policy"]> {
  const fields = check.keys(value, what, ["flag", "settings", "holds", "admin_sources",
                                          "merge", "signin", "why", "cite", "read"]);
  const flag = check.text(fields["flag"], /^--[a-z][a-z0-9-]*$/, `${what}.flag`);
  if (argv.some((arg) => arg === flag || arg.startsWith(`${flag}=`))) {
    check.fail(`${what}.flag is the runner's to add, never in the placement's argv`);
  }
  const settings = fields["settings"];
  if (!object(settings) || Object.keys(settings).length === 0) {
    check.fail(`${what}.settings is a settings object, not empty`);
  }
  const holds = fields["holds"];
  if (!Array.isArray(holds) || !holds.every((kind) => isHookKind(kind))
      || new Set(holds).size !== holds.length) {
    check.fail(`${what}.holds lists distinct kinds of acts.json`);
  }
  const sources = check.keys(fields["admin_sources"], `${what}.admin_sources`,
                             ["darwin", "linux"]);
  const paths = Object.fromEntries((["darwin", "linux"] as const).map((system) => {
    const list = check.strings(sources[system], `${what}.admin_sources.${system}`, ARG,
                               RECORD_BOUNDS.adminSources);
    if (list.length === 0 || list.some((path) => !path.startsWith("/") || path.includes(".."))) {
      check.fail(`${what}.admin_sources.${system} names absolute paths`);
    }
    return [system, Object.freeze(list)];
  })) as Record<"darwin" | "linux", readonly string[]>;
  const merge = check.keys(fields["merge"], `${what}.merge`, ["key", "value"]);
  check.text(merge["key"], DOTTED, `${what}.merge.key`);
  check.chars(merge["value"], REASON_MAX, `${what}.merge.value`);
  const signin = check.keys(fields["signin"], `${what}.signin`,
                            ["credentials", "key", "plans", "absent", "who", "why", "cite",
                             "read"]);
  const covered = check.strings(signin["credentials"], `${what}.signin.credentials`,
                                /^vendor_login$/, 1) as CredentialKind[];
  if (covered.length === 0) {
    check.fail(`${what}.signin.credentials names the device's own sign-in, the one it covers`);
  }
  check.text(signin["key"], DOTTED, `${what}.signin.key`);
  const plans = check.strings(signin["plans"], `${what}.signin.plans`, DOTTED, RECORD_BOUNDS.keys);
  const absent = check.strings(signin["absent"], `${what}.signin.absent`, DOTTED,
                               RECORD_BOUNDS.keys);
  if (plans.length === 0) {
    check.fail(`${what}.signin.plans names the plans no server policy reaches`);
  }
  const who = check.keys(signin["who"], `${what}.signin.who`, ["file", "keys"]);
  const whoFile = who["file"];
  if (typeof whoFile !== "string" || !whoFile.startsWith("{home}/") || whoFile.includes("..")) {
    check.fail(`${what}.signin.who.file is a file under {home}`);
  }
  const whoKeys = check.strings(who["keys"], `${what}.signin.who.keys`, DOTTED, RECORD_BOUNDS.keys);
  if (whoKeys.length === 0) {
    check.fail(`${what}.signin.who.keys names who is signed in`);
  }
  check.chars(signin["why"], REASON_MAX, `${what}.signin.why`);
  check.https(signin["cite"], `${what}.signin.cite`);
  check.text(signin["read"], DATE, `${what}.signin.read`);
  check.chars(fields["why"], REASON_MAX, `${what}.why`);
  check.https(fields["cite"], `${what}.cite`);
  check.text(fields["read"], DATE, `${what}.read`);
  return Object.freeze({
    flag, settings: Object.freeze({ ...settings as Record<string, unknown> }),
    holds: Object.freeze([...holds as HookKind[]]), admin_sources: Object.freeze(paths),
    merge: Object.freeze({ key: merge["key"] as string, value: merge["value"] as string }),
    signin: Object.freeze({ credentials: Object.freeze([...covered]),
                            key: signin["key"] as string, plans: Object.freeze([...plans]),
                            absent: Object.freeze([...absent]),
                            who: Object.freeze({ file: whoFile as string,
                                                 keys: Object.freeze([...whoKeys]) }),
                            why: signin["why"] as string,
                            cite: signin["cite"] as string, read: signin["read"] as string }),
    why: fields["why"] as string, cite: fields["cite"] as string, read: fields["read"] as string,
  });
}

function toolFilter(check: ReturnType<typeof checker>, value: unknown, what: string,
                    argv: Argv): ToolFilter {
  if (object(value) && "file" in value) {
    const fields = check.keys(value, what, ["file", "key"]);
    if (runFilePath(fields["file"]) === null || !DOTTED.test(String(fields["key"]))) {
      check.fail(`${what} names a file under {home} or {system} and a dotted key`);
    }
    return Object.freeze(fields) as unknown as ToolFilter;
  }
  const each = object(value) && "each" in value;
  const fields = check.keys(value, what, ["argv", each ? "each" : "join"]);
  const list = argv(fields["argv"], `${what}.argv`, RECORD_BOUNDS.partArgv);
  const hole = each ? "{tool}" : "{tools}";
  if (each ? fields["each"] !== true : typeof fields["join"] !== "string"
      || !new RegExp(`^.{1,${RECORD_BOUNDS.join}}$`, "su").test(fields["join"])) {
    check.fail(`${what} joins its tools with 1 to ${RECORD_BOUNDS.join} characters, or repeats ` +
               "per tool (each: true)");
  }
  if (!list.some((item) => item.includes(hole))
      || list.some((item) => item.includes(each ? "{tools}" : "{tool}"))) {
    check.fail(`${what}.argv carries ${hole}`);
  }
  return Object.freeze({ ...fields, argv: Object.freeze(list) }) as unknown as ToolFilter;
}

/** `cli.folders`: each granted folder's arguments, `{folder}` once, or why it needs none. */
function foldersSpec(check: ReturnType<typeof checker>, value: unknown, argv: Argv):
    CliSpec["folders"] {
  const what = "cli.folders";
  const reason = object(value) && "reason" in value;
  const fields = check.keys(value, what, [reason ? "reason" : "argv_each", "cite", "read"],
                            reason ? [] : ["split"]);
  check.https(fields["cite"], `${what}.cite`);
  const cited = { cite: fields["cite"] as string,
                  read: check.text(fields["read"], DATE, `${what}.read`) };
  if (reason) {
    return Object.freeze({ reason: check.chars(fields["reason"], REASON_MAX, `${what}.reason`),
                           ...cited });
  }
  // A flag, then exactly the folder; or the two in one argument, `-flag={folder}`: nothing
  // else rides each grant.
  const each = argv(fields["argv_each"], `${what}.argv_each`);
  const flag = "--?[A-Za-z0-9][A-Za-z0-9-]*";
  if (each.length === 1 ? !new RegExp(`^${flag}=\\{folder\\}$`).test(each[0]!)
    : each.length !== 2 || !new RegExp(`^${flag}$`).test(each[0]!)
      || each[1] !== "{folder}") {
    check.fail(`${what}.argv_each is a flag then {folder}, the folder's path, or the two in ` +
               "one argument, -flag={folder}");
  }
  const split = fields["split"];
  if (split !== undefined && (typeof split !== "string" || !/^[,;:]$/.test(split))) {
    check.fail(`${what}.split is the one character the CLI splits a folder's argument at`);
  }
  return Object.freeze({ argv_each: Object.freeze(each),
                         ...(split === undefined ? {} : { split: split as string }), ...cited });
}

function noUpdateSpec(check: ReturnType<typeof checker>, value: unknown, argv: Argv,
                      envMap: (item: unknown, what: string) => Record<string, string>):
    CliSpec["no_update"] {
  if (object(value) && "reason" in value) {
    const fields = check.keys(value, "cli.no_update", ["reason"]);
    return Object.freeze({ reason: check.chars(fields["reason"], REASON_MAX,
                                               "cli.no_update.reason") });
  }
  const fields = check.keys(value, "cli.no_update", [], ["env", "argv", "file"]);
  if (Object.keys(fields).length === 0) {
    check.fail("cli.no_update pins the binary by env, argv or a file, or says why it needs none");
  }
  return Object.freeze({
    ...(fields["env"] === undefined ? {}
      : { env: Object.freeze(envMap(fields["env"], "cli.no_update.env")) }),
    ...(fields["argv"] === undefined ? {}
      : { argv: Object.freeze(argv(fields["argv"], "cli.no_update.argv",
                                   RECORD_BOUNDS.commandArgv)) }),
    ...(fields["file"] === undefined ? {} : { file: String(fields["file"]) }),
  });
}
const USE_VERDICTS: readonly UseVerdict[] = Object.freeze(["allowed", "unclear", "forbidden"]);

/** A URL parameter's name, as a record pins it. */
const PARAM_NAME = new RegExp(`^(?=.{1,${RECORD_BOUNDS.param}}$)[a-z][a-z0-9_]*$`);
/** A sign-in page's path: visible ASCII from its `/`. */
const PAGE_PATH = new RegExp(`^(?=.{1,${RECORD_BOUNDS.pagePath}}$)\\/[!-~]*$`);
/**
 * A model id as a CLI's `--model` takes it: a vendor's id, or its alias with a `/` prefix, as
 * wide as a model's id (`NAME_UNITS`).
 */
const MODEL_ID = new RegExp(`^(?=.{1,${NAME_UNITS}}$)[A-Za-z0-9][A-Za-z0-9._/-]*$`);

/** A sign-in prompt's fields (`LoginPrompt`): those it must have, and those it may. */
const PROMPT_FIELDS = Object.freeze(["argv", "url_pattern", "url", "expires"]);
const PROMPT_MAY = Object.freeze(["accepts_code", "code_pattern"]);

/** A sign-in's prompt (`LoginPrompt`), its fields at `what` as `check.keys` gave them. */
function loginPrompt(check: ReturnType<typeof checker>, fields: Record<string, unknown>,
                     what: string, argv: Argv): void {
  argv(fields["argv"], `${what}.argv`, RECORD_BOUNDS.commandArgv);
  const expires = check.keys(fields["expires"], `${what}.expires`, ["s", "citation"]);
  if (!whole(expires["s"], 1)) {
    check.fail(`${what}.expires.s is the vendor's code's lifetime, whole seconds`);
  }
  check.chars(expires["citation"], CITATION_MAX, `${what}.expires.citation`);
  const page = check.keys(fields["url"], `${what}.url`, ["hosts", "path", "params", "free"]);
  if (check.strings(page["hosts"], `${what}.url.hosts`, HOST, RECORD_BOUNDS.loginHosts)
    .length === 0) {
    check.fail(`${what}.url.hosts names the sign-in page's hosts`);
  }
  if (typeof page["path"] !== "string" || !PAGE_PATH.test(page["path"])
      || /[?#]/.test(page["path"])) {
    check.fail(`${what}.url.path is the sign-in page's path exactly`);
  }
  const params = page["params"];
  const fixed = (item: unknown) => typeof item === "string"
    && item.length <= RECORD_BOUNDS.paramValue;
  if (!object(params) || Object.keys(params).length > RECORD_BOUNDS.params
      || !Object.entries(params).every(([key, item]) => PARAM_NAME.test(key)
        && (fixed(item) || (Array.isArray(item) && item.length > 1
                            && item.length <= RECORD_BOUNDS.paramChoices
                            && item.every(fixed) && new Set(item).size === item.length)))) {
    check.fail(`${what}.url.params maps parameter names to their fixed values, each one ` +
               `value or two to ${RECORD_BOUNDS.paramChoices} distinct ones`);
  }
  const free = check.strings(page["free"], `${what}.url.free`, PARAM_NAME, RECORD_BOUNDS.free);
  if (free.some((key) => key in (params as Record<string, unknown>))) {
    check.fail(`${what}.url.free names parameters the record does not fix`);
  }
  for (const key of ["url_pattern", "code_pattern"] as const) {
    const pattern = fields[key];
    if (pattern !== undefined && !compiles(pattern, "")) {
      check.fail(`${what}.${key} is a regular expression of 1 to ${PATTERN_MAX} units`);
    }
  }
  if (fields["accepts_code"] !== undefined && fields["accepts_code"] !== true) {
    check.fail(`${what}.accepts_code is true or absent`);
  }
}

/** The vendor's own sign-in (`LoginSpec`), the device's own prompt too, checked whole. */
function loginSpec(check: ReturnType<typeof checker>, value: unknown, argv: Argv): LoginSpec {
  const fields = check.keys(value, "cli.login", [...PROMPT_FIELDS, "use", "model"], [
    ...PROMPT_MAY, "status_argv", "status_equals", "state_checks", "complete_on_state",
    "logout_argv", "device"]);
  loginPrompt(check, fields, "cli.login", argv);
  if (fields["device"] !== undefined) {
    loginPrompt(check, check.keys(fields["device"], "cli.login.device", PROMPT_FIELDS,
                                  PROMPT_MAY), "cli.login.device", argv);
  }
  if (fields["status_argv"] !== undefined) {
    argv(fields["status_argv"], "cli.login.status_argv", RECORD_BOUNDS.commandArgv);
  }
  if (fields["logout_argv"] !== undefined) {
    argv(fields["logout_argv"], "cli.login.logout_argv", RECORD_BOUNDS.commandArgv);
  }
  const use = check.keys(fields["use"], "cli.login.use", ENGINE_PLACES);
  for (const place of ENGINE_PLACES) {
    const at = check.keys(use[place], `cli.login.use.${place}`, ["verdict", "citation"]);
    if (!(USE_VERDICTS as readonly unknown[]).includes(at["verdict"])) {
      check.fail(`cli.login.use.${place}.verdict is allowed, unclear or forbidden`);
    }
    check.chars(at["citation"], CITATION_MAX, `cli.login.use.${place}.citation`);
  }
  const model = check.keys(fields["model"], "cli.login.model", ["id", "citation"]);
  check.text(model["id"], MODEL_ID, "cli.login.model.id");
  check.chars(model["citation"], CITATION_MAX, "cli.login.model.citation");
  if (fields["complete_on_state"] !== undefined && fields["complete_on_state"] !== true) {
    check.fail("cli.login.complete_on_state is true or absent");
  }
  const equals = fields["status_equals"];
  if (equals !== undefined && (!object(equals) || !Object.entries(equals).every(([key, item]) =>
    DOTTED.test(key) && ["string", "number", "boolean"].includes(typeof item)))) {
    check.fail("cli.login.status_equals maps dotted paths to scalars");
  }
  const states = fields["state_checks"];
  if (states !== undefined) {
    if (!Array.isArray(states) || states.length > RECORD_BOUNDS.stateChecks) {
      check.fail(`cli.login.state_checks is a list of at most ${RECORD_BOUNDS.stateChecks} checks`);
    }
    for (const [index, state] of (states as unknown[]).entries()) {
      const what = `cli.login.state_checks[${index}]`;
      const check1 = check.keys(state, what, ["path", "present"]);
      const present = check.strings(check1["present"], `${what}.present`, DOTTED,
                                    RECORD_BOUNDS.keys);
      if (present.length === 0) {
        check.fail(`${what}.present names at least one field`);
      }
    }
  }
  return Object.freeze(fields) as unknown as LoginSpec;
}

/**
 * The model patterns any one list of a gateway source holds, each a model id's characters
 * (`*` among them), the gateway's rule. An owner's record holds only what `catalog.ts`
 * `ownerRecord` admits, so a list it holds is a share of `SOURCE_RECORD_MAX`; a list of a
 * field only the platform's records carry bounds no owner.
 */
export const MODEL_PATTERNS_MAX = 16;
/** The HTTP error statuses a source's `credit.refused` lists. */
export const STATUSES_MAX = 8;
/** The routers a gateway source lists. */
export const ROUTERS_MAX = 8;

/**
 * A gateway source's `credit` (`schema.ts` `Credit`): its read by the gateway's own rule
 * (`creditRead`), a `GET` its endpoints allow; distinct HTTP error statuses, at least one;
 * distinct model patterns, at least one; and the vendor's page.
 */
function creditSpec(check: ReturnType<typeof checker>, value: unknown, sealed: Source):
    Credit {
  const fields = check.keys(value, "credit", ["url", "none_when", "refused", "free", "cite"]);
  let read: CreditRead;
  try {
    read = creditRead({ url: fields["url"], none_when: fields["none_when"] });
  } catch {
    return check.fail("credit's url and none_when are refused by the gateway's own check");
  }
  sealedGet(check, sealed, read.url, "credit.url");
  const refused = fields["refused"];
  if (!Array.isArray(refused) || refused.length < 1 || refused.length > STATUSES_MAX
      || !refused.every((status) => whole(status, HTTP_ERROR_LEAST, HTTP_STATUS_MOST))
      || new Set(refused).size !== refused.length) {
    check.fail(`credit.refused lists 1 to ${STATUSES_MAX} HTTP error statuses, each once`);
  }
  const free = check.strings(fields["free"], "credit.free", MODEL_PATTERN, MODEL_PATTERNS_MAX);
  if (free.length === 0 || new Set(free).size !== free.length) {
    check.fail("credit.free lists model patterns, at least one, each once");
  }
  return Object.freeze({ ...read, refused: Object.freeze([...refused as number[]]),
                         free: Object.freeze(free),
                         cite: check.https(fields["cite"], "credit.cite") });
}

/**
 * A gateway source's `listing` (`schema.ts` `Listing`): its read by the gateway's own rule
 * (`listingRead`), a `GET` its endpoints allow, and the vendor's page.
 */
function listingSpec(check: ReturnType<typeof checker>, value: unknown, sealed: Source):
    Listing {
  const fields = check.keys(value, "listing", ["url", "rows", "id", "cite"], ["score"]);
  let read: ListingRead;
  try {
    read = listingRead({ url: fields["url"], rows: fields["rows"], id: fields["id"],
                         score: fields["score"] });
  } catch {
    return check.fail("listing's url and paths are refused by the gateway's own check");
  }
  sealedGet(check, sealed, read.url, "listing.url");
  return Object.freeze({ ...read, cite: check.https(fields["cite"], "listing.cite") });
}

/** A read's `url`, as `what` names it, is a `GET` the source's endpoints allow. */
function sealedGet(check: ReturnType<typeof checker>, sealed: Source, url: string,
                   what: string): void {
  if (!allows(sealed.endpoints, "GET", new URL(url))) {
    check.fail(`${what} is a GET its endpoints allow`);
  }
}

/**
 * A gateway source's `routers`, each a router's model patterns, where it routes, whether it
 * stands alone, and its page.
 */
function routersSpec(check: ReturnType<typeof checker>, value: unknown): readonly Router[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > ROUTERS_MAX) {
    return check.fail(`routers lists 1 to ${ROUTERS_MAX} routers`);
  }
  const patterns = (list: unknown, what: string) => {
    const listed = check.strings(list, what, MODEL_PATTERN, MODEL_PATTERNS_MAX);
    if (listed.length === 0 || new Set(listed).size !== listed.length) {
      check.fail(`${what} lists model patterns, at least one, each once`);
    }
    return Object.freeze(listed);
  };
  return Object.freeze(value.map((entry, index) => {
    const fields = check.keys(entry, `routers[${index}]`, ["models", "to", "alone", "cite"]);
    const alone = fields["alone"];
    if (typeof alone !== "boolean") {
      check.fail(`routers[${index}].alone is true or false`);
    }
    return Object.freeze({ models: patterns(fields["models"], `routers[${index}].models`),
                           to: patterns(fields["to"], `routers[${index}].to`),
                           alone: alone as boolean,
                           cite: check.https(fields["cite"], `routers[${index}].cite`) });
  }));
}

/**
 * A gateway source's `fallbacks` (`schema.ts` `Fallbacks`): a body field that every API it
 * speaks lists fallbacks in, so whichever its run's model speaks, the gateway meters a call
 * by the model that served it; and how many ids it takes, whatever the vendor's page (`cite`,
 * read on `read`) documents in its own words (`said`): a vendor limit, no bound of the
 * platform's.
 */
function fallbacksSpec(check: ReturnType<typeof checker>, value: unknown,
                       sealed: Source): Fallbacks {
  const fields = check.keys(value, "fallbacks", ["path", "most", "said", "cite", "read"]);
  const most = fields["most"];
  if (!Number.isSafeInteger(most) || (most as number) < 1) {
    check.fail("fallbacks.most is a whole number of 1 or more");
  }
  // A path is one every API the source speaks lists (`api-rules.ts`), held to those lists
  // alone: no count or key width of its own (Fact 15), as none bounds what they do not hold.
  const path = fields["path"];
  const listed = (api: string) => (apiRules(api)?.fallbacks ?? []).some((each) =>
    Array.isArray(path) && each.length === path.length
    && each.every((key, at) => key === path[at]));
  if (!Array.isArray(path) || path.length === 0
      || !sealed.upstream.apis.every((api) => listed(api.api))) {
    check.fail("fallbacks.path is a field every API the source speaks lists fallbacks in");
  }
  return Object.freeze({ path: Object.freeze([...path as string[]]), most: most as number,
                         said: check.chars(fields["said"], REASON_MAX, "fallbacks.said"),
                         cite: check.https(fields["cite"], "fallbacks.cite"),
                         read: check.text(fields["read"], DATE, "fallbacks.read") });
}

/**
 * A gateway source's `limit_reset` (`schema.ts` `LimitReset`): a header's name and an answer's
 * path, at least one, each by the gateway's own rule, a unit the gateway reads, and the
 * vendor's page.
 */
function limitResetSpec(check: ReturnType<typeof checker>, value: unknown): LimitReset {
  const fields = check.keys(value, "limit_reset", ["unit", "cite"], ["header", "path"]);
  if (fields["header"] === undefined && fields["path"] === undefined) {
    check.fail("limit_reset names a header, an answer's path or both");
  }
  let path: readonly string[] | undefined;
  try {
    path = fields["path"] === undefined ? undefined : answerPath(fields["path"]);
  } catch {
    return check.fail("limit_reset.path is refused by the gateway's own check");
  }
  return Object.freeze({
    ...fields["header"] === undefined ? {}
      : { header: check.text(fields["header"], HEADER, "limit_reset.header") },
    ...path === undefined ? {} : { path },
    unit: check.text(fields["unit"], /^(?:s|ms)$/, "limit_reset.unit") as LimitReset["unit"],
    cite: check.https(fields["cite"], "limit_reset.cite") });
}

/**
 * A value a vendor's limiter field holds (`limit_class`): printable ASCII, no space, 1 to
 * `LIMIT_VALUE_MAX` characters, `LIMIT_VALUES_MAX` of them a class.
 */
export const LIMIT_VALUE_MAX = 64;
export const LIMIT_VALUES_MAX = 8;
const LIMIT_VALUE = new RegExp(`^[\\x21-\\x7e]{1,${LIMIT_VALUE_MAX}}$`);

/**
 * A gateway source's `limit_class` (`schema.ts` `LimitClass`): an answer's path by the
 * gateway's own rule, the account's and an upstream provider's values, at least one each,
 * each value in one class once, and the vendor's page.
 */
function limitClassSpec(check: ReturnType<typeof checker>, value: unknown): LimitClass {
  const fields = check.keys(value, "limit_class", ["path", "account", "upstream", "cite"]);
  let path: readonly string[];
  try {
    path = answerPath(fields["path"]);
  } catch {
    return check.fail("limit_class.path is refused by the gateway's own check");
  }
  const values = (key: "account" | "upstream") => {
    const listed = fields[key];
    if (!Array.isArray(listed) || listed.length === 0 || listed.length > LIMIT_VALUES_MAX
        || !listed.every((each) => typeof each === "string" && LIMIT_VALUE.test(each))
        || new Set(listed).size !== listed.length) {
      check.fail(`limit_class.${key} lists 1 to ${LIMIT_VALUES_MAX} values, each once, each ` +
                 `1 to ${LIMIT_VALUE_MAX} visible ASCII characters`);
    }
    return Object.freeze([...listed as string[]]);
  };
  const account = values("account");
  const upstream = values("upstream");
  if (account.some((each) => upstream.includes(each))) {
    check.fail("limit_class names each value in one class");
  }
  return Object.freeze({ path, account, upstream,
                         cite: check.https(fields["cite"], "limit_class.cite") });
}

/** One record, checked whole: a copy, frozen, or a `SourceRecordError`. */
export function sourceRecord(value: unknown): SourceRecord {
  const copy: unknown = structuredClone(value);
  const id = object(copy) && typeof copy["id"] === "string" ? copy["id"] : "?";
  const check = checker(id);
  if (!object(copy) || !SOURCE_ID.test(id)) {
    return check.fail("a record is an object whose id is a source id");
  }
  // A shape, not a width: api_key and oauth, or cli alone, each once.
  const connect = check.strings(copy["connect"], "connect", /^(?:api_key|oauth|cli)$/)
    .map((method) => method as ConnectMethod);
  if (connect.length === 0 || new Set(connect).size !== connect.length
      || (connect.includes("cli") && connect.length !== 1)) {
    check.fail("connect lists api_key and oauth, or cli alone, each once");
  }
  const base = ["id", "display_name", "connect"];
  const optional = ["help_url", "suggested", "curated"];
  const cli = connect.includes("cli");
  const fields = cli ? check.keys(copy, "the record", [...base, "cli"], optional)
    : check.keys(copy, "the record",
                 [...base, ...GATEWAY_KEYS.filter((key) => key !== "models"), "engines",
                  ...(connect.includes("oauth") ? ["oauth"] : [])],
                 [...optional, "models", "not_interactive", "credit", "listing",
                  "routers", "fallbacks", "limit_reset", "limit_class"]);
  const record: Record<string, unknown> = {
    id,
    display_name: check.chars(fields["display_name"], TEXT_MAX, "display_name"),
    suggested: fields["suggested"] === undefined ? false
      : fields["suggested"] === true ? true : check.fail("suggested is true or absent"),
    connect: Object.freeze(connect),
  };
  if (fields["help_url"] !== undefined) {
    record["help_url"] = check.https(fields["help_url"], "help_url");
  }
  if (fields["curated"] !== undefined) {
    record["curated"] = fields["curated"] === false ? false
      : check.fail("curated is false or absent: a record is the platform's own unless marked");
  }
  if (cli) {
    record["cli"] = cliSpec(check, fields["cli"]);
    return Object.freeze(record) as unknown as SourceRecord;
  }
  const sealed = Object.fromEntries(GATEWAY_KEYS.filter((key) => fields[key] !== undefined)
    .map((key) => [key, fields[key]]));
  const { endpoints, ...upstream } = sealed;
  let checked: Source;
  try {
    // The gateway's own check of what it will seal: one rule for the supported APIs,
    // the URL grammar, the endpoints and a custom endpoint's models.
    checked = gatewaySource({ upstream, endpoints }, false);
  } catch {
    return check.fail("its gateway values are refused by the gateway's own check " +
                      "(an unsupported API, a non-canonical URL, a base URL or setup check " +
                      "outside its endpoints, or a malformed endpoint or model)");
  }
  record["upstream"] = checked.upstream;
  record["endpoints"] = checked.endpoints;
  // Written outside the platform, it says where a key goes: one place, which the owner can name.
  if (record["curated"] === false
      && new Set(checked.endpoints.map((entry) => entry.origin)).size !== 1) {
    check.fail("a record the platform does not curate sends its key to one origin");
  }
  // No count: each is a CLI record that runs a key of this record's provider, once (the
  // catalog's rule, `catalog.ts` `catalogOf`), so the list is never longer than those records.
  const engines = check.strings(fields["engines"], "engines", SOURCE_ID);
  if (new Set(engines).size !== engines.length) {
    check.fail("engines names each CLI record once");
  }
  record["engines"] = Object.freeze(engines);
  if (fields["not_interactive"] !== undefined) {
    // A model pattern is a model id's characters (`*` among them), the gateway's rule.
    const patterns = check.strings(fields["not_interactive"], "not_interactive", MODEL_PATTERN,
                                   MODEL_PATTERNS_MAX);
    if (patterns.length === 0 || new Set(patterns).size !== patterns.length) {
      check.fail("not_interactive lists model patterns, at least one, each once");
    }
    record["not_interactive"] = Object.freeze(patterns);
  }
  if (fields["credit"] !== undefined) {
    record["credit"] = creditSpec(check, fields["credit"], checked);
  }
  if (fields["listing"] !== undefined) {
    record["listing"] = listingSpec(check, fields["listing"], checked);
  }
  if (fields["routers"] !== undefined) {
    record["routers"] = routersSpec(check, fields["routers"]);
  }
  if (fields["fallbacks"] !== undefined) {
    record["fallbacks"] = fallbacksSpec(check, fields["fallbacks"], checked);
  }
  if (fields["limit_reset"] !== undefined) {
    record["limit_reset"] = limitResetSpec(check, fields["limit_reset"]);
  }
  if (fields["limit_class"] !== undefined) {
    record["limit_class"] = limitClassSpec(check, fields["limit_class"]);
  }
  if (connect.includes("oauth")) {
    const oauth = oauthSpec(check, fields["oauth"]);
    record["oauth"] = oauth;
    try {
      sealedSource(record as unknown as SourceRecord, "oauth");
    } catch {
      check.fail("its OAuth client is refused by the gateway's own check");
    }
  }
  return Object.freeze(record) as unknown as SourceRecord;
}

/**
 * The values every connect of `record` seals with the secret, whatever its method: its
 * upstream and endpoints, checked by the gateway's own rule. The owner's lane hands them to
 * bring a connection's blob forward to its record (`owner/src/connections.ts`).
 */
export function sealedValues(record: SourceRecord): Source {
  const { upstream, endpoints } = record;
  if (upstream === undefined || endpoints === undefined) {
    throw new SourceRecordError(`source record ${JSON.stringify(record.id)} seals nothing`);
  }
  return gatewaySource({ upstream, endpoints }, false);
}

/**
 * What the binder hands the gateway for a connect of `record` by `method`: the values it
 * seals with the secret (`sealedValues`, and an OAuth client or key exchange's endpoint).
 */
export function sealedSource(record: SourceRecord, method: "api_key" | "oauth"): Source {
  if (!record.connect.includes(method)) {
    throw new SourceRecordError(`source record ${JSON.stringify(record.id)} does not connect ` +
                                `by ${method}`);
  }
  const sealed = sealedValues(record);
  if (method === "api_key") {
    return sealed;
  }
  const { upstream, endpoints } = sealed;
  const { oauth } = record;
  if (oauth?.protocol === "pkce_key_exchange") {
    return keyExchangeSource({ upstream, endpoints,
                               key_exchange: { endpoint: oauth.exchange_endpoint } });
  }
  if (oauth?.protocol !== "rfc6749") {
    throw new SourceRecordError(`source record ${JSON.stringify(record.id)} has no OAuth flow`);
  }
  return gatewaySource({
    upstream, endpoints,
    oauth: {
      client_id: oauth.client_id, client_auth: { method: "none" },
      token_endpoint: oauth.token_endpoint,
      ...(oauth.revocation_endpoint === undefined ? {}
        : { revocation_endpoint: oauth.revocation_endpoint }),
      ...(oauth.resource === undefined ? {} : { resource: oauth.resource }),
    },
  }, true);
}

/**
 * The rules a catalog's records hold together, read from the files as they are, so they
 * hold over every record, whole or not (each is checked whole when it is read):
 * - each id is one record's: which one is served would be an accident (Fact 8);
 * - no record the platform does not curate speaks OAuth beside a key exchange (doors spec,
 *   "No uncurated source shares the flow family with a key exchange"): the key exchange
 *   sends no `state` and no `iss`, so its callback could not tell the two servers apart
 *   (the residual mix-up). A record marked `curated` at all counts as uncurated here.
 */
export function checkedTogether(records: readonly unknown[]): void {
  const ids = records.map((record) => object(record) ? record["id"] : undefined);
  const repeated = ids.find((id, index) => ids.indexOf(id) !== index);
  if (ids.length !== new Set(ids).size) {
    throw new SourceRecordError(`source record ${JSON.stringify(String(repeated))}: ` +
                                "its id is another record's");
  }
  const objects = records.filter(object);
  // A run and the gateway find its vendor's fields by its provider (`providerVendor`).
  for (const key of VENDOR_KEYS) {
    const places = new Map<unknown, string>();
    for (const record of objects.filter((each) => each["provider"] !== undefined)) {
      const place = JSON.stringify(record[key] ?? null);
      if ((places.get(record["provider"]) ?? place) !== place) {
        throw new SourceRecordError(`source record ${JSON.stringify(String(record["id"]))}: ` +
                                    `its ${key} are not its provider's other records'`);
      }
      places.set(record["provider"], place);
    }
  }
  const keyExchange = objects.some((record) => object(record["oauth"])
    && record["oauth"]["protocol"] === "pkce_key_exchange");
  const mixed = objects.find((record) => record["curated"] !== undefined
    && record["oauth"] !== undefined);
  if (keyExchange && mixed !== undefined) {
    throw new SourceRecordError(`source record ${JSON.stringify(String(mixed["id"]))}: an ` +
      "authorization server the platform does not curate shares no connect flow with a key " +
      "exchange (the mix-up)");
  }
}

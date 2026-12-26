/**
 * The binding every owner door takes (ADR-032): who the object's owner is, who asks and
 * through what, as the binder (`doors/src/binder.ts`) verified it from a credential, never a
 * request field; and what the inbound door answers the binder. The doors make it and the
 * owner's object reads it (`owner/src/owner-do.ts`), so it is the contract's.
 */
import type { Vendor } from "./apps.ts";
import { keyed, object, whole } from "./checks.ts";
import { sha256Hex } from "./digest.ts";
import { hand, type ShapeName, taken } from "./handed.ts";
import { HEX16, HEX32, HEX64, RUN_ID } from "./ids.ts";
import { controlOf } from "./control.ts";
import { CLIENT_REF_CHARS, NATIVE_ID_CHARS } from "./limits.ts";
import { Refusal, type RefusalCode } from "./refusal.ts";
import { principal } from "./text.ts";

/**
 * The reserved caller only the platform's admin path sends (the binder's `bindPlatformFor`, the
 * sign-up's explicit admit): `admissionSet`'s alone. The owner's object takes it at that
 * door and refuses it at every other door and as an owner (`owner/src/admission.ts`); a
 * guard keeps the name out of every source but this constant
 * (`owner/guards/admission-caller.test.ts`).
 */
export const PLATFORM_CALLER = "platform";

/** A verified outside client: what the binder resolved the caller's credential to. */
export interface Origin {
  readonly client: string;
  readonly family: string;
}

/** How the binder verified an origin: an API key (`ref` is its key id) or an MCP client. */
export interface Source {
  readonly kind: "api_key" | "mcp";
  readonly ref: string;
}

/**
 * What the binder knows of the sandbox from its token (`Binding.sandbox`): which token it
 * is, the SHA-256 of its secret, and for the egress token the egress generation E2B's
 * transform set beside it.
 */
export type SandboxToken =
  | { readonly kind: "egress"; readonly token: string; readonly generation: number;
      /** The SHA-256 of the run's own secret its path carried (`/r/<run>/<secret>/...`). */
      readonly secret?: string;
      /** The SHA-256 of the runner's secret (`x-ta-runner`): the runner's own doors. */
      readonly runner?: string }
  /**
   * The sync agent's call: its sync token's hash, and the egress token's E2B's transform
   * set beside it: the sync token alone, taken out of the VM, reaches
   * nothing, since only a call from inside the sandbox carries its own lease's egress token.
   */
  | { readonly kind: "sync"; readonly token: string; readonly egress: string }
  /**
   * A paired device's run's call (`device-egress.md`): the device the doors verified its key
   * as (`x-ta-device`), the SHA-256 of that key's secret, and the SHA-256 of the run's own
   * secret it presented, which every such call carries: the key alone reaches nothing a run
   * can. `device` at the egress, run and decide doors; `device_sync` at the sync doors, the
   * run being the one whose grant holds the secret.
   */
  | DeviceToken<"device"> | DeviceToken<"device_sync">;

/** A device's run's token (`SandboxToken`), of kind `K`. */
interface DeviceToken<K extends "device" | "device_sync"> {
  readonly kind: K;
  readonly device: string;
  readonly token: string;
  readonly secret: string;
}

/** The token kinds a paired device's run presents (`SandboxToken`). */
export const DEVICE_TOKENS = Object.freeze(["device", "device_sync"] as const);

/**
 * Whose object this is, who is asking and through what: set by the binder from a
 * verified credential, the one binding every door takes. `caller` is the owner's own
 * account, the platform's at the binder's two kinds, or another owner visiting, a visitor
 * binding, which only the postmaster builds (ADR-032 d2): the binder derives every caller.
 * `origin` is the verified outside client the owner's account acts through (an outside
 * agent), or null. The object takes every sender and reader from here, never from a
 * request field.
 */
export interface Binding {
  readonly owner: string;
  readonly caller: string;
  readonly origin: Origin | null;
  /** How the binder verified `origin`: an MCP client or an API key. Every outside call. */
  readonly source?: Source;
  /**
   * When the credential was signed in, in whole seconds: an outside client's, which a
   * revoke fences, or the owner's interactive sign-in, which opens a session. Every MCP
   * call carries it: the grant's original interactive sign-in, which a token refresh never
   * moves. A revoke, and once any MCP revoke is forgotten the owner-wide fence, refuses an
   * MCP call without it.
   */
  readonly authenticated_at?: number;
  /** The owner's protected-session cookie, as the browser presented it. */
  readonly session?: string;
  /**
   * The sandbox, as the egress door read its token (`owner/src/egress.ts`): which token it
   * is (the egress token or the sync token), the SHA-256 of its secret and, for the egress
   * token, the egress generation its network's transform set. Only the egress doors take
   * it; every other door refuses it.
   */
  readonly sandbox?: SandboxToken;
  /**
   * A run's call on the egress host (its MCP door, its event door): the run its path named,
   * beside the egress token's `sandbox`. The object resolves the live lease, the run under
   * it and its grant, and holds every door to that grant (`#runAccount`).
   */
  readonly run?: string;
  /**
   * The platform's control record as the binder read it fresh for this call (`freshRecord`):
   * its text, read whole, or null when it found none. Never a request
   * field. The object keeps it as its one copy of the record (`control_kept`), which its tier
   * numbers (`admission.ts`) and its switched-on sign-ins (`signins.ts`) are read from; the
   * owner's tier is the object's own row. None when the binder could not read the record
   * whole (an outage, or a malformed record): the object keeps its own, and starts no sign-in.
   */
  readonly control?: string | null;
  /**
   * The first-party grant the owner's token was issued under, and that token's expiry
   * (whole seconds), from the provider's own unwrap: a socket ticket's binding, and a
   * sign-out's (`bindOwnerGrant`, `bindSignOut`).
   */
  readonly grant?: string;
  readonly expires_at?: number;
  /**
   * An inbound event's route, as the binder read it from the directory (`h:` or `i:`): the
   * owner's binding it names, at the revision the entry carries. Only `inboundAccept` takes
   * it; every other door refuses it.
   */
  readonly inbound?: { readonly binding: string; readonly revision: number };
  /**
   * The cutover's import (`doors/src/import/`): the SHA-256 of the bundle whose message the
   * doors verified under their `IMPORT_KEY`, beside the platform's reserved caller. Only the
   * import doors take it (`owner/src/import.ts`), and they take nothing else; deleted at the
   * cutover with them.
   */
  readonly import?: { readonly bundle: string };
  /**
   * Which of `apps.json`'s vendors an MCP client is, as its sign-in knew it (the grant's
   * props, `apps.ts`): recorded on its grant's row, never a request field.
   */
  readonly vendor?: Vendor | null;
  /**
   * A paired device's key, as the binder verified it (`doors/src/device.ts`): the key's id,
   * which is the device's (`owner/src/devices.ts`). Only the device's own socket takes it.
   */
  readonly device?: string;
}

// -- The kinds ----------------------------------------------------------------------------
//
// A binding is one of these kinds, each the fields of `Binding` it carries, and each with its
// one parser: the binder builds a kind, and the object parses a door's binding with the parser
// of the kind it presents (`bindingKind`), once it holds that its row's caller takes that kind
// (`owner/src/door-steps.ts`), so a field the binder sends and the parser lacks is a type
// error. A parser takes the fields its shapes list (`handed.json`) and refuses anything
// else as `invalid`. The doors that take no binding (`UNBOUND_DOORS`, `doors.ts`) take the
// kind `none`. What the binder hands is held to what its shapes list as handed apart from the
// parsers, by `handBinding`: the object runs the same parsers on what a release before bound.

/**
 * The owner's own account, acting itself or through a verified outside client (an MCP
 * client or an API key); its first-party token's grant, a fresh sign-in's time, the browser's
 * session cookie where one rode the request, and the control record as the binder read it.
 */
export type AccountBinding = Pick<Binding, "owner" | "caller" | "origin" | "source"
  | "authenticated_at" | "session" | "grant" | "expires_at" | "vendor" | "control">;
/** The owner in its live session: an account binding with its session cookie. */
export type SessionBinding = AccountBinding & { readonly session: string };
/** A sandbox's token of kind `T` at its own doors. */
type TokenBinding<T extends SandboxToken["kind"]> = Pick<Binding, "owner" | "caller"> & {
  readonly origin: null; readonly sandbox: Extract<SandboxToken, { kind: T }> };
/** The egress token, or a device's run's, at its own doors (the egress doors', the runner's). */
export type EgressBinding = TokenBinding<"egress" | "device">;
/** The sync agent's token beside its lease's egress token, or a device's run's, at the sync doors. */
export type SyncBinding = TokenBinding<"sync" | "device_sync">;
/** A run's call on the egress host: the egress token or a device's, and the run its path names. */
export type RunBinding = Pick<Binding, "owner" | "caller"> & {
  readonly origin: null; readonly sandbox: Extract<SandboxToken, { kind: "egress" | "device" }>;
  readonly run: string };
/** A paired device's key: the owner's own account, and the device the key is. */
export type DeviceBinding = Pick<Binding, "owner" | "caller"> & {
  readonly origin: null; readonly device: string };
/** An inbound event's route, at its binding's revision, and the control record as read. */
export type InboundBinding = Pick<Binding, "owner" | "caller" | "control"> & {
  readonly origin: null; readonly inbound: NonNullable<Binding["inbound"]> };
/**
 * The platform's reserved caller for an owner, with no outside client and no session: its
 * admit and tier doors, and an erasure's doors (the same binding, while the owner is marked).
 */
export type ReservedBinding = Pick<Binding, "owner"> & {
  readonly caller: typeof PLATFORM_CALLER; readonly origin: null };
/**
 * Another owner, the caller, visiting this one, as the postmaster delivers its call
 * (`postmaster/src/index.ts`; ADR-032 d2): the only kind that names a second owner, with no
 * outside client and nothing else.
 */
export type VisitorBinding = Pick<Binding, "owner" | "caller"> & { readonly origin: null };
/**
 * The postmaster reading its sender's outbox and answering it (`postmaster/src/index.ts`,
 * `owner/src/outbox.ts`; ADR-032 d2): the platform's reserved caller, marked as the carrier,
 * which only the postmaster builds and only the outbox's doors take, so it reaches neither the
 * platform's admission doors nor any owner's other door.
 */
export type PostmasterBinding = ReservedBinding & { readonly postmaster: true };
/** The cutover's import: the reserved caller with the verified bundle and the control record. */
export type ImportBinding = ReservedBinding & Pick<Binding, "control"> & {
  readonly import: NonNullable<Binding["import"]> };

function invalid(kind: string): never {
  throw new Refusal("invalid", `invalid ${kind} binding`);
}

/**
 * `value` as a plain object of the shape `name` (`handed.json`): every required field, and any
 * other it lists, a dropped one read no further.
 */
function fields(value: unknown, kind: string, name: ShapeName): Record<string, unknown> {
  return keyed(value, ...taken(name)) ? value : invalid(kind);
}

function hex(value: unknown, grammar: RegExp, kind: string): string {
  return typeof value === "string" && grammar.test(value) ? value : invalid(kind);
}

/** A whole number from `min`: seconds, a generation, a revision. */
function integer(value: unknown, min: number, kind: string): number {
  return whole(value, min) ? value : invalid(kind);
}

function text(value: unknown, kind: string): string {
  return typeof value === "string" && value !== "" ? value : invalid(kind);
}

/** A verified outside client: a client and a family, each a SHA-256 as hex (`HEX64`). */
function origin(value: unknown, kind: string): Origin {
  const { client, family } = fields(value, kind, "origin");
  return Object.freeze({ client: hex(client, HEX64, kind), family: hex(family, HEX64, kind) });
}

/** An API key's id, or an MCP client's OAuth `client_id`. */
function source(value: unknown, kind: string): Source {
  const { kind: by, ref } = fields(value, kind, "source");
  if (by === "api_key") {
    return Object.freeze({ kind: by, ref: hex(ref, HEX16, kind) });
  }
  return by === "mcp" && typeof ref === "string" && ref !== ""
    && ref.length <= CLIENT_REF_CHARS
    ? Object.freeze({ kind: by, ref }) : invalid(kind);
}

function vendor(value: unknown, kind: string): Vendor | null {
  if (value === null) {
    return null;
  }
  const { id, verified } = fields(value, kind, "vendor");
  return typeof id === "string" && typeof verified === "boolean"
    ? Object.freeze({ id, verified }) : invalid(kind);
}

/** The control record as the binder read it fresh: a text the contract parses, or null. */
function record(value: unknown, kind: string): string | null {
  return value === null || (typeof value === "string" && controlOf(value) !== null) ? value
    : invalid(kind);
}

/** The owner's own principal, as its caller too, with no outside client. */
function own(given: Record<string, unknown>, kind: string): string {
  const owner = principal(given["owner"]);
  return principal(given["caller"]) === owner && given["origin"] === null ? owner
    : invalid(kind);
}

/** The platform's reserved caller for one owner, with no outside client. */
function platform(given: Record<string, unknown>, kind: string): string {
  return given["caller"] === PLATFORM_CALLER && given["origin"] === null
    ? principal(given["owner"]) : invalid(kind);
}

/** An account binding (`AccountBinding`), its caller its owner, or `invalid`. */
export function accountBinding(value: unknown): AccountBinding {
  const kind = "account";
  const given = fields(value, kind, "account");
  const has = (key: string) => key in given;
  const owner = principal(given["owner"]);
  if (principal(given["caller"]) !== owner) {
    return invalid(kind);
  }
  return Object.freeze({
    owner, caller: owner,
    origin: given["origin"] === null ? null : origin(given["origin"], kind),
    ...(has("source") ? { source: source(given["source"], kind) } : {}),
    ...(has("authenticated_at")
      ? { authenticated_at: integer(given["authenticated_at"], 0, kind) } : {}),
    ...(has("session") ? { session: text(given["session"], kind) } : {}),
    ...(has("grant") ? { grant: text(given["grant"], kind) } : {}),
    ...(has("expires_at") ? { expires_at: integer(given["expires_at"], 0, kind) } : {}),
    ...(has("vendor") ? { vendor: vendor(given["vendor"], kind) } : {}),
    ...(has("control") ? { control: record(given["control"], kind) } : {}),
  });
}

/** A session binding (`SessionBinding`): an account binding with its session, or `invalid`. */
export function sessionBinding(value: unknown): SessionBinding {
  const account = accountBinding(value);
  return account.session === undefined ? invalid("session")
    : { ...account, session: account.session };
}

/**
 * A sandbox's token, exactly (`Binding.sandbox`): the egress token, with a run's or the
 * runner's secret or neither, or the sync token; or `invalid`.
 */
function sandboxToken(value: unknown): SandboxToken {
  const kind = "sandbox";
  if (object(value) && "device" in value) {
    const given = fields(value, kind, "device_token");
    return given["kind"] === "device" || given["kind"] === "device_sync"
      ? Object.freeze({ kind: given["kind"] as "device" | "device_sync",
                        device: hex(given["device"], HEX16, kind),
                        token: hex(given["token"], HEX64, kind),
                        secret: hex(given["secret"], HEX64, kind) })
      : invalid(kind);
  }
  if (object(value) && "egress" in value) {
    const given = fields(value, kind, "sync_token");
    return given["kind"] === "sync"
      ? Object.freeze({ kind: "sync", token: hex(given["token"], HEX64, kind),
                        egress: hex(given["egress"], HEX64, kind) })
      : invalid(kind);
  }
  const given = fields(value, kind, "egress_token");
  if (given["kind"] !== "egress" || ("secret" in given && "runner" in given)) {
    return invalid(kind);
  }
  const token = hex(given["token"], HEX64, kind);
  const generation = integer(given["generation"], 1, kind);
  return Object.freeze("secret" in given
    ? { kind: "egress", token, generation, secret: hex(given["secret"], HEX64, kind) }
    : "runner" in given
      ? { kind: "egress", token, generation, runner: hex(given["runner"], HEX64, kind) }
      : { kind: "egress", token, generation });
}

/** No binding, as a door that takes none is called (`UNBOUND_DOORS`); or `invalid`. */
export function noBinding(value: unknown): undefined {
  return value === undefined ? undefined : invalid("none");
}

/** A sandbox's token binding of one of `tokens`' kinds, or `invalid`. */
function tokenBinding<T extends SandboxToken["kind"]>(value: unknown, ...tokens: T[]):
    TokenBinding<T> {
  const kind = "sandbox";
  const given = fields(value, kind, "sandbox");
  const owner = own(given, kind);
  const sandbox = sandboxToken(given["sandbox"]);
  return (tokens as string[]).includes(sandbox.kind)
    ? Object.freeze({ owner, caller: owner, origin: null,
                      sandbox: sandbox as Extract<SandboxToken, { kind: T }> })
    : invalid(kind);
}

/** An egress binding (`EgressBinding`), or `invalid`. */
export function egressBinding(value: unknown): EgressBinding {
  return tokenBinding(value, "egress", "device");
}

/** A sync binding (`SyncBinding`), or `invalid`. */
export function syncBinding(value: unknown): SyncBinding {
  return tokenBinding(value, "sync", "device_sync");
}

/** A run binding (`RunBinding`), or `invalid`. */
export function runBinding(value: unknown): RunBinding {
  const kind = "run";
  const given = fields(value, kind, "run");
  const owner = own(given, kind);
  const sandbox = sandboxToken(given["sandbox"]);
  return sandbox.kind === "egress" || sandbox.kind === "device"
    ? Object.freeze({ owner, caller: owner, origin: null,
                      sandbox: sandbox as RunBinding["sandbox"],
                      run: hex(given["run"], RUN_ID, kind) })
    : invalid(kind);
}

/** A device binding (`DeviceBinding`), or `invalid`. */
export function deviceBinding(value: unknown): DeviceBinding {
  const kind = "device";
  const given = fields(value, kind, "device");
  const owner = own(given, kind);
  return Object.freeze({ owner, caller: owner, origin: null,
                         device: hex(given["device"], HEX16, kind) });
}

/** An inbound binding (`InboundBinding`), or `invalid`. */
export function inboundBinding(value: unknown): InboundBinding {
  const kind = "inbound";
  const given = fields(value, kind, "inbound");
  const owner = own(given, kind);
  const { binding, revision } = fields(given["inbound"], kind, "inbound_route");
  return Object.freeze({
    owner, caller: owner, origin: null,
    inbound: Object.freeze({ binding: hex(binding, HEX32, kind),
                             revision: integer(revision, 1, kind) }),
    ...("control" in given ? { control: record(given["control"], kind) } : {}),
  });
}

/** A reserved binding (`ReservedBinding`), an erasure's too, or `invalid`. */
export function reservedBinding(value: unknown): ReservedBinding {
  const kind = "reserved";
  const owner = platform(fields(value, kind, "reserved"), kind);
  return Object.freeze({ owner, caller: PLATFORM_CALLER, origin: null });
}

/**
 * A visitor binding (`VisitorBinding`): a caller neither the owner nor the platform, with no
 * outside client; or `invalid`.
 */
export function visitorBinding(value: unknown): VisitorBinding {
  const kind = "visitor";
  const given = fields(value, kind, "visitor");
  const owner = principal(given["owner"]);
  const caller = principal(given["caller"]);
  return caller !== owner && caller !== PLATFORM_CALLER && given["origin"] === null
    ? Object.freeze({ owner, caller, origin: null }) : invalid(kind);
}

/** A postmaster binding (`PostmasterBinding`), or `invalid`. */
export function postmasterBinding(value: unknown): PostmasterBinding {
  const kind = "postmaster";
  const given = fields(value, kind, "postmaster");
  const owner = platform(given, kind);
  return given["postmaster"] === true
    ? Object.freeze({ owner, caller: PLATFORM_CALLER, origin: null, postmaster: true })
    : invalid(kind);
}

/** An import binding (`ImportBinding`), or `invalid`. */
export function importBinding(value: unknown): ImportBinding {
  const kind = "import";
  const given = fields(value, kind, "import");
  const owner = platform(given, kind);
  const { bundle } = fields(given["import"], kind, "import_bundle");
  return Object.freeze({ owner, caller: PLATFORM_CALLER, origin: null,
                         import: Object.freeze({ bundle: hex(bundle, HEX64, kind) }),
                         ...("control" in given ? { control: record(given["control"], kind) }
                           : {}) });
}

/**
 * Each binding kind's parser, by the kind: the binder builds a kind through its parser, and
 * the object parses a door's binding with the parser of the kind it presents (`bindingKind`).
 */
export const BINDING_PARSERS = Object.freeze({
  none: noBinding,
  account: accountBinding,
  session: sessionBinding,
  egress: egressBinding,
  sync: syncBinding,
  run: runBinding,
  device: deviceBinding,
  inbound: inboundBinding,
  reserved: reservedBinding,
  visitor: visitorBinding,
  postmaster: postmasterBinding,
  import: importBinding,
});
export type BindingKind = keyof typeof BINDING_PARSERS;
/** The binding of kind `K`, as its parser returns it. */
export type BindingOf<K extends BindingKind> = ReturnType<(typeof BINDING_PARSERS)[K]>;

/**
 * `binding`, of kind `kind` as the binder hands it, held to what its shape and each shape
 * nested in it list as handed (`hand`): the binder hands every binding through it. Not the
 * parsers': the object parses with them what the doors' version before bound, which this
 * tree's listing may no longer hand (a field made `always`, a shape no longer handed).
 */
export function handBinding<K extends BindingKind>(kind: K, binding: BindingOf<K>):
    BindingOf<K> {
  if (binding === undefined) {
    return binding;
  }
  const { origin, source, vendor, sandbox, inbound, import: bundle } = binding as Binding;
  if (origin !== null) {
    hand("origin", origin);
  }
  if (source !== undefined) {
    hand("source", source);
  }
  if (vendor !== undefined && vendor !== null) {
    hand("vendor", vendor);
  }
  if (sandbox?.kind === "egress") {
    hand("egress_token", sandbox);
  } else if (sandbox?.kind === "sync") {
    hand("sync_token", sandbox);
  } else if (sandbox !== undefined) {
    hand("device_token", sandbox);
  }
  if (inbound !== undefined) {
    hand("inbound_route", inbound);
  }
  if (bundle !== undefined) {
    hand("import_bundle", bundle);
  }
  switch (kind as BindingKind) {
    case "account": case "session": return hand("account", binding);
    case "egress": case "sync": return hand("sandbox", binding);
    case "run": return hand("run", binding);
    case "device": return hand("device", binding);
    case "inbound": return hand("inbound", binding);
    case "reserved": return hand("reserved", binding);
    case "visitor": return hand("visitor", binding);
    case "postmaster": return hand("postmaster", binding);
    case "import": return hand("import", binding);
    case "none": return binding;
  }
}

/**
 * The kind `value` presents, by the field that kind alone carries: the one parser it must
 * pass. Nothing (or no object) is `none`; an import's bundle is `import`; the carrier's mark
 * is `postmaster`; the platform's reserved caller otherwise `reserved`; then an inbound route,
 * a run, a device's key, a sandbox's token by its own kind, a session; then a caller other
 * than its owner is a `visitor`; anything else is an account. Whether its fields are that
 * kind's is its parser's to say.
 */
export function bindingKind(value: unknown): BindingKind {
  if (!object(value)) {
    return "none";
  }
  const sandbox = value["sandbox"];
  return "import" in value ? "import"
    : "postmaster" in value ? "postmaster"
      : value["caller"] === PLATFORM_CALLER ? "reserved"
        : "inbound" in value ? "inbound"
          : "run" in value ? "run"
            : "device" in value ? "device"
            : "sandbox" in value ? object(sandbox) && (sandbox["kind"] === "sync"
              || sandbox["kind"] === "device_sync") ? "sync" : "egress"
              : "session" in value ? "session"
                : value["caller"] !== value["owner"] ? "visitor" : "account";
}

/**
 * What the inbound door answers the binder for one event (`inboundAccept`): a refused one by
 * its code, which gives the sender's status and `Retry-After` (`doors/src/inbound.ts`).
 */
export type InboundAnswer =
  | { readonly state: "admitted"; readonly receipt: string; readonly deduped: boolean }
  | { readonly state: "refused"; readonly error: RefusalCode }
  | { readonly state: "no_op"; readonly error: string };

/**
 * The outside identity an API key resolves to, by its key id alone: the binder binds a key's
 * call to it, and the object re-derives it wherever it matters (`registrant`). Its two tags
 * keep an API key's identity apart from an MCP client's (`binder.ts`'s `tinyassets-mcp-`
 * tags), and are fixed: every key's grant and agent are keyed by what they derive.
 */
export function apiKeyOrigin(keyId: string): Origin {
  return {
    client: sha256Hex("tinyassets-api-key-client\0" + keyId),
    family: sha256Hex("tinyassets-api-key-family\0" + keyId),
  };
}

const NATIVE_PREFIX = "ta_";

/**
 * The ledger id of the owner's agent `agent`: `ta_` and the head of its name's digest, as
 * wide as `NATIVE_ID_CHARS` (the frozen schema's).
 */
export function nativeId(agent: string): string {
  const digest = sha256Hex(`tinyassets-native-agent\0${agent}`);
  return NATIVE_PREFIX + digest.slice(0, NATIVE_ID_CHARS - NATIVE_PREFIX.length);
}

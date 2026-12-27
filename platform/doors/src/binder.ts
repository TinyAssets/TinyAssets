/**
 * The binder (ADR-032 Decision 2; research checklist 1, 2, 9, 10): the only place a
 * verified credential becomes an owner's object and the `Binding` its doors take.
 *
 * Every field of a binding comes from the credential, never from the request: the owner
 * from the token's grant, the key's directory entry or the verified sign-in, and the caller,
 * derived once (`built`), its owner's, or the platform's at its two kinds, so no binding names
 * a second owner;
 * the outside origin and its `source` from the token's client or the key id; and
 * `authenticated_at` from the grant's original sign-in or the key's mint time. A body,
 * query, header or cookie never names any of them. `session` is the one field the
 * request supplies, and only `session.ts` reads it, as the browser presented it: the
 * object checks it against its own session row and the binder never vouches for it.
 *
 * Each `bind*` function binds one kind of verified credential through `bound` (directly or
 * by another `bind*`): the owner's object by `getByName(owner)`, with the binding `built`
 * made. `rebound`, `withAccount` and `bindSignOut` build again, through `bound` too, the
 * binding a given `Bound`'s stub was bound with, by the stub's own `Rebinder` and never from
 * the `Bound`'s `binding` field: `rebound` as it was, `withAccount` with the control record
 * alone changed, and `bindSignOut` as its owner's sign-out, from an account or session
 * binding alone. None changes an owner, a caller or a kind but that sign-out's. Each door that
 * takes no binding (`UNBOUND_DOORS`) is reached only through what names its owner for it,
 * checked here, and by no bound stub: `pairCode` a pairing code's routing MAC
 * (`devicePairClaim` and `devicePairCancel`, the code's hash fixed), `sandboxBilledBy` E2B's
 * sealed route (`sandboxBilled`, its authority the route's) and `sandboxRungBy` a message of
 * the ring queue's batch, which only the sandbox Worker puts (`sandboxRung`); each calls only
 * its own doors and hands no object, so no bare owner name reaches one (`unbound-doors.md`).
 * `mcpOrigin`, `localOrigin`, `installationOf`, `mcpClient`, `ownerOf` and `deviceToken` read
 * a credential's parts, and `sandboxTokenOf` verifies a sandbox's token under the routing
 * keyring, which only the binder reads and with which it mints nothing; and `socketRequest` and `deviceSocketRequest` build a socket request
 * from a `Bound`. Only `bound` and those three entries name an owner's object, and no other
 * source does (`guards/binder.test.ts`). What `bound` hands holds the rest at run time
 * (`boundStub`): a bound door refuses any binding but the one object `built` made for its
 * stub, so a binding written, spread, cloned, cast or re-owned, or another's, reaches none,
 * and no re-binder builds one again for another owner. Each
 * binding is built as one of the contract's kinds, through that kind's parser
 * (`BINDING_PARSERS`), the one the object parses it with: a field the kind lacks is a type
 * error, and a value out of its grammar the parser's `invalid`. What it hands is then held to
 * what its shapes list as handed (`handBinding`). The object checks the owner again against
 * its own name and stored owner, so a bug here reaching the wrong object fails there.
 */
import {
  type AccountBinding, apiKeyOrigin, type Binding, BINDING_PARSERS, type BindingKind,
  bindingKind, type BindingOf, handBinding, type InboundBinding, PLATFORM_CALLER,
  type SandboxToken,
} from "../../contract/src/binding";
import { sha256Hex } from "../../contract/src/digest";
import { FOREIGN_OWNER, reservedOwner } from "../../contract/src/ids";

import type { ValidatedAccessToken } from "@cloudflare/workers-oauth-provider";

import { doorTable, UNBOUND_DOORS, type UnboundDoor } from "../../contract/src/doors";
import { hand } from "../../contract/src/handed";
import type { BilledEvent, DoorAnswer } from "../../contract/src/owner";
import type { OwnerDoors } from "../../contract/src/owner-doors";
import { ownerMessage } from "../../contract/src/queues";
import { QUEUES } from "../../contract/src/queue-names";
import {
  BINDING_HEADER, CONVERSATION_HEADER, SOCKET_URL, TICKET_HEADER,
} from "../../contract/src/socket-shape";
import { DEVICE_SOCKET_URL } from "../../contract/src/device";
import { principal } from "../../contract/src/text";

import type { Vendor } from "../../contract/src/apps";
import { ROW_LIVED, openRoute, verifyToken } from "../../contract/src/routing-mac";

import { firstPartyClient, foreignIssuers, ISSUER, ownerIssuer,
} from "./config";
import type { DoorsEnv } from "./env";
import { APP_RESOURCE, MCP_RESOURCE } from "../../contract/src/identity";
import { type ControlRead, freshRecord } from "../../contract/src/control";
import type { KeyEntry, RouteEntry } from "./directory";
import type { SignIn } from "./upstream";

/** What an MCP grant's props hold (research §1.4), encrypted by the provider. */
export interface McpProps {
  readonly kind: "mcp";
  readonly owner: string;
  readonly client: string;
  readonly family: string;
  /** The OAuth `client_id`, the outside call's `source.ref`. */
  readonly source_ref: string;
  /** The original interactive sign-in, whole seconds; no refresh moves it. */
  readonly authenticated_at: number;
  /**
   * Which of `apps.json`'s vendors the client is, as the sign-in knew it (`apps.ts`
   * `vendorOf`): verified by its CIMD host, or named by its self-declared name; null when
   * none matches.
   */
  readonly vendor: Vendor | null;
}

/** What a first-party grant's props hold: the owner, and nothing to vouch for a session. */
export interface AppProps {
  readonly kind: "app";
  readonly owner: string;
}

type Stub = DurableObjectStub<OwnerDoors>;
/** The owner object's doors by name: each one the door table names. */
type DoorKey = Exclude<keyof OwnerDoors, keyof Rpc.DurableObjectBranded>;

/**
 * An owner's object as a `Bound` holds it: its doors that take a binding, and `fetch` for a
 * socket request built from its binding (`socketRequest`, `deviceSocketRequest`), and nothing
 * else (`boundStub`).
 */
export type BoundStub = Readonly<Pick<Stub, Exclude<DoorKey, UnboundDoor> | "fetch">>;

export interface Bound<B extends Binding = Binding> {
  readonly binding: B;
  readonly stub: BoundStub;
}

/** The kinds the binder builds: all but `none`, which the doors that take no binding take. */
type Built = Exclude<BindingKind, "none">;

/**
 * What a stub the binder bound builds again from its own binding, and nothing else
 * (`rebound`, `withAccount`, `bindSignOut`): each made inside the binder, so whatever stands
 * in its place outside can build only what the binder's own exports build.
 */
interface Rebinder {
  readonly again: (env: DoorsEnv) => Bound;
  readonly account: (env: DoorsEnv, read: ControlRead) => Bound;
  readonly signOut: (env: DoorsEnv, grantId: string) => Bound;
}

/** The key a bound stub keeps its `Rebinder` under: a constant only the binder holds. */
const REBIND = Symbol("the binder's rebinder");

/**
 * `binding`'s `Rebinder`: it again, its control record alone changed, or its sign-out, which
 * only an owner's own account or session binding has.
 */
function rebinders(binding: Binding): Rebinder {
  return Object.freeze({
    again: (env: DoorsEnv) => bound(env, bindingKind(binding) as Built, binding as Named<Built>),
    account: (env: DoorsEnv, read: ControlRead) => {
      const carried = { ...binding, ...handed(read) };
      return bound(env, bindingKind(carried) as Built, carried as Named<Built>);
    },
    signOut: (env: DoorsEnv, grantId: string) => {
      const kind = bindingKind(binding);
      if (kind !== "account" && kind !== "session") {
        throw new Error(`the binder refuses a sign-out of a ${kind} binding: only an owner's ` +
                        "account or session signs out");
      }
      return bound(env, "account", { owner: binding.owner, origin: null, grant: grantId });
    },
  });
}

/** The `Rebinder` of `given`'s stub; a stub the binder did not bind is refused, loudly. */
function rebinder({ stub }: Bound): Rebinder {
  const held = (stub as unknown as { readonly [REBIND]?: Rebinder })[REBIND];
  if (held === undefined) {
    throw new Error("the binder refuses a stub it did not bind");
  }
  return held;
}

/** A refused call through a bound stub: loud, and before anything reaches the object. */
function refused(door: string, owner: string): Promise<never> {
  return Promise.reject(new Error(
    `the binder refuses ${door}: not the binding ${owner}'s object was bound with`));
}

/** An owner's object's doors by name, as `boundStub` alone calls them. */
type Doors = Readonly<Record<string, (...args: unknown[]) => Promise<unknown>>>;

/**
 * `stub`, `binding`'s owner's object, as the doors may hold it: a frozen object of its doors
 * that take a binding, each taking `binding` itself and no other object (a spread, a clone, a
 * cast or another owner's binding is another object), and its `fetch` only a request whose
 * binding (`BINDING_HEADER`, as `socketRequest` and `deviceSocketRequest` write it) is that
 * binding's text. The doors that take no binding are not on it: each is reached only through
 * what names its owner for it (`pairCode`, `sandboxBilledBy`, `sandboxRungBy`). The object itself
 * stays in here, so nothing reaches it with another binding; its `Rebinder` (`REBIND`) builds
 * its binding again.
 */
function boundStub(stub: Stub, binding: Binding): BoundStub {
  const call = stub as unknown as Doors;
  // An RPC stub's method is called on the stub itself: `call` and `apply` would be RPC names.
  const doors = doorTable().filter(({ door }) => !UNBOUND_DOORS.includes(door))
    .map(({ door }) => [door, (given: unknown, ...rest: unknown[]) => given === binding
      ? call[door]!(given, ...rest) : refused(door, binding.owner)]);
  const text = JSON.stringify(binding);
  return Object.freeze({
    ...Object.fromEntries(doors),
    fetch: (request: Request) => request.headers.get(BINDING_HEADER) === text
      ? stub.fetch(request) : refused("fetch", binding.owner),
    [REBIND]: rebinders(binding),
  }) as unknown as BoundStub;
}

/**
 * The outside identity an MCP client resolves to: `client` from the issuer and its
 * `client_id`, `family` from those and the redirect URI, the installation boundary, so a
 * re-authorization of one installation keeps its agents' mailbox (research §1.4). A
 * loopback redirect's port is dropped first: a native client listens on whatever port is
 * free (RFC 8252 §7.3), so its port names no installation.
 */
export function mcpOrigin(clientId: string, redirectUri: string):
    { client: string; family: string } {
  const installation = installationOf(redirectUri);
  return {
    client: mcpClient(clientId),
    family: sha256Hex(`tinyassets-mcp-family\0${ISSUER}\0${clientId}\0${installation}`),
  };
}

/** A loopback IPv4 host as a `URL` serializes one: four decimal parts, each 0 to 255. */
const LOOPBACK_V4 = /^127(?:\.\d+){3}$/;

/**
 * Whether a redirect is a local client's, whose port names no installation of its `Origin`:
 * http on a loopback host, as the provider counts one (`localhost`, `127.0.0.0/8`, `::1`).
 * Not the apps' rule (`loopbackRedirect`, `contract/src/apps.ts`), which matches a listed
 * app's own redirects.
 */
export function localOrigin(redirect: URL): boolean {
  return redirect.protocol === "http:" && (redirect.hostname === "localhost"
    || redirect.hostname === "[::1]" || LOOPBACK_V4.test(redirect.hostname));
}

/** A redirect URI as an installation: a local client's without its port. */
export function installationOf(redirectUri: string): string {
  const url = new URL(redirectUri);
  if (localOrigin(url)) {
    url.port = "";
    return url.href;
  }
  return redirectUri;
}

/** A foreign issuer's mark in its owners' names: its SHA-256's first hex, kept once minted. */
const ISSUER_HEX = 32;

/**
 * The owner a verified upstream sign-in names, from its issuer and subject, against an
 * explicit allow-list. The owner issuer's (AuthKit's) subject is the owner id as it
 * stands, so today's owners keep theirs. A listed foreign issuer's subject (Sign in with
 * ChatGPT, say, once listed) is namespaced by that issuer, so two providers' subjects never
 * name one owner; no sign-in links it to an existing owner.
 * Any other issuer is refused loudly, so an `iss` that differs from the configured one
 * by so much as a trailing slash can never move an owner into a new, empty account.
 */
export async function ownerOf(env: DoorsEnv, issuer: string, subject: string): Promise<string> {
  if (typeof issuer !== "string" || !issuer || typeof subject !== "string") {
    throw new Error("a sign-in names its issuer and subject");
  }
  if (issuer === ownerIssuer(env)) {
    if (reservedOwner(subject) || subject.includes(":")) {
      throw new Error("the owner issuer's subject is outside the owner namespace");
    }
    return principal(subject);
  }
  if (!foreignIssuers(env).includes(issuer)) {
    throw new Error(`the sign-in's issuer ${JSON.stringify(issuer)} is neither the owner ` +
                    "issuer nor a listed one");
  }
  return principal(`${FOREIGN_OWNER}${sha256Hex(issuer).slice(0, ISSUER_HEX)}-${
    encodeURIComponent(principal(subject))}`);
}

/** The 64-hex outside client an OAuth `client_id` is, at our issuer. */
export function mcpClient(clientId: string): string {
  return sha256Hex(`tinyassets-mcp-client\0${ISSUER}\0${clientId}`);
}

/** A binding of kind `K` as a binder function names it: all but its caller (`built`'s). */
type Named<K extends Built> = Omit<BindingOf<K>, "caller">;

/**
 * `binding` with its caller, as kind `K`'s parser takes it, held to what its shapes list as
 * handed. The caller is derived here alone: the platform's (`PLATFORM_CALLER`) at its two
 * kinds, its owner at every other. So no binding the doors hand names a second owner, whatever
 * a carried binding held: only the postmaster may (ADR-032 d2; `postmaster.md`). It is frozen
 * here, whatever its kind's parser hands, so none is re-owned in place.
 */
function built<K extends Built>(kind: K, binding: Named<K>): BindingOf<K> {
  const caller = kind === "reserved" || kind === "import" ? PLATFORM_CALLER : named(binding);
  return Object.freeze(handBinding(kind, BINDING_PARSERS[kind]({ ...binding, caller }) as
    BindingOf<K>)) as BindingOf<K>;
}

/** The owner a binding names, before its kind's parser holds it. */
function named(binding: Named<Built>): string {
  return (binding as { readonly owner: string }).owner;
}

/**
 * `binding` as kind `K`'s parser takes it, with its owner's object, which takes it alone
 * (`boundStub`); frozen, so neither is swapped for another.
 */
function bound<K extends Built>(env: DoorsEnv, kind: K, binding: Named<K>):
    Bound<BindingOf<K>> {
  const handed = built(kind, binding);
  return Object.freeze({ binding: handed,
                         stub: boundStub(env.OWNER.getByName(named(binding)), handed) });
}

/**
 * An MCP access token the authorization server validated for `/mcp`: its grant's props,
 * cross-checked against what the provider itself recorded (the grant's user and client).
 * A mismatch is a bug, never a request to act on.
 */
export async function bindMcp(env: DoorsEnv, token: ValidatedAccessToken<unknown>):
    Promise<Bound<AccountBinding>> {
  const props = token.props as Partial<McpProps> | null;
  if (token.audience !== MCP_RESOURCE || typeof props !== "object" || props === null
      || props.kind !== "mcp") {
    throw new Error("an MCP binding needs an MCP grant's token");
  }
  const owner = principal(props.owner);
  if (owner !== token.userId || props.source_ref !== token.clientId) {
    throw new Error("an MCP grant's props disagree with its token");
  }
  if (props.client !== mcpClient(token.clientId)) {
    throw new Error("an MCP grant's origin is not its client's");
  }
  // The family, the sign-in's time and the vendor as the grant holds them: the parser's.
  return bound(env, "account", {
    owner,
    origin: { client: props.client, family: props.family! },
    source: { kind: "mcp", ref: token.clientId },
    authenticated_at: props.authenticated_at!, vendor: props.vendor!,
  });
}

/**
 * An API key whose secret matched its directory entry (`api-keys.ts`): the entry's
 * owner, the key's own origin (`apiKeyOrigin`, which the object re-derives), and the
 * key's mint time as its sign-in, so a revoked key never passes the fence.
 */
export function bindApiKey(env: DoorsEnv, keyId: string, entry: KeyEntry):
    Bound<AccountBinding> {
  return bound(env, "account", {
    owner: entry.o, origin: apiKeyOrigin(keyId),
    source: { kind: "api_key", ref: keyId }, authenticated_at: entry.c,
  });
}

/**
 * A paired device's key whose secret matched its directory entry (`device.ts`): the entry's
 * owner, on its own account, and the device the key is, whose row the object checks stands.
 */
export function bindDevice(env: DoorsEnv, keyId: string, entry: KeyEntry): Bound {
  return bound(env, "device", { owner: entry.o, origin: null, device: keyId });
}

/**
 * A device's socket upgrade, as the binder forwards it to the bound object's `fetch`
 * (`owner/src/devices.ts`): a fresh request it builds itself, so no header the device sent
 * survives the hop.
 */
export function deviceSocketRequest({ binding }: Bound): Request {
  const headers = new Headers({ Upgrade: "websocket" });
  headers.set(BINDING_HEADER, JSON.stringify(binding));
  return new Request(DEVICE_SOCKET_URL, { headers });
}

/** What a device's poll claims its pairing with, beside the code (`pairCode`). */
export interface PairClaim {
  readonly key_id: string;
  /** The hash of the key secret the device made, as its poll sent it. */
  readonly secret_hash: unknown;
  /**
   * Its key's proof over the pairing's code hash and `secret_hash` (`claimMessage`), as its
   * poll sent it.
   */
  readonly proof: unknown;
}

/**
 * A device's pairing code, as its poll or its cancel presents it (`device.ts`): a routing-MAC
 * token of the `pair` kind, which only the owner's own object mints, with no expiry of its own
 * (`ROW_LIVED`: it lives while its pairing's row stands), verified here before any object is
 * reached; the owner it names, its claim and its cancel: that owner's `devicePairClaim` and
 * `devicePairCancel` with the code's secret's hash, which only the object can check against its
 * pairing's row, fixed here. A claim grants: once the owner approved the pairing, it makes the
 * presented key that owner's device (its `devices` row, which a `device` binding later acts
 * by), so nothing but the code's MAC reaches it. Null for anything else.
 */
export function pairCode(env: DoorsEnv, code: unknown):
    { owner: string; claim: (claim: PairClaim) => Promise<DoorAnswer<"devicePairClaim">>;
      cancel: () => Promise<DoorAnswer<"devicePairCancel">> } | null {
  const parsed = verifyToken(env.ROUTING_KEYRING, "pair", code);
  if (parsed === null || parsed.expires !== ROW_LIVED) {
    return null;
  }
  const stub = () => env.OWNER.getByName(parsed.owner);
  return {
    owner: parsed.owner,
    claim: ({ key_id, secret_hash, proof }) => stub().devicePairClaim({
      code: parsed.hash, key_id, secret_hash, proof }),
    cancel: () => stub().devicePairCancel({ code: parsed.hash }),
  };
}

/**
 * A sandbox's egress or sync token as presented (`egress.ts`), verified under the routing
 * keyring, which the binder alone reads (`guards/binder.test.ts`), so no doors source holds
 * the key that mints a token or seals a route: the owner its routing part names, its expiry
 * and its secret's hash, or null for a forged, altered or other kind's token. The expiry and
 * everything past it are the caller's.
 */
export function sandboxTokenOf(env: DoorsEnv, kind: "egress" | "sync", token: string):
    ReturnType<typeof verifyToken> {
  return verifyToken(env.ROUTING_KEYRING, kind, token);
}

/**
 * A sandbox's egress token (`egress.ts`): the owner its own routing part names, on its own
 * account (the sandbox runs the owner's own commands), with what the object checks the
 * lease by: the SHA-256 of the token's secret, and the egress generation E2B's transform
 * set beside it. No directory is read: the object, strongly consistent, checks the hash,
 * the lease and its expiry. It refuses this binding at every door but the egress doors.
 */
export function bindSandbox(env: DoorsEnv, owner: string, tokenHash: string,
                            generation: number, presented: Presented = {}): Bound {
  return bound(env, "egress", { owner, origin: null,
                                sandbox: egressToken(tokenHash, generation, presented) });
}

/** The egress token as a binding carries it, with the SHA-256 of the secret presented. */
function egressToken(tokenHash: string, generation: number, presented: Presented):
    Extract<SandboxToken, { kind: "egress" }> {
  const extra = presented.secret !== undefined
    ? { secret: sha256Hex(presented.secret) }
    : presented.runner !== undefined
      ? { runner: sha256Hex(presented.runner) } : {};
  return { kind: "egress", token: tokenHash, generation, ...extra };
}

/**
 * The in-VM sync agent's call by its sync token, verified at the door
 * (`routing-mac.ts`, the `sync` kind), with the egress token E2B's transform set beside it
 * (verified as the egress doors verify it): the owner both name, and the SHA-256 of each
 * one's secret, which the object checks are its one live lease's (`#syncer`), so a sync
 * token taken out of the VM reaches nothing. The sync doors alone take it.
 */
export function bindSync(env: DoorsEnv, owner: string, tokenHash: string,
                         egressHash: string): Bound {
  return bound(env, "sync", { owner, origin: null,
                              sandbox: { kind: "sync", token: tokenHash, egress: egressHash } });
}

/**
 * An execution E2B billed (`e2b-hooks.ts`, its signature verified there), to the owner its
 * sealed route names: a route only the owner's own object seals (`sealRoute`), opened here
 * before any object is reached, its authority the event's. The owner's `sandboxBilled`
 * answer, or null for a route of no sandbox of ours.
 */
export async function sandboxBilledBy(env: DoorsEnv, route: unknown,
                                      event: Omit<BilledEvent, "authority">):
    Promise<DoorAnswer<"sandboxBilled"> | null> {
  const opened = await openRoute(env.ROUTING_KEYRING, route);
  return opened === null ? null : env.OWNER.getByName(opened.owner)
    .sandboxBilled(hand("billed_event", { ...event, authority: opened.authority }));
}

/**
 * A ring of the sandbox line (`ring.ts`): `message`, one of `batch`'s, a batch the doors'
 * queue entry took from the ring queue (`QUEUES.RING`), which only the sandbox Worker
 * produces onto, its line naming the owner first in it. The owner's `sandboxRung` answer, or
 * null for a message out of shape (`ownerMessage`), which reaches no object. A batch of any
 * other queue, or a message not its own, is refused loudly: no ring is made in the doors.
 */
export async function sandboxRungBy(env: DoorsEnv, batch: MessageBatch<unknown>,
                                    message: Message<unknown>):
    Promise<DoorAnswer<"sandboxRung"> | null> {
  if (batch.queue !== QUEUES.RING || !batch.messages.includes(message)) {
    throw new Error("the binder rings an owner only from a message of the ring queue's batch");
  }
  let owner: string;
  try {
    ({ owner } = ownerMessage(message.body));
  } catch {
    return null;
  }
  return env.OWNER.getByName(owner).sandboxRung();
}

/**
 * What a sandbox's call presents beside its egress token: a run's own secret (its path's,
 * on its model calls and MCP door), or the runner's (`x-ta-runner`, on its event door and
 * sign-in report). The binding carries only each one's SHA-256, which the object checks.
 */
export interface Presented {
  readonly secret?: string;
  readonly runner?: string;
}

/**
 * A paired device's run's token (`device-egress.md`): the device the doors verified its key
 * as, the SHA-256 of that key's secret (its directory entry's), and the SHA-256 of the run's
 * own secret it presented, which every such call carries: the key alone reaches nothing a run
 * can. `device` at the egress, run and decide doors; `device_sync` at the sync doors.
 */
export function deviceToken<K extends "device" | "device_sync">(
  kind: K, device: string, keyHash: string, secret: string): Extract<SandboxToken, { kind: K }> {
  return { kind, device, token: keyHash, secret: sha256Hex(secret) } as
    Extract<SandboxToken, { kind: K }>;
}

/** A paired device's run's call at the egress doors (its model calls), by its token. */
export function bindDeviceCall(env: DoorsEnv, owner: string,
                               token: Extract<SandboxToken, { kind: "device" }>): Bound {
  return bound(env, "egress", { owner, origin: null, sandbox: token });
}

/** A paired device's run's sync, by its token: the sync doors alone take it. */
export function bindDeviceSync(env: DoorsEnv, owner: string,
                               token: Extract<SandboxToken, { kind: "device_sync" }>): Bound {
  return bound(env, "sync", { owner, origin: null, sandbox: token });
}

/** A paired device's run's call at its run's doors (MCP, events, decide), by its token. */
export function bindDeviceRun(env: DoorsEnv, owner: string,
                              token: Extract<SandboxToken, { kind: "device" }>,
                              run: string): Bound {
  return bound(env, "run", { owner, origin: null, sandbox: token, run });
}

/**
 * A run's call on the egress host (its MCP door, its event door): the egress token's
 * binding, as `bindSandbox`'s, with the run its path names and the secret it presented.
 * The object resolves the live lease, the run under it and its grant (by the run's secret)
 * or its runner (by the runner's), and holds every door to that grant.
 */
export function bindRun(env: DoorsEnv, owner: string, tokenHash: string, generation: number,
                        run: string, presented: Presented): Bound {
  return bound(env, "run", { owner, origin: null,
                             sandbox: egressToken(tokenHash, generation, presented), run });
}

/**
 * An account's or an inbound event's binding with the platform control record as the doors
 * read it to gate the call (`control.ts`): the record itself (`freshRecord`; null for none,
 * and the object then drops its copy), which the object keeps as its one copy and reads its
 * tier numbers and its switched-on sign-ins from (`admission.ts`, `signins.ts`). No request
 * names it. A record not read whole (served from the doors' kept copy, or malformed) hands
 * none (`FRESH_ONLY`): the object keeps its own and starts no sign-in. It is built again
 * as the binder builds every binding it hands (`built`), so it stays its kind. The binding
 * is the one `given`'s stub was bound with (`rebinder`), never `given.binding`.
 */
export function withAccount<B extends AccountBinding | InboundBinding>(
    env: DoorsEnv, given: Bound<B>, read: ControlRead): Bound<B> {
  return rebinder(given).account(env, read) as Bound<B>;
}

/** The record a binding carries for `read` (`freshRecord`), or none when it was not fresh. */
function handed(read: ControlRead): Pick<Binding, "control"> {
  const control = freshRecord(read);
  return control === undefined ? {} : { control };
}

/**
 * The owner's first-party token, bound with the grant it was issued under (`grantId`, from
 * the provider's own unwrap of that token) and its expiry: a socket ticket's binding, so
 * the object ties the socket to the device's grant.
 */
export function bindOwnerGrant(env: DoorsEnv, token: ValidatedAccessToken<unknown>,
                               grantId: string): Bound {
  const owner = appOwner(token);
  return bound(env, "account", { owner, origin: null, grant: grantId,
                                 expires_at: token.expiresAt });
}

/**
 * A sign-out's binding: the owner `given`'s stub was bound for (`rebinder`), at an account or
 * session binding alone, with the grant its presented token unwrapped to.
 */
export function bindSignOut(env: DoorsEnv, given: Bound, grantId: string): Bound {
  return rebinder(given).signOut(env, grantId);
}

/**
 * The owner app's socket ticket, as the upgrade presents it: a routing-MAC token of the
 * `socket` kind (`routing-mac.ts`), verified here before any object is reached, and not
 * past its expiry; the owner's object it names, bound as that owner, and its secret's hash,
 * which only the object can check (it keeps the one row). Null for anything else. The
 * ticket is the upgrade's credential: no bearer is read for it.
 */
export function bindTicket(env: DoorsEnv, ticket: string): { bound: Bound; hash: string } | null {
  const parsed = verifyToken(env.ROUTING_KEYRING, "socket", ticket);
  if (parsed === null || parsed.expires === ROW_LIVED || parsed.expires <= Date.now() / 1000) {
    return null;
  }
  return { bound: bound(env, "account", { owner: parsed.owner, origin: null }),
           hash: parsed.hash };
}

/**
 * The owner app's socket upgrade, as the binder forwards it to the bound object's `fetch`
 * (`owner/src/relay.ts`): a fresh request it builds itself, so no header the client sent
 * survives the hop. Its identity is the bound `binding`; its conversation and the ticket's
 * hash are the object's to check against its own rows.
 */
export function socketRequest({ binding }: Bound, conversation: string, hash: string):
    Request {
  const headers = new Headers({ Upgrade: "websocket" });
  headers.set(BINDING_HEADER, JSON.stringify(binding));
  headers.set(CONVERSATION_HEADER, conversation);
  headers.set(TICKET_HEADER, hash);
  return new Request(SOCKET_URL, { headers });
}

/**
 * The same binding's object again, through a fresh stub: a settle after the object reset
 * (a deploy) reaches its new instance, never the broken stub. The binding is the one
 * `given`'s stub was bound with (`rebinder`), never `given.binding`, built again as every
 * binding the binder hands is.
 */
export function rebound<B extends Binding>(env: DoorsEnv, given: Bound<B>): Bound<B> {
  return rebinder(given).again(env) as Bound<B>;
}

/**
 * The owner's first-party token, validated for `/app` and issued to a first-party
 * client: the owner on its own account, with the browser's session cookie when
 * `session.ts` attached one.
 */
export function bindOwner(env: DoorsEnv, token: ValidatedAccessToken<unknown>,
                          session: string | undefined): Bound<AccountBinding> {
  const owner = appOwner(token);
  return session === undefined ? bound(env, "account", { owner, origin: null })
    : bound(env, "session", { owner, origin: null, session });
}

/**
 * The platform's own binding for `owner`: the reserved caller (`PLATFORM_CALLER`, the
 * contract's), which the owner's object takes only at its admit at sign-up (`authorize.ts`,
 * `admissionSet`, for a verified sign-in whose owner the directory has no record of), at its
 * erasure doors while the owner is marked erasing (`erase.ts`), at the operator's ops
 * (`operator.ts`), and at the import's doors.
 */
export function bindPlatformFor(env: DoorsEnv, owner: string): Bound {
  return bound(env, "reserved", { owner, origin: null });
}

/**
 * The platform's own binding for `owner` at the cutover's import (`import/`): the reserved
 * caller (`PLATFORM_CALLER`) with the bundle whose message the consumer verified under
 * `IMPORT_KEY`, and the control record as `read` (`freshRecord`), whose tier numbers the
 * files plane's quota reads, as every account door's binding carries it: none when it was not
 * read whole, so an outage or a malformed record keeps the copy the owner's object holds. The
 * import passes no gate: it runs dark, before `routes`. The owner's object takes it at its
 * import doors alone, and only while the owner is pending.
 */
export function bindImport(env: DoorsEnv, owner: string, bundle: string,
                           read: ControlRead): Bound {
  return bound(env, "import", { owner, origin: null, import: { bundle },
                                ...handed(read) });
}

/**
 * An inbound event's route as the directory holds it (`inbound.ts`): the owner it names, on
 * its own account, with the binding and revision the entry carries, which the object holds
 * against its own (`inboundAccept` alone takes it); the control record rides it
 * (`withAccount`) for the run the mail starts.
 */
export function bindInbound(env: DoorsEnv, entry: RouteEntry): Bound<InboundBinding> {
  return bound(env, "inbound", { owner: entry.o, origin: null,
                                 inbound: { binding: entry.b, revision: entry.r } });
}

/**
 * A fresh upstream sign-in at the callback (`authorize.ts`): the owner its issuer and
 * subject name (`ownerOf`), on its own account, at the verified sign-in's time, which
 * opens a session (`sessionOpen`).
 */
export async function bindSignIn(env: DoorsEnv, signIn: SignIn): Promise<Bound> {
  const owner = await ownerOf(env, signIn.issuer, signIn.subject);
  return bound(env, "account", { owner, origin: null,
                                 authenticated_at: signIn.authenticated_at });
}

function appOwner(token: ValidatedAccessToken<unknown>): string {
  const props = token.props as Partial<AppProps> | null;
  if (token.audience !== APP_RESOURCE || !firstPartyClient(token.clientId)
      || typeof props !== "object" || props === null || props.kind !== "app") {
    throw new Error("an owner binding needs a first-party token");
  }
  const owner = principal(props.owner);
  if (owner !== token.userId) {
    throw new Error("a first-party grant's props disagree with its token");
  }
  return owner;
}

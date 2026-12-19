/**
 * An owner with its gateway calls in reach at the GATEWAY gate (`gateFor`), and the calls a
 * binder makes to connect a model source: prepare in the owner's session, seal or exchange with
 * the real gateway Worker run beside the tests, then commit. The sources are the platform's own
 * records' sealed values (`sealedValues`), as a connect seals them, so the lane finds a
 * connection's blob as its record has it (it brings any other forward), and every sandbox call
 * the egress door forwards reaches the gateway's fake upstream in the provider's own wire
 * format.
 */
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";

import {
  type EgressScope, SERVICE_PROVIDER, serviceSource, type Source,
} from "../../contract/src/egress-scope";
import { bundledSources } from "../../sources/src/catalog";
import { sealedValues } from "../../sources/src/check";
import type { ConnectService } from "../../contract/src/gateway";

import type { ModelRecord } from "../../contract/src/model-record";
import type { Binding } from "../../contract/src/binding";
import { signedIn } from "./ledger-support";
import { admittedOwner, EVERY_SIGNIN_RECORD, gateFor } from "./support";
import type { OwnerDO } from "../src/owner-do";

/** A platform source record's sealed values (`sources/records/`), as a connect seals them. */
export const bundled = (id: string): Source => sealedValues(bundledSources().get(id)!);

export const ANTHROPIC = bundled("anthropic");
export const OPENAI = bundled("openai");

/** An OAuth source on the fake token and revocation endpoints, its model calls OpenAI's. */
export const OAUTH: Source = Object.freeze({
  upstream: OPENAI.upstream, endpoints: OPENAI.endpoints,
  oauth: { client_id: "client-1", client_auth: { method: "none" as const },
           token_endpoint: "https://auth.test/token",
           revocation_endpoint: "https://auth.test/revoke" },
});

export const REDIRECT = "https://tinyassets.io/oauth/connect/callback";

/**
 * Where a credential sealed for `record` may be forwarded, as the real gateway Worker's
 * setup check lists it: its base URL, endpoints and pi-ai's own metered call. (The check
 * runs on `catalog`'s probe, so the endpoints are put back to the record's own; the
 * owner's test isolate never loads pi-ai's catalog itself.)
 */
export async function scopeOf(record: Source): Promise<EgressScope> {
  return { ...(await checked(record)).egress, endpoints: record.endpoints };
}

/**
 * The models the gateway's setup check lists for a source: its provider's catalog, once
 * its verify URL answers 2xx. Only the fake's Anthropic models endpoint answers a check, so
 * a throwaway working key is checked there, under the source's own provider and API.
 */
export async function catalog(record: Source): Promise<ModelRecord[]> {
  return (await checked(record)).models;
}

/** The throwaway check's connection: an id as the owner's object mints one (`ids.ts`). */
const PROBE = `c${"0".repeat(24)}`;

async function checked(record: Source): Promise<{ models: ModelRecord[]; egress: EgressScope }> {
  const probe: Source = {
    upstream: { ...record.upstream, auth: ANTHROPIC.upstream.auth,
                verify_url: ANTHROPIC.upstream.verify_url! },
    endpoints: [...record.endpoints, ...ANTHROPIC.endpoints],
  };
  const { blob } = await env.CONNECT.seal("catalog", PROBE, 1, "sk-good", probe);
  return await env.CONNECT.verify("catalog", PROBE, 1, blob) as unknown as
    { models: ModelRecord[]; egress: EgressScope };
}

/**
 * The gateway's connect steps at `kid`: the gateway run beside the tests (`k2`, its ring's
 * active kid), or the same gateway on that ring with the older kid `k1` active, so what it
 * seals is a blob sealed before a rotation.
 */
export function connectAt(kid: "k1" | "k2"): ConnectService {
  return { k1: env.CONNECT_OLDER, k2: env.CONNECT }[kid];
}

/** A pasted key, sealed for `connection` at version 1 by the gateway's own seal at `kid`. */
export async function keySealed(kid: "k1" | "k2", owner: string, connection: string,
                                key: string, record: Source = ANTHROPIC): Promise<string> {
  return (await connectAt(kid).seal(owner, connection, 1, key, record)).blob;
}

/**
 * OAuth tokens for `connection` at version 1, bought by the gateway's own exchange at `kid`
 * for `record`'s client, their refresh token `refresh`: `rt-1`, or one the fake's refresh
 * grant answers as it is named (`rt-dead`, `rt-down`, `rt-lapsed`).
 */
export async function tokensSealed(kid: "k1" | "k2", owner: string, connection: string,
                                   refresh: string, record: Source = OAUTH): Promise<string> {
  return (await connectAt(kid).exchange(owner, connection, 1, {
    code: `good-code:${refresh}`, verifier: "v".repeat(43), redirect_uri: REDIRECT }, record))
    .blob;
}

/**
 * Whether `blob` opens for `connection` at `version` once `k1` is retired: the gateway on
 * the ring without it reseals it. A doorbell subscription's blob, by its subscription, likewise.
 */
export async function opensRetired(owner: string, connection: string, version: number,
                                   blob: string): Promise<boolean> {
  return env.GATEWAY_RETIRED.reseal(owner, connection, version, blob).then(() => true, () => false);
}

export async function doorbellOpensRetired(owner: string, subscription: string,
                                           version: number, blob: string): Promise<boolean> {
  return env.GATEWAY_RETIRED.resealDoorbell(owner, subscription, version, blob)
    .then(() => true, () => false);
}

/**
 * A fresh owner, signed in once, a binder's calls on its object, and its calls at the GATEWAY
 * gate (`gateway`: armed, held and read back for this owner alone). Given `restored`, that
 * owner's object again (as a restore brought it back), signed in afresh.
 */
export async function gated(restored?: string) {
  const name = restored ?? `owner-${crypto.randomUUID()}`;
  const stub: DurableObjectStub<OwnerDO> = restored === undefined ? await admittedOwner(name)
    : env.OWNER.getByName(name);
  const bind = (extra: Partial<Binding> = {}): Binding =>
    ({ owner: name, caller: name, origin: null,
       ...("sandbox" in extra ? {} : { control: EVERY_SIGNIN_RECORD }), ...extra });
  const { session: cookie } = await stub.sessionOpen(bind({ authenticated_at: signedIn() }));
  const session = (): Binding => bind({ session: cookie });

  /**
   * Connect a pasted key: prepare, seal, the models, commit; returns the connection. Its
   * source record is `source`, by default the one named as its provider.
   */
  const connect = async (key: string, record: Source = ANTHROPIC, display = "Key",
                         models?: ModelRecord[], source = record.upstream.provider) => {
    const prepared = await stub.connectionPrepare(session(), {
      source, kind: "api_key", display_name: display,
      provider: record.upstream.provider, revocable: false });
    const sealed = await env.CONNECT.seal(name, prepared.connection, 1, key, record);
    const committed = await stub.connectionCommit(session(), {
      connection: prepared.connection, version: 1, blob: sealed.blob, kid: sealed.kid,
      models: models ?? await catalog(record), egress: await scopeOf(record) });
    return committed.connection;
  };

  /**
   * Connect a service's key (a connector) for the MCP server at `url`, as the connector door
   * does: prepare, the gateway's seal and setup check, commit; returns the connection.
   */
  const connectService = async (key: string, url: string,
                                auth = { header: "authorization", scheme: "Bearer" }) => {
    const prepared = await stub.connectionPrepare(session(), {
      source: new URL(url).hostname, kind: "api_key", display_name: "Server",
      provider: SERVICE_PROVIDER, revocable: false });
    const sealed = await env.CONNECT.seal(name, prepared.connection, 1, key,
                                          serviceSource(url, auth));
    const verified = await env.CONNECT.verify(name, prepared.connection, 1, sealed.blob);
    await stub.connectionCommit(session(), {
      connection: prepared.connection, version: 1, blob: sealed.blob, kid: sealed.kid,
      models: [...verified.models], egress: verified.egress });
    return prepared.connection;
  };

  /** Connect by OAuth: prepare (its flow begun), finish, the gateway's exchange, commit. */
  const connectOAuth = async (record: Source = OAUTH, expiresAt?: number) => {
    const prepared = await stub.connectionPrepare(session(), {
      source: "openai-oauth", kind: "oauth2", display_name: "OAuth",
      provider: record.upstream.provider, revocable: true, redirect_uri: REDIRECT });
    const finished = await stub.flowFinish(session(), { state: prepared.flow!.state });
    const exchanged = await env.CONNECT.exchange(name, prepared.connection, 1, {
      code: "good-code", verifier: finished.verifier, redirect_uri: finished.redirect_uri },
      record);
    await stub.connectionCommit(session(), {
      connection: prepared.connection, version: 1, blob: exchanged.blob, kid: exchanged.kid,
      models: await catalog(record), expires_at: expiresAt ?? exchanged.expires_at,
      egress: await scopeOf(record) });
    return prepared.connection;
  };

  return {
    name, stub, bind, session, cookie, connect, connectService, connectOAuth,
    gateway: gateFor(env.GATEWAY_GATE, name),
    in: <R>(act: (instance: OwnerDO, state: DurableObjectState) => R | Promise<R>) =>
      runInDurableObject(stub, act),
    sql: (statement: string, ...params: SqlStorageValue[]) =>
      runInDurableObject(stub, (_instance: OwnerDO, state) =>
        state.storage.sql.exec<Record<string, SqlStorageValue>>(statement, ...params).toArray()),
  };
}

export type Gated = Awaited<ReturnType<typeof gated>>;

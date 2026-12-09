/**
 * The served CLI records: the platform's records that carry a CLI, the engines a sandbox
 * runs, each checked whole as the catalog reads it, in id order. The template installs the
 * ones npm installs (`npmInstalled`), the runner, the probes and the owner sign in the ones
 * that sign in (`signsIn`), a run invokes one by id (`servedRecord`), and a job's sandbox
 * network is let out to one's vendor hosts (`engineHosts`), so no reader filters the
 * catalog for them again.
 */
import { bundledSources } from "./catalog.ts";
import type { HookKind } from "../../contract/src/acts.ts";
import type { CredentialKind } from "../../contract/src/sandbox.ts";
import type {
  CliSpec, Decide, DefinitionHooks, Install, LoginSpec, SourceRecord,
} from "./schema.ts";

export type Served = SourceRecord & { readonly cli: CliSpec };

/** A served record that signs in by the vendor's own login in the sandbox. */
export type SignsIn = Served & { readonly cli: { readonly login: LoginSpec } };

/** A served record npm installs into the template. */
export type NpmInstalled = Served & {
  readonly cli: { readonly install: Extract<Install, { readonly manager: "npm" }> };
};

/** Every served CLI record, by id, in id order. */
export function served(): ReadonlyMap<string, Served> {
  const out = new Map<string, Served>();
  for (const id of [...bundledSources().ids()].sort()) {
    const record = servedRecord(id);
    if (record !== undefined) {
      out.set(id, record);
    }
  }
  return out;
}

/**
 * The served CLI record `id` names, checked whole as `served()` reads it, or undefined: one
 * record's read, for a reader that needs one engine (the owner, at each run and sign-in).
 */
export function servedRecord(id: string): Served | undefined {
  const record = bundledSources().get(id);
  return record?.cli === undefined ? undefined : record as Served;
}

/**
 * Whether it is a served record that signs in by the vendor's own login: it has a login
 * exactly when it runs on that credential (the record check, `cliSpec`).
 */
export function signsIn(record: Served | undefined): record is SignsIn {
  return record?.cli.login !== undefined;
}

/**
 * The provider a sign-in's plan covers: its record's one API-key provider (Claude Code's
 * `anthropic`), else the engine itself. Data only: no provider is named here.
 */
export function planProvider(record: SignsIn): string {
  const providers = Object.keys(record.cli.api_key_env ?? {});
  return providers.length === 1 ? providers[0]! : record.id;
}

export function npmInstalled(record: Served): record is NpmInstalled {
  return record.cli.install.manager === "npm";
}

/**
 * An engine's vendor hosts, its sign-in's and its model calls', each once: what a job's
 * sandbox network is let out to for a job on its sign-in (the owner's start and sign-in hand
 * them to the sandbox Worker), and what the template's sign-in check runs under. An engine
 * with no CLI throws.
 */
export function engineHosts(engine: string): string[] {
  const cli = servedRecord(engine)?.cli;
  if (cli === undefined) {
    throw new Error(`engine ${engine} has no CLI record`);
  }
  return [...new Set([...cli.hosts.login, ...cli.hosts.provider])];
}

/**
 * Whether a run at a place of `place` carries what `spec` hooks (a record's decide hook, or its
 * agent's hooks) and holds the owner's rules of `kinds` by it: a sandbox every supported one;
 * a device one whose file is the run's own (`{system}/…`), or that the record places there
 * holding each of those kinds (`device`, `device-hooks.md` §4). A placement with a policy tier
 * holds nothing, `holds` included, where that device doesn't report the tier held
 * (`policyTier`): an admin source there, or a server-managed one its sign-in may draw, can
 * turn the placement's hook off (`device-managed-settings.md` §9).
 */
export function placesAt(spec: Decide | DefinitionHooks, place: "device" | "sandbox",
                         kinds: readonly HookKind[] = [], policyTier = false): boolean {
  if ("unsupported" in spec) {
    return false;
  }
  if (place === "sandbox" || spec.file.startsWith("{system}/")) {
    return true;
  }
  const device = spec.device;
  if (device === undefined || (device.policy !== undefined && !policyTier)) {
    return false;
  }
  const holds = [...device.holds, ...device.policy?.holds ?? []];
  return kinds.every((kind) => holds.includes(kind));
}

/**
 * Whether a device's reported policy tier (`reported`, its report's `parent_tier` naming the
 * engine) covers a run on `credential`: only the sign-ins the record's `policy.signin` names,
 * since a key reaches a server-managed policy the device's own sign-in check never sees
 * (`device-managed-settings.md` §9).
 */
export function tierCovers(spec: Decide | DefinitionHooks, credential: CredentialKind,
                           reported: boolean): boolean {
  return reported && !("unsupported" in spec)
    && (spec.device?.policy?.signin.credentials.includes(credential) ?? false);
}

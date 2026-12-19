/**
 * A catalog of source records (`Sources`): the records, held together by the checker's
 * rules for a catalog (`checkedTogether`) when it is made, and each checked whole
 * (`sourceRecord`) when it is read. The platform's own are every record file beside this
 * module, listed by `records.ts`, which `npm run generate` writes from the folder, so a new
 * record needs no hand-added import.
 */
import { object } from "../../contract/src/checks.ts";
import { DECLARED_PROVIDER } from "../../contract/src/egress-scope.ts";
import { sourceFile } from "../../contract/src/paths.ts";
import { Refusal } from "../../contract/src/refusal.ts";
import { SOURCE_ID, utf8Decoder } from "../../contract/src/text.ts";

import { checkedTogether, sourceRecord } from "./check.ts";
import { RECORDS } from "./records.ts";
import {
  type SourceRecord, SourceRecordError, type Sources, type Vendor, VENDOR_KEYS,
} from "./schema.ts";

/** `records` as a catalog serves them: each checked whole when it is read. */
export function catalogOf(records: readonly unknown[]): Sources {
  checkedTogether(records);
  const byId = (id: string): unknown => records.find((record) =>
    object(record) && record["id"] === id);
  return {
    get: (id) => {
      const found = typeof id === "string" && SOURCE_ID.test(id) ? byId(id) : undefined;
      if (found === undefined) {
        return undefined;
      }
      const record = sourceRecord(found);
      for (const engine of record.engines ?? []) {
        const named = byId(engine) === undefined ? undefined : sourceRecord(byId(engine));
        const cli = named?.cli;
        if (cli?.api_key_env?.[record.upstream!.provider] === undefined) {
          throw new SourceRecordError(`source record ${JSON.stringify(record.id)}: engine ` +
            `${JSON.stringify(engine)} is a CLI record that runs on an API key of provider ` +
            `${JSON.stringify(record.upstream!.provider)}`);
        }
      }
      return record;
    },
    refused: () => undefined,
    ids: () => records.map((record) => object(record) ? String(record["id"]) : "?"),
  };
}

export function bundledSources(): Sources {
  return catalogOf(RECORDS);
}

/**
 * The fields of a source record whose readers take them from the platform's records alone, so
 * an owner's record carries none, these and `VENDOR_KEYS`: what a key can pay for (`credit`)
 * and which models its vendor lists it (`listing`), each read by the key's lane from its
 * platform record (`owner/src/connections.ts`), and its routers (`routers`, the reserve's
 * price, `owner/src/egress.ts` `pricedBy`, and the pick's `joins`); what a vendor states the
 * same for each of its records (`VENDOR_KEYS`: its fallback list, its limit's reset and class)
 * is read by the pick from the key's own record (`owner/src/runs.ts`: `fallbacksMost`,
 * `heldAtMost`, `joins`) and by the key's provider in the runner and the gateway. So an owner's
 * value would be read where it must not be, or by nothing; it is refused instead.
 */
const OWNER_UNREAD = Object.freeze(["credit", "listing", "routers"] as const);

/**
 * The owner's own record of source `id` (founder call 5), as its file (`contract/src/paths.ts`
 * `sourceFile`) holds it: held by the same record check and catalog rules as the platform's
 * (`catalogOf` over theirs and it, so its id is none of theirs), and to what an owner's record
 * is: marked uncurated, a declared endpoint (provider `custom`, with its own models), and
 * connected by a pasted key alone (`doors/src/connect.ts`): no OAuth flow serves one, so its
 * `connect` is fixed, and it has no `oauth` block, which no other limit bounds. Refused before
 * the catalog's rules, whose mix-up rule refuses an uncurated client only beside a key
 * exchange; and so is a field only the platform's records are read for (`OWNER_UNREAD`), never
 * kept unread. A `SourceRecordError` saying why otherwise, never a record half-read.
 */
export function ownerRecord(id: string, value: unknown): SourceRecord {
  if (!SOURCE_ID.test(id) || !object(value) || value["id"] !== id) {
    throw new SourceRecordError(`source record ${JSON.stringify(id)}: its file holds no record ` +
                                "of its id");
  }
  if (value["oauth"] !== undefined
      || (Array.isArray(value["connect"]) && value["connect"].includes("oauth"))) {
    throw new SourceRecordError(`source record ${JSON.stringify(id)}: an owner's record ` +
                                "connects by a pasted key alone, with no oauth");
  }
  const unread = [...OWNER_UNREAD, ...VENDOR_KEYS].find((key) => value[key] !== undefined);
  if (unread !== undefined) {
    throw new SourceRecordError(`source record ${JSON.stringify(id)}: an owner's record ` +
                                `carries no ${unread}, which is read from the platform's ` +
                                "records alone");
  }
  const record = catalogOf([...RECORDS, value]).get(id)!;
  if (record.curated !== false) {
    throw new SourceRecordError(`source record ${JSON.stringify(id)}: an owner's record is ` +
                                "marked curated: false");
  }
  if (record.upstream?.provider !== DECLARED_PROVIDER) {
    throw new SourceRecordError(`source record ${JSON.stringify(id)}: an owner's record is a ` +
                                "declared endpoint, its provider custom, with its own models");
  }
  return record;
}

/**
 * An owner's own source record's file (`/workspace/sources/<id>.json`), in bytes: past it the
 * file is refused before its bytes are read, by the key door and the app's list alike
 * (`ownerRecordFits`). What grows with a gateway, its models and endpoints, is sealed with the
 * key as one blob of at most `CONNECTION_BLOB_MAX` characters (`gateway/src/keyring.ts`), so
 * as compact JSON it is under 48 KiB in any record that connects; the largest measured, 24
 * models of 16 price tiers filling the blob, is a 48 KB file compact, 121 KB at indent 4 and
 * 223 KB at indent 10, the most `JSON.stringify` writes. The fields not sealed that an owner's
 * record may hold are each bounded by the check: its id (64 characters), name (128), `connect`
 * and `curated` (a pasted key, uncurated: `ownerRecord`), `suggested`, `help_url` at most
 * `URL_MAX` (2,048, the gateway's), `not_interactive` (16 patterns of 200), and `engines` at
 * most `["pi"]`, the one CLI record that runs a declared key (the catalog's rule); the rest are
 * read from the platform's records alone, so an owner's carries none (`OWNER_UNREAD`). At their
 * widest, every pattern of `"` and a backslash (two characters each in JSON) and the name of
 * lone surrogates (six each, `\ud800`), they are 9,423 bytes compact, and the whole record
 * beside models filling the blob 57,471 (`sources/guards/sources-attacks.test.ts` takes it,
 * and refuses one more of each). The unsealed part is exact; the blob's fill is measured, its
 * slack under one `MODEL_RECORD_MAX` (`doors/test/connect.test.ts`), so a record that connects
 * is at most about 60 KB compact, and the ceiling leaves room for one written indented (the
 * blob's models are 121 KB at indent 4). A file past it (escaped
 * character by character, padded, or indented deeper) is refused naming the limit; the fix
 * is to write it compact. Far under a chunk, so one list of `MAX_LIST` records reads at most
 * 250 MiB, one at a time (`limits-audit.md`). Kept here, with the records, not in
 * `contract/src/limits.ts`, which the sandbox image's install bundles.
 */
export const SOURCE_RECORD_MAX = 256 * 1024;

/**
 * Whether the owner's record file of source `id`, `size` bytes, is read at all: past
 * `SOURCE_RECORD_MAX` a `SourceRecordError` naming that limit, before its bytes are read. The
 * one check of a record file's size, for the key door and the app's list alike.
 */
export function ownerRecordFits(id: string, size: number): void {
  if (size > SOURCE_RECORD_MAX) {
    throw new SourceRecordError(`${sourceFile(id)} is ${size} bytes, past ${SOURCE_RECORD_MAX}, ` +
                                "the most an owner's record file is read");
  }
}

/**
 * The owner's own record of source `id` from its file's whole bytes (`ownerRecord`): UTF-8
 * JSON text, a leading byte-order mark dropped as a parser reads a document. A
 * `SourceRecordError` saying why otherwise.
 */
export function ownerRecordBytes(id: string, bytes: Uint8Array): SourceRecord {
  let value: unknown;
  try {
    value = JSON.parse(utf8Decoder("strip").decode(bytes));
  } catch {
    throw new SourceRecordError(`${sourceFile(id)} is not JSON text`);
  }
  return ownerRecord(id, value);
}

/**
 * The platform's catalog with the owner's own records beside it (`own`, by source id), as a
 * run's admission read each from its file (`owner/src/launch.ts`): a platform record first,
 * then the owner's. One whose file did not fit is held apart as its error (`refused`), read by
 * `get` as no record, so it refuses only the run its key would take, never one another reads.
 */
export function withOwnerRecords(own: ReadonlyMap<string, SourceRecord | Refusal>): Sources {
  const platform = bundledSources();
  return {
    get: (id) => {
      const found = platform.get(id) ?? own.get(id);
      return found instanceof Refusal ? undefined : found;
    },
    refused: (id) => {
      const found = platform.get(id) === undefined ? own.get(id) : undefined;
      return found instanceof Refusal ? found : undefined;
    },
    ids: () => [...platform.ids(),
                ...[...own].filter(([, found]) => !(found instanceof Refusal)).map(([id]) => id)],
  };
}

/** The one origin an uncurated record sends its key to (`check.ts` holds it to one). */
export function ownerOrigin(record: SourceRecord): string {
  return record.endpoints![0]!.origin;
}

/** Every platform record as its file holds it, unchecked: the raw data a catalog reads. */
export function bundledRecords(): readonly unknown[] {
  return RECORDS;
}

/**
 * What the vendor of a key of `provider` states the same for each of its records
 * (`VENDOR_KEYS`, one place a provider, `checkedTogether`): where it reads a request's fallback
 * models, and where it states when the limit it refused a call for resets and whose limit it
 * was; each absent where
 * no record of it names one. A run knows its key's provider, by its environment, and the
 * gateway by the key's sealed upstream, and not its source.
 */
export function providerVendor(sources: Sources, provider: string): Vendor {
  for (const id of sources.ids()) {
    const record = sources.get(id);
    if (record?.upstream?.provider === provider) {
      return record;
    }
  }
  return Object.freeze({});
}

/**
 * The most fallback models a request to `vendor` may list beside its model: its record's
 * `fallbacks.most`, the vendor's own documented limit, past which it refuses the whole
 * request; none where its record names no list. The owner hands a run no more
 * (`owner/src/runs.ts` `#pick`), its egress door reserves a call over no more
 * (`owner/src/egress.ts` `reserve`) and the gateway sends none listing more
 * (`gateway/src/forward.ts`).
 */
export function fallbacksMost(vendor: Vendor | undefined): number {
  return vendor?.fallbacks?.most ?? 0;
}

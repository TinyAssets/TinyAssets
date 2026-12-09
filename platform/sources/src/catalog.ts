/**
 * A catalog of source records (`Sources`): the records, held together by the checker's
 * rules for a catalog (`checkedTogether`) when it is made, and each checked whole
 * (`sourceRecord`) when it is read. The platform's own are every record file beside this
 * module, listed by `records.ts`, which `npm run generate` writes from the folder, so a new
 * record needs no hand-added import.
 */
import { object } from "../../contract/src/checks.ts";
import { SOURCE_ID } from "../../contract/src/text.ts";

import { checkedTogether, sourceRecord } from "./check.ts";
import { RECORDS } from "./records.ts";
import { SourceRecordError, type Sources, type Vendor } from "./schema.ts";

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
    ids: () => records.map((record) => object(record) ? String(record["id"]) : "?"),
  };
}

export function bundledSources(): Sources {
  return catalogOf(RECORDS);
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

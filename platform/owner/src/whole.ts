/**
 * An owner's small file read whole, for the object to check it: a run's admission (the agent's
 * JSON files, the owner's model ranking, `launch.ts`) and a package's install (its manifest and
 * the agent's JSON files, `packages.ts`). Held to `ADMITTED_FILE_BYTES`, read in the units it
 * takes of the isolate's pool.
 */
import type { DoorUnits } from "./door";
import type { Files } from "./files";
import { ADMITTED_FILE_BYTES, ADMITTED_FILE_UNITS, ownerSlots } from "./holds";
import { Refusal } from "../../contract/src/refusal";
import type { SlotPool } from "../../contract/src/slots";
import { utf8Decoder } from "../../contract/src/text";

/** How a read holds the isolate's pool: a door's waits its turn, a lane's takes it now. */
export type PoolHold = <T>(pool: SlotPool, units: number, work: () => Promise<T>) => Promise<T>;

/** What a whole read reaches: the owner's files, opened in a unit, then their chunks. */
export interface WholeNeeds extends Pick<DoorUnits, "door"> {
  readonly files: Pick<Files, "openFile" | "range">;
}

/**
 * The owner's file at `path`, read whole, and its etag and content id; null where nothing is.
 * Anything else there (a folder) is refused (`Files.openFile`), never read as no file (Fact 8),
 * and so is a file past `ADMITTED_FILE_BYTES` (`invalid`, naming it). A file past an inline one
 * is read holding the pool's units as `hold` takes them.
 */
export async function wholeFile(o: WholeNeeds, path: string, hold: PoolHold):
    Promise<{ bytes: Uint8Array; etag: string; content_id: string } | null> {
  const content = await o.door(() => o.files.openFile(path));
  if (content === null) {
    return null;
  }
  if (content.entry.size > ADMITTED_FILE_BYTES) {
    throw new Refusal("invalid", `${path} is past the ${ADMITTED_FILE_BYTES} bytes the owner's ` +
                      "object reads whole");
  }
  const bytes = content.inline ?? await hold(ownerSlots(), ADMITTED_FILE_UNITS, () =>
    o.files.range(content.chunks ?? [], 0, content.entry.size));
  return { bytes, etag: content.entry.etag, content_id: content.content_id };
}

/** A definition file's bytes at `path` as text: strict UTF-8, or refused naming it. */
export function definitionText(path: string, bytes: Uint8Array): string {
  try {
    return utf8Decoder("strip").decode(bytes);
  } catch {
    throw new Refusal("agent_file_invalid", `${path} is not UTF-8 text`);
  }
}

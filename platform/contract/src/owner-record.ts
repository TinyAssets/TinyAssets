/**
 * The platform's record of an owner, in the owner directory (`DIRECTORY`,
 * `doors/src/directory.ts`): `o:` and the owner's name, written `admitted` by the doors when
 * the platform admits the owner at sign-up (or its import), and `erased` first at its erasure,
 * so the platform never admits that name again; deleted first at the import's discard
 * (`doors/src/import/index.ts`), which ends an owner's object with no tombstone, so the name is
 * no one's. An owner with no record never signed up, or was discarded. Every other end of an
 * owner's storage keeps its owner, and its record true: a restore's wipe, and the backups'
 * sweep of old generations (`package-directory-2.md`, Fixed (review 6143a)).
 *
 * The doors write it and read it at sign-in; the postmaster reads it before it names a
 * recipient's object (`postmaster/src/index.ts`), so a visit makes no object under a name no
 * admitted owner holds (`package-directory-2.md`, Fixed (review 6143)). KV is read with a lag
 * of up to 60 s. Toward an admission or erasure it errs only toward a refusal: a name admitted
 * moments ago reads absent and is refused, and one erased moments ago reaches an object holding
 * only its tombstone, which makes nothing (`owner/src/admission.ts`). A discard's is the one
 * window it opens: for up to 60 s after it, a place that read the name `admitted` before may
 * still read it so, and a visit there names the discarded object, which the discarding instance
 * refuses while it lives and which a new instance starts afresh, pending. Only a rehearsal's
 * name can be in it: the discard of any other owner finds no record (`recorded`, there).
 */
import { keyed } from "./checks.ts";
import { OWNER_ENTRY } from "./ids.ts";
import { principal } from "./text.ts";

/** `o:<owner>`: admitted at sign-up (`admitted`), or erased (`erased`), with when. */
export interface OwnerEntry {
  readonly s: "admitted" | "erased";
  readonly t: number;
}

/** What holds the record: the directory, as each Worker binds it. */
export interface OwnerDirectory {
  readonly DIRECTORY: Pick<KVNamespace, "get" | "put">;
}

function ownerName(owner: string): string {
  return `${OWNER_ENTRY}${principal(owner)}`;
}

/** The platform's record of `owner`, or null when it never signed up. Malformed throws. */
export async function readOwner(directory: { readonly DIRECTORY: Pick<KVNamespace, "get"> },
                                owner: string): Promise<OwnerEntry | null> {
  const value: unknown = await directory.DIRECTORY.get(ownerName(owner), { type: "json" });
  if (value === null) {
    return null;
  }
  if (!keyed(value, ["s", "t"]) || (value["s"] !== "admitted" && value["s"] !== "erased")
      || typeof value["t"] !== "number" || !Number.isSafeInteger(value["t"])) {
    throw new Error("the directory's record of an owner is malformed");
  }
  return { s: value["s"], t: value["t"] };
}

/**
 * Delete the platform's record of `owner`, so its name is no one's: the doors' alone, at the
 * import's discard, before it ends the object.
 */
export async function deleteOwner(directory: { readonly DIRECTORY: Pick<KVNamespace, "delete"> },
                                  owner: string): Promise<void> {
  await directory.DIRECTORY.delete(ownerName(owner));
}

/** Write the platform's record of `owner`: the doors' alone. */
export async function putOwner(directory: OwnerDirectory, owner: string,
                               entry: OwnerEntry): Promise<void> {
  await directory.DIRECTORY.put(ownerName(owner), JSON.stringify({ s: entry.s, t: entry.t }));
}

/**
 * The platform's record of an owner, in the owner directory (`DIRECTORY`,
 * `doors/src/directory.ts`): `o:` and the owner's name, written `admitted` by the doors when
 * the platform admits the owner at sign-up (or its import), and `erased` first at its erasure,
 * so the platform never admits that name again. An owner with no record never signed up.
 *
 * The doors write it and read it at sign-in; the postmaster reads it before it names a
 * recipient's object (`postmaster/src/index.ts`), so a visit makes no object under a name no
 * admitted owner holds (`package-directory-2.md`, Fixed (review 6143)). KV is read with a lag
 * of up to 60 s, which errs only toward a refusal: a name admitted moments ago reads absent and
 * is refused, and one erased moments ago reaches an object holding only its tombstone, which
 * makes nothing (`owner/src/admission.ts`).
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

/** Write the platform's record of `owner`: the doors' alone. */
export async function putOwner(directory: OwnerDirectory, owner: string,
                               entry: OwnerEntry): Promise<void> {
  await directory.DIRECTORY.put(ownerName(owner), JSON.stringify({ s: entry.s, t: entry.t }));
}

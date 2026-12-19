/**
 * The postmaster Worker (`platform/postmaster`; ADR-032 d2, `postmaster.md`), as a sender's
 * object will reach it, by its default entrypoint (`POSTMASTER`), beside the real owner Worker
 * its own `OWNER` binding names: one owner's call reaches another's object only as that owner
 * visiting, at the doors the recipient lets a visitor through, and the recipient's answer or
 * refusal comes back unchanged.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { OPEN_RECORD } from "../../ci/fixtures";
import { PLATFORM_CALLER } from "../../contract/src/binding";
import type { OwnerDoors } from "../../contract/src/owner-doors";
import type { PostmasterService } from "../../contract/src/postmaster";
import { refusalOf } from "../../contract/src/refusal";

const { POSTMASTER, OWNER } = env as unknown as {
  POSTMASTER: PostmasterService;
  /** The owner Worker's objects, bound for the test alone, as the doors' binder names them. */
  OWNER: DurableObjectNamespace<OwnerDoors>;
};

const BOARD = Object.freeze({ collection: "board", row_id: "t" });

/**
 * A fresh owner's object, admitted as the doors' sign-up admits one, which has kept the
 * platform's control record from its owner's own first call, as the binder hands it.
 */
async function admitted(): Promise<string> {
  const name = `owner-${crypto.randomUUID()}`;
  const stub = OWNER.getByName(name);
  await stub.admissionSet({ owner: name, caller: PLATFORM_CALLER, origin: null }, { admit: true });
  await stub.collectionPull({ owner: name, caller: name, origin: null, control: OPEN_RECORD },
                            { collection: "board", limit: 1 });
  return name;
}

/** What `call` was refused with: its code and message. */
async function refused(call: () => Promise<unknown>): Promise<[string | undefined, string]> {
  const error = await call().then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(Error);
  return [refusalOf(error)?.code, (error as Error).message];
}

describe("the postmaster", () => {
  it("carries one owner's call to another's visitor door, as that owner visiting", async () => {
    const [alice, bob] = [await admitted(), await admitted()];
    const written = await POSTMASTER.call(alice, bob, "collectionWrite", {
      ...BOARD, body: "from alice", expected_etag: "", private: false }) as {
      row: { writer: string } };
    expect(written.row.writer).toBe(alice);
    const read = await OWNER.getByName(bob).collectionGet({ owner: bob, caller: bob,
                                                            origin: null }, BOARD);
    expect(read).toMatchObject({ row: { writer: alice, body: "from alice" } });
  });

  it("hands back the recipient's refusal unchanged, at a door no visitor takes", async () => {
    const [alice, bob] = [await admitted(), await admitted()];
    expect(await refused(() => POSTMASTER.call(alice, bob, "outsideAgents")))
      .toEqual(["refused", "the account answers its owner's own callers only"]);
    expect(await refused(() => POSTMASTER.call(alice, bob, "collectionClear",
                                               { collection: "board", writer: null })))
      .toEqual(await refused(() => OWNER.getByName(bob).collectionClear(
        { owner: bob, caller: alice, origin: null }, { collection: "board", writer: null })));
  });

  it("names no second owner but the sender: an owner to itself, or the platform, is refused",
     async () => {
    const bob = await admitted();
    for (const sender of [bob, PLATFORM_CALLER]) {
      expect(await refused(() => POSTMASTER.call(sender, bob, "collectionPull",
                                                 { collection: "board", limit: 1 })))
        .toEqual(["invalid", "invalid visitor binding"]);
    }
    expect((await refused(() => POSTMASTER.call("", bob, "collectionPull",
                                                { collection: "board", limit: 1 })))[0])
      .toBe("invalid");
  });

  it("carries one owner's read of another's published package, whole, and of nothing else",
     async () => {
    const [alice, bob] = [await admitted(), await admitted()];
    const own = { owner: bob, caller: bob, origin: null, control: OPEN_RECORD };
    const BOB = OWNER.getByName(bob);
    const asked = (door: string, ...request: unknown[]) =>
      POSTMASTER.call(alice, bob, door, ...request);
    expect(await asked("publishedPackages")).toEqual({ packages: [], refused: [] });
    expect(await refused(() => asked("publishedFiles", { package: "main" })))
      .toEqual(["not_found", "no published package main"]);
    // Bob publishes, as only the owner itself may write its own trees: in its session.
    const { session } = await BOB.sessionOpen({ ...own,
                                                authenticated_at: Math.floor(Date.now() / 1000) });
    await BOB.fileWrite({ ...own, session }, {
      path: "/workspace/published.json", expected_etag: null,
      content: JSON.stringify({ packages: ["main"] }) });
    const { packages } = await asked("publishedPackages") as { packages: { package: string }[] };
    expect(packages.map((each) => each.package)).toEqual(["main"]);
    const files = new Map<string, string>();
    let next: object | null = null;
    do {
      const page = await asked("publishedFiles", { package: "main", ...next }) as {
        entries: { path: string; kind: string; bytes?: Uint8Array }[]; next: object | null };
      for (const entry of page.entries.filter((each) => each.kind === "file")) {
        files.set(entry.path, new TextDecoder().decode(entry.bytes));
      }
      next = page.next;
    } while (next !== null);
    expect(files.size).toBeGreaterThan(0);
    for (const [path, text] of files) {
      const read = await BOB.fileText(own, { path: `/workspace/agents/main/${path}` }) as
        unknown as { text: string };
      expect([path, read.text]).toEqual([path, text]);
    }
    // The publisher's other files are not reached through it, however they are named.
    expect((await refused(() => asked("publishedFiles", { package: "main",
                                                          after: "../../USER.md", offset: 1,
                                                          state: "0".repeat(64) })))[0])
      .toBe("invalid");
    expect(await refused(() => asked("fileRead", { path: "/workspace/USER.md" })))
      .toEqual(["refused", "the account answers its owner's own callers only"]);
  });

  it("carries an owner's bound doors alone: never its fetch, alarm or unbound doors",
     async () => {
    const [alice, bob] = [await admitted(), await admitted()];
    for (const door of ["fetch", "alarm", "sandboxBilled", "devicePairClaim", "constructor"]) {
      expect([door, await refused(() => POSTMASTER.call(alice, bob, door))])
        .toEqual([door, ["invalid", "the postmaster carries an owner's bound doors alone"]]);
    }
  });
});

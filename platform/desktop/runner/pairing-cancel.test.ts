/**
 * The app's cancel of a pairing the protected install's helper claims (`app/pairing.ts`
 * `pair`, `#dropped`), in Node with Electron's network and shell stood in: the helper
 * claims on its own connection, so the user's cancel can cross a poll it already sent. The app
 * waits for the helper's answer before it ends the pairing at the doors, the code shown no
 * more; a device the helper got that way is dropped in Unpair's order reversed, the helper
 * forgetting it before the owner's object revokes it, and each step of a drop that fails is
 * said apart. A cancel before the claim starts starts none. Once the pairing holds its device
 * nothing is a cancel: a step after it that fails, the app's own poll's as the helper's, drops
 * nothing and ends nothing. A pairing's record is forgotten only by what it names, and ended
 * otherwise (`untangle-2026-11/pairing-claim-retry.md` decisions 3 and 4). A pairing holds its
 * device only once its store kept it, so its link opens only then, a key the keychain refuses
 * fails it, and an Unpair while the key still seals drops it once sealed and resolves after
 * (`untangle-2026-11/pairing-seal-refused.md`). A kept file's writes run one at a time in the
 * order asked (`untangle-2026-11/pairing-store-order.md`).
 */
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEVICE_CANCEL_PATH, DEVICE_TOKEN_PATH } from "../../contract/src/device.ts";
import { ORIGIN } from "../../contract/src/identity.ts";

/** Each step the doors, the owner and the helper saw, in order. */
const steps: string[] = [];
/** The owner's browser as the app opens it on the code: at once, unless a test holds it. */
const browser = { opened: async (): Promise<void> => undefined };
/** What the doors answer at a path: nothing, unless a test answers its poll. */
const doors = { answer: (_path: string): Record<string, unknown> => ({}) };
/**
 * The keychain's next seal, held until a test lets it go (`holdSeal`); else sealed at once, or
 * refused while `locked`, as a locked keychain, or one whose prompt was refused, refuses it.
 */
const keychain = { next: null as { asked: () => void; held: Promise<void> } | null,
                   locked: false };
vi.mock("electron", () => ({
  safeStorage: {
    isAsyncEncryptionAvailable: async () => true,
    getSelectedStorageBackend: () => "gnome_libsecret",
    encryptStringAsync: async (text: string) => {
      const next = keychain.next;
      keychain.next = null;
      next?.asked();
      await next?.held;
      if (keychain.locked) {
        throw new Error("the keychain is locked");
      }
      return Buffer.from(text);
    },
    decryptStringAsync: async (sealed: Buffer) => ({ result: sealed.toString("utf8"),
                                                     shouldReEncrypt: false }),
  },
  net: {
    fetch: async (url: string) => {
      const path = new URL(url).pathname;
      steps.push(`doors ${path}`);
      return Response.json(doors.answer(path));
    },
  },
  shell: { openExternal: () => browser.opened() },
  powerMonitor: { on: () => undefined },
}));

/**
 * The pairing's record (`pairing.txt`) as the app reads it to end its pairing, each read
 * counted, its next removal failing where a test says so, and its `writeFails`th write. A kept
 * file's keep (its rename into place) and forget are each a step once landed.
 */
const record = { reads: 0, rmFails: false, writes: 0, writeFails: 0 };
vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...fs,
    readFile: ((...args: Parameters<typeof fs.readFile>) => {
      record.reads += 1;
      return fs.readFile(...args);
    }) as typeof fs.readFile,
    writeFile: (async (...args: Parameters<typeof fs.writeFile>) => {
      record.writes += 1;
      if (record.writes === record.writeFails) {
        throw new Error("the disk did not take it");
      }
      await fs.writeFile(...args);
    }) as typeof fs.writeFile,
    rm: async (...args: Parameters<typeof fs.rm>) => {
      if (record.rmFails) {
        record.rmFails = false;
        throw new Error("the disk did not answer");
      }
      await fs.rm(...args);
      const name = basename(String(args[0]));
      if (name !== "pairing.txt") {
        steps.push(`forget ${name}`);
      }
    },
    rename: async (...args: Parameters<typeof fs.rename>) => {
      await fs.rename(...args);
      steps.push(`keep ${basename(String(args[1]))}`);
    },
  };
});

const { Pairing, PairingFailed } = await import("../app/pairing.ts");
const { Kept } = await import("../app/keychain.ts");
const { KeychainStore } = await import("../app/store.ts");
type Store = Parameters<typeof Pairing.open>[0];
type Owner = Parameters<typeof Pairing.open>[1];
type Answer = Awaited<ReturnType<NonNullable<Store["claim"]>>>;

const DEVICE = { device_key: "", device_id: "a".repeat(16), name: "Desk", claimed_at: 1 };
/** The `asks`th pairing code an account answers, of the doors' token shape, which a claim signs. */
const code = (asks: number) => `owner_${asks}.1700000000.${"s".repeat(43)}.k1.${"m".repeat(43)}`;
let folder = "";

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "ta-pairing-cancel-"));
  steps.length = 0;
  browser.opened = async () => undefined;
  doors.answer = () => ({});
  record.reads = 0;
  record.rmFails = false;
  record.writes = 0;
  record.writeFails = 0;
  keychain.next = null;
  keychain.locked = false;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(folder, { recursive: true, force: true });
});

/** A link that only connects, opened for a device the pairing holds. */
function connecting(): ReturnType<Store["link"]> {
  return Object.assign(new EventEmitter(), {
    state: { kind: "connecting" } as const,
    reattach: () => undefined,
    close: () => undefined,
  }) as ReturnType<Store["link"]>;
}

/** The keychain's next seal held: `asked` once it is asked, sealed once `release` is called. */
function holdSeal(): { asked: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  let ask: () => void = () => undefined;
  const asked = new Promise<void>((resolve) => {
    ask = resolve;
  });
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  keychain.next = { asked: ask, held };
  return { asked, release };
}

/** The keychain's store as the app's own poll keeps a device in it, each call a step. */
function keychainStore(): Store {
  return {
    can: async () => true,
    open: async () => null,
    keep: async () => {
      steps.push("keychain keep");
      return true;
    },
    forget: async () => {
      steps.push("keychain forget");
    },
    notKept: "The keychain did not keep it.",
    link: connecting,
    install: () => "missing",
    runsHere: () => true,
    helperKey: () => null,
    protectedKey: () => null,
  };
}

/**
 * A helper's store whose claim answers when the test says, each call a step but the claim,
 * which is counted; its forget failing where `forget` says so.
 */
function helperStore(forget: "forgets" | "fails" = "forgets") {
  let answer: (value: Answer) => void = () => undefined;
  let asked: () => void = () => undefined;
  const claimed = new Promise<void>((resolve) => {
    asked = resolve;
  });
  const claims = { count: 0 };
  const store: Store = {
    claim: () => {
      claims.count += 1;
      asked();
      return new Promise<Answer>((settle) => {
        answer = settle;
      });
    },
    can: async () => true,
    open: async () => null,
    keep: async () => true,
    forget: async () => {
      steps.push("helper forget");
      if (forget === "fails") {
        throw new Error("the protected copy's helper did not answer");
      }
    },
    notKept: "The protected copy did not keep it.",
    link: connecting,
    install: () => "proven",
    runsHere: () => true,
    helperKey: () => "k".repeat(43),
    cancelClaim: async () => {
      steps.push("helper cancel");
    },
    protectedKey: () => null,
  };
  return { store, claimed, claims, answer: (value: Answer) => answer(value) };
}

/**
 * The owner's account as the app reads it: a pairing asked (each its own code), a device
 * revoked, or its revoke failing as an unreachable account's does.
 */
function account(revoke: "taken" | "unreached" = "taken"): Owner {
  let asks = 0;
  return {
    signedIn: true,
    signIns: 1,
    read: async (path: string) => {
      steps.push(`owner ${path}`);
      if (path === "devices/revoke" && revoke === "unreached") {
        throw new Error("TinyAssets could not be reached");
      }
      if (path === "devices/pair") {
        asks += 1;
      }
      return path === "devices/pair"
        ? { device_code: code(asks), user_code: "BBBB-BBBB", interval: 5,
            verification_uri: `${ORIGIN}/app#devices`,
            verification_uri_complete: `${ORIGIN}/app#devices/BBBB-BBBB` }
        : path === "devices" ? { devices: [{ device_id: DEVICE.device_id }] } : {};
    },
  } as unknown as Owner;
}
const owner = account();

describe("a pairing the helper claims, cancelled", () => {
  it("drops a device the helper's poll already sent was answered, before the pairing ends",
     async () => {
    const helper = helperStore();
    const pairing = await Pairing.open(helper.store, owner, join(folder, "pairing.txt"));
    const paired = pairing.pair();
    await helper.claimed;
    pairing.cancel();
    helper.answer(DEVICE);
    await expect(paired).rejects.toEqual(new PairingFailed("The pairing was cancelled."));
    await vi.waitFor(() => expect(steps).toContain(`doors ${DEVICE_CANCEL_PATH}`));
    expect(steps).toEqual(["owner devices/pair", "helper cancel", "helper forget",
                           "owner devices/revoke", `doors ${DEVICE_CANCEL_PATH}`]);
  });

  it("drops a device answered just before the cancel, which it never held", async () => {
    const helper = helperStore();
    const pairing = await Pairing.open(helper.store, owner, join(folder, "pairing.txt"));
    const paired = pairing.pair();
    await helper.claimed;
    helper.answer(DEVICE);
    pairing.cancel();
    await expect(paired).rejects.toEqual(new PairingFailed("The pairing was cancelled."));
    await vi.waitFor(() => expect(steps).toContain(`doors ${DEVICE_CANCEL_PATH}`));
    expect(steps).toEqual(["owner devices/pair", "helper cancel", "helper forget",
                           "owner devices/revoke", `doors ${DEVICE_CANCEL_PATH}`]);
    expect((await pairing.view()).state).toBe("unpaired");
  });

  it("says a drop whose revoke fails, which the pairing's end tries again", async () => {
    const helper = helperStore();
    const pairing = await Pairing.open(helper.store, account("unreached"),
                                       join(folder, "pairing.txt"));
    const paired = pairing.pair();
    await helper.claimed;
    pairing.cancel();
    helper.answer(DEVICE);
    await expect(paired).rejects.toEqual(new PairingFailed(
      "The pairing was cancelled, but the computer it had paired was not removed from your " +
      "account (TinyAssets could not be reached): ending the pairing removes it unless its " +
      "link attached, so remove it in Your computers if it is still there."));
    await vi.waitFor(() => expect(steps).toContain(`doors ${DEVICE_CANCEL_PATH}`));
    expect(steps).toEqual(["owner devices/pair", "helper cancel", "helper forget",
                           "owner devices/revoke", `doors ${DEVICE_CANCEL_PATH}`]);
  });

  it("still revokes a device the helper did not forget, and says the helper's failure apart",
     async () => {
    const helper = helperStore("fails");
    const pairing = await Pairing.open(helper.store, owner, join(folder, "pairing.txt"));
    const paired = pairing.pair();
    await helper.claimed;
    pairing.cancel();
    helper.answer(DEVICE);
    await expect(paired).rejects.toEqual(new PairingFailed(
      "The pairing was cancelled, but the computer it had paired was not forgotten here (the " +
      "protected copy's helper did not answer), so it may say the computer was removed."));
    await vi.waitFor(() => expect(steps).toContain(`doors ${DEVICE_CANCEL_PATH}`));
    expect(steps).toEqual(["owner devices/pair", "helper cancel", "helper forget",
                           "owner devices/revoke", `doors ${DEVICE_CANCEL_PATH}`]);
  });

  it("starts no claim when cancelled while the browser opens, and ends the pairing",
     async () => {
    const helper = helperStore();
    let open: () => void = () => undefined;
    const opening = new Promise<void>((resolve) => {
      browser.opened = () => {
        resolve();
        return new Promise<void>((done) => {
          open = done;
        });
      };
    });
    const pairing = await Pairing.open(helper.store, owner, join(folder, "pairing.txt"));
    const paired = pairing.pair();
    await opening;
    pairing.cancel();
    open();
    await expect(paired).rejects.toEqual(new PairingFailed("The pairing was cancelled."));
    await vi.waitFor(() => expect(steps).toContain(`doors ${DEVICE_CANCEL_PATH}`));
    expect(helper.claims.count).toBe(0);
    expect(steps).toEqual(["owner devices/pair", "helper cancel",
                           `doors ${DEVICE_CANCEL_PATH}`]);
    expect((await pairing.view()).state).toBe("unpaired");
  });

  it("shows no code while the helper's claim settles, and a Pair meanwhile asks after it",
     async () => {
    const helper = helperStore();
    const pairing = await Pairing.open(helper.store, owner, join(folder, "pairing.txt"));
    const paired = pairing.pair();
    await helper.claimed;
    expect((await pairing.view()).state).toBe("pairing");
    pairing.cancel();
    await vi.waitFor(async () => expect((await pairing.view()).state).toBe("unpaired"));
    const again = pairing.pair();
    helper.answer({ said: "the claim was cancelled, or another took its place" });
    await expect(paired).rejects.toEqual(new PairingFailed("The pairing was cancelled."));
    await vi.waitFor(() => expect(steps.filter((step) => step === "owner devices/pair"))
      .toHaveLength(2));
    expect(steps).toEqual(["owner devices/pair", "helper cancel",
                           `doors ${DEVICE_CANCEL_PATH}`, "owner devices/pair"]);
    pairing.cancel();
    helper.answer({ said: "the claim was cancelled, or another took its place" });
    await expect(again).rejects.toEqual(new PairingFailed("The pairing was cancelled."));
    await vi.waitFor(() => expect(steps.filter((step) => step === `doors ${DEVICE_CANCEL_PATH}`))
      .toHaveLength(2));
  });

  it("only ends the pairing when the helper's claim was cancelled before any answer",
     async () => {
    const helper = helperStore();
    const pairing = await Pairing.open(helper.store, owner, join(folder, "pairing.txt"));
    const paired = pairing.pair();
    await helper.claimed;
    pairing.cancel();
    helper.answer({ said: "the claim was cancelled, or another took its place" });
    await expect(paired).rejects.toEqual(new PairingFailed("The pairing was cancelled."));
    await vi.waitFor(() => expect(steps).toContain(`doors ${DEVICE_CANCEL_PATH}`));
    expect(steps).toEqual(["owner devices/pair", "helper cancel",
                           `doors ${DEVICE_CANCEL_PATH}`]);
  });
});

describe("a pairing that holds its device", () => {
  it("is cancelled no more: a Cancel while a replaced pairing's forget fails drops nothing",
     async () => {
    const helper = helperStore();
    let forgetting: () => void = () => undefined;
    const forgets = new Promise<void>((resolve) => {
      forgetting = resolve;
    });
    let fail: () => void = () => undefined;
    const replacing = {
      device_id: "r".repeat(16), name: "Old",
      forget: () => {
        steps.push("keychain forget");
        forgetting();
        return new Promise<void>((_resolve, reject) => {
          fail = () => reject(new Error("the keychain did not answer"));
        });
      },
    };
    const pairing = await Pairing.open(helper.store, owner, join(folder, "pairing.txt"),
                                       replacing);
    const paired = pairing.pair();
    await helper.claimed;
    helper.answer(DEVICE);
    await forgets;
    expect((await pairing.view()).state).toBe("paired");
    pairing.cancel();
    fail();
    await expect(paired).rejects.toThrow("the keychain did not answer");
    expect(steps).toEqual(["owner devices/pair", "keychain forget"]);
    expect((await pairing.view()).state).toBe("paired");
  });

  it("never ends its pairing when its own poll's record is not forgotten", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    doors.answer = (path) => path === DEVICE_TOKEN_PATH
      ? { device_id: DEVICE.device_id, name: DEVICE.name } : {};
    const pairing = await Pairing.open(keychainStore(), owner, join(folder, "pairing.txt"));
    record.rmFails = true;
    const failed = expect(pairing.pair()).rejects.toThrow("the disk did not answer");
    await vi.waitFor(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
      expect(steps).toContain(`doors ${DEVICE_TOKEN_PATH}`);
    });
    await failed;
    // The forget's failure is what failed the pairing, so an end ordered after it would have
    // read the record within the microtasks this hop lets run.
    await new Promise((resolve) => setImmediate(resolve));
    // Read at the start and at the Pair's end of any pairing before it: never by an end of this
    // one.
    expect(record.reads).toBe(2);
    expect(steps).toEqual(["owner devices/pair", `doors ${DEVICE_TOKEN_PATH}`, "keychain keep"]);
    expect((await pairing.view()).state).toBe("paired");
  });

  it("ends a record naming no kept device at the start: Unpair unforgotten, Pair, quit",
     async () => {
    const helper = helperStore("fails");
    const kept: Store = { ...helper.store, open: async () => DEVICE };
    const file = join(folder, "pairing.txt");
    const first = await Pairing.open(kept, account(), file);
    await expect(first.unpair()).rejects.toThrow("the protected copy's helper did not answer");
    const asking = first.pair();
    await helper.claimed;
    expect(readFileSync(file, "utf8")).toBe(code(1));
    // The app quits here, its pairing's claim sent; the next start opens the device kept.
    const next = await Pairing.open(kept, account(), file);
    await vi.waitFor(() => expect(steps).toContain(`doors ${DEVICE_CANCEL_PATH}`));
    expect(steps).toEqual(["owner devices", "owner devices/revoke", "helper forget",
                           "owner devices/pair", `doors ${DEVICE_CANCEL_PATH}`]);
    expect((await next.view()).state).toBe("paired");
    first.cancel();
    helper.answer({ said: "the claim was cancelled, or another took its place" });
    await expect(asking).rejects.toEqual(new PairingFailed("The pairing was cancelled."));
  });

  it("forgets at the start a record naming the device kept, a quit before its forget",
     async () => {
    const helper = helperStore();
    helper.store.keep = () => new Promise<boolean>(() => undefined);
    const file = join(folder, "pairing.txt");
    const first = await Pairing.open(helper.store, account(), file);
    void first.pair();
    await helper.claimed;
    helper.answer(DEVICE);
    await vi.waitFor(() => expect(readFileSync(file, "utf8")).toContain(DEVICE.device_id));
    // The app quits here, its device kept by the helper (its keep not answered yet), its record
    // not forgotten.
    await Pairing.open({ ...helper.store, open: async () => DEVICE }, account(), file);
    await vi.waitFor(() => expect(() => readFileSync(file, "utf8")).toThrow("ENOENT"));
    expect(steps).toEqual(["owner devices/pair"]);
  });

  it("opens the device kept though its record's forget fails, and says so", async () => {
    const file = join(folder, "pairing.txt");
    writeFileSync(file, `${code(1)}\n${DEVICE.device_id}`);
    record.rmFails = true;
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const helper = helperStore();
    const pairing = await Pairing.open({ ...helper.store, open: async () => DEVICE }, account(),
                                       file);
    expect(pairing.paired).toBe(true);
    await vi.waitFor(() => expect(said).toHaveBeenCalledWith(
      expect.stringContaining("the disk did not answer")));
    expect(readFileSync(file, "utf8")).toBe(`${code(1)}\n${DEVICE.device_id}`);
    expect(steps).toEqual([]);
  });
});

describe("a pairing that fails before it holds its device", () => {
  it("says what failed it first, then each step of its drop that failed too", async () => {
    const helper = helperStore();
    const pairing = await Pairing.open(helper.store, account("unreached"),
                                       join(folder, "pairing.txt"));
    record.writeFails = 2;
    const paired = pairing.pair();
    await helper.claimed;
    helper.answer(DEVICE);
    await expect(paired).rejects.toEqual(new PairingFailed(
      "the disk did not take it, but the computer it had paired was not removed from your " +
      "account (TinyAssets could not be reached): ending the pairing removes it unless its " +
      "link attached, so remove it in Your computers if it is still there."));
    await vi.waitFor(() => expect(steps).toContain(`doors ${DEVICE_CANCEL_PATH}`));
    expect(steps).toEqual(["owner devices/pair", "helper forget", "owner devices/revoke",
                           `doors ${DEVICE_CANCEL_PATH}`]);
  });

  it("says a failure that comes after the cancel beside it", async () => {
    const helper = helperStore();
    const pairing = await Pairing.open(helper.store, account(), join(folder, "pairing.txt"));
    record.writeFails = 2;
    const paired = pairing.pair();
    await helper.claimed;
    helper.answer(DEVICE);
    pairing.cancel();
    await expect(paired).rejects.toEqual(new PairingFailed(
      "The pairing was cancelled (the disk did not take it)."));
    await vi.waitFor(() => expect(steps).toContain(`doors ${DEVICE_CANCEL_PATH}`));
    expect(steps).toEqual(["owner devices/pair", "helper cancel", "helper forget",
                           "owner devices/revoke", `doors ${DEVICE_CANCEL_PATH}`]);
  });
});

/** The keychain's store, its link one that only connects, each opened a step. */
class Unlinked extends KeychainStore {
  override link(): ReturnType<Store["link"]> {
    steps.push("link");
    return connecting();
  }
}

/**
 * A pairing by the app's own poll, its device kept in the keychain at `file`, once its poll was
 * answered the device: the pairing, and how its `pair` ended, `paired` or its error.
 */
async function ownPoll(file: string) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  doors.answer = (path) => path === DEVICE_TOKEN_PATH
    ? { device_id: DEVICE.device_id, name: DEVICE.name } : {};
  const pairing = await Pairing.open(new Unlinked(file), account(), join(folder, "pairing.txt"));
  const outcome = pairing.pair().then(() => "paired", (error: unknown) => error);
  await vi.waitFor(async () => {
    await vi.advanceTimersByTimeAsync(5_000);
    expect(steps).toContain(`doors ${DEVICE_TOKEN_PATH}`);
  });
  vi.useRealTimers();
  return { pairing, outcome };
}

describe("a pairing whose device's key is not kept yet", () => {
  it("fails when the keychain refuses its seal: its device dropped, never linked, and said",
     async () => {
    keychain.locked = true;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const file = join(folder, "device.bin");
    const { pairing, outcome } = await ownPoll(file);
    expect(await outcome).toEqual(new PairingFailed(new Unlinked(file).notKept));
    await vi.waitFor(() => expect(steps).toContain(`doors ${DEVICE_CANCEL_PATH}`));
    expect(steps).toEqual(["owner devices/pair", `doors ${DEVICE_TOKEN_PATH}`,
                           "forget device.bin", "owner devices/revoke",
                           `doors ${DEVICE_CANCEL_PATH}`]);
    expect(existsSync(file)).toBe(false);
    expect((await pairing.view()).state).toBe("unpaired");
  });

  it("fails in its store's own words when the protected copy does not keep its device",
     async () => {
    const helper = helperStore();
    helper.store.keep = async () => false;
    const pairing = await Pairing.open(helper.store, account(), join(folder, "pairing.txt"));
    const paired = pairing.pair();
    await helper.claimed;
    helper.answer(DEVICE);
    await expect(paired).rejects.toEqual(new PairingFailed("The protected copy did not keep it."));
    await vi.waitFor(() => expect(steps).toContain(`doors ${DEVICE_CANCEL_PATH}`));
    expect(steps).toEqual(["owner devices/pair", "helper forget", "owner devices/revoke",
                           `doors ${DEVICE_CANCEL_PATH}`]);
  });

  it("opens its link only once its key is kept, so a quit while it seals leaves a pairing the " +
     "next start ends", async () => {
    const seal = holdSeal();
    const file = join(folder, "device.bin");
    const { pairing } = await ownPoll(file);
    await seal.asked;
    expect((await pairing.view()).state).toBe("pairing");
    // The app quits here, its key not kept yet: the next start ends its pairing at the doors,
    // which revokes the device its claim made, since no link of that device's has attached.
    await Pairing.open(new Unlinked(file), account(), join(folder, "pairing.txt"));
    await vi.waitFor(() => expect(steps).toContain(`doors ${DEVICE_CANCEL_PATH}`));
    expect(steps).toEqual(["owner devices/pair", `doors ${DEVICE_TOKEN_PATH}`,
                           `doors ${DEVICE_CANCEL_PATH}`]);
  });

  it("is dropped by an Unpair while its key seals, once sealed, and the Unpair resolves after " +
     "the drop", async () => {
    const seal = holdSeal();
    const file = join(folder, "device.bin");
    const { pairing, outcome } = await ownPoll(file);
    await seal.asked;
    // Each unpaired draw, as the window asks one at every change: the steps landed by then.
    const drawn: string[][] = [];
    pairing.on("changed", () => {
      void pairing.view().then((view) => view.state === "unpaired" && drawn.push([...steps]));
    });
    const unpaired = pairing.unpair().then(() => [...steps]);
    // Everything not waiting on the seal has run by the next turn of the event loop.
    await new Promise((resolve) => setImmediate(resolve));
    seal.release();
    const dropped = ["owner devices/pair", `doors ${DEVICE_TOKEN_PATH}`, "keep device.bin",
                     "forget device.bin", "owner devices/revoke"];
    expect((await unpaired).slice(0, dropped.length)).toEqual(dropped);
    expect(drawn[0]).toContain("forget device.bin");
    expect(await outcome).toEqual(new PairingFailed("The pairing was cancelled."));
    await vi.waitFor(() => expect(steps).toContain(`doors ${DEVICE_CANCEL_PATH}`));
    expect(steps).toEqual([...dropped, `doors ${DEVICE_CANCEL_PATH}`]);
    expect(existsSync(file)).toBe(false);
    expect((await pairing.view()).state).toBe("unpaired");
  });

  it("is dropped by an Unpair during the helper's keep, and a Pair then asks after the drop",
     async () => {
    const helper = helperStore();
    let kept: (sealed: boolean) => void = () => undefined;
    let keeping: () => void = () => undefined;
    const keeps = new Promise<void>((resolve) => {
      keeping = resolve;
    });
    helper.store.keep = () => {
      keeping();
      return new Promise<boolean>((resolve) => {
        kept = resolve;
      });
    };
    const file = join(folder, "pairing.txt");
    const pairing = await Pairing.open(helper.store, account(), file);
    const first = pairing.pair();
    await helper.claimed;
    helper.answer(DEVICE);
    await keeps;
    const unpaired = pairing.unpair().then(() => [...steps]);
    helper.store.keep = async () => true;
    const second = pairing.pair();
    kept(true);
    await expect(first).rejects.toEqual(new PairingFailed("The pairing was cancelled."));
    expect(await unpaired).toContain("owner devices/revoke");
    await vi.waitFor(() => expect(helper.claims.count).toBe(2));
    expect(readFileSync(file, "utf8")).toBe(code(2));
    expect(steps).toEqual(["owner devices/pair", "helper cancel", "helper forget",
                           "owner devices/revoke", `doors ${DEVICE_CANCEL_PATH}`,
                           "owner devices/pair"]);
    pairing.cancel();
    helper.answer({ said: "the claim was cancelled, or another took its place" });
    await expect(second).rejects.toEqual(new PairingFailed("The pairing was cancelled."));
    await vi.waitFor(() => expect(steps.filter((step) => step === `doors ${DEVICE_CANCEL_PATH}`))
      .toHaveLength(2));
  });
});

describe("a kept file's writes", () => {
  it("land in the order asked: a forget and a keep asked while a keep seals land after it",
     async () => {
    const file = join(folder, "capacity.bin");
    const kept = new Kept(file);
    const seal = holdSeal();
    const first = kept.keep("3");
    await seal.asked;
    const off = kept.forget();
    const second = kept.keep("4");
    seal.release();
    expect(await first).toBe(true);
    await off;
    expect(await second).toBe(true);
    expect(steps).toEqual(["keep capacity.bin", "forget capacity.bin", "keep capacity.bin"]);
    expect(readFileSync(file, "utf8")).toBe("4");
  });

  it("keeps a keep asked behind a forget that failed", async () => {
    const file = join(folder, "capacity.bin");
    const kept = new Kept(file);
    record.rmFails = true;
    const off = kept.forget();
    const on = kept.keep("3");
    await expect(off).rejects.toThrow("the disk did not answer");
    expect(await on).toBe(true);
    expect(readFileSync(file, "utf8")).toBe("3");
  });
});

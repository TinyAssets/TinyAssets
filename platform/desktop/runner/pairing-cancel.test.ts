/**
 * The app's cancel of a pairing the protected install's helper claims (`app/pairing.ts`
 * `pair`, `#claimCancelled`), in Node with Electron's network and shell stood in: the helper
 * claims on its own connection, so the user's cancel can cross a poll it already sent. The app
 * waits for the helper's answer before it ends the pairing at the doors, the code shown no
 * more; a device the helper got that way is dropped in Unpair's order reversed, the helper
 * forgetting it before the owner's object revokes it, and each step of a drop that fails is
 * said apart. A cancel before the claim starts starts none
 * (`untangle-2026-11/pairing-claim-retry.md` decision 3).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEVICE_CANCEL_PATH } from "../../contract/src/device.ts";
import { ORIGIN } from "../../contract/src/identity.ts";

/** Each step the doors, the owner and the helper saw, in order. */
const steps: string[] = [];
/** The owner's browser as the app opens it on the code: at once, unless a test holds it. */
const browser = { opened: async (): Promise<void> => undefined };
vi.mock("electron", () => ({
  net: {
    fetch: async (url: string) => {
      steps.push(`doors ${new URL(url).pathname}`);
      return Response.json({});
    },
  },
  shell: { openExternal: () => browser.opened() },
  powerMonitor: { on: () => undefined },
}));

const { Pairing, PairingFailed } = await import("../app/pairing.ts");
type Store = Parameters<typeof Pairing.open>[0];
type Owner = Parameters<typeof Pairing.open>[1];
type Answer = Awaited<ReturnType<NonNullable<Store["claim"]>>>;

const DEVICE = { device_key: "", device_id: "a".repeat(16), name: "Desk", claimed_at: 1 };
let folder = "";

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "ta-pairing-cancel-"));
  steps.length = 0;
  browser.opened = async () => undefined;
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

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
    link: () => {
      throw new Error("no link is opened here");
    },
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
 * The owner's account as the app reads it: a pairing asked, a device revoked, or its revoke
 * failing as an unreachable account's does.
 */
function account(revoke: "taken" | "unreached" = "taken"): Owner {
  return {
    signedIn: true,
    signIns: 1,
    read: async (path: string) => {
      steps.push(`owner ${path}`);
      if (path === "devices/revoke" && revoke === "unreached") {
        throw new Error("TinyAssets could not be reached");
      }
      return path === "devices/pair"
        ? { device_code: "code", user_code: "BBBB-BBBB", interval: 5,
            verification_uri: `${ORIGIN}/app#devices`,
            verification_uri_complete: `${ORIGIN}/app#devices/BBBB-BBBB` }
        : {};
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
      "The pairing was cancelled, but the protected copy did not forget the computer it had " +
      "paired (the protected copy's helper did not answer), so it may say the computer was " +
      "removed."));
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

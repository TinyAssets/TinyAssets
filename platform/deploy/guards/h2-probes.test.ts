/**
 * H2's run (`h2-probes.ts` `main`) over a fake account whose doors' host is unreachable, so the
 * first probe throws: every key it minted before a failure is revoked, a key it could not
 * revoke sets exit code 1 while what failed first still ends the run, and a mint that fails
 * after the first leaves no key it minted live.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { DARK } from "../../ci/fixtures";
import type { OperatorMessage } from "../../contract/src/operator-message";
import { main } from "../h2-probes";
import { type Answering, probeAccount } from "./probe-account";

const A = "user_01JQ8ZK6M4V0E5T7R2N9X3B1CD";
const B = "user_01JQ8ZK6M4V0E5T7R2N9X3B1CE";
const CONTROL = JSON.stringify({ ...DARK, outside: "on", canary: [A, B] });

/** The doors as they answer each op, but `refusing` the messages it picks. */
const doors = (refusing: (message: OperatorMessage, asked: number) => boolean): Answering => {
  let asked = 0;
  return (message) => refusing(message, ++asked)
    ? { refused: { code: "refused", message: `${message.op} refused` } }
    : { result: message.op === "canary.key"
      ? { key_id: message.args["key_id"], created_at: 1, retired: 0 }
      : { key_id: message.args["key_id"], revoked_at_ms: 1 } };
};

/** Each op asked, with its owner and key id. */
const asks = (asked: readonly OperatorMessage[]) =>
  asked.map((each) => [each.op, each.owner, each.args["key_id"]]);

describe("H2's run", () => {
  afterEach(() => {
    process.exitCode = undefined;
    vi.restoreAllMocks();
  });
  const quiet = () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    return vi.spyOn(console, "error").mockImplementation(() => undefined);
  };

  it("revokes every key it minted when a probe throws, and the probe's failure ends it",
     async () => {
    quiet();
    const { asked, world } = probeAccount(doors(() => false), CONTROL);
    await expect(main(world)).rejects.toThrow("fetch failed");
    const minted = asked.slice(0, 3).map((each) => each.args["key_id"]);
    expect(asks(asked)).toEqual([
      ["canary.key", A, minted[0]], ["canary.key", A, minted[1]], ["canary.key", B, minted[2]],
      ["canary.revoke", A, minted[0]], ["canary.revoke", A, minted[1]],
      ["canary.revoke", B, minted[2]]]);
    expect(process.exitCode).toBeUndefined();
  });

  it("sets exit code 1 for a key it could not revoke, still revoking the rest, and the " +
     "probe's failure still ends it", async () => {
    const errors = quiet();
    const { asked, world } = probeAccount(
      doors((message, n) => message.op === "canary.revoke" && n === 5), CONTROL);
    await expect(main(world)).rejects.toThrow("fetch failed");
    const reader = asked[1]!.args["key_id"];
    expect(asks(asked).map(([op]) => op)).toEqual(
      ["canary.key", "canary.key", "canary.key", "canary.revoke", "canary.revoke",
       "canary.revoke"]);
    expect(process.exitCode).toBe(1);
    expect(errors.mock.calls.map(([line]) => String(line))).toEqual([
      `H2 left its key ${reader} live (the doors refused canary.revoke (refused): ` +
      "canary.revoke refused): the owner's next probe key mint retires it an hour old"]);
  });

  it("revokes the first key when a later mint fails, and the mint's failure ends it",
     async () => {
    quiet();
    const { asked, world } = probeAccount(doors((message, n) => n === 2), CONTROL);
    await expect(main(world)).rejects.toThrow("the doors refused canary.key (refused)");
    const first = asked[0]!.args["key_id"];
    expect(asks(asked)).toEqual([["canary.key", A, first], ["canary.key", A, asked[1]!
      .args["key_id"]], ["canary.revoke", A, first]]);
    expect(process.exitCode).toBeUndefined();
  });

  it("mints nothing unless the control record admits owners and names two canary owners",
     async () => {
    for (const control of [JSON.stringify(DARK),
                           JSON.stringify({ ...DARK, outside: "on", canary: [A] }), null]) {
      const { asked, world } = probeAccount(doors(() => false), control);
      await expect(main(world)).rejects.toThrow("H2 runs as the control record's first two " +
                                                "canary owners");
      expect(asked).toEqual([]);
    }
  });
});

/**
 * The starter over an owner's `agent.json` from before #5933 renamed the capabilities
 * (`RENAMED_CAPABILITIES`): a renamed scope is the same consent, so the update installs over an
 * unedited file, takes back the proposal starter 15 made of it, offers beside an edited one, and
 * proposes a scope truly added; and a door that reads an agent after a deploy waits for the
 * due pass rather than read the old file. Each owner here is set back to the stored state the
 * deploy met: the starter's old file at `agent.json`, reconciled one version back. A copy the
 * owner changes as the pass takes it back is told as it then stands (`canary-move-limits.md`).
 * Goes with the table (`untangle-2026-11/old-names.md`).
 */
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { sqlIn } from "../../ci/workerd";
import { contentIdOf } from "../../contract/src/content";
import { OWNER } from "../src/authority";
import type { Files } from "../src/files";
import type { Write } from "../src/gate";
import type { OwnerDO } from "../src/owner-do";
import { PLACE_WAITING } from "../src/runs";
import { Starter } from "../src/starter";
import { carried, NEWER, starterPackage } from "../src/starter-package";
import { atClock, storesOn, text } from "./support";
import {
  AGENTS, agentJson, file, notices, pass, readText, receipts, type Rig, SEED, settledOwner,
  versionOf,
} from "./starter-support";

const JSON_PATH = `${AGENTS}/agent.json`;
const NEW = carried().files.find((each) => each.path === JSON_PATH)!.text;
const OLD = agentJson(["read_graph", "write_graph", "propose_policy", "read_files",
                       "write_files", "converse", "run_graph"]);

/** Write `content` at `path` as the owner, over what is there or as a new file. */
async function put(r: Rig, path: string, content: string): Promise<void> {
  const { entry } = await r.stub.fileStat(r.bind(null), { path });
  await r.stub.fileWrite(r.session(null), { path, expected_etag: entry?.etag ?? "",
                                            content: text(content) });
}

/**
 * `r`'s owner as the deploy met it, reconciled one version back: the starter installed `old`
 * at `agent.json`, which holds `held` (the owner's edit, or `old` itself). With `copy`, starter
 * 15's pass as #5933 shipped it ran too: the old file read as no scopes, so its new
 * `agent.json` was proposed beside it, and that copy now holds `copy`. Every file is written
 * first: a file door waits for a due pass, which setting the version back makes.
 */
async function deployMet(r: Rig, { old = OLD, held = old, copy }:
                         { old?: string; held?: string; copy?: string } = {}): Promise<void> {
  await put(r, JSON_PATH, held);
  if (copy !== undefined) {
    await put(r, `${JSON_PATH}${NEWER}`, copy);
  }
  await sqlIn(r.stub, "UPDATE starter_receipts SET version = ?, state = ?, installed = ?, " +
    "offered = ? WHERE path = ?", SEED - 1, copy === undefined ? "installed" : "proposed",
              contentIdOf(text(old)), copy === undefined ? null : contentIdOf(text(NEW)),
              JSON_PATH);
  await sqlIn(r.stub, "UPDATE starter_state SET version = ?", SEED - 1);
}

describe("an agent.json from before the rename", () => {
  it("left proposed by starter 15 is installed by 16, its copy taken back, with one notice",
     async () => {
    const r = await settledOwner();
    await deployMet(r, { copy: NEW });
    await pass(r, carried());
    expect(await readText(r, JSON_PATH)).toBe(NEW);
    expect(await readText(r, `${JSON_PATH}${NEWER}`)).toBeNull();
    expect((await receipts(r))[JSON_PATH]).toMatchObject({
      state: "installed", version: SEED, installed: contentIdOf(text(NEW)), offered: null });
    const applied = await notices(r, "starter_applied");
    expect(applied).toEqual([`A TinyAssets update (version ${SEED}) installed what it had ` +
      `proposed for ${JSON_PATH}: it no longer widens what your agent may do (its scopes were ` +
      `renamed), so the ${NEWER} copy is gone. Your earlier file is in its history ` +
      "(file_restore)."]);
    expect(await notices(r, "starter_withdrawn")).toEqual([]);
    expect(await notices(r, "starter_proposal")).toEqual([]);
  });

  it("left proposed, its copy changed by the owner: installed, the copy theirs and kept, " +
     "and the owner told so", async () => {
    const r = await settledOwner();
    const mine = agentJson(["read_files"]);
    await deployMet(r, { copy: mine });
    await pass(r, carried());
    expect(await readText(r, JSON_PATH)).toBe(NEW);
    expect(await readText(r, `${JSON_PATH}${NEWER}`)).toBe(mine);
    expect((await receipts(r))[JSON_PATH]).toMatchObject({ state: "installed", offered: null });
    expect(await notices(r, "starter_applied")).toEqual([`A TinyAssets update (version ${
      SEED}) installed what it had proposed for ${JSON_PATH} (your changed copy is kept beside ` +
      `it as ${NEWER}): it no longer widens what your agent may do (its scopes were renamed). ` +
      "Your earlier file is in its history (file_restore)."]);
  });

  it("unedited, reached by 16 directly: installed, nothing proposed", async () => {
    const r = await settledOwner();
    await deployMet(r);
    await pass(r, carried());
    expect(await readText(r, JSON_PATH)).toBe(NEW);
    expect(await readText(r, `${JSON_PATH}${NEWER}`)).toBeNull();
    expect(await notices(r, "starter_proposal")).toEqual([]);
  });

  it("edited by the owner: never overwritten, the new one offered beside it", async () => {
    const r = await settledOwner();
    const mine = agentJson(["read_graph", "write_graph", "propose_policy", "read_files",
                            "write_files", "converse", "run_graph"], "codex");
    await deployMet(r, { held: mine });
    await pass(r, carried());
    expect(await readText(r, JSON_PATH)).toBe(mine);
    expect(await readText(r, `${JSON_PATH}${NEWER}`)).toBe(NEW);
    expect((await receipts(r))[JSON_PATH]).toMatchObject({ state: "edited" });
    expect(await notices(r, "starter_update")).toHaveLength(1);
    expect(await notices(r, "starter_proposal")).toEqual([]);
  });

  it("holding fewer scopes: the ones truly added are still a proposal", async () => {
    const r = await settledOwner();
    const narrow = agentJson(["read_graph", "read_files"]);
    await deployMet(r, { old: narrow });
    await pass(r, carried());
    expect(await readText(r, JSON_PATH)).toBe(narrow);
    expect(await readText(r, `${JSON_PATH}${NEWER}`)).toBe(NEW);
    expect((await receipts(r))[JSON_PATH]).toMatchObject({ state: "proposed" });
    const [proposal] = await notices(r, "starter_proposal");
    expect(proposal).toContain(`${JSON_PATH}: agent.json adds the scopes write_collections, ` +
      "propose_policy, write_files, converse, run_agents.");
  });

  it("is updated before a converse right after the deploy reads it, the lane not yet run",
     async () => {
    const r = await settledOwner();
    await deployMet(r);
    // No source is connected, so the run itself waits for one; it is never refused for the
    // old file.
    const run = await r.stub.agentSubmit(r.bind(null), { message: "hi",
                                                         client_send_id: "after-deploy" });
    expect(run).toMatchObject({ agent: "main", state: "waiting", code: PLACE_WAITING });
    expect(await readText(r, JSON_PATH)).toBe(NEW);
    expect(await versionOf(r)).toBe(SEED);
  });
});

describe("a proposal's copy the owner changes as the pass takes it back", () => {
  const HELPER = "/workspace/agents/helper/agent.json";
  const COPY = `${JSON_PATH}${NEWER}`;

  /**
   * `r`'s owner as the deploy met it (`deployMet`), with a second agent's `agent.json` left
   * proposed by starter 15 the same way: its copy beside it holds the new text.
   */
  async function twoMet(r: Rig): Promise<void> {
    await r.stub.fileMkdir(r.session(null), { path: "/workspace/agents/helper",
                                              expected_etag: null });
    await put(r, HELPER, OLD);
    await put(r, `${HELPER}${NEWER}`, NEW);
    await deployMet(r, { copy: NEW });
    await sqlIn(r.stub, "INSERT INTO starter_receipts (path, version, class, state, installed, " +
      "offered) VALUES (?, ?, 'managed', 'proposed', ?, ?)", HELPER, SEED - 1,
                contentIdOf(text(OLD)), contentIdOf(text(NEW)));
  }

  /**
   * One pass of the carried package and the helper's `agent.json` over `r`'s object, the owner
   * changing main's copy (`change`) once the pass has read it, before the pass removes it.
   */
  async function passChanging(r: Rig, change: (files: Files, write: Write) => Promise<void>) {
    const pkg = starterPackage({ ...carried(), files: [...carried().files, file(HELPER, NEW)] });
    const now = Date.now() / 1000;
    await atClock(now, () => runInDurableObject(r.stub, async (_instance: OwnerDO, state) => {
      const { gate, files, notices: told } = storesOn(state);
      let read = false;
      let owed: typeof change | null = change;
      const watched = new Proxy(files, { get: (target, key) => {
        if (key === "open") {
          return (path: string) => {
            read ||= path === COPY;
            return target.open(path);
          };
        }
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      } });
      const write: Write = async (unit) => {
        const done = await gate.write(unit);
        if (read && owed !== null) {
          const once = owed;
          owed = null;
          await once(files, gate.write);
        }
        return done;
      };
      await new Starter({ storage: gate.storage, files: watched, write, admitted: () => true,
                          ready: () => true,
                          notice: (type, detail) => told.add(type, detail, now) }, pkg).run(now);
    }));
  }

  const etagOf = (files: Files, write: Write) => write(() => files.stat(COPY)!.etag);

  it("names a copy rewritten after the pass read it kept, and says the other one is gone",
     async () => {
    const r = await settledOwner();
    await twoMet(r);
    const mine = agentJson(["read_files"]);
    await passChanging(r, async (files, write) => {
      await files.write(COPY, text(mine), { expected: await etagOf(files, write),
                                            writer: OWNER });
    });
    expect([await readText(r, JSON_PATH), await readText(r, HELPER)]).toEqual([NEW, NEW]);
    expect([await readText(r, COPY), await readText(r, `${HELPER}${NEWER}`)])
      .toEqual([mine, null]);
    expect(await notices(r, "starter_applied")).toEqual([`A TinyAssets update (version ${
      SEED}) installed what it had proposed for ${JSON_PATH} (your changed copy is kept beside ` +
      `it as ${NEWER}), ${HELPER}: it no longer widens what your agent may do (its scopes were ` +
      `renamed), so the ${NEWER} copy beside ${HELPER} is gone. Your earlier files are in ` +
      "their history (file_restore)."]);
  });

  it("never names a copy deleted after the pass read it kept: it is gone, and not named",
     async () => {
    const r = await settledOwner();
    await twoMet(r);
    await passChanging(r, async (files, write) => {
      const expected = await etagOf(files, write);
      await write(() => files.remove(COPY, { expected, recursive: false, writer: OWNER }));
    });
    expect([await readText(r, JSON_PATH), await readText(r, HELPER)]).toEqual([NEW, NEW]);
    expect([await readText(r, COPY), await readText(r, `${HELPER}${NEWER}`)])
      .toEqual([null, null]);
    expect(await notices(r, "starter_applied")).toEqual([`A TinyAssets update (version ${
      SEED}) installed what it had proposed for ${HELPER}: it no longer widens what your agent ` +
      `may do (its scopes were renamed), so the ${NEWER} copy is gone. Your earlier file is in ` +
      "its history (file_restore)."]);
  });
});

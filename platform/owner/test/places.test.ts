/**
 * The owner policy's `places` table (ADR-040 decision 3; `untangle-2026-11/place-shapes.md`):
 * its check, an agent's proposal of it, and what stays with an agent's name and what goes
 * with its agent when the agent's `agent.json` does.
 */
import { describe, expect, it } from "vitest";

import {
  DEFAULT_POLICY_JSON, edited, type PlacesPolicy, type PolicyDocument, validate,
} from "../../contract/src/policy-document";
import { SANDBOX_NOT_LAST } from "../../contract/src/placement";
import { AGENTS_DIR } from "../../contract/src/paths";
import type { Binding } from "../../contract/src/binding";
import { rig, type Rig } from "./ledger-support";
import { signinRecord } from "./support";

const KEY = `c${"1".repeat(24)}`;

function document(places: unknown): unknown {
  return { ...JSON.parse(DEFAULT_POLICY_JSON) as object, places };
}

/** What `validate` refuses `value` with. */
function refused(value: unknown): string {
  try {
    validate(value);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("the document was accepted");
}

/** Each place a list of places is in the table, holding `list`. */
function placed(list: readonly string[]): PlacesPolicy[] {
  return [{ order: { attended: list } as never }, { order: { unattended_due: list } as never },
          { agents: { research: { places: list as never } } }, { default_places: list as never }];
}

describe("the places table", () => {
  it("keeps the sandbox last in every list of places, in any order of the rest, or leaves it " +
     "out", () => {
    for (const list of [["sandbox"], ["device", "sandbox"], ["device"], ["main_push", "device"],
                        ["device", "main_pull", "main_push", "sandbox"]]) {
      for (const places of placed(list)) {
        expect(validate(document(places)).places).toEqual(places);
      }
    }
    for (const list of [["sandbox", "device"], ["device", "sandbox", "main_push"]]) {
      for (const places of placed(list)) {
        expect(refused(document(places))).toBe(SANDBOX_NOT_LAST);
      }
    }
  });

  it("refuses a list of places that is empty, names one twice or names none of the kinds",
     () => {
    for (const list of [[], ["device", "device"], ["laptop"], ["Device"]]) {
      for (const places of placed(list)) {
        expect(refused(document(places))).toMatch(/^invalid places policy: a list of places/);
      }
    }
  });

  it("is keyed by agents' names: a pin is a source and, for a key, its connection; the " +
     "fallbacks are booleans and agents' names", () => {
    const places = { order: { attended: ["main_push", "device"], warm_first: false },
                     sources: { research: { source: "openai", connection: KEY },
                                coder: { source: "codex" } },
                     metered: { fallback: false, fallback_agents: ["coder"] } };
    expect(validate(document(places)).places).toEqual(places);
    for (const wrong of [
      { agents: { "no name": { places: ["device"] } } },
      { agents: { research: { places: ["device"], order: [] } } },
      { sources: { research: { source: "openai", connection: "c1" } } },
      { sources: { research: { connection: KEY } } },
      { sources: { "a b": { source: "codex" } } },
      { metered: { fallback: "yes" } },
      { metered: { fallback_agents: ["coder", "coder"] } },
      { metered: { fallback_agents: ["no name"] } },
      { order: { attended: ["device"], warm_first: 1 } },
      { order: { sometimes: ["device"] } },
      { elsewhere: {} },
    ]) {
      expect(refused(document(wrong)), JSON.stringify(wrong))
        .toMatch(/^invalid places policy: /);
    }
  });

  it("takes an agent's proposal of a list of places whole, and of a fallback agent by name",
     () => {
    const base = validate(JSON.parse(DEFAULT_POLICY_JSON));
    const once = edited(base, { set: { places: { agents: { research: { places: ["device"] } },
                                                 order: { attended: ["device", "sandbox"] } } },
                                add: { places: { metered: { fallback_agents: ["coder"] } } } });
    expect(once.places).toEqual({ agents: { research: { places: ["device"] } },
                                  order: { attended: ["device", "sandbox"] },
                                  metered: { fallback_agents: ["coder"] } });
    const twice = edited(once, { set: { places: { agents: { research: {
                                   places: ["main_push", "device"] } } } },
                                 remove: { places: { metered: { fallback_agents: ["coder"] } } },
                                 add: { places: { metered: { fallback_agents: ["writer"] } } } });
    expect(twice.places).toMatchObject({ agents: { research: { places: ["main_push", "device"] } },
                                         metered: { fallback_agents: ["writer"] } });
    // The sandbox's place is checked on a proposal as on any write.
    expect(() => edited(base, { set: { places: { default_places: ["sandbox", "device"] } } }))
      .toThrow(SANDBOX_NOT_LAST);
    // No other list is set whole: the fallback agents are added and removed by name.
    expect(() => edited(base, { set: { places: { metered: { fallback_agents: ["coder"] } } } }))
      .toThrow(/^invalid policy change/);
  });
});

/** The owner's binding, its session's, with only Claude Code's sign-in switched on. */
function owner(r: Rig): Binding {
  return { ...r.session(null), control: signinRecord(["claude-code"]) };
}

async function places(r: Rig): Promise<PlacesPolicy | undefined> {
  return ((await r.stub.policyRead(r.bind(null))).policy as PolicyDocument).places;
}

async function details(r: Rig, type: string): Promise<string[]> {
  return (await r.stub.noticeList(r.bind(null))).notices
    .filter((notice) => notice.type === type).map((notice) => notice.detail);
}

async function agent(r: Rig, name: string): Promise<void> {
  await r.stub.fileMkdir(owner(r), { path: `${AGENTS_DIR}/${name}`, expected_etag: null });
  await r.stub.fileWrite(owner(r), { path: `${AGENTS_DIR}/${name}/agent.json`,
                                     expected_etag: "",
                                     content: JSON.stringify({ engine: "auto", scopes: [] }) });
}

async function etag(r: Rig, path: string): Promise<string> {
  return (await r.stub.fileStat(owner(r), { path })).entry!.etag;
}

const PLACES = Object.freeze({
  agents: { research: { places: ["device"] }, coder: { places: ["main_push", "device"] } },
  sources: { research: { source: "openai", connection: KEY }, coder: { source: "codex" },
             writer: { source: "claude-code" } },
  metered: { fallback_agents: ["research", "coder"] },
});

async function rigged(): Promise<Rig> {
  const r = await rig();
  for (const name of ["research", "coder", "writer"]) {
    await agent(r, name);
  }
  const { generation, policy } = await r.stub.policyRead(owner(r));
  await r.stub.policyWrite(owner(r), { expected_generation: generation,
                                       policy: { ...policy, places: PLACES } as never });
  return r;
}

describe("an agent's name in the places table", () => {
  it("keeps its restrictions and loses its grants when its agent.json is deleted, and the " +
     "owner is told what went and what stays", async () => {
    const r = await rigged();
    const before = (await r.stub.policyRead(r.bind(null))).generation;
    await r.stub.fileRemove(owner(r), { path: `${AGENTS_DIR}/research/agent.json`,
                                        expected_etag: null, recursive: false });
    expect(await places(r)).toEqual({ agents: PLACES.agents,
                                      sources: { coder: { source: "codex" },
                                                 writer: { source: "claude-code" } },
                                      metered: { fallback_agents: ["coder"] } });
    expect((await r.stub.policyRead(r.bind(null))).generation).toBe(before + 1);
    expect((await r.table("policy_receipts")).filter((row) => row["session_id"] ===
      "agent_gone").map((row) => [row["kind"], row["generation"]]))
      .toEqual([["write", before + 1]]);
    expect(await details(r, "agent_gone")).toEqual([
      "Your research agent is gone (deleted or renamed away): its pin to your OpenAI API key " +
      "and its use of a key whenever no plan can take its run went with it. Its places " +
      "(device) stay on the name."]);
    // A recreated agent of the name is still device-only, and holds no grant.
    await r.stub.fileWrite(owner(r), { path: `${AGENTS_DIR}/research/agent.json`,
                                       expected_etag: "",
                                       content: JSON.stringify({ engine: "pi", scopes: [] }) });
    expect(await places(r)).toEqual({ agents: PLACES.agents,
                                      sources: { coder: { source: "codex" },
                                                 writer: { source: "claude-code" } },
                                      metered: { fallback_agents: ["coder"] } });
  });

  it("loses them on a rename away too, a pin to a plan the sandbox does not run staying with " +
     "the name, and one to a plan it runs going as a grant does", async () => {
    const r = await rigged();
    await r.stub.fileRename(owner(r), { from: `${AGENTS_DIR}/coder`,
                                        to: `${AGENTS_DIR}/coder-old`,
                                        expected_etag: await etag(r, `${AGENTS_DIR}/coder`),
                                        replace: false });
    await r.stub.fileRemove(owner(r), { path: `${AGENTS_DIR}/writer/agent.json`,
                                        expected_etag: null, recursive: false });
    expect(await places(r)).toEqual({
      agents: PLACES.agents,
      sources: { research: { source: "openai", connection: KEY }, coder: { source: "codex" } },
      metered: { fallback_agents: ["research"] } });
    expect(await details(r, "agent_gone")).toEqual([
      "Your writer agent is gone (deleted or renamed away): its pin to your Claude plan went " +
      "with it.",
      "Your coder agent is gone (deleted or renamed away): its use of a key whenever no plan " +
      "can take its run went with it. Its pin to your ChatGPT plan, which TinyAssets' sandbox " +
      "does not run, stays on the name. Its places (main_push, device) stay on the name."]);
  });

  it("clears a pin to a plan the sandbox runs by its record's verdict, though the operator's " +
     "switch for it is off", async () => {
    const r = await rigged();
    const off = { ...r.session(null), control: signinRecord([]) };
    await r.stub.fileRemove(off, { path: `${AGENTS_DIR}/writer/agent.json`, expected_etag: null,
                                   recursive: false });
    expect((await places(r))?.sources).toEqual({ research: { source: "openai", connection: KEY },
                                                coder: { source: "codex" } });
  });

  it("clears a pin to a plan whose record leaves the sandbox unclear once the operator's " +
     "switch turns it on there", async () => {
    const r = await rigged();
    const on = { ...r.session(null), control: signinRecord(["claude-code", "codex"]) };
    await r.stub.fileRename(on, { from: `${AGENTS_DIR}/coder`, to: `${AGENTS_DIR}/coder-old`,
                                  expected_etag: await etag(r, `${AGENTS_DIR}/coder`),
                                  replace: false });
    expect((await places(r))?.sources).toEqual({ research: { source: "openai", connection: KEY },
                                                writer: { source: "claude-code" } });
    expect(await details(r, "agent_gone")).toEqual([
      "Your coder agent is gone (deleted or renamed away): its pin to your ChatGPT plan and " +
      "its use of a key whenever no plan can take its run went with it. Its places " +
      "(main_push, device) stay on the name."]);
  });

  it("keeps everything while its agent.json is only written over, and tells nothing of a name " +
     "the table holds nothing for", async () => {
    const r = await rigged();
    const { generation } = await r.stub.policyRead(r.bind(null));
    const path = `${AGENTS_DIR}/research/agent.json`;
    await r.stub.fileWrite(owner(r), { path, expected_etag: await etag(r, path),
                                       content: JSON.stringify({ engine: "pi", scopes: [] }) });
    await agent(r, "other");
    await r.stub.fileRemove(owner(r), { path: `${AGENTS_DIR}/other/agent.json`,
                                        expected_etag: null, recursive: false });
    expect([(await r.stub.policyRead(r.bind(null))).generation, await places(r)])
      .toEqual([generation, PLACES]);
    expect(await details(r, "agent_gone")).toEqual([]);
  });
});

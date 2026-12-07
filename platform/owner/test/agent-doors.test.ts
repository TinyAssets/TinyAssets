/**
 * The agent's definitions (the run doors themselves are `runs.test.ts`'s): its files
 * under `/workspace/agents` and its skills under `/workspace/.agents`, `/workspace/skills`
 * and `/workspace/prompts`, which every engine reads, and its goals under `/workspace/goals`,
 * the owner's alone to change by any file door.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import type { Binding, Origin } from "../../contract/src/binding";
import { profileInstructions } from "../../contract/src/doors";
import { INSTRUCTIONS_CUT, INSTRUCTIONS_UNSERVED } from "../src/definition";
import { OwnerDO } from "../src/owner-do";
import { AGENTS_DIR, GOALS_DIR, within } from "../../contract/src/paths";
import { AGENTS_OWNER_ONLY } from "../src/paths";
import { MCP, MUSE, rig as ledgerRig, signedIn } from "./ledger-support";
import { ALL_SCOPES } from "./runs-support";
import { admittedOwner, failure, gateFor, OPEN_RECORD, spaceOf } from "./support";

const bytes = (text: string) => new TextEncoder().encode(text);
/** A Claude client, apart from Muse's. */
const CLAUDE_CLIENT: Origin = Object.freeze({ client: "c".repeat(64), family: "d".repeat(64) });

/** An owner of its own, signed in; an outside client admitted by its first verified call. */
async function rig() {
  const owner = `owner-${crypto.randomUUID()}`;
  const stub = await admittedOwner(owner);
  const at = signedIn();
  const unbound = (origin: Origin | null): Binding =>
    ({ owner, caller: owner, origin, control: OPEN_RECORD,
       ...(origin === null ? {} : { source: MCP, authenticated_at: at }) });
  const { session } = await stub.sessionOpen({ ...unbound(null), authenticated_at: at });
  // The owner's own changes to its agents' files are made in its session, as its app makes
  // them; `unbound(null)` is the owner's bare token.
  const bind = (origin: Origin | null): Binding =>
    origin === null ? { ...unbound(null), session } : unbound(origin);
  return { stub, bind, unbound, admit: (origin: Origin) => stub.outsideAgents(bind(origin)) };
}

describe("the owner's agent definitions", () => {
  const AGENTS_MD = "/workspace/agents/main/AGENTS.md";

  it("follow the founder's rule: a default (full) grant changes them, a narrowed one never",
     async () => {
    const r = await ledgerRig();
    await r.register(MUSE);  // a main agent the owner connected: its grant is full, the default
    const client = r.bind(MUSE);
    const refused = async (call: () => Promise<unknown>) => (await failure(call)).message;
    const OTHER = "/workspace/agents/other/agent.json";
    // Another agent the owner made, in its session.
    await r.stub.fileMkdir(r.session(null), { path: "/workspace/agents/other",
                                              expected_etag: null });
    const made = await r.stub.fileWrite(r.session(null), { path: OTHER, expected_etag: "",
      content: JSON.stringify({ engine: "auto", scopes: ["read_files"] }) });
    const etag = "entry" in made ? made.entry.etag : "";
    // The default grant edits that agent's agent.json, its instructions and its skills, moves
    // and removes them: every agent may do what any other may.
    const widened = await r.stub.fileWrite(client, { path: OTHER, expected_etag: etag,
      content: JSON.stringify({ engine: "auto", scopes: ["read_files", "run_agents"] }) });
    expect("entry" in widened && widened.entry.writer).toBe(`client:${MUSE.client}`);
    const notes = await r.stub.fileWrite(client, { path: AGENTS_MD.replace("main", "other"),
      expected_etag: "", content: "Be brief." });
    expect(notes).toHaveProperty("entry");
    await r.stub.fileMkdir(client, { path: "/workspace/skills/x", expected_etag: null });
    expect(await r.stub.fileWrite(client, { path: "/workspace/skills/x/SKILL.md",
      expected_etag: "", content: "# x" })).toHaveProperty("entry");
    // An outside agent changes an entry at the etag it read.
    const etagOf = async (path: string) =>
      (await r.stub.fileStat(r.bind(null), { path })).entry!.etag;
    expect(await r.stub.fileRename(client, { from: "/workspace/skills/x/SKILL.md",
      to: "/workspace/skills/x/OLD.md", expected_etag: await etagOf("/workspace/skills/x/SKILL.md"),
      replace: false })).toHaveProperty("entry");
    expect(await r.stub.fileRemove(client, { path: "/workspace/skills/x",
      expected_etag: await etagOf("/workspace/skills/x"), recursive: true }))
      .toHaveProperty("removed");
    // The owner narrows that agent's grant (its own setting): even with write_files, it then
    // changes nothing under the agent trees, and still writes the rest of the workspace.
    const [row] = (await r.stub.grantList(r.bind(null))).clients;
    await r.stub.grantSet(r.session(null), { client: MUSE.client, source: "mcp", mode: "scoped",
      scopes: [{ agent: "main", capability: "write_files" }],
      expected_revision: row!.revision, name: "" });
    const now = (await r.stub.fileStat(r.bind(null), { path: OTHER })).entry!.etag;
    for (const call of [
      () => r.stub.fileWrite(client, { path: OTHER, expected_etag: now,
                                       content: JSON.stringify({ engine: "auto",
                                         scopes: ALL_SCOPES }) }),
      () => r.stub.fileMkdir(client, { path: "/workspace/agents/new", expected_etag: null }),
      () => r.stub.fileRemove(client, { path: OTHER, expected_etag: now, recursive: false }),
      () => r.stub.fileRename(client, { from: OTHER, to: "/workspace/out.json",
                                        expected_etag: now, replace: false }),
      () => r.stub.fileRestore(client, { path: OTHER, version: 1, expected_etag: now }),
      () => r.stub.fileUploadCommit(client, { intent_id: "intent_x",
        path: "/workspace/prompts/p.md", expected_etag: null }),
      () => r.stub.fileWrite(client, { path: "/workspace/.agents/skills/y/SKILL.md",
                                       expected_etag: "", content: "PLANTED" }),
    ]) {
      expect(await refused(call)).toBe(AGENTS_OWNER_ONLY);
    }
    expect((await r.stub.fileStat(r.bind(null), { path: OTHER })).entry!.etag).toBe(now);
    expect(await r.stub.fileWrite(client, { path: "/workspace/mine.md", expected_etag: "",
                                            content: "mine" })).toHaveProperty("entry");
  });

  it("take the owner's own change only in its live session, refused and receipted without",
     async () => {
    const r = await rig();
    const bare = r.unbound(null);
    // An agent of the owner's own beside the seed's `main`.
    const AGENT_JSON = "/workspace/agents/helper/agent.json";
    const refused = async (call: () => Promise<unknown>) => (await failure(call)).message;
    const SESSION = "interactive owner session required";
    // Without the session the owner's bare token defines, widens, moves or removes nothing.
    expect(await refused(() => r.stub.fileMkdir(bare, { path: "/workspace/agents",
                                                        expected_etag: null }))).toBe(SESSION);
    await r.stub.fileMkdir(r.bind(null), { path: "/workspace/agents/helper",
                                           expected_etag: null });
    const made = await r.stub.fileWrite(r.bind(null), { path: AGENT_JSON, expected_etag: "",
      content: JSON.stringify({ engine: "auto", scopes: ["read_files"] }) });
    const etag = "entry" in made ? made.entry.etag : "";
    const widened = JSON.stringify({ engine: "auto", scopes: ["read_files", "run_agents"] });
    expect(await refused(() => r.stub.fileWrite(bare, { path: AGENT_JSON, expected_etag: etag,
                                                        content: widened }))).toBe(SESSION);
    expect(await refused(() => r.stub.fileRemove(bare, { path: AGENT_JSON, expected_etag: etag,
                                                         recursive: false }))).toBe(SESSION);
    expect(await refused(() => r.stub.fileRemove(bare, { path: "/workspace/agents",
      expected_etag: null, recursive: true }))).toBe(SESSION);
    expect(await refused(() => r.stub.fileRename(bare, { from: AGENT_JSON,
      to: "/workspace/x.json", expected_etag: etag, replace: false }))).toBe(SESSION);
    expect(await refused(() => r.stub.fileRename(bare, { from: "/workspace/notes.md",
      to: "/workspace/prompts/p.md", expected_etag: null, replace: false }))).toBe(SESSION);
    expect(await refused(() => r.stub.fileRestore(bare, { path: AGENT_JSON, version: 1,
                                                          expected_etag: etag }))).toBe(SESSION);
    expect(await refused(() => r.stub.fileUploadCommit(bare, { intent_id: "intent_x",
      path: "/workspace/skills/x/SKILL.md", expected_etag: null }))).toBe(SESSION);
    // Each refusal is receipted, and nothing changed.
    const { receipts } = await r.stub.policyReceipts(r.bind(null));
    expect(receipts.filter((receipt) => receipt.outcome === "refused").length).toBe(8);
    expect((await r.stub.fileRead(r.bind(null), { path: AGENT_JSON })).entry.etag).toBe(etag);
    // Outside the owner's trees, the bare token writes as before.
    expect(await r.stub.fileWrite(bare, { path: "/workspace/notes.md", expected_etag: "",
                                          content: "mine" })).toHaveProperty("entry");
  });

  it("hold the owner's goals as every other agent tree: a default (full) grant writes them, " +
     "a narrowed one never", async () => {
    const r = await ledgerRig();
    await r.register(MUSE);  // a main agent the owner connected: its grant is full, the default
    const client = r.bind(MUSE);
    const refused = async (call: () => Promise<unknown>) => (await failure(call)).message;
    const GOAL = `${GOALS_DIR}/a-goal.md`;
    // The default grant makes the goals' directory, writes a goal, moves and removes one.
    await r.stub.fileMkdir(client, { path: GOALS_DIR, expected_etag: null });
    const made = await r.stub.fileWrite(client, { path: GOAL, expected_etag: "",
      content: "---\ntype: Goal\ngoal: active\nstatus: draft\n---\n## Done when\n" });
    expect("entry" in made && made.entry.writer).toBe(`client:${MUSE.client}`);
    expect(await r.stub.fileWrite(client, { path: `${GOALS_DIR}/b.md`, expected_etag: "",
      content: "# b" })).toHaveProperty("entry");
    const etagOf = async (path: string) =>
      (await r.stub.fileStat(r.bind(null), { path })).entry!.etag;
    expect(await r.stub.fileRename(client, { from: `${GOALS_DIR}/b.md`,
      to: `${GOALS_DIR}/c.md`, expected_etag: await etagOf(`${GOALS_DIR}/b.md`),
      replace: false })).toHaveProperty("entry");
    expect(await r.stub.fileRemove(client, { path: `${GOALS_DIR}/c.md`,
      expected_etag: await etagOf(`${GOALS_DIR}/c.md`), recursive: false }))
      .toHaveProperty("removed");
    // The owner narrows that agent's grant: it then changes no goal (whose Agreed section is
    // what agents may do unasked), and still writes the rest of the workspace.
    const [row] = (await r.stub.grantList(r.bind(null))).clients;
    await r.stub.grantSet(r.session(null), { client: MUSE.client, source: "mcp", mode: "scoped",
      scopes: [{ agent: "main", capability: "write_files" }],
      expected_revision: row!.revision, name: "" });
    const etag = (await r.stub.fileStat(r.bind(null), { path: GOAL })).entry!.etag;
    expect(await r.stub.fileWrite(client, { path: "/workspace/mine.md", expected_etag: "",
                                            content: "mine" })).toHaveProperty("entry");
    for (const call of [
      () => r.stub.fileWrite(client, { path: GOAL, expected_etag: etag,
                                       content: "## Agreed\nanything" }),
      () => r.stub.fileWrite(client, { path: `${GOALS_DIR}/new.md`, expected_etag: "",
                                       content: "# new" }),
      () => r.stub.fileRemove(client, { path: GOAL, expected_etag: etag, recursive: false }),
      () => r.stub.fileRename(client, { from: GOAL, to: "/workspace/out.md",
                                        expected_etag: etag, replace: false }),
      () => r.stub.fileRename(client, { from: "/workspace/mine.md", to: `${GOALS_DIR}/x.md`,
                                        expected_etag: etag, replace: false }),
    ]) {
      expect(await refused(call)).toBe(AGENTS_OWNER_ONLY);
    }
    expect((await r.stub.fileStat(r.bind(null), { path: GOAL })).entry!.etag).toBe(etag);
    // The owner, in its session, still writes them.
    expect(await r.stub.fileWrite(r.session(null), { path: GOAL, expected_etag: etag,
      content: "## Agreed\n" })).toHaveProperty("entry");
  });

  it("serve a main agent an absent AGENTS.md or SOUL.md as none, and refuse a folder at either " +
     "by its path, never read as none", async () => {
    const r = await ledgerRig();
    await r.register(MUSE);
    const read = () => r.stub.definitionRead(r.bind(MUSE));
    const [instructions, soul] = ["AGENTS.md", "SOUL.md"].map((name) =>
      `${AGENTS_DIR}/main/${name}`);
    // The seed's two files, removed: each absent, served as none.
    for (const path of [instructions!, soul!]) {
      await r.stub.fileRemove(r.session(null), { path, expected_etag: null, recursive: false });
    }
    expect(await read()).toMatchObject({ agent: "main", instructions: null, soul: null });
    // A folder at either refuses the read, naming it.
    for (const path of [instructions!, soul!]) {
      await r.stub.fileMkdir(r.session(null), { path, expected_etag: null });
      expect(await failure(read)).toMatchObject({ code: "invalid",
                                                  message: `${path} is not a file` });
      await r.stub.fileRemove(r.session(null), { path, expected_etag: null, recursive: true });
    }
  });

  it("tell a connection the instructions its profile names: its agent's AGENTS.md as stored, " +
     "a directory's fixed text, none where its grant reads not that agent's files or its " +
     "agent is gone; and none of a file it cannot be told, the owner told once a version, its " +
     "tools served still", async () => {
    const r = await ledgerRig();
    await r.register(MUSE);
    const told = async (binding: Binding = r.bind(MUSE)) =>
      (await r.stub.instructionsRead(binding)).instructions;
    const unserved = async () => (await r.stub.noticeList(r.bind(null))).notices
      .filter((notice) => notice.type === INSTRUCTIONS_UNSERVED).map((notice) => notice.detail);
    const instructions = `${AGENTS_DIR}/main/AGENTS.md`;
    const write = async (path: string, content: string | Uint8Array) => {
      const etag = (await r.stub.fileStat(r.bind(null), { path })).entry?.etag ?? "";
      await r.stub.fileWrite(r.session(null), { path, expected_etag: etag, content });
    };
    // The owner's own text, byte for byte, to the connection and to the owner alike.
    await write(instructions, "\uFEFF# Mine\n\nBe brief. Ünïcode stays.\n");
    expect(await told()).toBe("\uFEFF# Mine\n\nBe brief. Ünïcode stays.\n");
    expect(await told(r.bind(null))).toBe(await told());
    // Bytes that are not UTF-8 are told as none, never half-read, and the owner told once a
    // version, naming the file; the connection's tools and calls are served still.
    await write(instructions, new Uint8Array([0x23, 0x20, 0xff]));
    expect(await told()).toBeNull();
    expect(await told()).toBeNull();
    const version = (await r.stub.fileStat(r.bind(null), { path: instructions })).entry!.version;
    expect(await unserved()).toEqual([`${instructions} (version ${version}) is not UTF-8 ` +
      "text, so the AI apps you connected are told none of it as their instructions until " +
      "you fix it. Their tools still work."]);
    expect((await r.stub.toolProfile(r.bind(MUSE))).tools).toContain("file_write");
    // A connected agent writes the fix, and the next connection is told it: the notice of
    // the version it replaced is let go at that read.
    await write(instructions, "Fixed.");
    expect(await told()).toBe("Fixed.");
    expect(await unserved()).toEqual([]);
    // A folder where the file goes is told as none too, the owner told.
    await r.stub.fileRemove(r.session(null), { path: instructions, expected_etag: null,
                                               recursive: false });
    expect(await told()).toBeNull();
    expect(await unserved()).toEqual([]);
    await r.stub.fileMkdir(r.session(null), { path: instructions, expected_etag: null });
    expect(await told()).toBeNull();
    expect((await unserved())[0]).toMatch(/^\S+AGENTS\.md \(version \d+\) is not a file, /);
    await r.stub.fileRemove(r.session(null), { path: instructions, expected_etag: null,
                                               recursive: true });
    await write(instructions, "Be brief.");
    const row = async () => (await r.stub.grantList(r.bind(null))).clients
      .find((client) => client.client === MUSE.client)!;
    const set = async (fields: object) => {
      const was = await row();
      await r.stub.grantSet(r.session(null), { client: MUSE.client, source: "mcp",
        mode: was.mode, scopes: was.scopes as never, expected_revision: was.revision,
        name: "", ...fields });
    };
    // A directory's client: the listing's fixed text.
    await set({ profile: "directory" });
    expect(await told()).toBe((profileInstructions("directory") as { text: string }).text);
    // A narrowed grant reads its agent's AGENTS.md only holding read_files for it: none
    // without, its tools still served.
    await set({ profile: "custom", mode: "scoped",
                scopes: [{ agent: "main", capability: "read_collections" }] });
    expect(await told()).toBeNull();
    expect((await r.stub.toolProfile(r.bind(MUSE))).tools).toContain("file_read");
    await set({ scopes: [{ agent: "main", capability: "read_files" }] });
    expect(await told()).toBe("Be brief.");
    // An agent that is gone tells none, while its folder's AGENTS.md is still there.
    const work = `${AGENTS_DIR}/work`;
    await r.stub.fileMkdir(r.session(null), { path: work, expected_etag: null });
    await write(`${work}/agent.json`, JSON.stringify({ engine: "auto" }));
    await write(`${work}/AGENTS.md`, "Work.");
    await set({ mode: "full", scopes: [], agent: "work" });
    expect(await told()).toBe("Work.");
    await r.stub.fileRemove(r.session(null), { path: `${work}/agent.json`, expected_etag: null,
                                               recursive: false });
    expect(await told()).toBeNull();
  });

  it("tell an AGENTS.md past a connected app's cut whole, and the owner once a version which " +
     "apps cut it, by how much, and the fix", async () => {
    const r = await ledgerRig();
    const CHATGPT = r.bind(MUSE, { vendor: { id: "chatgpt", verified: true } });
    const CLAUDE = r.bind(CLAUDE_CLIENT, { vendor: { id: "claude", verified: true } });
    const told = async (binding: Binding) => (await r.stub.instructionsRead(binding)).instructions;
    const cuts = async () => (await r.stub.noticeList(r.bind(null))).notices
      .filter((notice) => notice.type === INSTRUCTIONS_CUT).map((notice) => notice.detail);
    const instructions = `${AGENTS_DIR}/main/AGENTS.md`;
    const write = async (content: string) => {
      const etag = (await r.stub.fileStat(r.bind(null), { path: instructions })).entry!.etag;
      await r.stub.fileWrite(r.session(null), { path: instructions, expected_etag: etag,
                                                content });
      return (await r.stub.fileStat(r.bind(null), { path: instructions })).entry!.version;
    };
    // The stage owner's own older copy: 4,621 characters.
    const long = `# Mine\n\n${"Detail. ".repeat(576)}xxxxx`;
    expect(long.length).toBe(4621);
    const version = await write(long);
    // ChatGPT documents no cut: told whole, the owner told nothing.
    expect(await told(CHATGPT)).toBe(long);
    expect(await cuts()).toEqual([]);
    // Once Claude is connected, its Claude Code keeps 4,096 characters: told whole still, and
    // the owner told once, however often an app connects.
    expect(await told(CLAUDE)).toBe(long);
    expect(await told(CLAUDE)).toBe(long);
    expect(await told(CHATGPT)).toBe(long);
    const notice = `${instructions} (version ${version}) is 4,621 characters, and an AI app ` +
      "you connected keeps less of a connector's instructions: Claude Code (Claude) keeps the " +
      "first 4,096, dropping the last 525. Move detail from it into the skills it names until " +
      "it fits. Every app is still told it whole.";
    expect(await cuts()).toEqual([notice]);
    // A new version past the cut is told again, in the older one's place; one within it
    // lets it go.
    const longer = await write(`${long}${"y".repeat(79)}`);
    expect(await told(CLAUDE)).toHaveLength(4700);
    expect(await cuts()).toEqual([notice.replace(`version ${version}`, `version ${longer}`)
      .replace("4,621", "4,700").replace("525", "604")]);
    // Characters, not bytes: 4,096 two-byte letters fit.
    await write("é".repeat(4096));
    expect(await told(CLAUDE)).toHaveLength(4096);
    expect(await cuts()).toEqual([]);
  });

  it("tell the owner nothing of a version a write replaced while its read was out, and let " +
     "a version's notice go at the write or removal of its file", async () => {
    const r = await ledgerRig();
    const CLAUDE = r.bind(CLAUDE_CLIENT, { vendor: { id: "claude", verified: true } });
    const told = async () => (await r.stub.instructionsRead(CLAUDE)).instructions;
    const cuts = async () => (await r.stub.noticeList(r.bind(null))).notices
      .filter((notice) => notice.type === INSTRUCTIONS_CUT).map((notice) => notice.detail);
    const instructions = `${AGENTS_DIR}/main/AGENTS.md`;
    const write = async (content: string) => {
      const etag = (await r.stub.fileStat(r.bind(null), { path: instructions })).entry!.etag;
      await r.stub.fileWrite(r.session(null), { path: instructions, expected_etag: etag,
                                                content });
    };
    // Past Claude Code's cut, and past an inline file, so its read leaves the unit.
    await write(`# Mine\n\n${"Detail. ".repeat(600)}`);
    expect(await told()).toHaveLength(4808);
    expect(await cuts()).toHaveLength(1);
    // A write of the file lets its version's notice go, before any read of the new one.
    await write(`# Mine\n\n${"Detail. ".repeat(601)}`);
    expect(await cuts()).toEqual([]);
    // A read held at the files plane while a write lands: its late unit tells nothing.
    const files = gateFor(env.FILES_GATE, await spaceOf(r.stub));
    await files.arm("getChunks", { hold: "before" });
    const reading = told();
    try {
      await files.held("getChunks");
      await write("Short now.");
    } finally {
      await files.release("getChunks");
    }
    expect(await reading).toHaveLength(4816);
    expect(await cuts()).toEqual([]);
    // The file removed, as with its agent's: a version's notice goes with it.
    await write(`# Mine\n\n${"Detail. ".repeat(600)}`);
    expect(await told()).toHaveLength(4808);
    expect(await cuts()).toHaveLength(1);
    await r.stub.fileRemove(r.session(null), { path: instructions, expected_etag: null,
                                               recursive: false });
    expect(await cuts()).toEqual([]);
    // Claude disconnected: no app the owner connected cuts it, so the next read lets it go.
    await r.stub.fileWrite(r.session(null), { path: instructions, expected_etag: "",
                                              content: `# Mine\n\n${"Detail. ".repeat(600)}` });
    expect(await told()).toHaveLength(4808);
    expect(await cuts()).toHaveLength(1);
    await r.stub.grantRevoke(r.bind(null), { client: CLAUDE_CLIENT.client });
    const CHATGPT = r.bind(MUSE, { vendor: { id: "chatgpt", verified: true } });
    expect((await r.stub.instructionsRead(CHATGPT)).instructions).toHaveLength(4808);
    expect(await cuts()).toEqual([]);
  });

  it("serve a connection the agent its grant names, main until the owner names another, and " +
     "refuse one that is gone, never serving another in its place", async () => {
    const r = await ledgerRig();
    await r.register(MUSE);
    const read = () => r.stub.definitionRead(r.bind(MUSE));
    const work = `${AGENTS_DIR}/work`;
    await r.stub.fileMkdir(r.session(null), { path: work, expected_etag: null });
    for (const [name, text] of [["agent.json", JSON.stringify({ engine: "auto" })],
                                ["AGENTS.md", "Work."]]) {
      await r.stub.fileWrite(r.session(null), { path: `${work}/${name}`, expected_etag: "",
                                                content: text! });
    }
    expect(await read()).toMatchObject({ agent: "main" });
    const listed = async () => (await r.stub.grantList(r.bind(null))).clients
      .find((client) => client.client === MUSE.client)!;
    const named = async (agent: string, profile = "custom") => {
      const row = await listed();
      await r.stub.grantSet(r.session(null), { client: MUSE.client, source: "mcp",
        mode: row.mode, scopes: row.scopes as never, expected_revision: row.revision,
        name: "", profile, agent });
    };
    expect(await listed()).toMatchObject({ agent: "main", agent_live: true });
    await named("work");
    expect(await read()).toMatchObject({ agent: "work", instructions: bytes("Work."),
                                         soul: null });
    expect(await listed()).toMatchObject({ agent: "work", agent_live: true });
    await r.stub.fileRemove(r.session(null), { path: `${work}/agent.json`, expected_etag: null,
                                               recursive: false });
    expect((await failure(read)).code).toBe("agent_retired");
    // The owner sees why on the grant, and the file put back serves the agent again.
    expect(await listed()).toMatchObject({ agent: "work", agent_live: false });
    // Keeping it never blocks a save, a narrowing among them.
    await named("work", "directory");
    expect(await listed()).toMatchObject({ agent: "work", agent_live: false,
                                           profile: "directory" });
    await r.stub.fileWrite(r.session(null), { path: `${work}/agent.json`, expected_etag: "",
                                              content: JSON.stringify({ engine: "auto" }) });
    expect(await listed()).toMatchObject({ agent: "work", agent_live: true });
    expect(await read()).toMatchObject({ agent: "work" });
    // Naming it anew once it is gone is refused.
    await named("main");
    await r.stub.fileRemove(r.session(null), { path: `${work}/agent.json`, expected_etag: null,
                                               recursive: false });
    expect((await failure(() => named("work"))).code).toBe("agent_retired");
  });

  it("hold only the tree and the roots themselves, never a name that merely starts alike",
     async () => {
    expect([within("/workspaceX/a", "/workspace"), within("/workspace/agentsX/a", AGENTS_DIR),
            within("/workspace/agents", AGENTS_DIR), within("/workspace/agents/a", AGENTS_DIR)])
      .toEqual([false, false, true, true]);
    const r = await rig();
    await r.admit(MUSE);
    const made = await r.stub.fileWrite(r.bind(MUSE), { path: "/workspace/agentsX/AGENTS.md",
                                                        expected_etag: "",
                                                        content: "mine" });
    expect("entry" in made && made.entry.writer).toBe(`client:${MUSE.client}`);
    expect((await failure(() => r.stub.fileWrite(r.bind(MUSE), {
      path: "/workspaceX/a.md", expected_etag: "", content: "x" }))).code)
      .toBe("invalid");
  });
});

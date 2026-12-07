/**
 * An agent's definition, read for the doors to serve a main agent (founder's call 1,
 * `agent-definition-door.md`): `definitionRead`, the agent's `AGENTS.md` and `SOUL.md` and the
 * files of each skill of its union (`skillUnion`, the contract's, which the runner projects
 * too), as stored. The doors serve them as MCP resources, the `agent` prompt and the Skills
 * extension (`doors/src/definition.ts`); nothing here or there runs them.
 *
 * Which agent: the one the call acts as (`actingAgent`): a run's own; an outside client's, the
 * one its grant names (`main` until the owner names another); the owner's, `main`. One that is
 * not a live agent of the owner's is refused (`no_agent`, `agent_retired`), never served as
 * another. The read is held to the caller's grant by its row's capability (`read_files`), as
 * every file read is, there as that agent.
 *
 * `instructionsRead` is what a connection is told as its MCP `instructions`, the one channel
 * most main agents load unasked (`main-agent-definition.md`): the owner's own connector, its
 * agent's `AGENTS.md`. A file it cannot be told is told as none, and the owner told once a
 * version: its tools and every other door stay served, so a connected agent can write the fix.
 * A file told that passes the documented cut of an app the owner connected (`apps.json`
 * `cuts`, Claude Code's 4,096 characters) is told whole still, and the owner told once a
 * version which apps cut it, by how much, and the fix (`record-instructions.md`).
 */
import { actingAgent, type ConnectedApp, may, servedProfile } from "./authority";
import { clock } from "./clock";
import type { Account, Door, DoorUnits } from "./door";
import type { Content, Entry, FileReaction, Files } from "./files";
import { DEFINITION_UNITS, ownerSlots } from "./holds";
import type { Notices } from "./notices";
import {
  AGENT_FILES, agentPath, type ServedDefinition, type ServedSkill, skillUnion,
} from "../../contract/src/agent-definition";
import { appList, cutsPassed } from "../../contract/src/apps";
import { AGENTS_DIR } from "../../contract/src/paths";
import { profileInstructions } from "../../contract/src/doors";
import { DEFINITION_BYTES_MAX, MAX_LIST } from "../../contract/src/limits";
import { Refusal } from "../../contract/src/refusal";
import { slotted } from "../../contract/src/slots";
import { utf8Text } from "../../contract/src/text";

/** What `definitionRead` reaches: the owner's files, read in a unit, then their chunks. */
export interface DefinitionDoorNeeds extends Pick<DoorUnits, "door"> {
  readonly files: Pick<Files, "stat" | "list" | "open" | "openFile" | "range">;
  /** One of the owner's live agents by name, else refused (`no_agent`, `agent_retired`). */
  readonly ledger: { liveNative(agent: string): unknown };
}

export const DEFINITION_TOO_LARGE = `result_too_large: the agent's definition passes the ${
  DEFINITION_BYTES_MAX} bytes the doors serve`;

/** The entries directly in `dir`, every page; none when it is no directory. */
function entriesIn(files: DefinitionDoorNeeds["files"], dir: string) {
  if (files.stat(dir)?.kind !== "dir") {
    return [];
  }
  const entries = [];
  let after: string | null = null;
  do {
    const page = files.list(dir, after, MAX_LIST);
    entries.push(...page.entries);
    after = page.next;
  } while (after !== null);
  return entries;
}

/** Every file below `dir`, at any depth, by its path relative to `dir`. */
function filesBelow(files: DefinitionDoorNeeds["files"], dir: string, prefix = ""):
    [string, string][] {
  return entriesIn(files, dir).flatMap((entry) => {
    const name = `${prefix}${entry.path.slice(dir.length + 1)}`;
    return entry.kind === "dir" ? filesBelow(files, entry.path, `${name}/`)
      : [[name, entry.path] as [string, string]];
  });
}

const name = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/**
 * What `instructionsRead` reaches: the owner's files, pinned in a unit, then their chunks; the
 * owner's live agents; the AI apps the owner connected; and the owner's notices.
 */
export interface InstructionsDoorNeeds extends Pick<DoorUnits, "door"> {
  readonly files: Pick<Files, "stat" | "open" | "range">;
  readonly ledger: {
    natives(all: false): readonly { readonly agent: string }[];
    disabled(origin: Account["origin"]): boolean;
  };
  readonly grants: { apps(): ConnectedApp[] };
  readonly notices: Pick<Notices, "state" | "outdated">;
}

/** The notice of an agent's instructions file that its connections cannot be told. */
export const INSTRUCTIONS_UNSERVED = "instructions_unserved";

/**
 * The subject of `entry`'s notices: its path. A version is a state of it that never comes
 * back, so each is told once, a newer one in an older one's place (`Notices.state`), and each
 * read of the file lets go of a notice of any other version, or of a file gone
 * (`instructionsPinned`), as does each write or removal of it (`instructionsReaction`): a
 * newer version still unserved or cut is told again at its read. A late unit tells nothing of
 * a version no longer the file's (`stillThe`).
 */
const ofPath = (entry: Pick<Entry, "path">) => `${entry.path} (version `;

/**
 * `entry`'s notice detail: why it is not told, and that its apps still have their tools.
 */
function unserved(entry: Pick<Entry, "path" | "version">, why: string): string {
  return `${entry.path} (version ${entry.version}) ${why}, so the AI apps you connected are ` +
    "told none of it as their instructions until you fix it. Their tools still work.";
}

/** The notice of an agent's instructions file that an app the owner connected cuts. */
export const INSTRUCTIONS_CUT = "instructions_cut";

/** The notices of the instructions file, each a state of its path. */
const INSTRUCTIONS_NOTICES = Object.freeze([INSTRUCTIONS_UNSERVED, INSTRUCTIONS_CUT] as const);

const counted = (n: number) => n.toLocaleString("en-US");

/**
 * The notice of `entry`, told as `text`, past the cuts of the apps the owner connected, or
 * null when it passes none: which apps cut it, by how much, and the fix.
 */
function cutNotice(o: InstructionsDoorNeeds, entry: Pick<Entry, "path" | "version">,
                   text: string): string | null {
  const connected = new Set(o.grants.apps().filter((app) => app.connected)
    .map((app) => app.id));
  const passed = cutsPassed(text, appList().filter((app) => connected.has(app.id)));
  if (passed.length === 0) {
    return null;
  }
  return `${entry.path} (version ${entry.version}) is ${counted(text.length)} characters, ` +
    "and an AI app you connected keeps less of a connector's instructions: " +
    passed.map(({ app, cut, past }) => `${cut.surface} (${app.name}) keeps the first ${
      counted(cut.characters)}, dropping the last ${counted(past)}`).join("; ") +
    ". Move detail from it into the skills it names until it fits. Every app is still told " +
    "it whole.";
}

/**
 * The instructions `account`'s profile names (`profileInstructions`), pinned in a unit: its
 * fixed text; or that file of the agent it acts as (`actingAgent`), a live one, where its
 * grant reads that agent's files (`may`: the owner, a full grant, a narrowed one holding
 * `read_files` for it). Null when
 * the profile names none, the grant reads none there, the agent is gone (its grant shows the
 * owner `agent_live: false`) or the file is absent; and null, the owner told, when it is a
 * folder or past `DEFINITION_BYTES_MAX`: never cut, and never a refusal of the connection.
 */
function instructionsPinned(o: InstructionsDoorNeeds, account: Account):
    { readonly text: string } | Content | null {
  const named = profileInstructions(servedProfile(account));
  if (named === null || "text" in named) {
    return named;
  }
  const agent = actingAgent(account);
  if (!may(account.grant, "read_files", { agent })
      || (account.grant?.mode === "scoped" && o.ledger.disabled(account.origin))
      || !o.ledger.natives(false).some((live) => live.agent === agent)) {
    return null;
  }
  const path = agentPath(agent, named.file);
  const entry = o.files.stat(path);
  for (const type of INSTRUCTIONS_NOTICES) {
    if (entry === null) {
      o.notices.state(type, ofPath({ path }), null, clock());
    } else {
      o.notices.outdated(type, ofPath(entry), `${ofPath(entry)}${entry.version})`);
    }
  }
  if (entry === null) {
    return null;
  }
  const why = entry.kind !== "file" ? "is not a file"
    : entry.size > DEFINITION_BYTES_MAX ? `passes the ${DEFINITION_BYTES_MAX} bytes it may hold`
    : null;
  if (why !== null) {
    o.notices.state(INSTRUCTIONS_UNSERVED, ofPath(entry), unserved(entry, why), clock());
    return null;
  }
  return o.files.open(entry.path);
}

/**
 * In a unit after the read: whether `entry` is still its path's version, so a read that
 * crossed a newer write tells nothing of the version it read.
 */
function stillThe(o: InstructionsDoorNeeds, entry: Pick<Entry, "path" | "version">): boolean {
  return o.files.stat(entry.path)?.version === entry.version;
}

/**
 * The files' reaction (`FileReaction`): an agent's definition file written or removed (the
 * agent's own removal among it) lets go of its instructions' notices, of a version it no
 * longer is.
 */
export function instructionsReaction(notices: Pick<Notices, "state">): FileReaction {
  return (path, _present, now) => {
    const [agent, file, ...below] = path.startsWith(`${AGENTS_DIR}/`)
      ? path.slice(AGENTS_DIR.length + 1).split("/") : [];
    // A definition file, the only ones a profile can name (`profileInstructions`).
    if (agent !== undefined && file !== undefined && below.length === 0
        && (Object.values(AGENT_FILES) as string[]).includes(file)) {
      for (const type of INSTRUCTIONS_NOTICES) {
        notices.state(type, ofPath({ path }), null, now);
      }
    }
  };
}

/** `bytes` as UTF-8 text, a BOM kept (instructions are served as stored); null when not UTF-8. */
function utf8OrNull(bytes: Uint8Array): string | null {
  try {
    return utf8Text(bytes, "keep");
  } catch (error) {
    if (error instanceof TypeError) {
      return null;
    }
    throw error;
  }
}

export const definitionDoors = Object.freeze({
  /**
   * What the caller's MCP door tells it when it connects (`profileInstructions`): the fixed
   * text, or the agent's file as stored, read as UTF-8, or null (`instructionsPinned`). A file
   * that is not UTF-8 is null too, the owner told: a connection is never refused for it. A
   * file past a connected app's cut is told whole, the owner told (`cutNotice`).
   */
  async instructionsRead(o: InstructionsDoorNeeds, door: Door<undefined>):
      Promise<{ readonly instructions: string | null }> {
    const pinned = await o.door(() => instructionsPinned(o, door.check().account));
    if (pinned === null || "text" in pinned) {
      return { instructions: pinned?.text ?? null };
    }
    const bytes = pinned.inline ?? await slotted(ownerSlots(), DEFINITION_UNITS, () =>
      o.files.range(pinned.chunks ?? [], 0, pinned.entry.size));
    const text = utf8OrNull(bytes);
    if (text !== null) {
      // A unit only for a file past some app's cut, never one on every connection; no app
      // the owner connected cutting it lets its notice go.
      if (cutsPassed(text, appList()).length > 0) {
        await o.door(() => {
          if (stillThe(o, pinned.entry)) {
            o.notices.state(INSTRUCTIONS_CUT, ofPath(pinned.entry),
                            cutNotice(o, pinned.entry, text), clock());
          }
        });
      }
      return { instructions: text };
    }
    await o.door(() => {
      if (stillThe(o, pinned.entry)) {
        o.notices.state(INSTRUCTIONS_UNSERVED, ofPath(pinned.entry),
                        unserved(pinned.entry, "is not UTF-8 text"), clock());
      }
    });
    return { instructions: null };
  },
  /**
   * The definition of the agent the caller acts as, a live one: its instructions and soul,
   * null when absent (a folder there refused, `Files.openFile`), and its skills' files, bytes
   * as stored. Pinned in one unit, then read; past `DEFINITION_BYTES_MAX` refused, never cut.
   */
  async definitionRead(o: DefinitionDoorNeeds, door: Door<undefined>):
      Promise<ServedDefinition> {
    const pinned = await o.door(() => {
      const { agent } = door.check();
      o.ledger.liveNative(agent);
      const skills = [...skillUnion(agent, {
        dirs: (dir) => entriesIn(o.files, dir).filter((entry) => entry.kind === "dir")
          .map((entry) => name(entry.path)),
        file: (path) => o.files.stat(path)?.kind === "file",
      })].map(([skill, dir]) => ({ skill, files: filesBelow(o.files, dir)
        .map(([path, stored]) => [path, o.files.open(stored)] as const) }));
      const instructions = o.files.openFile(agentPath(agent, AGENT_FILES.instructions));
      const soul = o.files.openFile(agentPath(agent, AGENT_FILES.soul));
      const all = [instructions, soul,
                   ...skills.flatMap((skill) => skill.files.map(([, content]) => content))];
      if (all.reduce((sum, content) => sum + (content?.entry.size ?? 0), 0)
          > DEFINITION_BYTES_MAX) {
        throw new Refusal("result_too_large", DEFINITION_TOO_LARGE);
      }
      return { agent, instructions, soul, skills };
    });
    const bytes = async (content: Content | null) => content === null ? null
      : content.inline ?? await o.files.range(content.chunks ?? [], 0, content.entry.size);
    return slotted(ownerSlots(), DEFINITION_UNITS, async () => {
      const skills: ServedSkill[] = [];
      for (const { skill, files } of pinned.skills) {
        const read: Record<string, Uint8Array> = {};
        for (const [path, content] of files) {
          read[path] = (await bytes(content))!;
        }
        skills.push({ name: skill, files: read });
      }
      return { agent: pinned.agent, instructions: await bytes(pinned.instructions),
               soul: await bytes(pinned.soul), skills };
    });
  },
});

/**
 * A package's install by copy (ADR-039 decision 3; the founder's call 9 of 2026-11-21): a
 * package is a folder `folderPackage` takes, the one rule the owner app's list keeps too, and
 * installing it copies the folder whole as a new agent, `/workspace/agents/<agent>/`, which is
 * then the owner's own to change as files. The starter's `main` is one, and is published by
 * sharing the folder. The one way a package is installed: the MCP door's `package_copy`, which
 * the owner app's New agent picker calls through `tools/package_copy`, the one way the app
 * makes an agent.
 */
import {
  AGENT_FILES, agentPath, checkDefinitionFile, definitionText, folderPackage, type PackageEntry,
  packageRead,
} from "../../contract/src/agent-definition";
import { AGENTS_DIR, storedPath } from "../../contract/src/paths";
import { slotted } from "../../contract/src/slots";
import { agentId } from "../../contract/src/text";
import type { Door } from "./door";
import { type Entry, fileWriter, type FilesDoorNeeds, ownersTree } from "./files";
import { wholeFile } from "./whole";

/**
 * One of a package's own two files as `folderPackage` takes it: its entry, and the file read
 * whole where `reads` says of that entry, the entry then the file as read.
 */
async function held(o: FilesDoorNeeds, path: string, reads: (entry: Entry | null) => boolean):
    Promise<{ entry: PackageEntry | null; whole: Awaited<ReturnType<typeof wholeFile>> }> {
  const entry = await o.door(() => o.files.stat(path));
  if (!reads(entry)) {
    return { entry, whole: null };
  }
  const whole = await wholeFile(o, path, slotted);
  return { entry: whole && { kind: "file", size: whole.bytes.length }, whole };
}

/** What an install is asked: the package's folder, and the new agent's name. */
export interface PackageCopyRequest {
  readonly package: string;
  readonly agent: string;
}

export const packagesDoors = Object.freeze({
  /**
   * The package at `package` installed as the agent `agent`: a package by `folderPackage`, its
   * agent's JSON files read whole and checked by their readers, then the folder copied in one
   * unit (`Files.copy`), never over anything there, as the caller's write in the owner's trees
   * (`ownersTree`, as `file_write` there). A checked file changed before the copy refuses it
   * (`conflict`): nothing is written that was not checked as it is.
   */
  async packageCopy(o: FilesDoorNeeds, door: Door<PackageCopyRequest>):
      Promise<{ agent: string; entry: Entry }> {
    const asked = await o.door(() => {
      const { account, binding, r } = door.check();
      const agent = agentId(r["agent"]);
      const target = `${AGENTS_DIR}/${agent}`;
      ownersTree(o, binding, account, "PACKAGE.copy", door.request, target);
      return { agent, target, from: storedPath(r["package"]) };
    });
    const at = (name: string) => `${asked.from}/${name}`;
    const manifest = await held(o, at(AGENT_FILES.package), packageRead);
    const agent = await held(o, at(AGENT_FILES.agent), (entry) => entry?.kind === "file");
    folderPackage(asked.from, { agent: agent.entry, manifest: manifest.entry,
                                bytes: manifest.whole?.bytes ?? null });
    const read = new Map<string, string | null>([
      [at(AGENT_FILES.package), manifest.whole!.content_id]]);
    // The agent's JSON files an install checks by their readers before it copies.
    for (const name of [AGENT_FILES.agent, AGENT_FILES.mcp, AGENT_FILES.hooks]) {
      const whole = name === AGENT_FILES.agent ? agent.whole
        : await wholeFile(o, at(name), slotted);
      read.set(at(name), whole?.content_id ?? null);
      if (whole !== null) {
        checkDefinitionFile(agentPath(asked.agent, name), definitionText(at(name), whole.bytes));
      }
    }
    try {
      return await o.door(() => {
        const { account, binding } = door.check();
        ownersTree(o, binding, account, "PACKAGE.copy", door.request, asked.target);
        return { agent: asked.agent, entry: o.files.copy(asked.from, asked.target, {
          writer: fileWriter(account), expected: read }) };
      });
    } finally {
      await o.sync();
    }
  },
});

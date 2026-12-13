/**
 * A package's install by copy (ADR-039 decision 3; the founder's call 9 of 2026-11-21): a
 * package is an agent's folder holding a `manifest.json` (`agentPackage`), and installing it
 * copies the folder whole as a new agent, `/workspace/agents/<agent>/`, which is then the
 * owner's own to change as files. The starter's `main` is one; any agent's folder becomes one
 * with a manifest, and is published by sharing the folder. The one way a package is installed:
 * the MCP door's `package_copy`, which the owner app's New agent picker calls through
 * `tools/package_copy`, the one way the app makes an agent.
 */
import {
  AGENT_FILES, agentPath, checkDefinitionFile, definitionText,
} from "../../contract/src/agent-definition";
import { AGENTS_DIR, storedPath } from "../../contract/src/paths";
import { Refusal } from "../../contract/src/refusal";
import { slotted } from "../../contract/src/slots";
import { agentId } from "../../contract/src/text";
import type { Door } from "./door";
import { type Entry, fileWriter, type FilesDoorNeeds, ownersTree } from "./files";
import { wholeFile } from "./whole";

/** What an install is asked: the package's folder, and the new agent's name. */
export interface PackageCopyRequest {
  readonly package: string;
  readonly agent: string;
}

export const packagesDoors = Object.freeze({
  /**
   * The package at `package` installed as the agent `agent`: its manifest and the agent's JSON
   * files read whole and checked by their readers (a package with no manifest or no
   * `agent.json` is no package), then the folder copied in one unit (`Files.copy`), never over
   * anything there, as the caller's write in the owner's trees (`ownersTree`, as `file_write`
   * there). A checked file changed before the copy refuses it (`conflict`): nothing is
   * written that was not checked as it is.
   */
  async packageCopy(o: FilesDoorNeeds, door: Door<PackageCopyRequest>):
      Promise<{ agent: string; entry: Entry }> {
    const asked = await o.door(() => {
      const { account, binding, r } = door.check();
      const agent = agentId(r["agent"]);
      const target = `${AGENTS_DIR}/${agent}`;
      ownersTree(o, binding, account, "PACKAGE.copy", door.request, target);
      const from = storedPath(r["package"]);
      if (o.files.stat(from)?.kind !== "dir") {
        throw new Refusal("invalid", `${from} is no folder: a package is an agent's folder ` +
                          `holding a ${AGENT_FILES.package}`);
      }
      return { agent, target, from };
    });
    const read = new Map<string, string | null>();
    // The files of a package an install reads whole and checks before it copies.
    for (const name of [AGENT_FILES.package, AGENT_FILES.agent, AGENT_FILES.mcp,
                        AGENT_FILES.hooks]) {
      const path = `${asked.from}/${name}`;
      const whole = await wholeFile(o, path, slotted);
      read.set(path, whole?.content_id ?? null);
      if (whole !== null) {
        checkDefinitionFile(agentPath(asked.agent, name), definitionText(path, whole.bytes));
      }
    }
    for (const name of [AGENT_FILES.package, AGENT_FILES.agent]) {
      if (read.get(`${asked.from}/${name}`) === null) {
        throw new Refusal("invalid", `${asked.from} holds no ${name}: a package is an agent's ` +
                          `folder holding its ${AGENT_FILES.agent} and a ${AGENT_FILES.package}`);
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

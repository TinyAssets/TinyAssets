/** Read the owner's export through the app, following each response's final cursor. */
import { keyed, whole } from "../../contract/src/checks";
import { type ExportHeader, exportHeader } from "../../contract/src/export-header";
import { appPost } from "./support";

export async function readExport(token: string, session: string | null) {
  const lines: Record<string, unknown>[] = [];
  let header: ExportHeader | null = null;
  let through = 0;
  let ask: Record<string, unknown> = {};
  // The owner's lane may still be writing. Bound the wait as in the original door test.
  for (let tries = 0; tries < 400; tries++) {
    const response = await appPost("export", token, session, ask);
    if (response.status !== 200) {
      throw new Error(`export: ${response.status}`);
    }
    if (response.headers.get("Content-Type") !== "application/x-ndjson") {
      throw new Error("expected a newline-delimited export");
    }
    const page = (await response.text()).trimEnd().split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    const last = page.at(-1)!;
    for (const line of page) {
      if (line.t === "cursor") {
        if (typeof line.cursor !== "string" || typeof line.export_id !== "string") {
          throw new Error("export response needs a cursor and export ID");
        }
        if (ask.export_id !== undefined && ask.export_id !== line.export_id) {
          throw new Error("export ID changed during resume");
        }
        ask = { cursor: line.cursor, export_id: line.export_id };
        continue;
      }
      lines.push(line);
      if (header === null) {
        header = exportHeader(line);
        if (header === null) {
          throw new Error("export needs a valid header before its end");
        }
        through = header.s - 1;
      } else if (line.t === "header") {
        throw new Error("export restarted with another header");
      } else if (line.t === "end") {
        if (line !== last) {
          throw new Error("export continued after its end");
        }
        if (!keyed(line, ["t", "at", "seq"]) || !whole(line.at, 0) || line.seq !== through) {
          throw new Error("export end does not match the log cutoff");
        }
        return { header, lines };
      } else if (line.t === "gone" || "seq" in line) {
        // Compaction keeps the last change per key. Gaps are valid, reversals are not.
        if ((line.t !== "row" && line.t !== "gone") || !whole(line.seq, through + 1)) {
          throw new Error("export log must advance to its cutoff");
        }
        through = line.seq;
      }
    }
    if (last.t !== "cursor") {
      throw new Error("export response needs a cursor or end line");
    }
    await new Promise((done) => setTimeout(done, 25));
  }
  throw new Error("export did not reach its end");
}

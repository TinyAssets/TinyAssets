/** Read the owner's export through the app, following each response's final cursor. */
import { exportHeader } from "../../contract/src/export-header";
import { appPost } from "./support";

export async function readExport(token: string, session: string | null) {
  const lines: Record<string, unknown>[] = [];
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
      if (line.t === "header" && lines.length > 0) {
        throw new Error("export restarted with another header");
      }
      if (line.t === "end" && line !== last) {
        throw new Error("export continued after its end");
      }
      if (line.t !== "cursor") {
        lines.push(line);
      }
    }
    if (last.t === "end") {
      const header = exportHeader(lines[0]);
      if (header === null) {
        throw new Error("export needs a valid header before its end");
      }
      return { header, lines };
    }
    if (last.t !== "cursor" || typeof last.cursor !== "string"
        || typeof last.export_id !== "string") {
      throw new Error("export response needs a cursor or end line");
    }
    ask = { cursor: last.cursor, export_id: last.export_id };
    await new Promise((done) => setTimeout(done, 25));
  }
  throw new Error("export did not reach its end");
}

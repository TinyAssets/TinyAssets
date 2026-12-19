/**
 * Every file a run writes from its record (`sandbox/runner/core/engine.ts` `invocation`): one
 * list both the writer and the record check read (`check.ts`, the device fence), so the two
 * never drift (`device-shell-hold.md` §6).
 */
import type { CredentialKind } from "../../contract/src/sandbox.ts";

import type { CliSpec } from "./schema.ts";

/**
 * One file a run writes: its path template (`{home}/…`, `{system}/…`), its text's template
 * (null: the run's MCP servers, which the runner writes as data), and the record's field that
 * names it.
 */
export interface RunFile {
  readonly path: string;
  readonly template: string | null;
  readonly what: string;
}

/** The MCP file a run of `cli` at `place` writes: a device's own where the record says so. */
export function mcpFileAt(cli: CliSpec, place: "device" | "sandbox"): string | undefined {
  return place === "device" ? cli.mcp.device_file ?? cli.mcp.file : cli.mcp.file;
}

/**
 * Every file a run of `cli` at `place` on `credential` writes from the record, in the order it
 * writes them: the record's files, the credential's own, an API-key run's provider's own
 * (`provider`, its key's; null on the vendor's own sign-in), then the MCP servers and the MCP
 * file's template. A hook file is the run's own (`{system}`) or none here, so it is not one.
 */
export function runFiles(cli: CliSpec, place: "device" | "sandbox",
                         credential: CredentialKind, provider: string | null): RunFile[] {
  const own = credential === "api_key" && provider !== null
    ? cli.api_key_env?.[provider]?.files ?? {} : {};
  const files: RunFile[] = [
    ...Object.entries(cli.files ?? {}).map(([path, template]) =>
      ({ path, template, what: "cli.files" })),
    ...Object.entries(cli.per_credential?.[credential]?.files ?? {}).map(([path, template]) =>
      ({ path, template, what: `cli.per_credential.${credential}.files` })),
    ...Object.entries(own).map(([path, template]) =>
      ({ path, template, what: `cli.api_key_env.${provider}.files` }))];
  const mcp = mcpFileAt(cli, place);
  if (mcp !== undefined) {
    const what = mcp === cli.mcp.file ? "cli.mcp.file" : "cli.mcp.device_file";
    files.push({ path: mcp, template: null, what });
    if (cli.mcp.template !== undefined) {
      files.push({ path: mcp, template: cli.mcp.template, what });
    }
  }
  return files;
}

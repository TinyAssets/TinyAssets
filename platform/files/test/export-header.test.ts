import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";

import { keyring } from "../../ci/fixtures";
import { headerLine } from "../../contract/src/export-header";
import { randomHex } from "../../contract/src/ids";
import { PRINCIPAL_CHARS } from "../../contract/src/limits";
import FilesService, { FilesLocate } from "../src/index";

async function locate(owner: string) {
  const bindings = { BLOBS: env.BLOBS, FILES_KEYRING: keyring() };
  const files = new FilesService(createExecutionContext(), bindings);
  const ns = randomHex(16);
  const gen = randomHex(8);
  const { key } = await files.mintKey(ns);
  const header = headerLine({ schema: 12, owner, at: 1, gen, s: 1 });
  const part = await files.putManifestPart(ns, key, gen, 0,
    new TextEncoder().encode(JSON.stringify(header) + "\n"));
  await files.putManifestRoot(ns, key, gen, [part], [], { s: 1, e: 0 });
  return new FilesLocate(createExecutionContext(), bindings).locate(ns);
}

it.each([
  ["blank", " "],
  ["padded", "alice "],
  ["control character", "alice\nbob"],
  ["too long", "a".repeat(PRINCIPAL_CHARS + 1)],
])("rejects a sealed export with an invalid owner principal (%s)", async (_what, owner) => {
  await expect(locate(owner)).rejects.toThrow("holds no export header");
});

it("recovers the exact owner at the principal's code point limit", async () => {
  const owner = "😀".repeat(PRINCIPAL_CHARS);
  expect(await locate(owner)).toMatchObject({ owner });
});

import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";

import { keyring } from "../../ci/fixtures";
import { headerLine } from "../../contract/src/export-header";
import { randomHex } from "../../contract/src/ids";
import FilesService, { FilesLocate } from "../src/index";

it("distinguishes a literal replacement character in an owner from malformed UTF-8", async () => {
  const bindings = { BLOBS: env.BLOBS, FILES_KEYRING: keyring() };
  const files = new FilesService(createExecutionContext(), bindings);
  const reader = new FilesLocate(createExecutionContext(), bindings);
  const literal = "a\uFFFDb";

  async function locate(encoding: "literal" | "malformed") {
    const owner = encoding === "literal" ? literal : "a?b";
    const ns = randomHex(16);
    const gen = randomHex(8);
    const { key } = await files.mintKey(ns);
    const header = headerLine({ schema: 12, owner, at: 1, gen, s: 1 });
    const bytes = new TextEncoder().encode(JSON.stringify(header) + "\n");
    // Replace the placeholder before sealing, so even the invalid bytes match their hash.
    if (encoding === "malformed") {
      bytes[bytes.indexOf("?".charCodeAt(0))] = 0xff;
    }
    const part = await files.putManifestPart(ns, key, gen, 0, bytes);
    await files.putManifestRoot(ns, key, gen, [part], [], { s: 1, e: 0 });
    return reader.locate(ns);
  }

  expect(await locate("literal")).toMatchObject({ owner: literal });
  await expect(locate("malformed")).rejects.toThrow("holds no export header");
});

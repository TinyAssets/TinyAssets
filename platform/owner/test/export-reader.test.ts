import { env } from "cloudflare:workers";
import { expect, it } from "vitest";

import { exportFrom, owner } from "./generation-support";
import { inFiles } from "./support";

it("refuses to report a finished export when its manifest root has disappeared", async () => {
  const o = await owner();
  const { lines } = await exportFrom(o, null);
  const gen = lines[0]!["gen"] as string;
  const ns = await inFiles(o.stub, (files) => files.storedNamespace());
  await env.FILES.sweepManifests(ns!, [], null);
  expect(await env.FILES.getManifestRoot(ns!, gen)).toBeNull();

  await expect(exportFrom(o, null)).rejects.toThrow(/manifest root/);
});

/**
 * The only tests that block a merge: the promises the app always keeps (`promises.json`), each
 * named with the tests that show it. Every other test reports and blocks nothing.
 *
 *   node ci/promises.mjs    (from platform/)
 *
 * A requested change that outdates one of these tests changes or deletes it, and its line in
 * `promises.json`, in the same PR. A named test that did not run is a failure: vitest passes a
 * name that matches nothing.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PLATFORM = fileURLToPath(new URL("..", import.meta.url));
const promises = JSON.parse(readFileSync(new URL("promises.json", import.meta.url), "utf8"));

const wanted = promises.flatMap(({ promise, tests }) =>
  tests.map(({ file, title }) => ({ promise, file, title, workspace: file.split("/")[0] })));
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The titles that passed in one workspace, as `file title`. */
async function passed(workspace, tests, out) {
  const report = join(out, `${workspace}.json`);
  const files = [...new Set(tests.map(({ file }) => file.slice(workspace.length + 1)))];
  const ran = spawn("npx", ["--no-install", "vitest", "run", ...files,
    "-t", tests.map(({ title }) => escaped(title)).join("|"),
    "--reporter=default", "--reporter=json", `--outputFile.json=${report}`],
  { cwd: join(PLATFORM, workspace), stdio: "inherit" });
  const code = await new Promise((done) => { ran.on("close", done); ran.on("error", done); });
  const { testResults } = JSON.parse(readFileSync(report, "utf8"));
  const names = testResults.flatMap(({ name, assertionResults }) => assertionResults
    .filter(({ status }) => status === "passed")
    .map(({ title }) => `${name.slice(name.indexOf(`/${workspace}/`) + 1)} ${title}`));
  return { code, names: new Set(names) };
}

const out = mkdtempSync(join(tmpdir(), "promises-"));
try {
  let broken = false;
  await Promise.all([...new Set(wanted.map((each) => each.workspace))].map(async (workspace) => {
    const tests = wanted.filter((each) => each.workspace === workspace);
    const { code, names } = await passed(workspace, tests, out);
    broken ||= code !== 0;
    for (const { promise, file, title } of tests) {
      const kept = names.has(`${file} ${title}`);
      broken ||= !kept;
      console.log(`${kept ? "kept  " : "BROKEN"} ${promise}: ${file} "${title}"`);
    }
  }));
  process.exitCode = broken ? 1 : 0;
} finally {
  rmSync(out, { recursive: true, force: true });
}

// TEMPORARY (reverted before review): each mutation of the research's table applied to
// sync.ts in turn, its killing tests run, and which failed printed; sync.ts restored after.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SYNC = join(import.meta.dirname, "..", "..", "sandbox", "runner", "core", "sync.ts");
const MUTANTS = {
  M1: ["  if (foldedOnto(place, path) !== null) {\n    if (kind === \"file\") {",
       "  if (false) {\n    if (kind === \"file\") {"],
  M2: ["mirror.put(path, { ...NOTHING, unread: true });",
       "mirror.put(path, { ...NOTHING, unread: false });"],
  M3: ["mirror.put(path, { ...NOTHING, unread: true });", ""],
  M4: ["const kept = row === undefined ? null : foldedOnto(place, path);",
       "const kept = null as string | null;"],
  M5: ["return mine !== null && its !== null && mine.dev === its.dev && mine.ino === its.ino\n",
       "return true\n"],
  M6: ["if ((kind === null) === removals\n", "if (removals\n"],
  M7: ["if ((report?.collided_count ?? 0) > 0) {", "if (report !== null) {"],
};
const [which, ...args] = process.argv.slice(2);
const original = readFileSync(SYNC, "utf8");
for (const name of which.split(",")) {
  const [from, to] = MUTANTS[name];
  if (original.split(from).length !== 2) {
    throw new Error(`${name}: its line is not in sync.ts once`);
  }
  writeFileSync(SYNC, original.replace(from, to));
  try {
    const out = join(process.env.RUNNER_TEMP ?? "/tmp", `${name}.json`);
    const [cmd, ...rest] = args;
    spawnSync(cmd, [...rest, "--reporter=json", `--outputFile=${out}`], { stdio: "inherit" });
    const report = JSON.parse(readFileSync(out, "utf8"));
    const failed = report.testResults.flatMap((file) => file.assertionResults)
      .filter((test) => test.status === "failed").map((test) => test.title.split(":")[0]);
    console.log(`MUTANT ${name}: ${failed.length === 0 ? "SURVIVED" : `killed by ${
      failed.join(", ")}`}`);
  } finally {
    writeFileSync(SYNC, original);
  }
}

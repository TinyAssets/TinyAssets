#!/usr/bin/env node
/**
 * Recompute `budgets.json` from Vitest JSON reports (`--reporter=json --outputFile=<f>`):
 * each project's slowest medium test, and the slowest large one (`classes.ts` has the rule).
 *
 *   node ci/budgets.mjs --measured "<where and when>" <report.json>... \
 *     [--measured "<where and when>" <report.json>...]...
 *
 * CI's legs upload their reports: `tests-report-<n>` from `platform-tests` (the medium
 * tests), `sizes-report-<n>` from `platform-sizes` (the large ones). Each `--measured` names
 * where and when the reports after it were measured; each figure it writes carries the one
 * its slowest test's report was, and the runner every one read. The reports must measure
 * every figure.
 *
 * A test's project is read from its path: the folder each project's tests are in
 * (`classes.ts`'s `PROJECTS`, which every config's projects are made from). Only passed
 * tests count; a failed or skipped one measures nothing. A passed test with no duration
 * stops the run: skipping it could lower its project's figure (Fact 8).
 *
 * Each test carries its runner's calibration (`class-check.ts`). The budgets' runner is the
 * median calibration of the tests read, so read a run's whole set of reports, and each test
 * counts as that runner would have measured it: its time over its runner's speed
 * (`classes.ts` `speedOf`), so a slow runner's report sets no figure higher.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { PROJECTS as FOLDERS, speedOf } from "./classes.ts";
import { PLATFORM } from "./paths.ts";

const CI = dirname(fileURLToPath(import.meta.url));
const BUDGETS = join(CI, "budgets.json");
/** Each project's name, by the folder its tests are in. */
const PROJECTS = Object.fromEntries(Object.entries(FOLDERS).map(([name, folder]) => [folder, name]));
const BELOW = `/${basename(PLATFORM)}/`;

/**
 * A test file's path below the platform folder of the checkout that ran it: a report from CI
 * (the legs' artifacts) names the runner's checkout, not this one.
 */
function fromPlatform(name) {
  const path = name.split("\\").join("/");
  const at = path.lastIndexOf(BELOW);
  if (at === -1) {
    throw new Error(`${name}: not under a ${BELOW} folder`);
  }
  return path.slice(at + BELOW.length);
}

/** Every passed test in `reports` as { project, test, ms, large, calibration_ms }. */
export function measured(reports) {
  const out = [];
  for (const report of reports) {
    for (const file of report.testResults ?? []) {
      const rel = fromPlatform(file.name);
      const [workspace, dir] = rel.split("/");
      const project = PROJECTS[dir];
      if (project === undefined) {
        throw new Error(`${rel}: not in a test, guards or runner folder`);
      }
      for (const result of file.assertionResults ?? []) {
        if (result.status !== "passed") {
          continue;
        }
        const test = `${rel} > ${result.fullName}`;
        if (!Number.isFinite(result.duration) || result.duration < 0) {
          throw new Error(`${test}: expected a finite, nonnegative duration`);
        }
        const calibration_ms = result.meta?.calibration_ms;
        if (!Number.isFinite(calibration_ms) || calibration_ms <= 0) {
          throw new Error(`${test}: expected a finite, positive runner calibration in its meta`);
        }
        out.push({ project: `${workspace}/${project}`, test,
                   ms: result.duration, large: (result.tags ?? []).includes("large"),
                   calibration_ms });
      }
    }
  }
  return out;
}

function slowest(rows) {
  const top = rows.reduce((a, b) => (b.ms > a.ms ? b : a));
  return { slowest_ms: Math.ceil(top.ms), test: top.test, measured: top.where };
}

/**
 * `budgets` measured from `rows`, each with where its report was measured (`where`): the
 * budgets' runner, the median calibration of `rows`, with every `where` it read, and, as that
 * runner measures them, each project's slowest medium test and the slowest large one, each
 * with its own `where`. The runner is every figure's unit, so `rows` measure every figure, or
 * nothing is written: a figure kept from other reports would be read against a runner that
 * never measured it.
 */
export function derive(budgets, rows) {
  if (rows.length === 0) {
    throw new Error("the reports hold no passed test, so they measure no runner");
  }
  const calibrations = rows.map((r) => r.calibration_ms).sort((a, b) => a - b);
  const runner = { calibration_ms: calibrations[Math.floor(calibrations.length / 2)],
                   measured: [...new Set(rows.map((r) => r.where))] };
  const usual = rows.map((r) => ({ ...r, ms: r.ms / speedOf(r.calibration_ms, runner) }));
  const medium = {};
  for (const project of new Set(usual.filter((r) => !r.large).map((r) => r.project))) {
    medium[project] = slowest(usual.filter((r) => !r.large && r.project === project));
  }
  const large = usual.filter((r) => r.large);
  const unmeasured = [...Object.keys(budgets.medium).filter((p) => !(p in medium)),
                      ...(large.length ? [] : ["large"])];
  if (unmeasured.length) {
    throw new Error(`the reports measure no ${unmeasured.join(", ")}: read a run's whole set`);
  }
  return { factor: budgets.factor, runner,
           medium: Object.fromEntries(Object.entries(medium).sort()),
           large: slowest(large) };
}

/** The reports in `argv`, each after the `--measured` that says where they were measured. */
function groups(argv) {
  const out = [];
  for (let at = 0; at < argv.length; at += 1) {
    if (argv[at] === "--measured") {
      out.push({ where: argv[at + 1], files: [] });
      at += 1;
    } else if (out.length > 0) {
      out.at(-1).files.push(argv[at]);
    } else {
      out.push({ where: undefined, files: [argv[at]] });
    }
  }
  if (out.length === 0 || out.some((each) => each.where === undefined || !each.files.length)) {
    throw new Error("budgets.mjs needs --measured \"<where and when>\" before its reports");
  }
  return out;
}

function main(argv) {
  const rows = groups(argv).flatMap(({ where, files }) =>
    measured(files.map((file) => JSON.parse(readFileSync(file, "utf8"))))
      .map((row) => ({ ...row, where })));
  const next = derive(JSON.parse(readFileSync(BUDGETS, "utf8")), rows);
  writeFileSync(BUDGETS, `${JSON.stringify(next, null, 2)}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}

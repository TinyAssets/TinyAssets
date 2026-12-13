/**
 * The owner's answers the doors read, as the door table declares them (`contract/doors.json`
 * `answer`), which the deploy plan holds across serving versions (`deploy/handed.ts`): the
 * fields the doors' code and their app read, each found by their compiler
 * (`ci/kit/answer-reads.ts`), and no other. The app is its served scripts
 * (`src/pages.ts` `STATIC`), typed by the routes' answers (`src/app.ts` `AppAnswer`). And
 * the doors' tests' own types of the owner's answers past those (`test/answers.ts`
 * `TestAnswers`) are what the owner answers (`docs/decisions/untangle-2026-11/answer-readers.md`).
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  type AnswerRead, answerReads, readerProgram, SERVED, unanswered,
} from "../../ci/kit/answer-reads";
import { PLATFORM } from "../../ci/paths";
import { doorTable } from "../../contract/src/doors";
import { STATIC, STATIC_PREFIX } from "../src/pages";

/** Every module of the doors' own source, from `platform/`. */
function sources(dir: string): string[] {
  return readdirSync(join(PLATFORM, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sources(`${dir}/${entry.name}`)
      : entry.name.endsWith(".ts") ? [`${dir}/${entry.name}`] : []);
}

/** The readers a deploy pairs with the owner: the doors' code, and the app's served scripts. */
const READERS = Object.freeze([
  ...sources("doors/src"),
  ...Object.keys(STATIC).filter((name) => name.endsWith(".js")).map((name) => `doors/app/${name}`),
]);
const TEST_ANSWERS = "doors/test/answers.ts#TestAnswers";
const OWNER = "owner/src/owner-do.ts#OwnerDO";

/** The module of a `<path>#<name>`. */
const moduleOf = (named: string) => named.split("#")[0]!;

/** `door.field` for each read, sorted, once each. */
const named = (reads: readonly AnswerRead[]) =>
  [...new Set(reads.map(({ door, field }) => `${door}.${field}`))].sort();

/** Each answer field the table declares the doors read: its fields, but `unread` ones. */
function declared(): string[] {
  return doorTable().flatMap((row) => row.answer === undefined ? []
    : Object.keys({ ...row.answer.required, ...row.answer.optional })
      .filter((field) => !(row.answer!.unread ?? []).includes(field))
      .map((field) => `${row.door}.${field}`)).sort();
}


/** A probe of the doors and of the app, compiled beside them: each kind of read, and refusal. */
const PROBE = "doors/src/zz-probe.ts";
const APP_PROBE = "doors/app/zz-probe.js";
const PROBES = Object.freeze({
  [PROBE]: [
    'import type { DoorAnswer } from "../../contract/src/owner";',
    'declare const decided: DoorAnswer<"runDecide">;',
    'declare const listed: DoorAnswer<"connectionList">;',
    "declare const passed: object;",
    "declare function keep(listing: { connections: unknown }): void;",
    'export const asked = "verdict" in decided;',
    'export const bare = "x" in passed;',
    "export const told = (decided as { verdict: string }).verdict;",
    "export const said = (decided as unknown as { verdict: string }).verdict;",
    "keep(listed);",
    "declare function loose(value: any): void;",
    "declare const key: string;",
    "loose(listed);",
    "export const whole = (listed as any).connections;",
    "export const keyed = listed[key];",
    "export interface Typed {",
    "  readonly grantList: { readonly clients: string };",
    "  readonly noticeList: object;",
    "  readonly tierRead: { readonly tier: string };",
    "}",
    "export class Owner {",
    "  async grantList() { return { clients: [] as string[] }; }",
    "  async tierRead() { return { tier: 'free' }; }",
    "}",
  ].join("\n"),
  [APP_PROBE]: [
    'import { call } from "/app/static/api.js";',
    'const { notices, gone } = await call("notices");',
    "export { notices, gone };",
    "function shown(view) { return view.later; }",
    'export const later = shown(await call("notices"));',
    "const path = String(gone);",
    "export const lost = (await call(path)).field;",
  ].join("\n"),
});

/**
 * The readers, the probes beside them, the doors' tests' types and the owner, compiled once,
 * by the first test that asks: a test alone compiles them itself.
 */
let compiled: ReturnType<typeof readerProgram> | undefined;
const readers = () => compiled ??= readerProgram(
  [...READERS, moduleOf(TEST_ANSWERS), moduleOf(OWNER)], SERVED, PROBES);

// Large (`ci/classes.ts`): the compiler types every expression of the doors' source, and the
// owner's answers, whose cost grows with that source; measured in the decision log
// (`docs/decisions/untangle-2026-11/test-races.md`).
describe("the owner's answers the doors read", { tags: ["large"] }, () => {

  it("are what the table declares: every field it declares read, and no other", () => {
    const { reads, undeclared, unheld } = answerReads(readers(), READERS);
    const read = named(reads);
    const table = declared();
    expect(read.filter((each) => !table.includes(each)), "read, not declared").toEqual([]);
    expect(table.filter((each) => !read.includes(each)), "declared, not read").toEqual([]);
    expect(undeclared.map(({ door, field, at }) => `${at}: ${door}.${field}`)).toEqual([]);
    expect(unheld).toEqual([]);
  });

  it("are read from the app's scripts by the path the doors serve them at", () => {
    expect(SERVED).toEqual({ [`${STATIC_PREFIX}*`]: ["doors/app/*"] });
  });

  it("past what the doors read, are typed by the doors' tests as the owner answers them", () => {
    expect(unanswered(readers(), TEST_ANSWERS, OWNER)).toEqual([]);
  });

  it("find each read, and each read no type holds, in a probe of the doors and of the app", () => {
    const { reads, undeclared, unheld } = answerReads(readers(), [PROBE, APP_PROBE]);
    expect(named(reads)).toEqual(["connectionList.connections", "noticeList.notices"]);
    expect(undeclared.map(({ door, field, at }) => `${at}: ${door}.${field}`)).toEqual([
      "doors/src/zz-probe.ts:6: runDecide.verdict", "doors/app/zz-probe.js:2: noticeList.gone"]);
    expect(unheld).toEqual([
      'doors/src/zz-probe.ts:7: an `in` check of "x" on a bare object',
      "doors/src/zz-probe.ts:8: a cast of an answer to { verdict: string; }",
      "doors/src/zz-probe.ts:9: a cast of an answer to { verdict: string; }",
      "doors/src/zz-probe.ts:13: an answer handed to any",
      "doors/src/zz-probe.ts:14: a cast of an answer to any",
      "doors/src/zz-probe.ts:15: a read of an answer by a key no type names",
      "doors/app/zz-probe.js:5: an answer handed to any",
      'doors/app/zz-probe.js:7: a read of "field" from never']);
    expect(unanswered(readers(), `${PROBE}#Typed`, `${PROBE}#Owner`)).toEqual([
      "grantList: Owner answers { clients: string[]; }", "noticeList: Owner has no such door"]);
  });
});

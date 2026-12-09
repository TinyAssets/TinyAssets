/**
 * The shapes one Worker hands another (`handed.json`): each names two platform Workers, its
 * sender and its parser, and lists its fields once, in known parts; each is read by name in
 * its parser's Worker or the contract (`taken`, a binding's `fields`, a connection's
 * `requested`), so no shape is listed that nothing reads; and each still handed is handed by
 * name in its sender's Worker or the contract (`hand`), so every sender is held to what the
 * listing says it hands. Each shape sent through an owner or gateway method is handed by name
 * at every send (`SENDS`); every other is built once, where it is answered or bound (`BUILT`).
 * Which way each is held across a deploy is `deploy/handed.ts`'s.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import ts from "typescript";

import { parse, workerSources } from "../../ci/kit/sources";
import { workerFolders } from "../../ci/wrangler";
import { hand, handedShapes, type ShapeName } from "../src/handed";
import table from "../handed.json" with { type: "json" };

const SHAPES = Object.entries(handedShapes()) as [ShapeName, ReturnType<
  typeof handedShapes>[ShapeName]][];
const PARTS = ["from", "to", "handed", "required", "always", "optional", "dropped"];

const SOURCES = workerSources();

/** The sources of `folder`'s Worker and of the contract, by path from `platform/`. */
function sources(folder: string): [string, string][] {
  return [...SOURCES].filter(([path]) => [folder, "contract"].some(
    (each) => path.startsWith(`${each}/src/`)));
}

/** Whether `pattern` is in a source of `folder`'s Worker or of the contract. */
function named(folder: string, pattern: RegExp): boolean {
  return sources(folder).some(([, text]) => pattern.test(text));
}

/**
 * Each owner or gateway method a shape is sent through, by the argument that carries it and
 * the shapes it may carry. Each call of one, in its sender's Worker or the contract, hands
 * that argument by name (`hand("<shape>", ...)`), so no send goes unheld.
 */
const SENDS: Readonly<Record<string, readonly [number, readonly ShapeName[]]>> = {
  egressOpen: [1, ["egress_request"]],
  egressReserve: [1, ["egress_reserve"]],
  egressSettle: [1, ["egress_settle"]],
  connectionPrepare: [1, ["connection_prepare"]],
  connectionCommit: [1, ["connection_commit"]],
  connectionRevoke: [1, ["connection_revoke"]],
  flowFinish: [1, ["flow_finish"]],
  sandboxBilled: [0, ["billed_event"]],
  admissionSet: [1, ["admission_admit", "admission_change"]],
  tierSet: [1, ["tier_change"]],
  exchange: [3, ["authorization_grant"]],
  sealDoorbell: [3, ["doorbell_input"]],
  verifyDoorbell: [3, ["doorbell_input"]],
  credit: [4, ["credit_read"]],
  listing: [4, ["listing_read"]],
  ringDoorbell: [5, ["ring_request"]],
};

/**
 * Each other shape still handed, built at one site and handed there by name: what a Worker
 * answers its caller with, and the bindings the doors' binder hands the owner
 * (`contract/src/binding.ts`). Its sender's tests drive that site.
 */
const BUILT: readonly ShapeName[] = [
  "spend_succeeded", "spend_ended", "listed_model", "resealed", "started", "not_started",
  "network_answer", "meter_read", "meter_event", "metering", "subscription_limit",
  "account", "origin", "source", "vendor", "sandbox", "egress_token", "sync_token",
  "device_token", "run", "device", "inbound", "inbound_route", "reserved", "import",
  "import_bundle",
];

/** Each call of `method` in `files`, by its file and line, and the argument it sends. */
function calls(method: string, files: [string, string][]) {
  const found: { at: string; argument: ts.Expression | undefined }[] = [];
  for (const [path, text] of files) {
    const file = parse(path, text);
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === method) {
        const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
        found.push({ at: `${path}:${line}`, argument: node.arguments[SENDS[method]![0]] });
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  return found;
}

/** The shape `argument` hands by name, if it is a `hand("<shape>", ...)` call. */
function handed(argument: ts.Expression | undefined): string | undefined {
  const name = argument !== undefined && ts.isCallExpression(argument) &&
    ts.isIdentifier(argument.expression) && argument.expression.text === "hand"
    ? argument.arguments[0] : undefined;
  return name !== undefined && ts.isStringLiteral(name) ? name.text : undefined;
}

describe("the shapes one Worker hands another (handed.json)", () => {
  it.each(SHAPES)("%s names its two Workers and lists each field once", (_name, shape) => {
    const listed = [...shape.required, ...shape.always ?? [], ...shape.optional,
                    ...shape.dropped ?? []];
    expect(Object.keys(shape).filter((key) => !PARTS.includes(key))).toEqual([]);
    expect(workerFolders()).toEqual(expect.arrayContaining([shape.from, shape.to]));
    expect(shape.from).not.toBe(shape.to);
    expect([undefined, false]).toContain(shape.handed);
    expect(new Set(listed).size).toBe(listed.length);
  });

  it.each(SHAPES)("%s is read by name where its parser runs", (name, shape) => {
    expect(named(shape.to, new RegExp(`\\b(?:taken|fields|requested)\\([^()]*"${name}"\\)`)))
      .toBe(true);
  });

  it.each(SHAPES.filter(([, shape]) => shape.handed !== false))(
    "%s is handed by name where its sender runs", (name, shape) => {
      expect(named(shape.from, new RegExp(`\\bhand\\([^,]*"${name}"`))).toBe(true);
    });

  it("each shape still handed is sent through a method in SENDS or built at one site", () => {
    const sent = Object.values(SENDS).flatMap(([, shapes]) => shapes);
    const held = SHAPES.filter(([, shape]) => shape.handed !== false).map(([name]) => name);
    expect([...new Set(sent), ...BUILT].sort()).toEqual(held.sort());
    expect(BUILT.filter((name) => sent.includes(name))).toEqual([]);
  });

  it.each(Object.entries(SENDS))("every call of %s hands its shape by name", (method, sends) => {
    const [, shapes] = sends;
    const found = calls(method, sources(handedShapes()[shapes[0]!].from));
    expect(found.length).toBeGreaterThan(0);
    expect(found.filter(({ argument }) => !shapes.includes(handed(argument) as ShapeName))
      .map(({ at }) => at)).toEqual([]);
  });
});

describe("a sender, held to what its shape lists as handed (hand)", () => {
  /** A value of the shape `name` with every field it lists as handed. */
  const whole = (name: ShapeName) => {
    const { required, always = [], optional } = handedShapes()[name];
    return Object.fromEntries([...required, ...always, ...optional].map((field) => [field, 1]));
  };

  it.each(SHAPES)("hands %s with its handed fields, and not with one unlisted or one it " +
                  "always hands left out", (name, shape) => {
    expect(hand(name, whole(name))).toEqual(whole(name));
    expect(() => hand(name, { ...whole(name), unlisted: 1 })).toThrow(
      `a sender handed ${name} as ${JSON.stringify([...Object.keys(whole(name)), "unlisted"])}`);
    for (const field of [...shape.required, ...shape.always ?? []]) {
      const { [field]: _left, ...short } = whole(name);
      expect(() => hand(name, short), field).toThrow(`a sender handed ${name} as `);
    }
    expect(() => hand(name, null)).toThrow(`a sender handed ${name} as []`);
  });

  afterEach(() => {
    vi.doUnmock("../handed.json");
    vi.resetModules();
  });

  /** The contract's modules read again, with `shapes` over the listing's. */
  const listing = async (shapes: Record<string, object>) => {
    vi.resetModules();
    vi.doMock("../handed.json", () => ({ default: { shapes: { ...table.shapes, ...shapes } } }));
    return { handed: await import("../src/handed"), gateway: await import("../src/gateway") };
  };

  it("refuses a sender that hands a field its shape drops, or a shape no longer handed",
     async () => {
       // The gateway's refused settle as it hands `limit`, once `limit` is dropped again:
       // taken by the owner, and not handed.
       const failed = { state: "failed", reset: 1_765_195_260, limit: "upstream" } as const;
       const dropped = await listing({ spend_ended: { ...table.shapes.spend_ended,
                                                      optional: ["reset"], dropped: ["limit"] } });
       expect(() => dropped.gateway.outcomeLine(failed))
         .toThrow('a sender handed spend_ended as ["state","reset","limit"]');
       expect(dropped.gateway.outcomeLine({ state: "failed", reset: 1_765_195_260 }))
         .toBe('{"state":"failed","reset":1765195260}\n');
       const gone = await listing({ resealed: { ...table.shapes.resealed, handed: false } });
       expect(() => gone.handed.hand("resealed", { blob: "b", kid: "k", version: 2 }))
         .toThrow('a sender handed resealed as ["blob","kid","version"]');
       const now = await listing({});
       expect(now.gateway.outcomeLine(failed))
         .toBe('{"state":"failed","reset":1765195260,"limit":"upstream"}\n');
     });
});

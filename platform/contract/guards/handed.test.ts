/**
 * The shapes one Worker hands another (`handed.json`): each names two platform Workers, its
 * sender and its parser, and lists its fields once, in known parts; each is read by name in
 * its parser's Worker or the contract (`taken`, a binding's `fields`, a connection's
 * `requested`), so no shape is listed that nothing reads; and each still handed is handed by
 * name in its sender's Worker or the contract (`hand`), so every sender is held to what the
 * listing says it hands. Each is handed one way: sent through an owner or gateway method,
 * whose every reference the compiler finds is a call that hands it there (`SENDS`: by a
 * key, destructured, on `any` or by another `hand`, it fails); or built at one site and
 * handed there (`BUILT`): an answer, a ring request, or a binding, which the binder hands
 * through `handBinding`. Each is read from the syntax tree, never from text, so a comment
 * names nothing. Which way each is held across a deploy is `deploy/handed.ts`'s.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import ts from "typescript";

import { readerProgram } from "../../ci/kit/answer-reads";
import { parse, workerSources } from "../../ci/kit/sources";
import { PLATFORM } from "../../ci/paths";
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

/** The strings `expression` is, written out: a literal, or either arm of a choice of them. */
function literals(expression: ts.Expression | undefined): string[] {
  return expression === undefined ? []
    : ts.isStringLiteral(expression) ? [expression.text]
      : ts.isParenthesizedExpression(expression) ? literals(expression.expression)
        : ts.isConditionalExpression(expression)
          ? [...literals(expression.whenTrue), ...literals(expression.whenFalse)] : [];
}

/**
 * The strings written out in `node`'s calls of one of `callees`, by its name: in the first
 * argument alone where `first`, else in any.
 */
function literalCalls(node: ts.Node, callees: readonly string[], first = false): string[] {
  const found: string[] = [];
  const visit = (each: ts.Node): void => {
    if (ts.isCallExpression(each) && ts.isIdentifier(each.expression) &&
        callees.includes(each.expression.text)) {
      found.push(...(first ? [each.arguments[0]] : each.arguments).flatMap(literals));
    }
    ts.forEachChild(each, visit);
  };
  visit(node);
  return found;
}

/** The shapes `texts` hand by name: each `hand("<shape>", ...)` call's first argument. */
function handedIn(texts: readonly [string, string][]): Set<string> {
  return new Set(texts.flatMap(([path, text]) => literalCalls(parse(path, text), ["hand"], true)));
}

/** The shapes `texts` read by name: in a `taken`, a binding's `fields` or `requested` call. */
function readIn(texts: readonly [string, string][]): Set<string> {
  return new Set(texts.flatMap(([path, text]) =>
    literalCalls(parse(path, text), ["taken", "fields", "requested"])));
}

/** `read` of each Worker's sources and the contract's, read once a Worker. */
function byWorker(read: (texts: readonly [string, string][]) => Set<string>) {
  const found = new Map<string, Set<string>>();
  return (folder: string) => found.get(folder) ??
    found.set(folder, read(sources(folder))).get(folder)!;
}
const HANDED = byWorker(handedIn);
const READ = byWorker(readIn);

/**
 * Each owner or gateway method a shape is sent through, by the argument that carries it and
 * the shapes it may carry: every reference the compiler finds to one in its sender's Worker
 * or the contract is a call that hands that argument by name (`hand("<shape>", ...)`, or a
 * `const` assigned from one). A cast that erases the stub's type, with a key that is no
 * literal, finds none, and a value changed after `hand` is not read: `handed-senders.md`.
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
};
/** Where the methods in `SENDS` are declared: the owner's doors and the gateway's. */
const SERVICES = Object.freeze(["contract/src/owner-doors.ts", "contract/src/gateway.ts"]);

/**
 * The bindings, each handed by name in `handBinding` (`contract/src/binding.ts`), which the
 * binder hands every binding through.
 */
function bindings(): Set<string> {
  const file = parse("contract/src/binding.ts", SOURCES.get("contract/src/binding.ts")!);
  const found = file.statements.find((each) => ts.isFunctionDeclaration(each) &&
    each.name?.text === "handBinding");
  return new Set(found === undefined ? [] : literalCalls(found, ["hand"], true));
}

/**
 * Each other shape still handed, built at one site and handed there by name: what a Worker
 * answers its caller with; the ring request, which the owner builds and hands before it marks
 * a wake rung (`doorbellRequest`) and the gateway's `ringDoorbell` is handed; and each
 * binding. Its sender's tests drive that site.
 */
const BUILT: readonly string[] = [
  "spend_succeeded", "spend_ended", "listed_model", "resealed", "started", "not_started",
  "network_answer", "meter_read", "meter_event", "metering", "subscription_limit",
  "ring_request", ...bindings(),
];

/** A path from `platform/`. */
function fromPlatform(file: ts.SourceFile, root: string): string {
  return file.fileName.slice(root.length + 1);
}

/**
 * Each reference to a method in `SENDS` (declared in `SERVICES`) in the files of `program`
 * under `folders`, by the compiler: a call that hands its argument by name passes, and any
 * other is a problem, by its file and line. A call that hands it otherwise, or not at all;
 * a reference that is no call (by a key, destructured, `.call`, `.bind`, passed on); a key
 * the compiler cannot read on a service's stub (`stub[name]`); and a method's name on a
 * receiver of type `any`, each fail. "By name" is the contract's `hand`, as the compiler
 * resolves it. What a `const` from `hand` meets before the send is not read (a mutation).
 */
function sendProblems(program: ts.Program, root: string, folders: readonly string[]):
    { problems: string[]; calls: Map<string, number> } {
  const checker = program.getTypeChecker();
  const problems: string[] = [];
  const calls = new Map<string, number>();
  /** The method in `SENDS` `symbol` is, if it is one. */
  const sent = (symbol: ts.Symbol | undefined): string | undefined =>
    symbol !== undefined && Object.hasOwn(SENDS, symbol.name) &&
      (symbol.declarations ?? []).some(
      (each) => ts.isMethodSignature(each) &&
        SERVICES.includes(fromPlatform(each.getSourceFile(), root))) ? symbol.name : undefined;
  /** Whether `node`'s type is `any`, which names no declaration. */
  const untyped = (node: ts.Node) =>
    (checker.getTypeAtLocation(node).flags & ts.TypeFlags.Any) !== 0;
  /** Whether `node`'s type carries a method in `SENDS`: a service's stub. */
  const service = (node: ts.Node) => {
    const type = checker.getTypeAtLocation(node);
    return Object.keys(SENDS).some((method) => sent(type.getProperty(method)) !== undefined);
  };
  /** Whether `callee` is the contract's `hand` (`contract/src/handed.ts`), however imported. */
  const isHand = (callee: ts.Expression): boolean => {
    let symbol = ts.isIdentifier(callee) ? checker.getSymbolAtLocation(callee) : undefined;
    if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0) {
      symbol = checker.getAliasedSymbol(symbol);
    }
    return (symbol?.declarations ?? []).some((each) => ts.isFunctionDeclaration(each) &&
      each.name?.text === "hand" &&
      fromPlatform(each.getSourceFile(), root) === "contract/src/handed.ts");
  };
  /** The shape `argument` hands by name: in a `hand` call, or a `const` assigned from one. */
  const handedBy = (argument: ts.Expression | undefined): string | undefined => {
    if (argument !== undefined && ts.isIdentifier(argument)) {
      const declared = checker.getSymbolAtLocation(argument)?.valueDeclaration;
      return declared !== undefined && ts.isVariableDeclaration(declared) &&
        (ts.getCombinedNodeFlags(declared) & ts.NodeFlags.Const) !== 0
        ? handedBy(declared.initializer) : undefined;
    }
    return argument !== undefined && ts.isCallExpression(argument) &&
      isHand(argument.expression) && argument.arguments[0] !== undefined &&
      ts.isStringLiteral(argument.arguments[0]) ? argument.arguments[0].text : undefined;
  };
  for (const file of program.getSourceFiles()) {
    const path = fromPlatform(file, root);
    if (!folders.some((folder) => path.startsWith(`${folder}/src/`))) {
      continue;
    }
    const at = (node: ts.Node) =>
      `${path}:${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1}`;
    const visit = (node: ts.Node): void => {
      const parent = node.parent;
      let method: string | undefined;
      if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
        method = sent(checker.getSymbolAtLocation(node));
        const call = parent.parent;
        if (method !== undefined && ts.isCallExpression(call) && call.expression === parent) {
          calls.set(method, (calls.get(method) ?? 0) + 1);
          const [index, shapes] = SENDS[method]!;
          if (!(shapes as readonly string[]).includes(handedBy(call.arguments[index]) ?? "")) {
            problems.push(`${at(node)}: ${method} sends what it does not hand by name`);
          }
          method = undefined;
        } else if (method === undefined && Object.hasOwn(SENDS, parent.name.text) &&
                   untyped(parent.expression)) {
          problems.push(`${at(node)}: ${parent.name.text} is reached on a receiver of type any`);
        }
      } else if (ts.isElementAccessExpression(node)) {
        // The key's names, as its type spells them: each literal of a union of literals.
        const type = checker.getTypeAtLocation(node.argumentExpression);
        const names = (type.isUnion() ? type.types : [type]).map((each) =>
          each.isStringLiteral() ? each.value : undefined);
        if (names.every((name) => name !== undefined)) {
          const receiver = checker.getTypeAtLocation(node.expression);
          method = names.map((name) => sent(receiver.getProperty(name!)) ??
            (Object.hasOwn(SENDS, name!) && untyped(node.expression) ? name : undefined))
            .find((name) => name !== undefined);
        } else if (service(node.expression)) {
          problems.push(`${at(node)}: a service's method is reached by a key the guard cannot ` +
                        "read");
        }
      } else if (ts.isBindingElement(node) && ts.isObjectBindingPattern(parent)) {
        const key = node.propertyName ?? node.name;
        method = ts.isIdentifier(key) || ts.isStringLiteral(key)
          ? sent(checker.getTypeAtLocation(parent).getProperty(key.text)) : undefined;
      }
      if (method !== undefined) {
        problems.push(`${at(node)}: ${method} is reached other than by a call`);
      }
      ts.forEachChild(node, visit);
    };
    ts.forEachChild(file, visit);
  }
  return { problems, calls };
}

/** The Workers that send through a method in `SENDS`. */
const SENDERS = [...new Set(Object.values(SENDS).map(([, [shape]]) =>
  handedShapes()[shape!].from))];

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
    expect(READ(shape.to).has(name)).toBe(true);
  });

  it.each(SHAPES.filter(([, shape]) => shape.handed !== false))(
    "%s is handed by name where its sender runs", (name, shape) => {
      expect(HANDED(shape.from).has(name)).toBe(true);
    });

  it("reads a shape's name from a call, never from a comment", () => {
    const probe = (text: string): [string, string][] => [["probe.ts", text]];
    expect(handedIn(probe('// hand("metering", read)\nexport const a = 1;\n')).size).toBe(0);
    expect(handedIn(probe('/** hand("metering", read) */\nexport const a = 1;\n')).size)
      .toBe(0);
    expect(readIn(probe('// taken("metering")\nexport const a = 1;\n')).size).toBe(0);
    expect([...handedIn(probe('export const a = hand("metering", read);\n'))])
      .toEqual(["metering"]);
    expect([...handedIn(probe('export const a = hand(up ? "started" : "not_started", b);\n'))])
      .toEqual(["started", "not_started"]);
  });

  it("each shape still handed is sent through a method in SENDS or built at one site", () => {
    const sent = Object.values(SENDS).flatMap(([, shapes]) => shapes);
    const held = SHAPES.filter(([, shape]) => shape.handed !== false).map(([name]) => name);
    expect([...new Set(sent), ...BUILT].sort()).toEqual(held.sort());
    expect(BUILT.filter((name) => sent.includes(name as ShapeName))).toEqual([]);
  });

  it("every reference to a method in SENDS is a call that hands its shape by name", () => {
    const roots = [...SOURCES.keys()].filter((path) =>
      SENDERS.some((folder) => path.startsWith(`${folder}/src/`)));
    const { problems, calls } = sendProblems(readerProgram(roots), PLATFORM,
                                               [...SENDERS, "contract"]);
    expect(problems).toEqual([]);
    expect(Object.keys(SENDS).filter((method) => !calls.has(method))).toEqual([]);
  });

  it("refuses a send by a key, destructured, by `.call` or `.bind`, on `any`, or not handed " +
     "by the contract's hand", () => {
       const probe = "doors/src/handed-probe.ts";
       const lines = [
         'import type { OwnerDoors } from "../../contract/src/owner-doors";',
         'import { hand } from "../../contract/src/handed";',
         "declare const stub: OwnerDoors;",
         "declare const binding: never;",
         "export async function probe() {",
         '  await stub.tierSet(binding, hand("tier_change", { tier: "free" }));',
         '  const tier = hand("tier_change", { tier: "paid" });',
         "  await stub.tierSet(binding, tier);",
         '  await stub.tierSet(binding, { tier: "free" });',
         '  await stub.admissionSet(binding, hand("tier_change", { tier: "free" }));',
         '  let later = hand("tier_change", { tier: "free" });',
         "  await stub.tierSet(binding, later);",
         '  await stub["tierSet"](binding, tier);',
         "  const { tierSet } = stub;",
         "  await stub.tierSet.call(stub, binding, tier);",
         "  return [tierSet, stub.tierSet.bind(stub), later = tier];",
         "}",
         "export async function untyped(name: \"tierSet\", key: string) {",
         "  await (stub as any).tierSet(binding, tier);",
         "  await stub[name](binding, tier);",
         "  await stub[key](binding, tier);",
         "  await stub[`tierSet`](binding, tier);",
         "  const hand = <T>(_shape: string, value: T) => value;",
         '  await stub.tierSet(binding, hand("tier_change", { tier: "free" }));',
         "}",
         'declare const tier: { tier: "free" };',
       ];
       const { problems } = sendProblems(
         readerProgram([probe], {}, { [probe]: `${lines.join("\n")}\n` }), PLATFORM, ["doors"]);
       expect(problems).toEqual([
         `${probe}:9: tierSet sends what it does not hand by name`,
         `${probe}:10: admissionSet sends what it does not hand by name`,
         `${probe}:12: tierSet sends what it does not hand by name`,
         `${probe}:13: tierSet is reached other than by a call`,
         `${probe}:14: tierSet is reached other than by a call`,
         `${probe}:15: tierSet is reached other than by a call`,
         `${probe}:16: tierSet is reached other than by a call`,
         `${probe}:19: tierSet is reached on a receiver of type any`,
         `${probe}:20: tierSet is reached other than by a call`,
         `${probe}:21: a service's method is reached by a key the guard cannot read`,
         `${probe}:22: tierSet is reached other than by a call`,
         `${probe}:24: tierSet sends what it does not hand by name`,
       ]);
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
    return { handed: await import("../src/handed"), gateway: await import("../src/gateway"),
             binding: await import("../src/binding"),
             wakes: { ...await import("../src/wake-kinds"),
                      ...await import("../src/wake-records") } };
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

  // An account binding as the doors' version before bound it, before `vendor` was handed.
  const before = { owner: "user_owner", caller: "user_owner", origin: null };

  it("parses what a release before bound, and holds what this binder hands to the listing",
     async () => {
       // `vendor` made `always` (the step before `required`): the owner, deployed before the
       // doors, still parses an account bound without it, and this tree's binder may not
       // hand one so.
       const always = await listing({ account: { ...table.shapes.account, always: ["vendor"],
                                                 optional: table.shapes.account.optional
                                                   .filter((field) => field !== "vendor") } });
       expect(always.binding.accountBinding(before)).toEqual(before);
       expect(() => always.binding.handBinding("account", before))
         .toThrow('a sender handed account as ["owner","caller","origin"]');
       const vendor = { ...before, vendor: null };
       expect(always.binding.handBinding("account", always.binding.accountBinding(vendor)))
         .toEqual(vendor);
       // A binding shape no longer handed is still parsed, and refused where it is handed.
       const gone = await listing({ device: { ...table.shapes.device, handed: false } });
       const device = { ...before, device: "d".repeat(16) };
       expect(gone.binding.deviceBinding(device)).toEqual(device);
       expect(() => gone.binding.handBinding("device", device))
         .toThrow('a sender handed device as ["owner","caller","origin","device"]');
     });

  it("refuses a ring request where it is built, before the owner marks the wake rung",
     async () => {
       const gone = await listing({ ring_request: { ...table.shapes.ring_request,
                                                    handed: false } });
       const [kind] = gone.wakes.wakeKinds().filter((each) => each.push !== null);
       const wake = { agent_id: "a1", changes: [], after: "0".repeat(64), read: [] };
       expect(() => gone.wakes.doorbellRequest(kind!, "sub_x", wake, "w1", 1))
         .toThrow('a sender handed ring_request as ["headers","body","event_id"]');
     });
});

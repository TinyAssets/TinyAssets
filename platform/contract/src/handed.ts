/**
 * The shapes one Worker hands another over RPC that a strict parser reads (`handed.json`), by
 * name: each parser takes its fields here and nowhere else, so what a release hands and takes
 * is data at every commit, which `deploy/handed.ts` holds to the deploy order, against the base
 * branch and against the versions the stage serves.
 */
import table from "../handed.json" with { type: "json" };

import { frozen, keyed } from "./checks.ts";

/** A shape's name in `handed.json`. */
export type ShapeName = keyof typeof table.shapes;

/**
 * A shape: the Worker that hands it and the one that parses it, and whether it hands it at
 * all (`handed: false`: its parser still takes it, for a release before that handed it); the
 * fields it always hands, the ones it always hands that the parser takes as if optional (the
 * step between the two, either way), the ones it hands when it has them, and the ones the
 * parser takes that are not handed (by a release before, or not yet).
 */
export interface Shape {
  readonly from: string;
  readonly to: string;
  readonly handed?: false;
  readonly required: readonly string[];
  readonly optional: readonly string[];
  readonly always?: readonly string[];
  readonly dropped?: readonly string[];
}

/** Every shape, by its name, as the data file has it, frozen whole. */
export function handedShapes(): Readonly<Record<ShapeName, Shape>> {
  return frozen(table.shapes as Record<ShapeName, Shape>);
}

/** A shape's fields, by part. */
export type Listed = Pick<Shape, "required" | "always" | "optional" | "dropped">;

/**
 * What a parser of `shape` takes, as `keyed` holds it: each required field, then any always,
 * optional or dropped one.
 */
export function takes({ required, always = [], optional, dropped = [] }: Listed):
    readonly [readonly string[], readonly string[]] {
  return [required, [...always, ...optional, ...dropped]];
}

/** What a parser of the shape `name` takes (`takes`). */
export function taken(name: ShapeName): readonly [readonly string[], readonly string[]] {
  return takes(handedShapes()[name]);
}

/**
 * What a sender of `shape` hands, as `keyed` holds it: each required and always field every
 * time, then any optional one; never a dropped one.
 */
export function hands({ required, always = [], optional }: Listed):
    readonly [readonly string[], readonly string[]] {
  return [[...required, ...always], optional];
}

/**
 * `value`, as the sender of the shape `name` hands it, held to `hands` (and to nothing at all
 * where the shape is `handed: false`): each sender passes what it hands through here, so one
 * that hands a field taken and not handed (`dropped`), or one not listed, fails in its own
 * tests before the deploy hold allows the step that stops taking it. A throw names the shape
 * and the keys, never a value: it is this tree's bug.
 */
export function hand<T>(name: ShapeName, value: T): T {
  const shape = handedShapes()[name];
  if (shape.handed === false || !keyed(value, ...hands(shape))) {
    const keys = typeof value === "object" && value !== null ? Object.keys(value) : [];
    throw new Error(`a sender handed ${name} as ${JSON.stringify(keys)}, which handed.json ` +
                    "does not list as what its sender hands");
  }
  return value;
}

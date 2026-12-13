/**
 * Where a run runs, as data (ADR-040 decisions 3 and 4): the kinds of place, the platform's
 * orders of them by the kind of work (`placement.json`), what each place TinyAssets runs
 * itself can do (`place-kinds.json`, in `can.ts`'s vocabulary), and what work needs when
 * its agent's file names nothing.
 * The owner's own orders and each agent's places are the owner policy's `places` table
 * (`policy-document.ts`), held to the same check; the owner object's admission reads both
 * (`owner/src/runs.ts` `choose`).
 */
import { CAN, type Can, canList } from "./can.ts";
import { keyed } from "./checks.ts";
import { Refusal } from "./refusal.ts";
import type { PlacesPolicy } from "./policy-document.ts";
import platform from "../placement.json" with { type: "json" };
import kinds from "../place-kinds.json" with { type: "json" };

/**
 * The kinds of place: a vendor's own agent with a push door or without one, the owner's
 * paired device, and the owner's sandbox.
 */
export const PLACE_KINDS = Object.freeze(["main_push", "main_pull", "device",
                                          "sandbox"] as const);
export type PlaceKind = (typeof PLACE_KINDS)[number];
/**
 * The kinds of work an order is for: a run a person waits on, a run no one waits on
 * (`placement.json`'s `about` lists each), and one no one waits on with a due.
 */
export const ORDERS = Object.freeze(["attended", "unattended", "unattended_due"] as const);
export type OrderName = (typeof ORDERS)[number];

/**
 * Why a run waits, as its `code` tells every client: no place can take it on what the owner
 * allows, and a key they connected could, were it allowed (`owner/src/runs.ts` `#pick`'s
 * offer). The owner's app offers that key for this run or as a fallback; the canary moves its
 * own full run onto it (`deploy/canary.ts`).
 */
export const KEY_OFFERED = "key_offered";

/**
 * The kind of place every list of places names last, if at all: the sandbox, which costs
 * (ADR-040 decision 5). The owner's app keeps it last as the owner reorders (`places`).
 */
export const LAST_PLACE: PlaceKind = "sandbox";

/** The refusal of a places list that puts the sandbox anywhere but last. */
export const SANDBOX_NOT_LAST = "invalid places policy: the sandbox is the last place in " +
  "every order, so a list of places names it last or not at all";

/** A list of places: distinct kinds, at least one, the sandbox last if named. */
export function checkPlaces(value: unknown): void {
  if (!Array.isArray(value) || value.length === 0 || new Set(value).size !== value.length
      || !value.every((kind) => (PLACE_KINDS as readonly unknown[]).includes(kind))) {
    throw new Refusal("invalid", "invalid places policy: a list of places is distinct kinds " +
                      `of ${PLACE_KINDS.join(", ")}, at least one`);
  }
  const last = value.indexOf(LAST_PLACE);
  if (last !== -1 && last !== value.length - 1) {
    throw new Refusal("invalid", SANDBOX_NOT_LAST);
  }
}

/** What work needs when its agent's file names nothing. */
export const DEFAULT_NEEDS: readonly Can[] = Object.freeze(["tinyassets"]);

/** A list of `CAN`, distinct; `name` names it for the refusal. */
function checkCan(value: unknown, name: string): readonly Can[] {
  if (!canList(value)) {
    throw new Refusal("invalid", `${name} is distinct kinds of ${CAN.join(", ")}`);
  }
  return Object.freeze([...value]);
}

/** The platform's orders and `warm_first`, as `placement.json` holds them. */
export interface Orders {
  readonly attended: readonly PlaceKind[];
  readonly unattended: readonly PlaceKind[];
  readonly unattended_due: readonly PlaceKind[];
  /**
   * Within one kind of place, a conversation's next input prefers the one holding its warm
   * session. Read once a kind holds more than one place for a run (devices: PL4 and PL5).
   */
  readonly warm_first: boolean;
}

function ordersOf(value: unknown): Orders {
  if (!keyed(value, [...ORDERS, "warm_first"], ["about"])
      || typeof value["warm_first"] !== "boolean") {
    throw new Refusal("invalid", "contract/placement.json holds an order for each of " +
                      `${ORDERS.join(", ")}, warm_first and an about text`);
  }
  const order = (name: OrderName): readonly PlaceKind[] => {
    checkPlaces(value[name]);
    return Object.freeze([...value[name] as PlaceKind[]]);
  };
  return { attended: order("attended"), unattended: order("unattended"),
           unattended_due: order("unattended_due"), warm_first: value["warm_first"] };
}

/** What each place TinyAssets runs itself can do. */
interface PlaceCan {
  readonly device: readonly Can[];
  readonly sandbox: readonly Can[];
}

function placeCanOf(value: unknown): PlaceCan {
  if (!keyed(value, ["device", "sandbox"], ["about"])) {
    throw new Refusal("invalid", "contract/place-kinds.json holds device, sandbox and an " +
                      "about text");
  }
  return { device: checkCan(value["device"], "the device's can"),
           sandbox: checkCan(value["sandbox"], "the sandbox's can") };
}

/** The platform's own orders (`placement.json`), checked as an owner's are. */
export function platformOrders(): Orders {
  return ordersOf(platform);
}

/** The places TinyAssets runs itself, and what each can do (`place-kinds.json`). */
export function placeCan(): PlaceCan {
  return placeCanOf(kinds);
}

/**
 * The places a run of `agent` is offered to, in order, for work of `kind`: the owner's own
 * order for it, else the platform's, holding only the places the agent's name may use (its
 * own `places`, else the owner's `default_places`, else every place).
 */
export function orderFor(places: PlacesPolicy | undefined, agent: string, kind: OrderName):
    readonly PlaceKind[] {
  const order = places?.order?.[kind] ?? platformOrders()[kind];
  return order.filter((place) => mayUse(places, agent, place));
}

/**
 * Whether the agent named `agent` may use a place of kind `place`: its own `places`, else the
 * owner's `default_places`, else every place.
 */
export function mayUse(places: PlacesPolicy | undefined, agent: string, place: PlaceKind):
    boolean {
  const allowed = places?.agents?.[agent]?.places ?? places?.default_places ?? null;
  return allowed === null || allowed.includes(place);
}

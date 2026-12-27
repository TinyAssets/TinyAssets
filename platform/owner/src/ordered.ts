/**
 * Values that carry a place in one of the object's orders, opaque to anyone without the
 * object's id key (`ledger_ids`, which the export carries, so a restored owner reads its own
 * back): a mail's id its seq (`orderedId`), and a collection reader's cursor its place in the
 * collections' clock, one collection's seqs or one row's history (`cursorAt`). Neither says how
 * many changes came before it, or between two of them, and the object reads the place back.
 */
import { Buffer } from "node:buffer";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { HEX32 } from "../../contract/src/ids";
import type { OwnerStorage } from "./gate";

/** A fresh key for `orderedId`: 32 random bytes, kept in the object. */
export function idKey(): Uint8Array {
  return new Uint8Array(randomBytes(32));
}

/** The object's id key, made in the caller's unit the first time one is needed. */
export function heldIdKey(sql: OwnerStorage["sql"]): Uint8Array {
  const held = readIdKey(sql);
  if (held !== null) {
    return held;
  }
  const made = idKey();
  sql.exec("INSERT INTO ledger_ids (only, id_key) VALUES (1, ?)",
           Buffer.from(made).toString("hex"));
  return made;
}

/** The object's id key, or null before one is made. A read. */
export function readIdKey(sql: OwnerStorage["sql"]): Uint8Array | null {
  const held = sql.exec<{ id_key: string }>("SELECT id_key FROM ledger_ids").toArray()[0];
  return held === undefined ? null : Uint8Array.from(Buffer.from(held.id_key, "hex"));
}

/**
 * A 64-bit word's bytes: a Feistel half, a nonce, a place, an incarnation and a cursor's tag;
 * a cursor's place and incarnation are two, its body (nonce, place, incarnation) three.
 */
const WORD_BYTES = 8;
const PLACED_BYTES = 2 * WORD_BYTES;
const BODY_BYTES = 3 * WORD_BYTES;

function round(key: Uint8Array, index: number, half: Buffer): Buffer {
  return createHmac("sha256", key).update(Buffer.from([index])).update(half).digest()
    .subarray(0, WORD_BYTES);
}

function xor(a: Buffer, b: Buffer): Buffer {
  const out = Buffer.alloc(a.length);
  for (let i = 0; i < a.length; i++) {
    out[i] = a[i]! ^ b[i]!;
  }
  return out;
}

/**
 * An id for `key` (a mail's seq): 32 hex, a keyed permutation (a four-round Feistel network
 * over HMAC-SHA256) of the key and eight random bytes. Opaque to anyone without the object's
 * key, so it says nothing of the seq or the volume, and the object reads the seq back.
 */
export function orderedId(idKeyBytes: Uint8Array, key: number): string {
  let left = Buffer.alloc(WORD_BYTES);
  left.writeBigUInt64BE(BigInt(key));
  let right = Buffer.from(randomBytes(WORD_BYTES));
  for (let i = 0; i < 4; i++) {
    [left, right] = [right, xor(left, round(idKeyBytes, i, right))];
  }
  return Buffer.concat([left, right]).toString("hex");
}

/** The key an `orderedId` carries, or null for text that is not one (any 32 hex decodes). */
export function idOrder(idKeyBytes: Uint8Array, id: string): number | null {
  if (!HEX32.test(id)) {
    return null;
  }
  const whole = Buffer.from(id, "hex");
  let left = whole.subarray(0, WORD_BYTES);
  let right = whole.subarray(WORD_BYTES);
  for (let i = 3; i >= 0; i--) {
    [right, left] = [left, xor(right, round(idKeyBytes, i, left))];
  }
  const key = left.readBigUInt64BE();
  return key <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(key) : null;
}

const CURSOR = /^[0-9a-f]{64}$/;

/** An incarnation: 16 hex, what a cursor is of besides its place (`cursorAt`). */
const INCARNATION = /^[0-9a-f]{16}$/;

/**
 * `bytes` bytes of HMAC-SHA256 under the key, over what they are for (`use`), the order the
 * cursor is in (`order`) and `data`. A Feistel round's input starts with a byte under 4, and
 * this one with a letter, so no two of them meet under the one key.
 */
function mac(key: Uint8Array, use: "mask" | "tag", order: string, data: Buffer,
             bytes: number): Buffer {
  return createHmac("sha256", key).update(`${use}\n${order}\n`).update(data).digest()
    .subarray(0, bytes);
}

/**
 * A cursor at `place` in `order` (the collections' clock, one collection's seqs, or one row's
 * history), of `incarnation` (the object's, 16 hex, which a wipe or a restore makes anew):
 * eight random bytes, the place and the incarnation masked under them, and a tag over both and
 * the order. So it says nothing of its place, two cursors at one place differ, one made up,
 * altered or given for another order is refused, and one of another incarnation is told
 * apart. 64 hex.
 */
export function cursorAt(key: Uint8Array, order: string, place: number,
                         incarnation: string): string {
  if (!INCARNATION.test(incarnation)) {
    throw new Error("an incarnation is 16 hex");
  }
  const nonce = randomBytes(WORD_BYTES);
  const placed = Buffer.alloc(PLACED_BYTES);
  placed.writeBigInt64BE(BigInt(place));
  Buffer.from(incarnation, "hex").copy(placed, WORD_BYTES);
  const masked = xor(placed, mac(key, "mask", order, nonce, PLACED_BYTES));
  const body = Buffer.concat([nonce, masked]);
  return Buffer.concat([body, mac(key, "tag", order, body, WORD_BYTES)]).toString("hex");
}

/** The place and incarnation a `cursorAt` cursor in `order` names, or null for anything else. */
export function cursorPlace(key: Uint8Array, order: string, cursor: string):
    { readonly place: number; readonly incarnation: string } | null {
  if (!CURSOR.test(cursor)) {
    return null;
  }
  const whole = Buffer.from(cursor, "hex");
  const body = whole.subarray(0, BODY_BYTES);
  if (!timingSafeEqual(whole.subarray(BODY_BYTES), mac(key, "tag", order, body, WORD_BYTES))) {
    return null;
  }
  const placed = xor(body.subarray(WORD_BYTES),
                     mac(key, "mask", order, body.subarray(0, WORD_BYTES), PLACED_BYTES));
  const place = placed.readBigInt64BE();
  return place <= BigInt(Number.MAX_SAFE_INTEGER) && place >= BigInt(Number.MIN_SAFE_INTEGER)
    ? { place: Number(place), incarnation: placed.subarray(WORD_BYTES).toString("hex") } : null;
}

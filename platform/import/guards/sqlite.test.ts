/**
 * The census's storage (`sqlite.ts`) binds bytes as the owner object's runtime does: every
 * form of them a blob, empty ones too, where Node's SQLite alone binds empty bytes that have no
 * memory as NULL (`census-content-id.md`).
 */
import { describe, expect, it } from "vitest";

import { inMemory } from "../sqlite";

describe("the census's storage", () => {
  it("binds bytes in every form as a blob of exactly them, empty bytes as an empty blob", () => {
    // Each form, and the bytes it must read back.
    const forms: [string, ArrayBuffer | Uint8Array, number[]][] = [
      ["an empty ArrayBuffer", new ArrayBuffer(0), []],
      ["an empty slice, as the files plane makes it", Uint8Array.of(1, 2).buffer.slice(1, 1), []],
      ["an empty ArrayBuffer's view", new Uint8Array(new ArrayBuffer(0)), []],
      ["Buffer.alloc(0)", Buffer.alloc(0), []],
      ["an empty view into a larger buffer", Uint8Array.of(1, 2).subarray(1, 1), []],
      ["an ArrayBuffer of bytes", Uint8Array.of(0, 1, 255).buffer, [0, 1, 255]],
      ["a view of bytes", Uint8Array.of(0, 1, 255), [0, 1, 255]],
      ["a view of bytes at an offset", Uint8Array.of(9, 0, 1, 255, 9).subarray(1, 4), [0, 1, 255]],
    ];
    const stored = inMemory((storage) => {
      storage.sql.exec("CREATE TABLE bound_forms (form TEXT, bytes)");
      for (const [form, bytes] of forms) {
        storage.sql.exec("INSERT INTO bound_forms VALUES (?, ?)", form, bytes);
      }
      return storage.sql.exec<{ form: string; kind: string; bytes: ArrayBuffer }>(
        "SELECT form, typeof(bytes) AS kind, bytes FROM bound_forms").toArray()
        .map((row) => [row.form, row.kind, [...new Uint8Array(row.bytes)]]);
    });
    expect(stored).toEqual(forms.map(([form, , bytes]) => [form, "blob", bytes]));
  });
});

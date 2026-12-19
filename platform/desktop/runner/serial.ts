/**
 * Work that runs one at a time by its key, each after the one asked before it, whether that
 * one failed or not: the runner's syncs (`run.ts`), and the app's writes of one kept file
 * (`app/keychain.ts` `Kept`) and of its pairing's record (`app/pairing.ts`).
 */
export class Serial {
  readonly #tails = new Map<string, Promise<unknown>>();

  async run<T>(key: string, work: () => Promise<T>): Promise<T> {
    const before = this.#tails.get(key) ?? Promise.resolve();
    const done = before.then(work);
    const tail = done.then(() => undefined, () => undefined);
    this.#tails.set(key, tail);
    try {
      return await done;
    } finally {
      if (this.#tails.get(key) === tail) {
        this.#tails.delete(key);
      }
    }
  }
}

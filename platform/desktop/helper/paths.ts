/** A user's socket to the helper, in `run` (its system's, `install/system.ts`). */
export function helperSocket(run: string, uid: number): string {
  return `${run}/${uid}.sock`;
}

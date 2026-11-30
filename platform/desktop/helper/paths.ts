/** The helper's own root-only state, and its sockets' folder (Linux). */
export const HELPER_STATE = "/var/lib/tinyassets";
export const HELPER_RUN = "/run/tinyassets";

/** A user's socket to the helper, in `run`. */
export function helperSocket(run: string, uid: number): string {
  return `${run}/${uid}.sock`;
}

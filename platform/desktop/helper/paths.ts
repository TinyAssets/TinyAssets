/**
 * The helper's sockets' folder (Linux). Its state, and the fingerprint file in it, are the
 * contract's (`HELPER_STATE`, `HELPER_FINGERPRINT`), as the owner's approval page names it too.
 */
export const HELPER_RUN = "/run/tinyassets";

/** A user's socket to the helper, in `run`. */
export function helperSocket(run: string, uid: number): string {
  return `${run}/${uid}.sock`;
}

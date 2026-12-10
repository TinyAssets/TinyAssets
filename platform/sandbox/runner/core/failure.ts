/**
 * Why a send threw, by its code alone: the first `code` on the error or its causes (`fetch`
 * wraps the socket's: `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `ECONNREFUSED`, `ENOTFOUND`), else
 * the error's name. Never its message, which may carry the URL, nor anything of the request.
 * Its own module, so a place's code that names a failure (the device's too) carries none of the
 * sandbox's sender (`../send.ts`).
 */
export function failureOf(error: unknown): string {
  for (let at: unknown = error; at instanceof Error; at = at.cause) {
    const code = (at as { code?: unknown }).code;
    if (typeof code === "string" && code !== "") {
      return code;
    }
  }
  return error instanceof Error ? error.name : typeof error;
}

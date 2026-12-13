/**
 * What the ci workspace still owes the platform's guards (`ci/kit/owed.ts`): its own files' and
 * the workflows' inline modules', which its layer guard reads (`ci/kit/layers.ts`'s `INLINE`).
 * To the manifest's guard, it owes each file the manifest leaves still holding what goes, by its
 * path, until the PR its group names fixes it; the window's gate (`ci/window.ts`) refuses while
 * one is owed.
 */
import type { Owed } from "../kit/owed";

export const OWED: readonly Owed[] = Object.freeze([]);

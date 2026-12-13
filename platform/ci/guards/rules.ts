/**
 * What the ci workspace still owes the platform's guards (`ci/kit/owed.ts`): its own files',
 * the workflows' inline modules, which its layer guard reads (`ci/kit/layers.ts`'s `INLINE`),
 * and, to the manifest's guard, each file the manifest leaves still holding what goes, by its
 * path, until the PR its group names fixes its entry: none may be left when the cutover runs.
 */
import type { Owed } from "../kit/owed";

const cutover = (what: string): Owed => Object.freeze({ guard: "cutover", what, fix: "B24" });

export const OWED: readonly Owed[] = Object.freeze([
  // The site's links to the old specs, before the window, whose gate refuses while a row here
  // is owed (tasks.md §10 step 5, untangle/site-spec-links).
  cutover("WebSite/site-react/app/developers/page.tsx"),
  cutover("WebSite/site-react/lib/site.ts"),
  cutover("WebSite/site-react/public/llms.txt"),
]);

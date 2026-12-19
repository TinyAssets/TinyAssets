/** The runner's tests' one read of an engine's cut of its hooks' dispatcher. */
import { served } from "../../../sources/src/served";

/** `engine`'s cut of the dispatcher's entry, its record's (`definition.hooks.cut_s`), or null. */
export function cutOf(engine: string): number | null {
  const hooks = served().get(engine)!.cli.definition.hooks;
  return "cut_s" in hooks ? hooks.cut_s ?? null : null;
}

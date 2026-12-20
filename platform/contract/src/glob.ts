/**
 * A glob as a test of a text, with no backtracking (`model-pattern-match.md`,
 * `tool-matcher-linear.md`): the one reading of every `*` pattern the platform matches, an
 * owner's tool matcher (`acts.ts`), a model pattern (`sources/src/ranking.ts`) and a record's
 * kept path (`sandbox/runner/core/engine.ts`).
 *
 * The module keeps no state and does no work at load (ADR-032).
 */

/**
 * `pattern` as a test of a whole text: `*` is any run of characters, `one` (when not null)
 * any one character (a UTF-16 unit), every other character itself.
 *
 * A pattern is its parts between `*`s: the text starts with the first, ends with the last
 * and holds the rest in order between them. Taking each middle part at its first place after
 * the one before is enough: a later place leaves the parts after it no more room, so if any
 * placement fits, the first does. A part with no `one` is found by `String.prototype.indexOf`,
 * which reads the text once; one with a `one` is compared at each place in turn, so its search
 * costs at most the room times the part, and a pattern needing more characters than the text
 * holds is refused before any search.
 */
export function globMatcher(pattern: string, one: string | null): (text: string) => boolean {
  const [head, ...parts] = pattern.split("*") as [string, ...string[]];
  const tail = parts.pop();
  const least = [head, ...parts, tail ?? ""].reduce((sum, part) => sum + part.length, 0);
  const at = (text: string, part: string, from: number): boolean => {
    for (let i = 0; i < part.length; i += 1) {
      if (part[i] !== one && part[i] !== text[from + i]) {
        return false;
      }
    }
    return true;
  };
  const find = (text: string, part: string, from: number, end: number): number => {
    if (one === null || !part.includes(one)) {
      const found = text.indexOf(part, from);
      return found === -1 || found + part.length > end ? -1 : found;
    }
    for (let place = from; place + part.length <= end; place += 1) {
      if (at(text, part, place)) {
        return place;
      }
    }
    return -1;
  };
  return (text) => {
    if (tail === undefined) {
      return text.length === head.length && at(text, head, 0);
    }
    const end = text.length - tail.length;
    if (text.length < least || !at(text, head, 0) || !at(text, tail, end)) {
      return false;
    }
    let from = head.length;
    for (const part of parts) {
      const found = find(text, part, from, end);
      if (found === -1) {
        return false;
      }
      from = found + part.length;
    }
    return true;
  };
}

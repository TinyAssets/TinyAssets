// Written by `npm run generate` (`write-records.ts`) from the lock folders in `locks/`:
// never by hand.
import claudeCode from "../locks/claude-code/package-lock.json" with { type: "json" };
import codex from "../locks/codex/package-lock.json" with { type: "json" };
import gemini from "../locks/gemini/package-lock.json" with { type: "json" };
import pi from "../locks/pi/package-lock.json" with { type: "json" };

/**
 * Each npm engine's lock, by its record's id, as `locks/<id>/package-lock.json` holds it:
 * what the runner's install installs (`sandbox/runner/core/install.ts`). Never written.
 */
export const LOCKS: Readonly<Record<string, unknown>> = Object.freeze({
  "claude-code": claudeCode,
  "codex": codex,
  "gemini": gemini,
  "pi": pi,
});

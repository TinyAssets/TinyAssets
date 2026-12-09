// Written by `npm run generate` (`write-records.ts`) from the record files in
// `records/`: never by hand.
import anthropic from "../records/anthropic.json" with { type: "json" };
import cerebras from "../records/cerebras.json" with { type: "json" };
import claudeCode from "../records/claude-code.json" with { type: "json" };
import codex from "../records/codex.json" with { type: "json" };
import gemini from "../records/gemini.json" with { type: "json" };
import googleAiStudio from "../records/google_ai_studio.json" with { type: "json" };
import groq from "../records/groq.json" with { type: "json" };
import mistral from "../records/mistral.json" with { type: "json" };
import openai from "../records/openai.json" with { type: "json" };
import openrouter from "../records/openrouter.json" with { type: "json" };
import pi from "../records/pi.json" with { type: "json" };
import xai from "../records/xai.json" with { type: "json" };

/**
 * Every record file in `platform/sources/records/`, as it holds it. Never written: each
 * read is a copy (`sourceRecord`).
 */
export const RECORDS: readonly unknown[] = Object.freeze([
  anthropic,
  cerebras,
  claudeCode,
  codex,
  gemini,
  googleAiStudio,
  groq,
  mistral,
  openai,
  openrouter,
  pi,
  xai,
]);

/**
 * A `launch` frame's start, read (`device-run.md` §2): the sandbox's start but for what only a
 * sandbox has (`LaunchFrame`), so the runner's `StartDoc` shape. Its run, agent and
 * conversation are held to their grammars (`RUN_ID`, `AGENT_ID`, `CONVERSATION_ID`), since the
 * runner names folders and files by them; its engine to a served CLI record, its credential to
 * the kinds; its fallbacks to the sandbox's rule (`startFallbacks`), none from an owner from
 * before them; whether its session moved to a boolean, not moved from an owner from before
 * it (`session_moved`, which the core's `invocation` reads); its authority to the owner's
 * own (a device takes no outside client's run); its doors to the egress host's run doors;
 * each of its own MCP servers to a URL, or a command with its arguments and environment
 * (`DocMcpServer`); and every other field it reads to its type. Anything else is null, and
 * the launch is not run.
 */
import { CREDENTIAL_KINDS, startFallbacks } from "../../contract/src/sandbox.ts";
import { decideDoor, EGRESS_ORIGIN, egressDoor } from "../../contract/src/egress.ts";
import { CONVERSATION_ID, RUN_ID } from "../../contract/src/ids.ts";
import { AGENT_ID } from "../../contract/src/text.ts";
import { servedRecord } from "../../sources/src/served.ts";
import type { StartDoc } from "../../sandbox/runner/protocol.ts";

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string";
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);
const isWhole = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** Whether `value` is one of a start's own MCP servers: a URL, or a command, its args, its env. */
function isServer(value: unknown): boolean {
  if (!isObject(value)) {
    return false;
  }
  const keys = Object.keys(value).sort().join();
  return keys === "url" ? isText(value["url"])
    : keys === "args,command,env" && isText(value["command"]) && isTexts(value["args"])
      && isObject(value["env"]) && Object.values(value["env"]).every(isText);
}

/** Whether `url` is on the egress host, at the door `door` names. */
function onEgress(url: unknown, door: string): boolean {
  if (!isText(url) || !url.startsWith(`${EGRESS_ORIGIN}/`)) {
    return false;
  }
  return egressDoor(new URL(url).pathname)?.door === door;
}

/** `value` as a run's start, or null when it is not one this runner may run. */
export function launchStart(value: unknown): StartDoc | null {
  if (!isObject(value)) {
    return null;
  }
  const { run, agent, conversation, engine, credential, model, fallbacks = [], session_id,
          session_moved = false, prompt, unattended, authority, lease, config, urls,
          mcp_servers, hooks } = value;
  const held = isText(run) && RUN_ID.test(run) && isText(agent) && AGENT_ID.test(agent)
    && isText(conversation) && CONVERSATION_ID.test(conversation)
    && isText(engine) && servedRecord(engine)?.cli !== undefined
    && CREDENTIAL_KINDS.some((kind) => kind === credential) && isText(model)
    && startFallbacks(fallbacks)
    && (session_id === null || isText(session_id)) && typeof session_moved === "boolean"
    && isText(prompt)
    && typeof unattended === "boolean" && authority === "owner"
    && isObject(lease) && isText(lease["lease_id"]) && isWhole(lease["epoch"])
    && isObject(config) && isWhole(config["generation"]) && isObject(config["egress"])
    && isObject(config["env"]) && Object.values(config["env"]).every(isText)
    && isTexts(config["inherit"])
    && isObject(urls) && onEgress(urls["mcp"], "mcp") && onEgress(urls["mcp_bare"], "mcp")
    && onEgress(urls["events"], "events") && isText(urls["signin"])
    && isObject(mcp_servers) && Object.values(mcp_servers).every(isServer)
    && isObject(hooks) && Object.values(hooks).every(Array.isArray);
  if (!held) {
    return null;
  }
  try {
    decideDoor(urls["mcp"] as string);  // its MCP door carries its run and its secret
  } catch {
    return null;
  }
  return { ...value, fallbacks, session_moved } as unknown as StartDoc;
}

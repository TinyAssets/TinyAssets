# run-wait as built (2026-12-06)

Owed by #5912 (`fix/canary-full-run-wait`): the longest wait a run door holds a call for
(`RUN_WAIT_MS`, 60 s) equalled the MCP SDK's default client request timeout (60 s). A client
that asked `converse` for the longest wait could give up on its own side at the edge of it,
and so never hear "still running".

## Research (before the build)

Each client's wait for one tool call to a remote MCP server, read 2026-12-06.

| Client | Wait for one tool call | Progress notifications | Source |
| - | - | - | - |
| MCP TypeScript SDK (client 2.4.0, which the doors pin; sdk 1.32.2) | 60 s (`DEFAULT_REQUEST_TIMEOUT_MSEC = 6e4`) | Reset the timer only when the caller passes `resetTimeoutOnProgress: true` (default `false`); `maxTotalTimeout` caps the whole | The npm tarballs' `dist` (`_setupTimeout`, `resetTimeoutOnProgress ?? false`) |
| MCP Python SDK (`mcp` 2.3.0) | No request timeout by default (`read_timeout_seconds: None`); HTTP client 30 s connect, write and pool, 300 s read | Not a timer input | The wheel's `mcp/client/session.py`, `mcp/shared/_httpx_utils.py` (`MCP_DEFAULT_TIMEOUT = 30.0`, `MCP_DEFAULT_SSE_READ_TIMEOUT = 300.0`) |
| Claude.ai and Claude Desktop (custom and directory connectors) | 240 s per tool call | Not documented | claude.com/docs/connectors/building, "Design within the size and timeout limits" |
| Claude Code | Wall clock: per-server `timeout`, else `MCP_TOOL_TIMEOUT`, else about 28 h. And, for HTTP, SSE and claude.ai connector servers, a per-request timer to the server's first response byte of at least 60 s. Idle: 5 minutes for remote servers (`CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT`) | Progress resets the idle timer only; "progress notifications from the server don't extend" the wall clock | code.claude.com/docs/en/mcp, "Time limits on MCP tool calls" |
| ChatGPT connectors and developer mode | Not documented. Developers report about 60 s (community.openai.com threads on 424 and 500 timeouts, 2025 to 2026) | Reported ignored ("not restarting the timeout") | developers.openai.com/apps-sdk names no limit; the community threads |
| Gemini CLI | 600 s (`timeout`, default 600,000 ms) | Not documented | google-gemini/gemini-cli `docs/tools/mcp-server.md` |
| Grok | The xAI API's remote MCP tool documents none; Grok's CLI config has `tool_timeout_sec` (default 6000) | Not documented | docs.x.ai/developers/tools/remote-mcp, docs.x.ai/build/features/mcp-servers |
| pi | 60 s (the TypeScript SDK's default, `doors/src/mcp.ts` `LEGACY_WAIT_MS`) | As the SDK | Probed 2026-11-22 |

So the shortest wait a real client keeps is 60 s: the TypeScript SDK's default (pi and any client
built on it), Claude Code's per-request timer to the first byte, and ChatGPT as reported.

**The doors send no progress.** `doors/src/mcp.ts` serves the SDK's stateless
`createMcpHandler`, and no door emits `notifications/progress`. Progress would not help
anyway: the SDK resets on it only when the client opts in, Claude Code's wall clock ignores it,
and ChatGPT reportedly ignores it.

## Decision

Cap the wait, from one constant (the first option of the brief, the simpler and more robust):

- `contract/src/limits.ts` `CLIENT_WAIT_MS` (60 s) is the shortest client wait, with the
  research above as its reason. `SLOT_WAIT_MS` was already written as a sixth of it in words.
  It is now `CLIENT_WAIT_MS / 6` (10 s, unchanged).
- `RUN_WAIT_MS` moves from `owner/src/runs.ts` into `limits.ts` as `CLIENT_WAIT_MS / 2` (30 s).
  A call that waits its pool units (`SLOT_WAIT_MS`) and then its run still answers with 20 s, a
  third of the client's wait, to spare for the doors' own path and the network. The guard
  `contract/guards/doors.test.ts` holds `SLOT_WAIT_MS + RUN_WAIT_MS <= CLIENT_WAIT_MS * 2 / 3`.
- The owner serves a `wait_ms` past the bound at the bound (`min(wait_ms, RUN_WAIT_MS)`), and
  still refuses a negative or fractional one. A refusal would break a call that worked: Claude's
  and ChatGPT's connectors cache a server's tool list, so a client may still read "at most
  60000" from before this change and ask for 60000. The bound stays the owner's own, and the
  description still names it (`owner/test/runs-authority.test.ts` serves 60000 at the bound).
- A tool's text in `doors.json` names a contract limit as `{NAME}`. `toolTable()` spells it
  from `limits.ts` across the whole tool (name, title, hints, description) and its arguments,
  so `converse`'s `wait_ms` says `at most {RUN_WAIT_MS}`, not a copied number, and no `{NAME}`
  is ever served as written. `doorProblems` refuses a `{NAME}` that names no limit, anywhere in
  the row. The guard holds each served tool and its arguments to its row with each limit
  filled, and the `wait_ms` text to the bound the owner serves.
- `converse`'s description tells the caller what to do with a run not ended yet: "read one not
  ended yet with run_status, by its run_id".
- The platform canary's full run asks for `RUN_WAIT_MS`, not its own 60 000, and waits as many times as keep its 10 minutes in all (`10 * 60_000 / RUN_WAIT_MS`, 20).

## Owed

- [x] `RUN_WAIT_MS` under the shortest client wait (owed by #5912's untangle check):
  `fix/run-wait-under-client-timeout`.
- [x] The canary's request bound past the wait it asks for: `REQUEST_MS` (30 s) now equals
  `RUN_WAIT_MS`, so a full run still running at its wait's end is reported unreachable, as on
  main before this PR (60 s past 30 s): `fix/canary-full-run-wait` (#5912) bounds each request by
  `REQUEST_MS` plus its `wait_ms`. Fixed by #5912: `deploy/canary.ts` bounds each request by
  `REQUEST_MS` plus the hold it asks for (ticked in `untangle/ledger-shape`).
- [ ] The other limits `doors.json` copies as numbers: "at most 50000 characters" four times
  (`contract/src/encoded.ts` `RESULT_CHARS`), `file_read`'s 65536 and 4194304 and the writes'
  "4 MiB" (the owner's file bounds), and `head_chars`' "(512 when omitted)" twice
  (`inbox_digest` and `board_digest`, the owner's `HEAD_CHARS`, `owner/src/pages.ts`). Each to
  be named `{NAME}` from a contract limit, moving the owner's into `limits.ts`:
  `untangle/door-text-limits`.

Left, with its reason: `code` (code mode) holds no wait of its own. Its script runs while its
caller waits and is stopped once the caller leaves (`owner/src/codemode.ts`), and its tool says
so. A `converse` it calls waits at most `RUN_WAIT_MS` like any other.

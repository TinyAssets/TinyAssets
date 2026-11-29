# device-door as built (2026-11-29)

`untangle/device-door`, PL4 of ADR-040's placement block (`tasks.md` Step 5): a paired device's
door. The owner pairs a computer by a device code it approves in the owner app; the device
holds an ADR-028 key whose object row is the device's; it keeps a hibernating socket to the
owner's object through the doors, which knows whether it is present and sends frames down it;
and a revoke settles the device's live runs `unknown`. The research came first (Fact 14), then
the design was checked against the Direction, then built. Part of what PL4's line named moved
to PL5, by the research: see "What moved to PL5, and why".

## Research (Fact 14), every source read 2026-11-29

### 1. Device-code pairing

- **RFC 8628** [R1]. §3.2: the response carries `device_code`, `user_code`,
  `verification_uri`, optionally `verification_uri_complete` (the URI with the code in it),
  `expires_in` and `interval`; "If no value is provided, clients MUST use 5 as the default."
  §3.5: the poll answers `authorization_pending`, `slow_down` ("the interval MUST be
  increased by 5 seconds for this and all subsequent requests"), `access_denied` and
  `expired_token`. §5.1: the user code "SHOULD have enough entropy" that, with rate limiting,
  brute force is infeasible; its example is 8 base-20 characters, "roughly 34.5 bits". §5.2:
  the device code, which no user types, is high entropy. §5.4, remote phishing: "it is
  RECOMMENDED to inform the user that they are authorizing a device", and "The
  authorization server SHOULD display information about the device." §6.1: the alphabet
  `BCDFGHJKLMNPQRSTVWXZ` (no vowels, no digits, case-insensitive), `WDJB-MJHT`, the dash and
  other punctuation stripped before comparing.
- **GitHub's device flow** [G1]: `POST /login/device/code` answers a 40-character
  `device_code`, a `user_code` of "8 characters with a hyphen in the middle" (`WDJB-MJHT`),
  `verification_uri` `https://github.com/login/device`, `expires_in` 900 ("15 minutes") and
  `interval` 5. The poll's `slow_down` "adds 5 seconds to the last `interval`";
  `access_denied` means "the user canceled. The user code can't be used again." User code
  submissions are rate limited ("50 submissions in an hour per application"). `gh auth
  login` shows the code and opens the browser on the URI.
- **Codex** [C1]: on a headless machine, "prefer device code authentication (beta)": `codex
  login --device-auth` prints a URL and a one-time code; device code login must first be
  enabled in the ChatGPT account's security settings; the fallbacks are copying the cached
  credentials or forwarding the localhost callback over SSH.
- **Claude Code** [A1], Remote Control, the nearest product to ours: "Your local Claude Code
  session makes outbound HTTPS requests only and never opens inbound ports on your machine.
  When you start Remote Control, it registers with the Anthropic API and polls for work";
  "The connection uses multiple short-lived credentials, each scoped to a single purpose";
  each device "enrolls its own credential. Enrollment is only offered shortly after a full
  sign-in, so a device joins the trusted list as part of a real authentication rather than
  silently in the background"; a "Trusted devices" list where "Removing a device revokes its
  credential immediately". It survives a sleeping laptop ("reconnects automatically when
  your machine comes back online") and reports "Presence heartbeats failing" after about 30
  minutes unreachable.

What they share: the device shows a short code and the person approves it in a browser where
they are already signed in, seeing what is asking; the device polls at an interval the server
can slow; the code lives about 15 minutes; the credential it gets is the device's own and is
revoked from a list of devices.

### 2. Cloudflare's hibernating WebSockets

- **The API** [D1][D2]: `ctx.acceptWebSocket(ws, tags)`, "at most 10 tags" of "a maximum of
  256 characters"; `getWebSockets(tag)` ("Disconnected WebSockets are not returned");
  `serializeAttachment`, "Maximum serialized size is 16,384 bytes", which survives
  hibernation; `setWebSocketAutoResponse(pair)`, "request and response are limited to 2,048
  characters each", answered without waking the object, and
  `getWebSocketAutoResponseTimestamp(ws)`, the last time it answered for that socket. "The
  WebSocket Hibernation API permits a maximum of 32,768 WebSocket connections per Durable
  Object", fewer in practice by CPU and memory.
- **Limits** [D3]: a received message is at most "32 MiB"; each incoming message resets the
  30 s of CPU; an object's soft limit is "1,000 requests per second".
- **Hibernation** [D1]: with no event for a short while the object is evicted, its sockets stay
  connected and its memory is reset; the constructor runs again at the next event. Ping
  frames are answered automatically and do not wake it.
- **Cost** [D4]: each new connection is one request; "a 20:1 ratio is applied to incoming
  WebSocket messages"; "There is no charge for outgoing WebSocket messages"; "Durable
  Objects that are idle and eligible for hibernation are not billed for duration";
  auto-responses "add no wall-clock time and aren't charged". A device pinging every 30 s
  sends 86,400 messages a month, 4,320 billed requests: well under a cent.
- **The Agents SDK** [D5]: the object already takes its sockets through the SDK's
  `WebSockets` capability (`relay.ts`), which "claims every upgrade" and "is the only
  catch-all capability": a Lifecycle takes one. So the device's socket rides the same
  capability as the app's, tagged by kind.

### 3. Presence and reconnect

A socket's open state alone does not say a sleeping laptop is gone: with no FIN the edge keeps
it until TCP gives up. So presence is the socket open *and* its last sign of life recent: the
device's ping, answered by the runtime's auto-response, whose timestamp the object reads
without the ping ever waking it. Claude's Remote Control does the same with its presence
heartbeats. A device reconnects with its key whenever its socket drops; its newest socket
replaces its older, as one device has one link.

### 4. How the desktop app will pair

The desktop app (#5876, `platform/desktop/app/`) signs in through the doors as the first-party
`desktop` client, on a loopback redirect with PKCE, and holds a first-party token for `/app`.
A native request carries no `Origin`, so no owner session rides it: it can read the owner
surface, and cannot mint a credential (ADR-028: keys are minted "from a protected owner
session"). So the desktop app asks for a pairing on its token, opens the owner's own browser
on `verification_uri_complete`, where the owner, in their session, sees the computer's name,
its system and the code the desktop app shows, and approves it; the desktop app polls and is
handed its device key once, which it keeps as it keeps its sign-in (Electron's `safeStorage`).
That is Claude's "enrollment shortly after a full sign-in", and RFC 8628 §5.4's device
information beside the code.

## The design, each part above what it answers

- **The pairing lives in the owner's object, so the device asks it signed in.** RFC 8628's
  device asks anonymously, and the server finds the pairing by its user code alone. Ours has
  no global store but the directory (KV, up to 60 s stale: a poll could miss an approval for
  a minute), and the desktop app is signed in before it pairs. So `devicePair` is an owner
  door on the first-party token: the object keeps the pairing's row (the device code's
  secret's hash, the user code, the name and system, the answer, the last poll and its
  interval), strongly consistent, and the device code is a `pair` routing-MAC token naming the
  owner, so the doors route the anonymous poll with no directory read and refuse a forged one
  before any object. A user code is tried only in the owner's own session, against that
  owner's few pairings (`MAX_PAIRINGS`), so it needs no rate limit of its own.
  - Answers: RFC 8628 §5.1 (the code is guessed only by the signed-in owner), §5.4 (the
    owner's app shows the name, system and code); the directory's lag.
- **The approval is the owner's session's** (`devicePairAnswer`, caller `session`, act
  `access.grant`): it is what makes a credential. The desktop app's own token cannot approve
  its own pairing.
- **The device's key is an ADR-028 key.** The same `ta_key_<id>_<secret>`, the same directory
  entry `k:<id>` (owner, the secret's SHA-256, the mint time), the same check at the doors
  (`verifiedKey`, which `presentedKey` now uses too). What a key opens is its object row's:
  an API key's grant opens `/api` and `/mcp`; a device's row (`devices`) opens the device's
  doors. A device key at `/api` finds no grant and is refused; an API key at `/device` finds
  no device. A revoke deletes the row first, so the key opens nothing at once, then the
  directory entry. The owner's key ids (`Keys.ids`) are both kinds', so an erasure and a
  restore's fence delete a device's entry as an API key's.
  - Each kind's revoke takes its own kind alone (review 6102366468): since both share the
    directory's `k:` entries, `devices/revoke` deletes an entry only once the object revoked a
    device of that id, and `keys/revoke` and `keys/delete` only an id the object holds as one
    of its API keys (`keyList`). Any other id is not found and nothing of it is touched.
  - A restore's fence revokes every device (`Devices.fenced`, its `revoked_at`), since the
    doors then delete their keys from the directory with the API keys'. The row is kept, so
    "Your computers" says it must pair again rather than show a dead computer as paired; the
    owner's remove deletes it.
  - Answers: a device credential with its own format, store and check beside the API key's
    would be a copy of each (hidden links).
- **The binding kind `device`** (`contract/src/binding.ts`): the owner's own account and the
  device the key is. The caller kind `device` binds it through the object's bind step, so a
  suspended, erased or restoring owner's device is refused as every door's caller is, and its
  row must stand. Every door but a device's refuses it (`DEVICE_DOORS`).
- **One socket transport, two kinds** (`owner/src/sockets.ts`). The SDK's `WebSockets` is the
  one capability a Lifecycle takes, so it moved out of `relay.ts` into `Sockets`: the object's
  `fetch` hands the upgrade to the kind whose URL it names (the app's `SOCKET_URL`, the
  device's `DEVICE_SOCKET_URL`), each kind attaches its own state, and each socket's frames
  go to the kind it is tagged with. The relay is the `app` kind, unchanged in behavior; the
  device's link (`DeviceLink`) is the `device` kind.
  - Answers: a second `WebSockets` the SDK does not route to; the relay's handlers seeing a
    device's socket.
- **Presence by the runtime's auto-response.** `ping` is answered `pong` by
  `setWebSocketAutoResponse`, so a device's keepalive never wakes the object; a device is
  present while its socket is open and its last ping, or its attach, is within
  `LINK_PRESENT_S` (three pings of `LINK_PING_S`, 30 s). A newer socket of the same device
  replaces the older (`device_replaced`). The owner's list shows "on now", or when it was last
  seen (`seen_at`, written at an attach at most once a minute).
- **Frames down, reports up.** Down the socket go the link's frames, `{v, type, ...}`; the
  first, `attached`, carries the device's id and name and how to ping. Up, the device sends
  only its ping: anything else closes it `frame_refused`. What a device reports goes over
  HTTPS, as ADR-040 decision 8 says.
- **A revoke settles the device's live runs `unknown`** (`Runs.endPlace`, code
  `device_revoked`), in the revoke's unit, never replayed (ADR-040 decision 7), and closes its
  socket `device_revoked`.
- **Limits** (Fact 15): `MAX_DEVICES` 100 and `MAX_PAIRINGS` 16 are technical ceilings of the
  owner's object, its rows (the owner-bound guard) and its sockets; neither is a tier limit.

## Checked against the Direction

- **2:** the device's door is one more door of the one doors Worker; no provider code, and the
  device runs the user's own engine (PL5).
- **3:** no feature editor: a list of computers, an approve and a remove.
- **8:** the device is optional. No hosted surface needs it: with none paired, every door
  answers as before, and a paired device's absence only makes it not present.
- **Fact 11:** the doors' routes gain `/device*` (`identity.json`), the device's socket and its
  pairing's poll on the public host.
- **The edge kill leaves `/device*` up** (`deploy/platform.json` `edge_kill.left`). Its `outside`
  list is the doors whose callers are outside the owner, the ones the control record's
  `outside=off` and `inbound=false` close. A paired computer is the owner's own: its key binds
  the owner's own account, never an outside client, and its doors pass the owner's maintenance
  gate (`ownerRead`), as the app's socket does, never the outside gate. Its poll is the owner's
  own desktop app finishing a pairing the owner approved in session. So it is left up with
  `/app*`, and the edge kill's `all` rule still closes it with every other route. A compromised
  device key is revoked by the owner, at once (its row first); a kill of outside callers does
  not need to cut the owner off their own computers.

## What moved to PL5, and why

PL4's line named "commands down it" and "the egress-host doors admitting a device key plus the
run's secret". Both need a run live at a device, which only PL5 makes:

- A run's doors on the egress host (its MCP door, its model calls, its events, its sync) are
  fenced by its sandbox lease and epoch (`#runAccount`, `Runs.grantFor`, `egress_reservations`).
  A device run's fence is ADR-040 decision 7's lease epoch, under which "the run goes on"
  after the device sleeps, and is PL5's design with `away`. Building the doors' half now
  would be a door whose every call is refused. The doors' half is decided here: the device's
  key in the egress token's place, the run's secret in its path as now, the object resolving
  the run at `device:<id>` under the device's lease.
- The commands a device runs (launch, cancel, the sign-in check) have their callers in PL5's
  device runner and PL2's place rule. A command table with no caller would be an extension
  point with none (untangle: speculative generality). PL4 carries the link's frame envelope
  and its first frame; PL5 adds each command with its caller.

- [x] A device run's lease and the egress-host doors under the device's key plus the run's
  secret: its MCP door, model calls, events and sync (`untangle/device-runner`). Designed
  (`device-runner.md` §6); built with PL2's `choose`, owed there (`untangle/device-run`).
- [x] The commands down the link (launch, cancel, the sign-in check), each with its caller
  (`untangle/device-runner`). Designed (`device-runner.md` §6); built with their callers,
  owed there (`untangle/device-run`).

- [x] The desktop app's side of the pairing: it asks on its first-party token, opens
  `verification_uri_complete`, polls at `interval`, keeps the device key in the app's keychain
  (`safeStorage`) and its socket with a 30 s ping (`untangle/desktop-pairing`). Done in
  `desktop-pairing.md`, which also has `/device` close a refused key's socket `4401` and take
  Chromium's `null` origin.

## How it was proved

- `doors/test/device.test.ts` (workerd, the real owner Worker): RFC 8628's answers
  (`authorization_pending`, `slow_down`, `access_denied`, `expired_token`, `invalid_grant`);
  the approval refused without the owner's session; the key handed once and refused at
  `/api`; the socket's `attached` frame, its `pong`, its presence, its replacement and its
  refused frame; the revoke closing it `device_revoked`, the key refused after, another
  owner's device untouched.
- `owner/test/devices.test.ts`: the revoke settles the device's live run `unknown`
  (`device_revoked`) and no other device's, and refuses its key's socket at once; only the
  owner revokes.
- `doors/test/doors-live.test.ts`: an erased owner's device key leaves the directory. With the
  device ids dropped from `Keys.ids`, it fails.
- `doors/test/app.e2e.mjs` (`npm run test:app -w doors`): the desktop app's ask on its token
  alone, the owner's screen opened on its code, "Pair it", the poll's key, and "Remove".
- The owner's guards: migration 37's capture triggers and bounds (`frozen-bounds`,
  `owner-bound`, `limits-audit.md`'s worst case), the export's shape at schema 37, the gate,
  the alarm's `fetch` hand-off (now `#sockets.serve`). The migrations guard now lets a
  migration that makes a new exported table bring a generation forward (`FORWARD` null): a
  generation from before has no line of it.

## Sources

- [R1] RFC 8628, OAuth 2.0 Device Authorization Grant: https://www.rfc-editor.org/rfc/rfc8628
- [G1] GitHub, Authorizing OAuth apps, device flow:
  https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#device-flow
- [C1] OpenAI, Codex authentication: https://learn.chatgpt.com/docs/auth
- [A1] Claude Code, Remote Control: https://code.claude.com/docs/en/remote-control
- [D1] Cloudflare, Durable Objects WebSockets best practices:
  https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- [D2] Cloudflare, Durable Object state API: https://developers.cloudflare.com/durable-objects/api/state/
- [D3] Cloudflare, Durable Objects limits: https://developers.cloudflare.com/durable-objects/platform/limits/
- [D4] Cloudflare, Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- [D5] Cloudflare, Agents WebSockets capability:
  https://developers.cloudflare.com/agents/runtime/capabilities/websockets/

# desktop-pairing as built (2026-11-29)

`untangle/desktop-pairing`, a slice of PL6 (`tasks.md` Step 5's placement block): the desktop
app's own half of pairing this computer, owed by `device-door.md` (#5877). The app asks for a
pairing on its first-party token, shows the user code and opens the owner app's approval page,
polls as RFC 8628 says, keeps the device key only in the keychain, opens the `/device` socket
with it and keeps it open, shows "paired, online, offline" in its window, and unpairs. The
link is one module (`link.ts`) the device runner (PL5, `untangle/device-runner`) will listen
to. It carries #5876 review 6102198644's nit on `account.ts` `#keep`'s doc.

## Research (Fact 14), every source read 2026-11-29

### 1. A WebSocket in Electron's main process

- **`net.WebSocket`** [E1][E2]: "A `typeof WebSocket` reference to the `WebSocket` class, which
  can be used to create WHATWG-compatible WebSocket connections through Chromium's network
  stack", main process only, after `ready`. Its options [E3]: `headers`, "Extra HTTP headers
  to send with the opening handshake"; `origin`, which "Defaults to the `http(s)` equivalent
  of the WebSocket URL's origin"; `session`, `partition`, `useSessionCookies` (default
  `false`). "On failure, `code` is `1006`, and Electron sets `reason` to a short description of
  the underlying network error."
- **Measured here** (Electron 45.3.2, Node 24.22.2, against a local server that logs the
  handshake and answers `401`): `net.WebSocket` exists; `headers.Authorization` is sent; an
  `Origin` is always sent: the URL's by default, `null` with `origin: ""` (and `"null"`), and
  neither `origin: null` nor an `Origin` header in `headers` drops it. A refused handshake is a
  close `1006` whose reason is Chromium's words ("HTTP Authentication failed; no valid
  credentials available"), never its status.
- **Node's own `WebSocket`** (undici, in the same main process) takes headers too, but goes
  around Chromium's stack: no system proxy, PAC or certificate store, and none of the switches
  the end-to-end test steers the app's network with. `net.fetch` was chosen for that stack in
  #5876 (`desktop-app.md`, "The network"), so the link uses its WebSocket.
- **Chosen:** `net.WebSocket` with the device key as a bearer header and `origin: ""`. Two
  facts of the doors' device door followed, each a change here (below): it refused any
  `Origin`, so the platform's own native client could never open it; and it answered a key
  that opens nothing with a `401` no WebSocket client can read, so a device whose key was
  removed while it was off would retry for ever.

### 2. Telling a WebSocket client its credential is refused

A browser-style client sees only `1006` for any refused handshake (above, and WHATWG's
"fail the WebSocket connection"), so a service that must tell its client "do not come back"
accepts the upgrade and closes it with a code of its own. Discord's gateway: "4004 |
Authentication failed | The account token sent with your identify payload is incorrect. |
false", reconnect `false`, against "4000 | Unknown error | ... Try reconnecting? | true" [D1].
The doors' own device door already closes a live socket `4401 device_revoked` at its revoke
(`DEVICE_CLOSE.revoked`). But "do not come back" may be said only by what knows, strongly
consistent: the doors' directory is KV, "a routing hint only", with "KV's lag of up to 60 s"
(`doors/src/directory.ts`), so a miss there right after the claim is no proof the key is dead
(review 6102731936). So `4401` is the object's word alone: it refuses an upgrade whose
device row is gone with the code `device_revoked`, which the doors say as `4401`; the doors
say their own directory miss as `4404 device_key_unknown`, which the
device retries until `KEY_SETTLED_S` (twice KV's 60 s) past its claim, and only then reads as
the key's end (its entry deleted by a revoke or an erasure).

### 3. RFC 8628, the device's half [R1]

- §3.2: `interval` is the least wait between polls; the client shows `user_code`.
- §3.3.1: "clients MAY present this URI in a non-textual manner using any method that results
  in the browser being opened"; "it is RECOMMENDED for clients to still display the textual
  verification URI"; "Clients MUST still display the "user_code"".
- §3.5: `slow_down`: "the interval MUST be increased by 5 seconds for this and all
  subsequent requests"; "On encountering a connection timeout, clients MUST unilaterally
  reduce their polling frequency before retrying", "doubling the polling interval on each such
  connection timeout, is RECOMMENDED"; "If the client receives an error response with any
  other error code, it MUST stop polling", "for example, by displaying an error to the user";
  `expired_token`: the client "MAY commence a new device authorization request but SHOULD wait
  for user interaction".

So: wait `interval` before each poll; `slow_down` adds `SLOW_DOWN_S` (the contract's 5) for
good; a poll that gets no answer doubles the interval; `authorization_pending` polls again;
anything else stops with words (`access_denied`, `expired_token`, `invalid_grant`, a `5xx`).
The poll ends only by an answer or the owner's cancel: a pairing has no `expires_in`, living
as its row (`pairing-life.md`), and the interval, however grown, is held at `LINK_PING_S`.
Nothing restarts on its own: the owner presses "Pair this computer" again.

### 4. Keeping a link open

- **Backoff** [A1] (Amazon Builders' Library, 2019-12-05): "To avoid retrying for too long,
  implementations typically cap their backoff to a maximum value"; "If all the failed calls
  back off to the same time, they cause contention or overload again when they are retried",
  so jitter spreads them. The link waits a random time under `min(60 s, 1 s x 2^n)` after its
  n-th close in a row ("full jitter"), the cap under the doors' 90 s presence window, so many
  devices cut off at once (a doors deploy) do not return at once.
- **A dead link sends no close.** A sleeping laptop or a dropped NAT entry leaves the socket
  open until TCP gives up, so the device's own ping is its liveness check: a ping unanswered at
  the next tick closes the link and opens it again. The doors' runtime answers the ping without
  waking the object (`device-door.md` §2), so this costs the owner nothing. The interval is the
  `attached` frame's `ping_s` with its `ping`, the doors' word, never a copy.
- **The backoff starts over at the first pong**, the link's proof that it works, not at
  `attached`: two holders of one key replace each other at each attach (`device_replaced`), and
  resetting there would make them fight at once; resetting at the pong makes them fight at the
  cap.
- **Waking** (`powerMonitor` `resume`): the link opens afresh at once, as Claude's Remote
  Control "reconnects automatically when your machine comes back online"
  (`device-door.md` [A1]).

## The design, each part above what it answers

- **One keychain module** (`keychain.ts` `Kept`): the sealed file, its unreadable seal removed,
  its rotated seal sealed again, a refused seal leaving the last one kept and logged by its
  message alone. The sign-in (`account.ts`) and the pairing (`pairing.ts`) each hold one.
  - Answers: the device key needs exactly the sign-in's keeping (the brief: "the same
    unreadable-seal and locked-keychain handling #5876 settled"), which lived inside `Owner`;
    a second copy would be a hidden link. Corrected by `pairing-seal-refused.md`: the file's
    keeping is still this one module, but what a refused seal means is each caller's. The
    sign-in holds its secret in memory; the pairing fails in its store's words (`notKept`).
- **No keychain, no pairing.** Where `keychain()` is false (Linux with no secret store), the
  window says the computer cannot be paired. A sign-in in memory costs the owner one sign-in at
  the next start; a device key in memory would leave a paired computer in "Your computers" at
  every quit, a row per start up to `MAX_DEVICES`.
- **A key the keychain refuses to seal** (locked, its prompt refused) is held for this run and
  the link opens; the window says it is not kept yet, and it is sealed again at each attach
  until it holds. Quit before then, and the next start is unpaired, its row left for the owner
  to remove. Corrected by `pairing-seal-refused.md`: a row no app can use was a stray, so the
  device is kept before it is held and its link opens, and a seal refused fails the pairing
  (in the keychain store's words, `notKept`), its device dropped, as a computer with no
  keychain cannot be paired.
- **The pairing** (`pairing.ts` `pair`): the computer's name is `os.hostname()` (at most
  `KEY_NAME_MAX`), its system Node's platform named as `DEVICE_OSES` names it. The page to
  approve on is opened only if it is on the doors' origin (`onDoors`, the security guard's
  third address the app may hand the system), and the window shows the textual URI and the
  code beside it (§3.3.1).
- **The link runs on the key alone**, signed in or not: the computer stays paired until the
  owner removes it, so a sign-in that lapses never stops what the computer runs. Signed out,
  the window says how to unpair (sign in, or "Remove" in the owner's app).
- **Whose it is** (review 6102731936). A sign-in can end without a sign-out (a sign-out
  elsewhere, a revoke in the owner's app), and someone else can then sign in on the same
  computer. The pairing is shown as the signed-in account's, with its Unpair, only once that
  account's own list of computers (`devices`, read from the owner's object, strongly
  consistent) holds it: read once per sign-in (`Owner.signIns`), the kept one at the start
  too. One the list does not hold was removed or is another account's; it cannot be revoked
  under this account, so the app forgets it here and says that the account it belongs to
  should remove it under Your computers. The token is opaque to the app, so the list is how
  it learns the sign-in's account, and no doors answer gains an owner id for it.
- **Revoked means forgotten.** A `4401` close (the object's word, at a live revoke or at an
  upgrade whose row is gone), or a `4404` past `KEY_SETTLED_S` since the claim (the doors'
  directory no longer holding the key), stops the link for good, and the app forgets the key
  and says the computer was removed. Every other close (a `4404` before then,
  `device_replaced`, `owner_suspended`, `owner_erased`, `socket_lost`, `frame_refused`, a
  network `1006`) is opened again after the backoff: an erased owner's key leaves the
  directory, so a later upgrade is a settled `4404`, and a suspended one is refused until it
  is lifted. The claim's time is kept in the seal with the key.
- **A poll that hangs** is aborted after `POLL_TIMEOUT_S` (30 s) and counts as §3.5's
  connection timeout, doubling the interval, so the code's lapse is reached even then
  (review 6102731936).
- **A seal finishing after an Unpair** (a keychain prompt left open) puts the file back to
  what is held now, so no forgotten key outlives its Unpair in the keychain (review
  6102731936). Corrected by `pairing-store-order.md`: the put-back came after Unpair had
  ended and the window said unpaired, the key on disk meanwhile; a kept file's writes now run
  one at a time in the order asked, so Unpair's forget runs after the seal, and Unpair and the
  window wait for it.
- **Unpair revokes at the doors first** (`devices/revoke`, a `caller: owner` door the desktop
  app's first-party token opens), then forgets the key. Forgetting alone would leave a key that
  still opens the link if copied, a row the owner's app shows as paired, and, once PL5 places
  runs, runs still placed there; the revoke deletes the row and the key's directory entry and
  settles the device's live runs `unknown` (ADR-040 decision 7). A `404` (the owner removed it
  already, under this same account: Unpair is offered only once the account's list holds it)
  forgets too; doors that cannot be reached leave it paired, and the window says so, as a
  sign-out does.
- **Sign out unpairs first.** The pairing is enrolled by the sign-in (Claude's "Enrollment is
  only offered shortly after a full sign-in", `device-door.md` [A1]), so signing out of the
  app ends what it paired too: a computer left running the owner's agents after they signed
  out of it would surprise them, and the next person to sign in on it would see the previous
  owner's pairing.
- **The link module** (`link.ts` `Link`): `state` (connecting, online with its `attached`
  frame, offline with why, revoked), a `state` event, and a `frame` event for every frame down
  it. It sends nothing but its ping: the door closes anything else `frame_refused`, and a
  device's reports go over HTTPS (ADR-040 decision 8), so a `send` would be an extension point
  with no caller; PL5 adds what its commands need, with their caller. `Pairing.link` is the
  runner's way to it.

### The device door's changes (`doors/src/device.ts`, `owner/src/devices.ts`)

- `/device` takes an `Origin` of `null` as no page's: Chromium's WebSocket always sends one,
  and no page's WebSocket can send the bearer key the door takes (a page sets no handshake
  header). Any other `Origin` is refused as before.
- A key the doors' directory does not hold is answered by a socket closed at once `4404
  device_key_unknown` (`closedSocket`), instead of a `401`.
- The owner's object refuses an upgrade whose device row is gone (revoked, or fenced by a
  restore) with a code of its own, `device_revoked` (`contract/src/refusal.ts`, quiet `403`
  as `refused` was), and its upgrade's refusals now carry their code beside their message;
  the doors say that one as a socket closed at once `4401 device_revoked`: the strongly
  consistent word that the key is dead, also when the directory's delete after a revoke has
  not landed or failed. The doors are the one place a link's refusal becomes a close: the
  contract names none of the runtime's I/O, and no module is both Workers'.

## Checked against the Direction

- **2:** no provider code; the app is the device's shell, and the link is the doors' one door
  for a device (Fact 11).
- **3:** no feature editor: a pair button, the code, a status line and an unpair.
- **8:** the device is optional: unpaired, nothing hosted changes; paired and off, the owner's
  app shows it not present.
- **Fact 8:** a link that cannot read a frame closes and opens again, saying so in the window;
  nothing is mocked.

## As built

- `platform/desktop/app/`: `keychain.ts` (new: `keychain()`, `Kept`), `account.ts` (on
  `Kept`; `read` takes a request; `#hold`'s doc carries the nit), `link.ts` (new),
  `pairing.ts` (new), `window.ts` (the view's `device`, the pair, cancel and unpair calls, sign
  out unpairing first), `main.ts`, `preload.cjs`, `page/window.js` and `window.css` ("This
  computer"), `guards/security.test.ts` (the `onDoors` address).
- `platform/doors/src/device.ts`: the `null` origin, `closedSocket`, the directory miss
  closed `unknown` and the object's `device_revoked` closed `revoked`.
  `platform/owner/src/owner-do.ts` and `devices.ts`: a gone row refused `device_revoked`, the
  upgrade's refusal carrying its code. `platform/contract/src/device.ts`:
  `DEVICE_CLOSE.unknown`, `KEY_SETTLED_S`; `refusal.ts`: `device_revoked`.
- `platform/doors/test/e2e-doors.mjs`: the test identity provider signs in the owner its own
  session cookie `who` names, else `WHO`, so a test can sign a second owner in on one
  computer.

## How it was proved

- `desktop/test/app.e2e.mjs`, on the stand-in keychain, against the real doors in workerd, the
  owner approving in their own app in the stand-in browser: the pairing by the code the window
  shows, its address on the owner's devices screen with that code; the first poll after its
  interval and the poll after a `slow_down` (answered once by the test) 10 s later; the key in
  the keychain's seal and in no other file of the app's profile; the owner's app showing it
  "on now"; the app opening paired and online at its next start from the kept key; a removal
  in the owner's app closing the link and the app forgetting the key and saying so; a pairing
  the owner refuses, and one whose code lapsed (answered by the test), stopping with words; a
  key the doors' directory does not hold right after its claim shown offline and retried until
  it attaches once the entry is there; a computer removed while the app was closed, past its
  settling, forgotten at its next start; Unpair leaving "No computer is paired." in the owner's
  app; an unreadable kept pairing forgotten; a locked keychain's key held for the run, not
  written, and sign-out unpairing the computer; owner A's pairing, its sign-in ended without a
  sign-out, neither shown nor unpaired when owner B signs in on the computer, forgotten there
  with words, and still A's to remove. 21 tests, 72 s on the build host.
- `doors/test/device.test.ts`: a key the directory does not hold, before pairing, after its
  revoke, and right after its claim (its entry taken out), is closed `4404`, and attaches once
  the entry is back; a page's `Origin` refused `403`; Chromium's `null` attaching.
  After a revoke, the entry put back as a delete not landed would leave it, the object's
  `device_revoked` is closed `4401`. `owner/test/devices.test.ts`: a revoked device's upgrade
  refused `device_revoked` by the object.
- Mutations, each failing its test: the `4401` close reopened rather than forgotten (the
  removal's, the removed-while-closed and the Unpair tests); `slow_down` adding nothing (the
  pairing's poll timing); the doors answering a refused key `401` again (the
  removed-while-closed test, and the doors' two socket tests); the doors refusing a `null`
  origin (every link test, and the doors' attach); Unpair forgetting without the revoke (the
  Unpair and sign-out tests); sign-out leaving the pairing; a refused seal counted kept (the
  locked keychain's test). Round 2's: the doors' directory miss said `revoked` (the
  directory-lag desktop test, the doors' miss test); `unknown` forgotten at once, ignoring the
  settling (the directory-lag desktop test); every account taken as the pairing's (the
  two-owner test); the doors passing the object's `device_revoked` on as a status (the doors'
  revoke test); the object refusing a gone row as plain `refused` (the owner test).

## Untangle check

Found and fixed:

- The keychain's rules (`isAsyncEncryptionAvailable`, the `basic_text` fallback, the
  unreadable seal removed, `shouldReEncrypt`, the refused seal kept in memory) lived in
  `Owner`; the device key would have been their copy. One module, `keychain.ts`.
- `Owner.read` posted `{}` whatever the door: `devices/pair` and `devices/revoke` need their
  request. It takes one.
- The device door refused every `Origin`, so the platform's only native WebSocket client could
  not open it; and it answered a refused key `401`, which no WebSocket client reads (found by
  measurement, section 1). Both fixed in the door (above).
- The owner app's end-to-end file-versions test counted its rows before the repaint ended
  (`doors/test/app.e2e.mjs`, one red run here): it waits for the older row to leave.
- The end-to-end test's stand-in browser was laid out 1x1 with no display (found by this
  PR's first click in it): it is held to its size.
- #5876 review 6102198644's nit: `#hold` (once `#keep`) now says the next start renews from the
  last seal kept, and signs in again if the doors have since spent it.
- Review 6102731936 (round 1): a directory miss, which KV's lag gives right after a claim, was
  closed `4401` and the app forgot a key it had just been handed (now `4404`, retried until it
  settles; `4401` is the object's alone); a pairing outlived the sign-in that made it, so
  another account signing in saw it and its Unpair read the `404` as removed (now shown only
  under an account whose list holds it, else forgotten with words); a seal finishing after an
  Unpair wrote the key back (now put back to what is held); a hung poll never counted as a
  connection timeout nor reached the lapse (now aborted after 30 s).

Left, with reasons:

- The poll's timeout and a seal finishing after an Unpair are not driven by a test: each needs
  a fetch or a keychain that hangs on purpose, which neither the doors nor the stand-in
  keychain do.
- The ping's 30 s and the dead link's reopen are not driven by the end-to-end test: each needs
  30 to 60 s of real time per assertion, and the test's fake clock does not reach Electron's
  main process. The doors' side of presence is `device.test.ts`'s; a real computer's sleep and
  wake is owed live below.
- A claim answered once and lost on the way (the network failing mid-answer) left a paired
  row the device never got a key for. Corrected by `pairing-claim-retry.md`: the claim is
  answered again at the next poll, and the app's cancel of a claim whose device it never held
  revokes that device. The one case it left, a device held but never sealed straying at a
  quit, is corrected by `pairing-seal-refused.md`: the device is kept before it is held.

## Owed

- [ ] A paired computer on a real keychain: paired, quit and opened again still paired and
  online, asleep and woken and online again within a minute, its network cut and shown
  offline, then back; Unpair leaving nothing in the keychain (`live:` the founder's first run
  on their own computer).

## Sources

- [A1] Amazon Builders' Library, "Timeouts, retries, and backoff with jitter" (2019-12-05):
  https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/
- [D1] Discord, Gateway close event codes:
  https://docs.discord.com/developers/topics/opcodes-and-status-codes
- [E1] Electron, `net`: https://www.electronjs.org/docs/latest/api/net (undated)
- [E2] Electron, `WebSocket` (`net.WebSocket`): https://www.electronjs.org/docs/latest/api/web-socket
  (undated)
- [E3] Electron, `WebSocketOptions`:
  https://www.electronjs.org/docs/latest/api/structures/web-socket-options (undated)
- [R1] RFC 8628, OAuth 2.0 Device Authorization Grant: https://www.rfc-editor.org/rfc/rfc8628

# postmaster as built (2026-12-13)

`untangle/postmaster`, `tasks.md` Step 5's item 16 (founder call 16): "Cross-owner traffic goes
through ADR-032's postmaster", researched first, before the cutover. ADR-032 decision 2:
"Cross-owner traffic goes through a postmaster Worker that reads the sender object's outbox." The
research came first (Fact 14); its full text, with every cite, was written before any code and is
summarised here.

## Research, in short

**Every path where traffic could cross owners**, on main `1eb34e9d2`:

- **One door does: the owner object's `visitors` caller.** The collection doors (`boardDigest`,
  `collectionGet`, `Pull`, `History`, `Write`, `Delete`, `Clear`; `owner/doors.json`) serve
  another owner calling as itself (`owner-do.ts` `#account`, `Serves`), its rows in a scope of its
  own (`authority.ts` `filerOf`), its private rows in a key space of its own (`collections.ts`).
  It is the old stack's published-app room carried over (`post-c6-multiplayer`).
- **Nobody reaches it, and nothing kept it so.** Every binder function wrote `caller` beside
  `owner`, the same value 17 times; the binder guard held that only `binder.ts` writes a caller,
  not what it writes. One edit there would have reached another owner's collections directly,
  past any postmaster.
- **None of the rest crosses owners:** rooms and mail are pairs inside one object; outside agents
  are the owner's own clients; the board is a collection; doorbell wakes ring the owner's own
  agents; `/hooks/inbound` routes a doors-minted token's hash, or one Slack installation, to one
  owner, and refuses Slack Connect's shared channels; the files Worker's namespace, the gateway's
  sealed blob and the sandbox handle are each held only by their owner's object
  (`owner-isolation.md` §1-2); code mode names its objects per execution; the shared budgets share
  capacity, never data. An owner's run calling another owner's `/api` or inbound URL is an outside
  sender with a credential, bound as that credential's owner.
- **Planned cross-owner traffic, none built:** S6's visiting players (`untangle/s6-app-serving`),
  packages installed from another owner (`untangle/packages`), S4's group rooms.

**Market leaders** (each read 2026-12-13):

- Workers for Platforms puts one outbound Worker, set by the platform, between a tenant's Workers
  and the Internet, and warns it sees only `fetch()`, never bindings: a door is only the only door
  once every other way is closed. developers.cloudflare.com/cloudflare-for-platforms/
  workers-for-platforms/configuration/outbound-workers/
- The transactional outbox commits the message with the change and lets a relay send it.
  microservices.io/patterns/data/transactional-outbox.html
- Matrix servers exchange signed transactions, and each keeps its own copy of a shared room.
  spec.matrix.org/latest/server-server-api/
- Microsoft Entra's cross-tenant access has outbound settings at the user's tenant and inbound
  settings at the resource's, both deciding. learn.microsoft.com/en-us/entra/external-id/
  cross-tenant-access-overview

## Decisions

1. **The postmaster, whole** (the target, owed below): each sender's object writes a cross-owner
   message to an outbox in its own store, in the unit of the act that sends it, after its own rules
   decided that act (`people.message`, `share`). The postmaster is a Worker of its own and the only
   code naming two owners: the sender's object rings it with no owner argument (read from `ctx.id`,
   as the sandbox handle is); it reads that sender's outbox and delivers each message to the
   recipient's object, bound as `{ owner: recipient, caller: sender, origin: null }`, the sender
   taken from whose outbox it read; the recipient deduplicates on `(sender, message id)` and its
   own rules decide. A room spanning owners is a copy in each member's object, private rows never
   leaving their writer's. Which of the visitor door's reads stay is the first sender's call, a
   product behaviour of S6.
2. **The cut.** The Worker, its outbox and its delivery have no sender yet, and a new Worker moves
   the deploy kit, the config guards, `handed.json` and the recorders, so it lands with its first
   sender (owed below). This PR closes the one direct path and guards it:
   - **The binder derives the caller once** (`doors/src/binder.ts` `built`): the platform's at the
     reserved and import kinds, its owner at every other, over whatever a carried binding held
     (`withAccount`). No binder function writes a caller any more, so the 17 copies go and no
     binding the doors hand names a second owner.
   - **The guard** (`doors/guards/binder.test.ts`): `binder.ts` writes a `caller` only in `built`,
     its refusal naming the postmaster as the one place a second owner may be named. With the
     guard's `getByName` rule (the binder alone reaches an owner's object), a new cross-owner path
     can come only from a new source the guard names, which is the postmaster's.
   - **The visitor door stays, as the postmaster's delivery door:** a delivery is exactly "this
     owner's object, called as that other owner". Its comments, and the contract's, say only the
     postmaster names one (`contract/src/binding.ts`, `owner/src/door-steps.ts`,
     `owner/src/owner-do.ts`, `contract/guards/binding.test.ts`).
3. **The commitment row stays owed**, now naming `untangle/postmaster-worker`, with this guard and
   test as its partial proof, so the window's gate still waits for the Worker (founder call 16:
   before the cutover).
4. **Checked against the intent:** ADR-032 d2 (only the edge binds a credential, and only to its
   own owner), d1 (unchanged: no object reaches another), Direction 5 (the direct path closes now,
   so S6 and packages cannot build on it), Direction 6 (one guard rule extended; no Worker without
   a caller). No founder decision is needed.

## Mutations

Each run once, recorded, restored with `sed`:

- `built` spreads the carried binding over the derived caller: `doors/test/binder.test.ts`
  "is never named: each binding's caller is its owner, or the platform at its own kinds" fails.
- The guard's `built` rule off: both new "sees, in doors/src/binder.ts" cases of
  `doors/guards/binder.test.ts` fail.
- `bindSandbox` writes `caller: owner` again: the guard's "finds the binder alone binding, in
  every Worker's source" fails (`binder.ts:261: names a caller outside built`), and so does
  `npm run typecheck` (TS2353).

## Found while building (Fact 17)

- The visitor door's direct reach is what S6 (`untangle/s6-app-serving`), packages
  (`untangle/packages`) and S4's group rooms would have built on. Their `tasks.md` lines now say
  their cross-owner traffic goes through the postmaster.
- No open PR touches the binder or its guard. #6067 to #6071 edit other rows of
  `docs/commitments.md` and other lines of `tasks.md`; the `postmaster` row stays owed, so
  `commitments-table.md` decision 3's counts do not move.

## Owed

- [ ] The postmaster Worker, the senders' outbox and the delivery door's final shape (decision
  1), built with its first sender, S6's visiting players or a package installed from another
  owner, whichever lands first, before the cutover (`untangle/postmaster-worker`).

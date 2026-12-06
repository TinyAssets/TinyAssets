# connect-page as built (2026-12-06)

`fix/connect-page-host`. On the live stage (`stage.tinyassets.io`, main `4e6d1ac7a`),
`agents_list` handed every app a `connect_url` on production's site
(`https://tinyassets.io/connect/#chatgpt`): `contract/apps.json`'s literal `page`, which
`contract/src/apps.ts` `connectUrl` read. That page is the old site's, and connects an app to
production's connector. `https://stage.tinyassets.io/connect/` answered 522: nothing serves
it. The starter's `onboarding` and `shared-brain` skills wrote the same production page as
their fallback. A new owner on the stage would have connected their AI apps to the wrong
place.

## Research (Fact 14; the repo only, nothing live read)

- **The plan** (`openspec/changes/clean-sheet-platform/tasks.md`): the public `/connect`
  page is rebuilt from `contract/apps.json` in the site-at-the-cutover PR, right after
  `routes` (d3 §C6 F2), since branch `platform-brain-site` no longer builds. Until then the
  only connect page is the old site's, on production's host, naming production's door.
- **The identity** (`contract/identity.json`): `host` is the doors' host, the stage's today
  and the zone after the stage's last PR (`untangle/stage-end`); every door URL is built from
  it (`contract/src/identity.ts`: `MCP_RESOURCE`, `APP_RESOURCE`). `routes` are what mode
  `routes` hands the doors; `/app*` is already among them, on the stage too (the stage's
  owners sign up at `stage.tinyassets.io/app`, `platform/deploy/checklist.md`). A route moves
  only with a `routes` run, never with a deploy (`deploy/deploy.ts` `routedConfig`).
- **How the doors serve `/app`** (`doors/src/pages.ts`): the doors' own pages under the app's
  path, with a strict CSP and no referrer, because they need headers a static host cannot set
  and ship with the doors they call.
- **`apps.json` and its readers**: `checkedApps` (shape), `connectUrl` (the page's anchor per
  app, read by `owner/src/grants.ts` `apps()` for `agents_list` and the owner app's "Connect
  another assistant" links, `doors/app/app.js`), and each app's `connect` steps, whose `{mcp}`
  is already the identity's `MCP_RESOURCE`. So the steps were host-correct; only the page
  address was a literal.
- **The website** (`WebSite/site-react/app/connect/page.tsx`): its own hand-written copy of
  the steps, from `SITE.mcp`; `doors/guards/identity.test.ts` holds every website page,
  `/connect/` among them, to no doors route taking it.

## Decision

The connect page is the doors' own: `identity.json`'s `apps_page` (`/app/connect`), built by
the doors for each request from `apps.json` and the identity's `MCP_RESOURCE`
(`doors/src/pages.ts` `appsPage`), one section per app whose id is the anchor
`connectUrl` names, then a section for any other app. `connectUrl` is
`${APPS_PAGE}#<id>`; `apps.json` holds no page address (a `page` key is refused). The
starter's skills name "the connect page" and take its address from `agents_list`'s
`connect_url`, never a literal. One source each: the steps are `apps.json`'s, the host is
`identity.json`'s, so the stage's page names the stage's door, production's names
production's, and no website deploy carries a copy.

- **Why under `/app`, not a new `/connect*` route.** `/app*` is already routed to the doors
  on every host, so the page works on the stage at its next doors deploy, with no `routes`
  run; a new route would need one on the stage, and at the cutover it would take the
  website's own `/connect/`, which `identity.test.ts` refuses and the site PR's plan keeps.
  So nothing here fights the site PR: its `/connect/` links to or redirects to this page
  instead of rebuilding a second copy (`tasks.md` changed so).
- **Why server-built, with no script.** The page is public, reads nothing of any owner and
  is the same for every visitor on a host; built from the checked data at each request it
  needs no asset to keep in step, and with no script the app's CSP holds unchanged.
- **The fallback for an app with no `connect_url`** (the "Other apps" row), or when a page of
  `agents_list` lists no apps, is `agents_list`'s `connect_page`, the page itself, on every
  answer (`owner/src/pages.ts` `agentsPage`), whose last section covers any app that can add
  a remote MCP server. The first head told agents to strip another app's anchor, which left
  them nothing when no app was listed (review of #5916). `connect_page` is named in the
  tool's description, not in `doors.json`'s `answer`, which declares only what the doors
  themselves read (`doors/guards/answer-reads.test.ts`).

## Untangle check

- Hidden link fixed: the page address was a second copy of the host (`apps.json` `page`),
  out of step with `identity.json` on the stage. Gone; `connectUrl` builds from the identity.
- Hidden link fixed: the starter's skills wrote the production page out. Gone; a guard
  (`doors/guards/identity.test.ts`) refuses any address of a door or page on the zone
  written out in the owner's, the doors' and the contract's sources, the app's files,
  `apps.json` and the starter.
- Surplus left, decided: the website's hand-written `/connect/` copy stays until the site PR,
  which this lane may not touch; that PR replaces it with a link to the doors' page.

## Owed

- [ ] live: the stage's doors deployed from a main holding this change; then
  `https://stage.tinyassets.io/app/connect` answers 200 with the stage's MCP door, and
  `agents_list`'s `connect_url` names it.

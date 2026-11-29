// A model source's connect return page (`/app/connected`). The callback handed it the code,
// the state and the redirect URI in the URL fragment, which no server sees. A classic
// script, the page's first and only one, so this runs before any other script: the
// fragment is read and cleared from the address bar and the history entry at once
// (`history.replaceState`), before its first `await`, then posted to
// `connections/oauth/finish` in this tab's sign-in. The page loads nothing from another
// origin and sends no referrer. Its text is drawn by `view.js`, the app's one drawing
// module, loaded once the address bar is clear.
"use strict";

// The page's own words when its drawing module could not load (a network drop, a deploy's
// 5xx): the address bar is clear already, and the page says so rather than nothing.
const failed = () => {
  const shown = () => {
    document.getElementById("status").hidden = true;
    document.getElementById("failed").hidden = false;
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", shown, { once: true });
  } else {
    shown();
  }
};

(async () => {
  const handed = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, "", location.pathname);
  const { fill, w } = await import("/app/static/view.js");

  const say = (text, done) => {
    const shown = () => {
      fill(document.getElementById("status"), text);
      document.getElementById("back").hidden = !done;
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", shown, { once: true });
    } else {
      shown();
    }
  };

  const state = handed.get("state");
  const code = handed.get("code");
  const redirect = handed.get("redirect_uri");
  if (state === null || redirect === null) {
    say(w`There is nothing to finish here.`, true);
    return;
  }
  if (code === null) {
    say(w`The connection was not approved, so nothing was connected.`, true);
    return;
  }
  let tokens = null;
  try {
    tokens = JSON.parse(sessionStorage.getItem("ta.app.tokens") ?? "null");
  } catch {
    tokens = null;
  }
  if (tokens === null || tokens.expires_at < Date.now()) {
    say([w`Your sign-in in this tab has ended, so the connection was not finished. Sign in `,
        w`and connect again.`], true);
    return;
  }
  say(w`Finishing the connection…`, false);
  fetch("/app/api/connections/oauth/finish", {
    method: "POST", credentials: "same-origin",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens.access_token}` },
    body: JSON.stringify({ state, code, redirect_uri: redirect }),
  }).then(async (answer) => {
    const body = /** @type {import("../src/app").AppAnswer<"connections/oauth/finish">
      | { error?: string }} */ (await answer.json().catch(() => ({})));
    if (!answer.ok) {
      say(w`The connection was not finished: ${body.error ?? answer.status}.`, true);
      return;
    }
    say(w`Connected ${body.display_name ?? w`the source`}.`, true);
  }, () => say(w`The connection was not finished: the network failed.`, true));
})().catch(failed);

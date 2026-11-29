// The sign-in's return page. A classic script, the page's first and only one, so this runs
// before anything else can read the address bar: the code and state leave it at once
// (`history.replaceState`), before its first `await`, then the code is exchanged for this
// tab's first-party token. Its text is drawn by `view.js`, the app's one drawing module,
// loaded once the address bar is clear.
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
  const query = new URLSearchParams(location.search);
  const code = query.get("code");
  const state = query.get("state");
  const error = query.get("error");
  // RFC 9207: a response naming an issuer must name ours, or it is not our sign-in.
  const issuer = query.get("iss");
  history.replaceState(null, "", location.pathname);
  const { fill, w } = await import("/app/static/view.js");

  const say = (text) => {
    const shown = () => {
      fill(document.getElementById("status"), text);
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", shown, { once: true });
    } else {
      shown();
    }
  };

  let begun = null;
  try {
    begun = JSON.parse(sessionStorage.getItem("ta.app.signin") ?? "null");
  } catch {
    begun = null;
  }
  sessionStorage.removeItem("ta.app.signin");
  const again = w`Go back to the app to try again.`;
  if (begun === null || state !== begun.state || (issuer !== null && issuer !== location.origin)) {
    say(w`This sign-in was not started in this tab. ${again}`);
    return;
  }
  // This tab's own sign-in refused: the doors' reason (`error_description`, the doors' own
  // words: `authorize.ts`, `refused.ts`), shown only for a sign-in this tab began, so no link
  // made elsewhere puts its words on this page.
  if (error !== null) {
    const reason = query.get("error_description") ?? "";
    const said = reason === "" ? null : `${reason[0].toUpperCase()}${reason.slice(1)}.`;
    say(w`${said ?? (error === "temporarily_unavailable"
      ? w`TinyAssets can't finish a sign-in right now.`
      : error === "access_denied" ? w`The sign-in was cancelled or refused.`
        : w`The sign-in was not finished (${error}).`)} ${again}`);
    return;
  }
  if (code === null) {
    say(w`The sign-in was not finished. ${again}`);
    return;
  }
  fetch("/oauth/token", {
    method: "POST", credentials: "same-origin",
    body: new URLSearchParams({
      grant_type: "authorization_code", code, redirect_uri: `${location.origin}/app/signed-in`,
      client_id: `${location.origin}/oauth/clients/web.json`, code_verifier: begun.verifier,
      resource: `${location.origin}/app`,
    }),
  }).then(async (answer) => {
    if (!answer.ok) {
      say(w`The sign-in could not be finished. Go back to the app to try again.`);
      return;
    }
    const tokens = await answer.json();
    sessionStorage.setItem("ta.app.tokens", JSON.stringify({
      access_token: tokens.access_token, refresh_token: tokens.refresh_token,
      expires_at: Date.now() + (tokens.expires_in ?? 0) * 1000,
    }));
    location.replace("/app");
  }, () => say(w`The sign-in could not be finished. Go back to the app to try again.`));
})().catch(failed);

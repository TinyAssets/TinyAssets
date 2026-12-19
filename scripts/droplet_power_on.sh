# droplet-resize.yml's power-on step, ALWAYS run, even if the resize failed or the job was
# cancelled. Here, not inline, so tests/test_droplet_power_on.py runs it as the runner does.
#
# Not -e (the runner's default): every way this step fails says so, and names the recovery.
set +e -uo pipefail
# The whole reason this workflow exists off-box. A resize that fails halfway must never leave
# the machine off: an outage with no automatic recovery is far worse than a resize that simply
# did not happen.
#
# Reads DO_TOKEN, DROPLET_ID and, from the resize step, RESIZE_ACTION. The two bounds below
# are 30 minutes and 30 s; only the test sets them, to shrink them.
deadline_seconds="${POWER_ON_SECONDS:-1800}"
request_seconds="${REQUEST_SECONDS:-30}"
api="https://api.digitalocean.com/v2/droplets/${DROPLET_ID}"
recover() { echo "::error::$1 — MANUAL RECOVERY NEEDED"; exit 1; }
# One request: its body in $body, its HTTP status in $code (000: none came back).
request() {
  local out
  out=$(curl -sS --connect-timeout 10 --max-time "$request_seconds" -w '\n%{http_code}' \
          -H "Authorization: Bearer $DO_TOKEN" \
          -H "Content-Type: application/json" "$@") || out=$'\n000'
  code="${out##*$'\n'}"
  body="${out%$'\n'*}"
}
# A read: 0 on 200. One that answers 000, 429 or 5xx (no answer, DigitalOcean's rate limit or
# its own outage) is 1, asked again next round until the bound, and named in $failed for the
# bound's refusal. Any other answer refuses at once.
failed=""
fetch() {
  request "$2"
  case "$code" in
    200) failed=""; return 0 ;;
    000|429|5[0-9][0-9])
      failed="$1 answered HTTP $code"
      echo "  $failed; asked again"
      return 1 ;;
  esac
  recover "$1 answered HTTP $code"
}
# DigitalOcean (API reference, Droplet Actions): while an action of the droplet's own is
# uncompleted (a resize that timed out above, say) it is `locked`, and a power_on fails with
# 422. So the action this workflow started (the resize, then each power_on) is waited out by
# its own id, never by the droplet's history, which lists every action it ever had. With none
# (the resize was never made), `locked` alone. power_on is asked of a droplet that is off and
# unlocked, and asked again if one ends with it still off.
# 30 minutes by the clock (the resize's own bound, since a timed-out resize may still be
# running), not a count of rounds: each request is bounded (30 s), and a pause never runs past
# the deadline, so the refusal below always prints.
deadline=$((SECONDS + deadline_seconds))
pause() {
  local left=$((deadline - SECONDS))
  if [ "$left" -gt 10 ]; then left=10; fi
  if [ "$left" -gt 0 ]; then sleep "$left"; fi
}
action="${RESIZE_ACTION:-}"
while [ "$SECONDS" -lt "$deadline" ]; do
  if [ -n "$action" ]; then
    fetch "reading action ${action}" \
          "https://api.digitalocean.com/v2/actions/${action}" || { pause; continue; }
    ran=$(jq -r .action.status <<< "$body")
    echo "  action ${action}=$ran"
    if [ "$ran" = "in-progress" ]; then pause; continue; fi
    action=""
  fi
  fetch "reading the droplet" "$api" || { pause; continue; }
  st=$(jq -r .droplet.status <<< "$body")
  locked=$(jq -r .droplet.locked <<< "$body")
  echo "  status=$st locked=$locked"
  if [ "$st" = "active" ]; then exit 0; fi
  if [ "$st" = "off" ] && [ "$locked" = "false" ]; then
    request -X POST -d '{"type":"power_on"}' "$api/actions"
    [ "$code" = 201 ] || recover "power_on answered HTTP $code"
    action=$(jq -r '.action.id // empty' <<< "$body")
    case "$action" in ''|*[!0-9]*) action="" ;; esac
    echo "  power_on asked (action ${action:-unnamed})"
  fi
  pause
done
recover "the droplet is not active after 30 minutes${failed:+ (last: $failed)}"

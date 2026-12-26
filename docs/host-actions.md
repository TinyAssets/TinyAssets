# Host actions and decisions

Work that **only the founder can do** — because it needs an account, a dashboard, a credential, or a
judgment call no agent is authorized to make. Migrated from the `STATUS.md` Work table on
2026-08-25 when the board was retired.

Everything else that was on that board lives in `openspec/changes/` (the queue). This file
exists because the queue can't hold an item whose next step is *"the founder logs into
Cloudflare."*
The old stack's host actions: [`docs/retiring/host-actions.md`](retiring/host-actions.md).

**Delete a row when it's done.** Git holds the history.

---

| Item | Lead-only deploy action |
|---|---|
| Platform go-ahead deploy | `platform/deploy/checklist.md`. The setup is done (its secrets, variables and pinned locks). Your part: (1) approve `gh workflow run platform-deploy.yml -f mode=plan`, then `-f mode=dark`, which moves no route. The first real sign-in is the stage's (`tasks.md` §10 step 8). |
| Signed Mac app (Developer ID) | No cost: the Developer ID Application and Installer certificates, in one `app-store` secret (below). |
| Signed desktop updates | Supply `DESKTOP_WIN_CSC_LINK` (base64 PFX) and `DESKTOP_WIN_CSC_KEY_PASSWORD` in the restricted `production` GitHub Environment. After merging, dispatch `desktop-chat-release.yml` on `main` with version `0.1.2` or higher and verify the signed installer in the `desktop-chat-latest` release. The existing unsigned 0.1.0 shell keeps working; one manual reinstall from the release page puts it on the update channel. |
| Workers Logs read on the deploy token | In Cloudflare, My Profile, API Tokens, edit the token stored as the `production` secret `CLOUDFLARE_API_TOKEN` and add Account, Workers Observability, Read (`platform/deploy/checklist.md`, "Before you run it"). It lets every deploy take the split stages (10%, 50%), each read for errors, and mode `logs` read the Workers' logs. Until then deploys skip the splits, their plan saying so, and nothing waits on it. Delete this row when the live check closes (`docs/decisions/untangle-2026-11/deploy-splits.md`, Owed). |
| N1 shared Slack app | Register one TinyAssets Slack app with Events API request URL `https://tinyassets.io/hooks/inbound/slack`, OAuth redirect and required scopes. Store its signing secret as the `production` secret `INBOUND_SLACK_SIGNING_SECRET`; the platform deploy sets it on the doors. Publish the platform-owned HMAC profile for binding `slack` only after the app registration is verified. No app registration, token, or production change is performed in the N1 implementation PR. |

## Signed Mac app (Developer ID)

The membership is active, so this costs nothing. Until it is done, a dispatched desktop release
stops at signing, naming each missing secret (`docs/decisions/untangle-2026-11/
desktop-release-signed.md`), and a certificate secret holding no Installer identity stops the
Mac's installer package, naming it (`device-install-macos-signed.md`). As the Account Holder, on
a Mac:

1. Keychain Access > Certificate Assistant > Request a Certificate From a Certificate
   Authority: your email, Saved to disk.
2. developer.apple.com > Certificates, Identifiers & Profiles > Certificates > +: Developer ID,
   **Developer ID Application**, and as its intermediary **G2 Sub-CA (Xcode 11.4.1 or later)**:
   the previous Sub-CA's certificates stop signing on 2027-02-01, and the hosted Macs carry
   only G2's intermediate (`DeveloperIDG2CA.cer`). Choose the request file; download the `.cer`
   and double-click it. Its issuer in Keychain Access should read G2. Then the same again for
   **Developer ID Installer**, which signs the protected install's `TinyAssets-Install.pkg`.
3. In Keychain Access, My Certificates, select both certificates and export them, each with its
   key, as one `.p12`, with a new password.
4. In Terminal: `base64 -i <the .p12> | pbcopy`.
5. GitHub > TinyAssets/TinyAssets > Settings > Environments > **app-store** > Add environment
   secret: `APPLE_DEVELOPER_ID_CERT_P12_B64` (paste), then `APPLE_DEVELOPER_ID_CERT_PASSWORD`
   (the password). Delete the `.p12` file.
6. Notarization uses the App Store Connect key already in **app-store**: App Store Connect >
   Users and Access > Integrations > Team Keys shows its role, which must be Developer or
   higher; otherwise replace its three secrets with a new Team key's.
7. On your go, the desktop release is dispatched; approve **app-store** when its signing jobs
   wait.

A G2 certificate is valid for one year: before it expires, repeat steps 1 to 5 (Apple,
"Replace Developer ID certificates", read 2026-12-19).

## Production secrets move into a main-only GitHub Environment (2026-10-13)

**Why:** a `workflow_dispatch` on a branch runs that branch's YAML, so `if: github.ref == 'refs/heads/main'` guards protect nothing; repo-level secrets are reachable from any ref, and run 38484527257 scp'd branch code onto the production host as root. Every production job now declares `environment: production` (enforced by `platform/ci/guards/environment.test.ts`); the environment itself must exist and own the secrets, which only the repo admin can do.

| Item | Smallest founder-only action |
|---|---|
| GitHub Environment `production` | Main only, no required reviewer, confirmed 2026-11-05; `E2B_API_KEY` is set there and nowhere else. Every workflow reads each secret but the harmless ones (`HARMLESS_SECRETS` in `platform/ci/guards/environment.test.ts`) inside a main-only environment. The repository-level copies were deleted 2026-11-21 after the one-time copy into `production` (run 44864445693); only the harmless `TINYASSETS_WIKI_CANARY_TOKEN` stays at repository level. A new secret goes into its environment, never at repository level. `WORKOS_API_KEY` is in `production` (set 2026-11-05), and no repository copy of it or of `WORKOS_AUTHKIT_DOMAIN` remains. |

## Connector directory submissions (2026-10-10)

Packet: [requirements, form answers, assets and isolated reviewer plan](ops/connector-directory-listings.md).
Engineering readiness gaps are listed there; do not attest they are resolved yet.

| Submission | Smallest founder-only action |
|---|---|
| Meta Muse (first) | Open [Connector Platform](https://muse.ai/platform) with the company account; supply actual legal identity and a separate reviewer identity, accept Meta's terms and submit the packet once its prerequisites pass. Custom-connector access is not required for this submission route. |
| ChatGPT | Open [Plugins](https://platform.openai.com/plugins), verify the publishing identity, supply the domain challenge to engineering and a separate reviewer identity; upload the prepared packet/package, accept terms and submit after review tests pass; publish when approved. |
| Claude | Open [directory management](https://claude.ai/directory/manage) on a paid account; choose MCP connector, supply actual company identity and separate reviewer identity, accept the directory terms and submit the packet after tool tests and policy checks pass. |

Never provide the founder's account, command center or model credentials to reviewers.

---

## Google Play: finish the closed test and launch

Founder Console snapshot supplied for the 2026-10-11 goal: `alpha` has build 6
(1.0.5, Oct 3), Google Group `testers-community@googlegroups.com`, 12 testers
continuously opted in for 9 days, and no Console notifications.

1. After this PR merges, run **Android release AAB** on `main`:
   `gh workflow run android-release.yml --ref main`. Existing signing and Firebase
   secrets are present; no environment approval is configured for Android.
2. Download `tinyassets-release-aab`; upload **1.0.7 / code 8** to the existing
   **alpha** track **before 2026-10-24 00:00 UTC**, the old sign-in compatibility
   cutoff. Install/test it through Play, including system-browser sign-in, return,
   and a real reply. Keep the same tester group and continuous opt-ins.
3. On/after Console confirms **12 testers for 14 continuous days** (expected
   **Oct 15–16**, not a guaranteed unlock date), click **Apply for production**.
   Fill the marked founder facts in the [draft answers](ops/google-play-launch.md#production-access-questionnaire)
   and paste them. After access approval, submit the tested release to production
   and complete rollout after review; access approval alone does not publish the app.

## Apple: record the review video and resubmit

Build 3 (1.0) remains under the Guideline 2.1 information request; #4594's
system-browser sign-in is merged and live but needs a new native build.

1. After this PR merges, run `gh workflow run ios-release.yml --ref main -f marketing_version=1.0.1 -f upload_to_testflight=true`.
   Leave the build number blank for the workflow run number (must be unused).
   Approve the **app-store** environment for signing and, when requested, upload.
   All six signing/upload secrets exist; no replacement is requested.
2. Attach the processed **1.0.1** build to TestFlight Internal and the App Store
   version for resubmission. With the dedicated reviewer credentials held privately
   in App Store Connect, verify system-browser sign-in returns to TinyAssets,
   the real connection flow works, and a substantive reply arrives. Do not reuse
   build 3 or an interim review-only key for this proof.
3. Record the 2.1 video with the automated physical-iPhone workflow below (no personal
   iPhone needed), check all six shots, attach it with the
   [written answers](ops/app-store-submission-packet.md#guideline-21-response-packet)
   to the unresolved 2.1 request, and resubmit the selected 1.0.1 build only on the
   founder's go. Confirm release settings and the public install page after approval.

### Apple: enable automated physical-iPhone review video

Founder direction 2026-10-11: no personal iPhone is needed. The **iOS App Review
video** workflow (`.github/workflows/ios-review-video.yml`) runs the six-step
Guideline 2.1 packet on one physical AWS iPhone. It first runs the same test against
production on Simulator; that proof alone is not Apple's required device video.

1. Use [AWS advanced account signup](https://docs.aws.amazon.com/accounts/latest/reference/getting-started.html)
   to create a standard AWS account, complete email/phone/payment verification,
   choose the Paid account plan (pay as you go) and Basic support, and enable root
   MFA. Use an administrator identity for the following one-time setup;
   do not create root access keys.
2. Open [Device Farm in Oregon](https://us-west-2.console.aws.amazon.com/devicefarm/home?region=us-west-2).
   Choose **Mobile Device Testing > Projects > Create project**, name it
   `tinyassets-app-review`, and copy its ARN. This enables use of Device Farm;
   select metered testing, not a monthly device slot. All workflow calls use
   `us-west-2`, Device Farm's mobile-testing region.
3. In **IAM > Users > Create user**, name it `tinyassets-review-video`, with no
   console access. Add the inline policy below, substituting your 12-digit account
   ID and the project UUID (the text after `project:` in its ARN). Do not attach
   AdministratorAccess, S3, IAM or any other service permissions.
4. Under that user's **Security credentials > Create access key**, select
   **Application running outside AWS**. Copy the key ID and secret directly into
   GitHub **TinyAssets/TinyAssets > Settings > Environments > app-store > Add
   environment secret** as `AWS_DEVICEFARM_ACCESS_KEY_ID` and
   `AWS_DEVICEFARM_SECRET_ACCESS_KEY`. Add the project ARN as
   `AWS_DEVICEFARM_PROJECT_ARN`. The existing `APP_STORE_REVIEW_USERNAME` and
   `APP_STORE_REVIEW_PASSWORD` remain in that environment; do not put any value in
   source, workflow inputs, chat, screenshots or command arguments.
5. The evidence key's public half is committed (`mobile/review-evidence-recipient.pub`)
   and its private half is on the lead's machine (below). In **Actions > iOS App
   Review video > Run workflow**, dispatch from **main only** and leave
   **dry_run=true** first. Keep the app-store
   environment restricted to main and approve its required review. Before merge,
   **iOS build > review_video_compile_only=true** compiles both runners without
   environment access. A successful
   run compiles both runners, builds a signed IPA and completes the production
   Simulator journey without AWS calls. If the reviewer has no working model
   connection, the test fails; arrange the normal user connection first, never an
   interim review-only inference key.
6. Dispatch **iOS App Review video** from **main only** with **dry_run=false** to authorize one metered
   physical run. Download `ios-review-physical-iphone-<run-id>` from its artifacts:
   an encrypted bundle containing MP4, named per-step PNGs, test status, device/iOS
   version and source SHA. Runs
   fail if the journey, splash, recording or screenshot evidence is incomplete.
   Review all six shots, password masking, and the recorded OS against Apple's
   latest-public-iOS request before sending it to the lead. Apple attachment and
   resubmission still require the lead's explicit go.

Optional hardening: set `prevent_self_review` and `can_admins_bypass` only if another available reviewer preserves the founder's approval path; stricter settings can block a sole founder's own dispatches.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "OnlyReviewProjectAndItsChildren",
      "Effect": "Allow",
      "Action": [
        "devicefarm:CreateUpload",
        "devicefarm:GetUpload",
        "devicefarm:DeleteUpload",
        "devicefarm:ScheduleRun",
        "devicefarm:GetRun",
        "devicefarm:StopRun",
        "devicefarm:DeleteRun",
        "devicefarm:ListJobs",
        "devicefarm:ListSuites",
        "devicefarm:ListTests",
        "devicefarm:ListArtifacts",
        "devicefarm:ListRuns",
        "devicefarm:ListUploads"
      ],
      "Resource": [
        "arn:aws:devicefarm:us-west-2:ACCOUNT_ID:project:PROJECT_UUID",
        "arn:aws:devicefarm:us-west-2:ACCOUNT_ID:upload:PROJECT_UUID/*",
        "arn:aws:devicefarm:us-west-2:ACCOUNT_ID:run:PROJECT_UUID/*",
        "arn:aws:devicefarm:us-west-2:ACCOUNT_ID:job:PROJECT_UUID/*",
        "arn:aws:devicefarm:us-west-2:ACCOUNT_ID:suite:PROJECT_UUID/*",
        "arn:aws:devicefarm:us-west-2:ACCOUNT_ID:test:PROJECT_UUID/*"
      ]
    },
    {
      "Sid": "DiscoverPublicIPhones",
      "Effect": "Allow",
      "Action": "devicefarm:ListDevices",
      "Resource": "*",
      "Condition": {"StringEquals": {"aws:RequestedRegion": "us-west-2"}}
    }
  ]
}
```

The separate read-only `ListDevices` statement is required: AWS does not support
resource-level permissions for this action. A literal project-ARN-only policy
cannot discover the newest iPhone/iOS. All mutation permissions above are confined
to this project's resources, and no other AWS service is granted. See the
[AWS service authorization table](https://docs.aws.amazon.com/service-authorization/latest/reference/list_devicefarm.html).
`ListRuns` and `ListUploads` are the only additions to the recording/cleanup
operations: the cancellation recovery sweep needs them to discover leftovers.
The script uses no other AWS API operations; upload/download transfers use the
service's presigned URLs. Device selection does not need a device pool or PassRole.

**Cost, checked 2026-10-11:** [AWS pricing](https://aws.amazon.com/device-farm/pricing/)
lists **$0.17/device-minute** and a limited-time **1,000-minute one-time trial**
(normally 250 minutes). Confirm the trial balance in your new account. One 10-20
minute run is about **$1.70-$3.40** after trial; the 30-minute device timeout is
about **$5.10** in device time, plus any billable service setup time. GitHub macOS
runner usage and the reviewer's model usage are separate. No monthly device slot
is needed. Dry run incurs no AWS usage.

Device Farm re-signs the uploaded current-source app. The artifact records its
SHA; it must not be described as the old build 3 binary. The workflow attempts to delete its
AWS run metadata and uploaded packages after downloading evidence because the
restricted run environment carries reviewer credentials. Keep the GitHub artifact
(the retention is 14 days); failures also retain available evidence. No AWS
account, access keys or paid run is created by the builder.

The repository is public, so **all video/screenshot evidence is encrypted before
upload**, using ephemeral X25519 + HKDF-SHA256 + AES-256-GCM to the committed
recipient public key. No encryption key is derived from the reviewer password.
The private key is on the lead's machine at `%USERPROFILE%\.tinyassets\review-evidence.key`,
owner-only. Never commit or upload it. Preserve it privately: without it, old
evidence cannot be recovered. To make a new one, run one of these blocks whole from the
repository root. Each refuses a kept key, makes the file owner-only before the key is
written into it, and stops at the first failed step. If making the key fails, it removes
the file it made. If only the last step, the public half, fails, the key is kept: from the
repository root, run `openssl pkey -in "$env:USERPROFILE\.tinyassets\review-evidence.key" -pubout -out mobile/review-evidence-recipient.pub`
in PowerShell, or `openssl pkey -in ~/.tinyassets/review-evidence.key -pubout -out mobile/review-evidence-recipient.pub`
on macOS or Linux. Commit only the public half; new runs then encrypt to it.

```powershell
& {
  $ErrorActionPreference = 'Stop'
  $key = "$env:USERPROFILE\.tinyassets\review-evidence.key"
  if (Test-Path $key) { throw "a key is already there: keep it, or move it aside first" }
  New-Item -ItemType File -Force -Path $key | Out-Null
  try {
    icacls $key /inheritance:r /grant:r "${env:USERNAME}:F" | Out-Null
    if ($LASTEXITCODE) { throw "icacls failed" }
    openssl genpkey -algorithm X25519 -out $key
    if ($LASTEXITCODE) { throw "openssl genpkey failed" }
  } catch { Remove-Item -Force $key; throw }
  openssl pkey -in $key -pubout -out mobile/review-evidence-recipient.pub
  if ($LASTEXITCODE) { throw "openssl pkey failed; the new key is kept" }
}
```

On macOS or Linux the key is `~/.tinyassets/review-evidence.key`:

```sh
(
  set -e
  key=~/.tinyassets/review-evidence.key
  if [ -e "$key" ]; then echo "a key is already there: keep it, or move it aside first" >&2; exit 1; fi
  mkdir -p ~/.tinyassets
  umask 077
  openssl genpkey -algorithm X25519 -out "$key" || { rm -f "$key"; exit 1; }
  openssl pkey -in "$key" -pubout -out mobile/review-evidence-recipient.pub
)
```

After downloading and unzipping an Actions artifact, decrypt locally on that same machine:

```powershell
python mobile/scripts/review_evidence.py decrypt review-devicefarm.enc private-review-video
```

Decryption reads the local private key; there is no password prompt.
For Simulator evidence substitute `review-simulator.enc`. Keep decrypted files
private. If the
workflow reports incomplete AWS cleanup, decrypt `cleanup-required.json` and
remove the listed run/uploads in Device Farm after the run has stopped. A forced
runner termination is recovered by the next physical run: before uploading or
sending new credentials, it deletes runs/uploads older than two hours in this
dedicated project, stopping and awaiting unfinished runs first. Do not reuse this
project for other tests. Dry runs make no AWS calls and do not sweep; if no next
physical run is planned, remove leftovers manually. The job allows 75 minutes
for orchestration and cleanup. GitHub has no `cancel-timeout-minutes` setting;
its [cancellation protocol](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-cancellation)
can kill a process before cleanup finishes, so extending the job timeout alone
does not guarantee cancellation cleanup.

### Exempt the review account from AuthKit's "Verify you are human" check

The App Store review journey stops at Hosted AuthKit's Turnstile widget
(`https://unassuming-environment-16.authkit.app`), which WorkOS embeds; nothing in
this repo configures it. The review test must not defeat it. WorkOS support disables
it per user only with the owner's written permission
(<https://workos.com/docs/authkit/radar>, "Troubleshoot Turnstile verification").

1. From the WorkOS account owner, email `support@workos.com`.
2. Name the production environment `unassuming-environment-16.authkit.app`.
3. Name the user: the App Store review account, whose address is the `app-store`
   environment secret `APP_STORE_REVIEW_USERNAME`. Send no password or other secret.
4. Name the clients (GitHub `macos-15` Simulator runners, AWS Device Farm in
   `us-west-2`) and one example: run `40013667520`, job `120674283255`, 2026-10-23.
5. Quote the page text `Verify you are human` / `Can't verify the user is human`.
6. Permit exempting that one account only, not Turnstile for every user. Optionally
   name the deploy canary account too, for a later fresh-login canary.

---

## The review App: the one identity that may post the `review` check (2026-11-05)

A blocking review verdict is now a check (`.github/workflows/review.yml`), the answer to
#3989 auto-merging at a BLOCKed head. Any workflow job's check run reports as the GitHub
Actions app, so the `review` context must be pinned to an App of its own, which only an
organization owner can make. Since the last row, `review` is the one review gate: the
receipt is gone (ADR-038).

`review.yml` reads three names: the environment `review` (deployment branches `main` only,
no required reviewer), its secret `REVIEW_APP_PRIVATE_KEY`, and the repository variable
`REVIEW_APP_ID`; it decides nothing while `REVIEW_APP_ID` is unset. The App needs no commit
statuses permission: `review.yml` posts check runs only, and a leaked key with statuses
could post a status named `review`.

The installed App can recover a lost key under the same identity, with only a browser and
`gh`. First check, in the organization's settings (Developer settings → GitHub Apps), that it
is installed on `TinyAssets/TinyAssets` alone, has no active webhook and grants only
**checks: write** and **metadata: read**, and that `review` passes the main-only row below.
Then generate a private key on the App's page and, on the founder's own machine, pipe the
downloaded `.pem` into `gh secret set REVIEW_APP_PRIVATE_KEY --env review --repo TinyAssets/TinyAssets`
(PowerShell: `Get-Content <file> -Raw | gh secret set ...`), and delete the file.
Keep `REVIEW_APP_ID` and the ruleset pin. Delete the old key on the App's page only once a
fresh `review` check on a reviewed head has succeeded under the pinned App. Replacing the
App itself gives it a new ID and requires a reviewed ruleset change.

| Item | Smallest founder-only action |
|---|---|
| Verify the key is main-only | Settings → Environments → `review`: deployment branches are **Selected branches** with `main` alone (not "No restriction", which is what GitHub gives an environment it makes on its own). Settings → Secrets and variables → Actions: no repository-level `REVIEW_APP_PRIVATE_KEY`. Either one would let a branch's workflow mint the App's token and post `review`. |
| Pin the context | `untangle/p2-review-required` adds `review`, posted by the review App (`integration_id` 5634948), to `docs/ops/merge-queue-ruleset.json`. Once it merges, from an up-to-date checkout of `main`: `gh api -X PUT repos/TinyAssets/TinyAssets/rulesets/24065294 --input docs/ops/merge-queue-ruleset.json`. Read back: `gh api repos/TinyAssets/TinyAssets/rules/branches/main` shows `{"context":"review","integration_id":5634948}`. Done, read back 2026-11-21. |

## The merge queue's ruleset follows `docs/ops/merge-queue-ruleset.json` (2026-11-16)

The file is the one source of the required checks (`docs/decisions/untangle-2026-11/required-checks.md`).
Auto-enroll reads the rules GitHub applies to `main` and arms nothing while they differ from
the file's (`scripts/ruleset_drift.py`), so a ruleset change is made in the file, by a PR, and
then applied.

| Item | Smallest founder-only action |
|---|---|
| Any ruleset change | Once the PR changing the file merges: `gh api -X PUT repos/TinyAssets/TinyAssets/rulesets/24065294 --input docs/ops/merge-queue-ruleset.json`. Not the Settings page: an edit there that the file lacks stops auto-enroll until a PR copies it. Between the merge and the `PUT`, a PR opened or pushed is not armed: arm it again after the read-back (a push, or `gh pr merge --auto`). |
| Classic protection's copy of the checks | Settings → Branches → `main` → clear **Require status checks to pass before merging** and save, keeping the rule (it blocks force pushes and deletion). The ruleset requires every check it does, and the classic copy can't be read without an admin token, so nothing could check it against the file. Read back: `gh api repos/TinyAssets/TinyAssets/branches/main/protection --jq .required_status_checks` gives `null`. |

## Delete the `stale-vs-main` label (2026-11-21)

Queue-freshness, its one writer, is deleted (`docs/decisions/untangle-2026-11/p6-queue-deletes.md`),
and nothing reads it. It blocks nothing.

| Item | Smallest founder-only action |
|---|---|
| The label | `gh label delete stale-vs-main --repo TinyAssets/TinyAssets --yes`, which also takes it off any PR still carrying it. Read back: `gh label list --repo TinyAssets/TinyAssets --search stale-vs-main` lists nothing. |

## Rotate the production Cloudflare tunnel token (2026-09-24)

The `tinyassets-tunnel` container's start command carries the tunnel token in
plain text (`docker inspect tinyassets-tunnel`). On 2026-09-24 a debugging agent
printed it into a local session transcript. Rotate it in Cloudflare Zero Trust →
Networks → Tunnels, then redeploy the tunnel with the new token, supplied from
the vault rather than as a command-line argument. After rotating, check that
`python scripts/mcp_public_canary.py --url https://tinyassets.io/mcp` is green.
Agents may not change credentials.

## Firebase project for phone notifications (2026-09-30)

**Why:** the Android app (1.0.4, the first build that carries push) reads
`google-services.json` from a Firebase project only the account owner can create. Until
it exists, the app still builds and runs: the build logs `push DISABLED` and the
"Request notifications" switch in the phone app says notifications aren't set up yet.

**Steps, one browser session** (an agent can drive them in your signed-in browser if
you say so):

1. `console.firebase.google.com` -> **Add project**. If the Google Cloud project
   behind `io.tinyassets.app` is already listed, choose **Add Firebase to an
   existing Google Cloud project** rather than creating a second one. Decline
   Google Analytics when asked — the app has none and the Play Data safety /
   Advertising ID answers assume that.
2. In that project -> **Add app -> Android**, package name exactly
   `io.tinyassets.app` (nothing else is needed; skip the SDK steps) ->
   **Download `google-services.json`**.

**Where the file goes** (names are exact; nothing is committed, this repo is
public):

| File | Secret name | Read by | Where it lives |
|---|---|---|---|
| `google-services.json` | `ANDROID_GOOGLE_SERVICES_JSON_B64` (base64 of the file, one line) | the **Android build** — `mobile/scripts/materialize_google_services.py` in `android-release.yml` | `production` environment secret. For the container build instead: save the file as `~/.tinyassets/android/google-services.json` (it is mounted at `/keys`, or name it with `ANDROID_GOOGLE_SERVICES_JSON_FILE`). |

`google-services.json` is not a server credential (its API key is restricted to
the app), but it is build input and stays out of git.

**Then:** build with it in place (the build log should say
`push ENABLED ... project <id>`), and sign and upload it the usual way.

**Play Console, with 1.0.4:** add **Device or other IDs** (the FCM registration
token; optional, functionality only) to the Data safety form — see
`docs/ops/google-play-launch.md` §6. Advertising ID stays **No**.

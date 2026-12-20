# untangle/desktop-release-signed as built (2026-12-19)

`untangle/desktop-release-signed`, owed by `desktop-release.md` (the signed path, and both gaps
of "The runner's bundle"), `docs/commitments.md`'s `place-desktop` row and `tasks.md` PL6. The
research came first (Fact 14), read from `main` at `80f2ca925`.

## The research, in short

- **What macOS enforces.** Signed ad hoc, the app's seal (`_CodeSignature/CodeResources`, which
  covers `Contents/Resources`: `app.asar`, `app.asar.unpacked` and `Info.plist`'s hash) is
  never checked at launch. Signed Developer ID and notarized, App Management refuses a write into
  the app by software not of the same team, and Gatekeeper refuses a quarantined first launch of
  a modified app. A modified notarized app still launches unquarantined, and a process with Full
  Disk Access has App Management's permission too [T1]. So both gaps close by the OS's
  refusal of the write, which only the founder's Mac can show; CI can show what the seal covers
  and what Gatekeeper's assessment says of a rewrite.
- **How notarization is done from a script** [A1][A2]: zip by `ditto -c -k --keepParent`,
  `xcrun notarytool submit … --key … --key-id … --issuer … --wait`, always read the log,
  staple the app (a zip cannot be stapled) and zip it again. A Team API key with the Developer
  role or higher notarizes [F1]; the iOS release's App Store Connect key is one (it has an
  issuer).
- **A certificate on a hosted runner** [G1]: a temporary keychain, the `.p12` imported, the key
  partition list set, the keychain on the search list. Hosted Macs carry Apple's
  `DeveloperIDG2CA.cer` [G2]. Electron Forge does the same through `@electron/osx-sign` and
  `@electron/notarize` [E1]; the signer already orders signing as osx-sign does, and
  `notarytool` needs no wrapper.
- **The founder's part** [A3][A4]: only the Account Holder creates a Developer ID certificate
  (up to five), and the membership is active (`docs/ops/mobile-launch-handoff.md`), so there is
  no spending. The full research: `/home/user/ta-work/untangle/desktop-release-signed.research.md`
  (not in the repository).

## Decisions

1. **The release signs Developer ID; pull requests sign ad hoc.** `SIGNATURE: developer-id`.
   No ad-hoc app was ever released (`desktop-v1` is the protected install alone), so none is
   installed to move off, and the signed release ends the Terminal-only install and the ad-hoc
   app's keychain prompt at each update. Until the founder's secrets are stored, a dispatched
   release fails in `sign-app`, naming each missing secret, before anything is attested or
   published (Fact 8).
2. **`sign-app` runs in `app-store`, not `production`** (correcting `desktop-release.md`). The
   key that notarizes is already there, beside the iOS distribution certificate, and every use
   of that environment waits for its review; a copy of the key in `production` would be a
   second copy of one value. The two new secrets are named as the distribution certificate's:
   `APPLE_DEVELOPER_ID_CERT_P12_B64` and `APPLE_DEVELOPER_ID_CERT_PASSWORD`.
3. **The kind is data.** `mac.mjs` `SIGNING` gives each kind its environment, its secrets by
   name and what Gatekeeper's assessment says of it (`null`: Gatekeeper accepts nothing so
   signed). The signer reads only those secrets, the guard holds the signing step's `env` to
   exactly them, and the environment guard to `app-store`. `developer-id`'s identity is
   `Developer ID Application`, looked for only in the keychain made for the run.
4. **The signer** (`sign-app.mjs`, `node:` modules and Apple's tools only): refuses first; then
   a keychain under a random password nobody keeps, the certificate for `codesign` alone; sign,
   verify, read back; notarize (a submit with no `id` refused with its own message before any
   log is asked for; otherwise the log always printed, as `@electron/notarize` does, and a
   non-zero exit or a verdict other than `Accepted` refused); staple and validate;
   Gatekeeper's assessment read for `source=Notarized Developer ID`, so an assessment turned
   off, which accepts anything, is refused too; the release's zip made last, from the stapled
   app; the keychain deleted and the search list restored whatever
   happened. A failing tool is named by its first two words and what it said, never its
   arguments, which hold the keychain's and the certificate's passwords.
5. **The seal's check** (`packaged.mjs sealed --kind <kind>`), on the PR package check (step 9,
   ad hoc) and on the release's Developer ID app (`check-app`, with `launch` and `runtime`,
   before `build`): the app holds and Gatekeeper's assessment is its kind's; a copy with the
   runner's bundle swapped, and a copy with `app.asar` rebuilt around a swapped bundle, its
   staged SHA-256 and `Info.plist`'s integrity hash made to match (which the app's own
   `checkRunner` then passes, so only the signature is left), are each refused by `codesign
   --verify --deep --strict` and not accepted by Gatekeeper. On the PR check the kind is ad hoc,
   whose `assessed` is `null`, so `judged` counts no assessment as accepted whatever `spctl`
   says: step 9 proves `codesign`'s refusal alone. Gatekeeper's half is shown only by
   `check-app`, on the Developer ID app, where the app as signed must be accepted as notarized
   and both copies must not be. The integrity hash is computed as packager does (the archive
   header's SHA-256) and checked first against the app's own.
6. **The notes** name the browser download first (open the zip, move TinyAssets to
   Applications), the Terminal line beside it.
7. `sign-app`'s watchdog rises from 15 to 60 minutes: Apple answers 98% of submissions within
   15 minutes, not all [A1].

## As built

- `platform/desktop/build/mac.mjs` `SIGNING`; `platform/desktop/build/sign-app.mjs`.
- `platform/desktop/test/packaged.mjs` `sealed`, and `--kind` on its command line.
- `.github/workflows/platform-desktop-release.yml`: `SIGNATURE: developer-id`, `sign-app` in
  `app-store` with the kind's secrets, `check-app`, `build` after it, the notes.
- `.github/workflows/platform-desktop-package.yml` step 9.
- `platform/desktop/guards/sign-app.test.ts`: the signer on Linux, Apple's tools stood in for on
  the PATH by scripts that log each call and answer as the tools do.
- `platform/ci/guards/release-signing.test.ts`: the signing job's environment and secrets,
  `check-app`, the PR check's secretless kinds, the notes' zip names;
  `platform/ci/guards/environment.test.ts`: the two secrets in `app-store`.
- `docs/host-actions.md`: the founder's row.

### Mutations, each run once and restored by `sed`

M is `sign-app.mjs` against `desktop/guards/sign-app.test.ts`; G is a workflow or the
environment table against `ci/guards/release-signing.test.ts` and `environment.test.ts`; C is
`cutover.test.ts`'s word list against itself.

| Mutation | The test that fails |
|---|---|
| M1 the missing-secret refusal skipped | "refuses … missing any secret" |
| M2 the ticket not stapled | "signs with the certificate in a keychain of its own" |
| M3 the keychain not deleted | that one, the notary's refusal and the secret's |
| M4 the notary's verdict not read | "refuses a notarization Apple did not accept" |
| M5 a failure saying the whole argv | "never says a secret when a tool fails" |
| M6 `codesign` not given the keychain | "signs with the certificate in a keychain of its own" |
| M7 Gatekeeper's source not read | "refuses an app Gatekeeper does not assess as notarized" |
| M8 ad hoc reading Developer ID's secrets | "signs ad hoc with no secret read" |
| G1 `sign-app` in no environment | the environments test; "an environment's own secret" |
| G2 one secret not given | "packages, signs Developer ID and checks" |
| G3 `build` needing `sign-app` | the same |
| G4 the release signing ad hoc | the environments test and the same |
| G5 the PR check's seal as `developer-id` | "checks the app on pull requests" |
| G6 the notes not naming the x64 zip | "packages, signs Developer ID and checks" |
| G7 a new secret not in `app-store`'s list | "every production job declares …" |
| G8 `check-app` running another check | "packages, signs Developer ID and checks" |
| C1 `security import` not set apart | "leaves no file that names what goes", "finds what …" |
| M9 `sealed`'s swapped runner left as it was | step 9 on both Macs (CI, 46e928434) |
| M10 a submit with no `id` not refused before its log | "refuses a submission the notary …" |
| M11 the submit's exit status not read | the same |

M9 is `packaged.mjs` on CI, pushed as its own commit and restored by the next: "the app with
its runner swapped is not refused". Unmutated, both Macs refuse both copies: `codesign`
answers "a sealed resource is missing or invalid" for the swapped runner and "invalid
Info.plist (plist or signature have been modified)" for the rebuilt archive. The hosted Macs
run Gatekeeper, which rejects the ad-hoc app as signed, as `assessed: null` expects.

## Owed

- [ ] The first Developer ID release, once the founder has stored the two secrets
  (`docs/host-actions.md`): `sign-app` notarized, the notary's log clean, `check-app` passing
  on both Macs, attested and published (`live:` the first Developer ID release).
- [ ] The founder's first signed install, from a browser download: macOS's one "downloaded
  from the Internet" question and no other, `spctl -a -vv /Applications/TinyAssets.app` saying
  `source=Notarized Developer ID`, signed in, quit and opened again still signed in, pairing
  showing the link online, one run reaching the device's runner, every prompt recorded; then,
  from a Terminal without App Management or Full Disk Access, a write into the app's
  `Contents/Resources` refused, the OS closing both gaps of "The runner's bundle" (`live:` the
  founder's first signed install).
- [x] ~~The helper installing and updating the app (`release.json` gains `app`), the
  protected install's Developer ID half and its Team ID checks
  (`untangle/device-install-macos-signed`, `device-root-install.md`).~~ The Developer ID half
  and its Team ID checks built in `untangle/device-install-macos-signed`
  (`device-install-macos-signed.md`), its first install `live:` there; the helper installing
  and updating the app is owed there on its own line (`untangle/device-install-app`).

## The founder's steps

`docs/host-actions.md`, "Signed Mac app (Developer ID)": a Developer ID Application certificate
made from the G2 Sub-CA [A5] and stored as two `app-store` secrets, at no cost, renewed
yearly (G2 certificates last a year; the previous Sub-CA stops signing on 2027-02-01 [A5],
[A6]); its row goes when the first signed release lands.

## Sources (read 2026-12-19)

- [A1] Apple, "Customizing the notarization workflow":
  https://developer.apple.com/documentation/security/customizing-the-notarization-workflow
- [A2] Apple, TN3147:
  https://developer.apple.com/documentation/technotes/tn3147-migrating-to-the-latest-notarization-tool
- [A3] Apple, "Create Developer ID certificates":
  https://developer.apple.com/help/account/certificates/create-developer-id-certificates
- [A4] Apple, "App Store Connect API":
  https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api
- [F1] Apple Developer Forums 133063: https://developer.apple.com/forums/thread/133063
- [G1] GitHub, "Installing an Apple certificate on macOS runners":
  https://docs.github.com/en/actions/how-tos/deploy/deploy-to-third-party-platforms/sign-xcode-applications
- [G2] actions/runner-images `configure-machine.sh`:
  https://github.com/actions/runner-images/blob/main/images/macos/scripts/build/configure-machine.sh
- [E1] Electron, "Code Signing": https://www.electronjs.org/docs/latest/tutorial/code-signing
- [T1] Michael Tsai, "Ventura App Management":
  https://mjtsai.com/blog/2022/11/07/ventura-app-management/
- [A5] Apple, "Replace Developer ID certificates":
  https://developer.apple.com/help/account/certificates/replace-developer-id-certificates
- [A6] Apple PKI (Developer ID - G1 to 2027-02-01, G2 to 2031-09-17):
  https://www.apple.com/certificateauthority/
- [E2] `@electron/notarize` `src/notarytool.ts` (the log read whenever the submit has an `id`):
  https://github.com/electron/notarize/blob/main/src/notarytool.ts

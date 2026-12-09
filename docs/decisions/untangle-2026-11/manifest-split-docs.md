# manifest-split-docs as built (2026-12-08)

`untangle/manifest-split-docs`, owed by `manifest-content.md` section 5 (its item 1(d)). Design:
the old suite's split research, section 6, read at `37ef073ae`; built on `86bcfd3da`. The
cutover guard owed two rows for these files: `architecture.md`'s Names, Shape, Codemap and
Shape registry left about 60 old paths, because `**retiring stack**` was a fragment, and
`host-actions.md` left six, four of its heading names being truncated fragments that cut only
their own text.

## 1. What moved

Both old parts are now one folder, `docs/retiring/`, which one manifest `delete` takes whole.
Each kept file ends its intro with one line pointing there, and its cutover edit names that line
whole. A pointer elsewhere would be a link the guard cannot see, so none was added.

- **`architecture.md`** keeps the intro (less the `openspec/specs/` pointer, which moved), the
  `platform/` section and Names' four bullets. Its edit names the importer's row as a whole line.
  The retiring-stack sentence, Names' `universe` sentence, Shape, Codemap and the registry moved.
- **The Shape registry moved whole, platform rows included** (the coordinator's decision on the
  research's open point). Every row is a status against the retiring stack, its guards are
  `check_shapes.py` and old tests, all deleted, and a removal-only edit could never flip S36 to
  converged. The manifest's edit text says the registry goes whole, S36 with it. A platform
  registry, if one is wanted, is new work after its own research.
- **`host-actions.md`** keeps the intro (less `docs/concerns/`), the platform and process sections
  (production environment, connector directory, stores, review App, merge-queue ruleset, the
  `stale-vs-main` label) and the hold-phase tunnel token section, which keeps its hold edit.
  The 20 sections the cutover edit named by heading moved whole, so its two fragment names and
  four truncated headings left the manifest.

## 2. Each part the guard flagged, by whether it still acts after the cutover

- **The top table.** The research names the C6 re-seat row; the guard's hit there is the
  desktop row's `tinyassets/onboarding/app_versions.json`. The C6 row moved: it restores old
  credential records (`restore-credentials.yml`, deleted). The desktop row split: signing and
  the release stay (the manifest keeps `desktop-chat-release.yml` and the shell), and raising
  the old app's version feed moved as a row of its own.
- **The core-canary table** moved: `canary_session.py`'s seeds are read only by
  `deploy-prod.yml` and `uptime-canary.yml`, both old.
- **The physical-iPhone review video** stays (`ios-review-video.yml` stays). Its key's making
  was dropped, not moved: it was done in #5180, and the file's rule deletes a done row
  (#5975's review). The manifest deletes `review_evidence_keygen.py`, the public key has been
  committed since #5180, and the kept text says where the private key is and how to make a
  new one with openssl in the script's place, owner-only and never over a kept key.
- **Firebase** split: the Android build still reads `ANDROID_GOOGLE_SERVICES_JSON_B64` after the
  cutover (`android-release.yml`, and `materialize_google_services.py` names the heading), so
  the heading and the Android half stay. The server half (`tinyassets/notify/fcm.py`, the
  droplet's env, the notification proof) moved.
- **Not flagged, moved as old by the same test** (new: past the research's lists):
  - the AWS credential-vault root key: nothing in the repository reads `TINYASSETS_VAULT_*`, and
    its broker and `dr-drill.yml` go;
  - the free test user's Chrome profile: its test is the old app's onboarding (C5/C1).

## 3. The review App's setup rows, done

"Make the App", "Its key, environment and id" and "Install it" are gone, by the file's own
"Delete a row when it's done". Evidence: #5974's head `6ec8dff7a` carries check run
147879454631, `review`, success, posted by App 5634948 (`tinyassets-review`); #5973's head
carries 147867910539 the same way. The "Its key" row's facts, which
`test_host_actions_names_what_review_yml_reads` pins (`` `main` only ``), moved into the
recovery text.

## 4. Readers changed with it

- **`check_shapes.py`:** `REGISTRY` was defined and never read, while `check()` read a second
  literal of the path. `check()` now reads `REGISTRY`, the moved file. `docs/retiring/` is a
  doc home, and S20's paths name the registry's file. `tests/test_shape_registry.py` holds both:
  its live check fails on registry parity and on doc homes without them.
- **References to a moved part** now name `docs/retiring/`: four concerns, the env reference's
  patch-intake id, `owner-daemon-in-box`'s N rows and the shape-convergence spec's registry and
  homes. Each of those files is deleted at the cutover with the folder.
- **`tasks.md`**, corrected in place (the coordinator's call, Fact 17): step 15 said
  "`docs/architecture.md`'s S36 row then reads converged", and the founder-approved rows were to
  be carried "before `docs/architecture.md`'s registry goes". Step 15 now names `docs/retiring/`,
  the whole registry, S36 among its rows; the carry line names the registry's new file. Neither
  is an owed item to `review_checks.py`, whose owed record reads `docs/decisions/` only.

## 5. Left

- A general pointer to `docs/host-actions.md` or `docs/architecture.md` reaches the moved part
  through the kept file's pointer: `platform/deploy/checklist.md` step 4, `tasks.md` §10's
  exclusion list.
- Comments citing a registry row in `tinyassets/` (outside this PR's reach) and in `tests/`:
  both go at the cutover with the registry.
- `c12-knowledge-files-export` task 4.3 ("update `docs/architecture.md`" for S17) stays as
  written: that change is deleted at the cutover, and the S17 row is reached through the pointer.
- [x] Pointers in files that stay into `host-actions.md` text that was already gone before this
  PR: `docs/ops/mobile-launch-handoff.md` ("Store launch: two founder steps", the shot list),
  `docs/ops/android-release-verification.md` (the recruitment tracker),
  `docs/ops/google-play-launch.md` and `mobile/container/README.md` (the CRLF note)
  (untangle/host-actions-pointers). Done there: each now names the row or doc that holds it,
  and the README states its `gh secret set` trap itself.

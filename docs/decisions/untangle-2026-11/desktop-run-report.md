# What an empty desktop report establishes

The [desktop regression](https://github.com/TinyAssets/TinyAssets/commit/6687c8cd5d69e1cf635a74f6d5e3d1e09443ab49) follows a local child through cancellation. The report still names the original run and epoch after the child exits and while its terminal post is retried. Once the post returns HTTP 200 or 404 the report is empty and the host count is zero. All 85 standalone device tests and all 88 with [the quit change](https://github.com/TinyAssets/TinyAssets/commit/d887a7f02e79cd558ee161600ad3046e176574ad) passed on Node 24, with full platform types on each tree.

The [Owner regression](https://github.com/TinyAssets/TinyAssets/commit/aafa2c056a46887f084d33a3f153d40d2f4ac972) follows three separate local schema-50 generations. Once the device reconnects it sends the same empty run list in each.

| End received by the Owner | Receipt after restore |
| --- | --- |
| Exit 0 | Succeeded, exit 0 |
| Exit 143 | Failed, exit 143 |
| No end before heartbeat lapse and the empty report | Unknown, device lost, no exit code |

All three cases passed both standalone and with atomic restore pages. Both full platform typechecks passed after narrowing the standalone test reset helper to the two fields it reads. All six restores left zero run grants and sandbox leases. These are separate runner and Owner fixtures. They do not establish the physical outcome of a command omitted from an older generation. Keep generation forwarding and replay of an earlier waiting pin open.

## What the app displays

An independent local check used the unchanged app pairing and helper-status readers at `d887a7f0`, a synthetic helper reply and the real polling interval. A poll that saw revocation changed the view from paired and online to unpaired, displayed the removal notice and requested that the pairing be forgotten once. When the same revocation lasted 60 ms between polls and the next read returned no link state, the view changed to paired and connecting, with no notice or forget request. The helper clears the cached link state when the runner exits.

The Unix socket fixture could not start in the test environment. The two completed observations used in-memory transport. They cover the state supplied to the UI, without opening a window or starting a protected helper or runner. Whether the app should retain a removal notice across helper exit, a replacement pairing and app restart remains to be resolved with the desktop change. Neither view establishes a run's outcome.

## After the quit change reached main

[Main 442fc4d6](https://github.com/TinyAssets/TinyAssets/commit/442fc4d6f06887f41d5027f25e1dd6b7ad246d29) incorporated the quit change. Its device and Owner runtime trees match the reviewed PR head. The first combined typecheck failed because the staged restore test imported the device-loss constant from its former module. The matching Worker assertion also failed. The [test correction](https://github.com/TinyAssets/TinyAssets/commit/be457b112d9b379ca8e7b9b459537359bceafe26) checks the public receipt code across both versions.

With the staged regressions applied to this main, all 115 device, host and lifecycle tests passed. The selected Owner suites had nine passes and one failure. All three device-report restore cases passed. The failure was the independent [call-receipt retention regression](https://github.com/TinyAssets/TinyAssets/commit/fd1da62707d283518d6f12ce261806eb2370a03c). Full types passed on both the corrected standalone branch and the main rehearsal. With the atomic page and revocation changes added to current main, both page rollback checks, all three device-report restore cases and full types passed. The complete standalone restore file on the earlier test source had 58 ordinary passes and one size pass. The two previously recorded earlier-wait failures were outside the five-case selection.

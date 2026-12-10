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

## Process entry and the messages a device sends

The [exit-one regression](https://github.com/TinyAssets/TinyAssets/commit/ad78c8ab718667ed3619317087cf86d19b437087) ran a local command that wrote a marker and exited 1. The control refused before the engine was installed. Both began with an empty heartbeat and ended with exit 1. The command's own output and the runner's refusal frame distinguished them. The first two assertions omitted the heartbeat's send timestamp and failed. After correction all 87 device cases and full platform types passed. On main `c15dc3f7` with the regression, all 117 desktop device, host and lifecycle cases and full types passed. In separate synthetic restarts no file path or regular file inspected in the data folder contained the run ID after either terminal report. The two layouts were different and this is not a comparison of their entire contents.

Another local control used the same installed silent command and cancelled it on either side of process entry. Before entry, the runner was waiting for its first heartbeat response. After entry, the command had written a marker outside the runner's data folder. Both cancellations returned exit 143. When run with the same fixed wall clock and normal timers, the complete ordered request bodies posted to the run-events door were byte-identical in the two cases. So was the later device report, which listed no runs. The marker was absent before entry and present afterwards. Both ordinary-clock cases and both fixed-clock cases passed. The experiment used local HTTP and no external provider.

The [Owner notice fix](https://github.com/TinyAssets/TinyAssets/commit/681e4d64010d6b1a6bbec1d9905ed2d10fe3cd16) corrects a separate claim about refusal timing. Neither a start time from the heartbeat, a terminal status of 143 nor an empty report answers whether this silent command physically began. A reporter that did not observe entry cannot reconstruct it from these messages.

The [ordinary cancellation regression](https://github.com/TinyAssets/TinyAssets/commit/e41bfc0438d4317d0318f044684be7f5554ea4e1) stops the same installed command before and after entry. In the latter case the command wrote its PID and the process was gone when cancellation finished. All 89 standalone device tests and all 119 device, host and lifecycle tests with main `c15dc3f7` passed, as did full platform TypeScript on both trees. These tests confirm the local process behavior. The fixed-clock comparison above separately covers the silent command's exact wire messages.

After [the contract reader change](https://github.com/TinyAssets/TinyAssets/commit/d65c2413bff017621aa6db25eeced242ff8ec6d2) reached main, the local combination passed all 92 device cases, both companion files (27 host and lifecycle cases), and full platform TypeScript. The first filter selected only the device file. The two companions ran separately. All tracked platform sources matched that main tree, with changes confined to three staged test files. The [sealed cancellation check](https://github.com/TinyAssets/TinyAssets/commit/8cd13c85b1e293cbe0719944ea63f2435097eb44) records the Owner side and the limits of interpreting a removed grant.

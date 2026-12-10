# Run refusal notice as built (2026-12-10)

A device runner can report `rules_altered` both before it spawns the command and after the command has run. The Owner used to tell the user the engine had never started in either case. The [correction](https://github.com/TinyAssets/TinyAssets/commit/681e4d64010d6b1a6bbec1d9905ed2d10fe3cd16) tells the user the device run was refused, includes the reason and points to the run. It leaves settlement, the run error, the notice key, sandbox notices and the specific skill refusal unchanged. It adds no new refusal code or timing field.

On main `c15dc3f7` the new Worker assertion failed with the earlier notice. On the corrected tree all eight Owner device egress cases and full platform types passed. Separately, the existing desktop lifecycle, host and device files on that main with the [exit-one regression](https://github.com/TinyAssets/TinyAssets/commit/ad78c8ab718667ed3619317087cf86d19b437087) passed all 117 checks and full types.

No notice is a durable acknowledgement of process entry. The [restore comparison](https://github.com/TinyAssets/TinyAssets/commit/2e0e87cfabbf5a3f70120c23b8817c0312e6a4dd) tracks the separate question of replay after a waiting snapshot. Nothing here changes which generation can be restored or when a run may launch.

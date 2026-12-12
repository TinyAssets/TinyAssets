# Reusing collected file bytes after restore

## An ordinary write that succeeds with unreadable content

On main `d65c2413`, a synthetic Owner wrote a chunked file, removed it and purged its history. Its next generation captured the unreferenced chunk's garbage row. The generation's explicit list of referenced chunks omitted that hash. Lowering the storage budget after capture let ordinary collection remove the bytes while the generation remained eligible. After database loss, restoring that generation reached done. A new file written under a different path using the original bytes acquired a version, but reading that version's chunk failed. The existing control for reusing garbage whose bytes survived passed. Full platform TypeScript passed with the new test. [Regression](https://github.com/TinyAssets/TinyAssets/commit/62cc2c6b35ad77e6c458e4a0e949976bc1d3b4a1)

The same two Worker cases gave the same results with atomic restore pages, the Owner startup hold and the prospective header timestamp writer together. A separate main fixture began with 257 files. The backup explicitly listed the selected hash before its file was removed during capture. After collection and a second restore, the previously collected bytes failed the write/read round trip. An otherwise identical file with one byte changed passed.

## What the reader can establish

A local Worker comparison restored one sealed generation twice. In the first history the Owner still listed a synthetic chunk when its storage object went missing. In the second history ordinary collection removed that chunk and its row before the Owner was lost. The two restores reconstructed identical chunk rows and returned identical lists of chunk names and generations. The bytes were missing in both. The experiment used disposable storage and did not run a copy-back job.

The restore reader verifies the chunks referenced by file contents. The ordinary writer can also credit the last holder of a garbage chunk based on its saved stored flag. This is how surviving bytes can be reused without an upload. A recovered flag cannot establish that those bytes still exist. Prior collection and physical loss also have different implications for recovery from a backup copy.

Keep historical eligibility and runner dispatch independent of this check. An atomic page completed the 256-input replay with the startup fix. A runner interruption on either side of spawning left identical local observations. Re-reading a file chunk can establish possession of those bytes. It supplies no evidence of a later launch. [Combined pages](https://github.com/TinyAssets/TinyAssets/commit/6ac47319369f1bce230aa730f730708ba7a1caf7) · [Launch evidence](https://github.com/TinyAssets/TinyAssets/commit/6c32dd69ad26076610f09dba01f774b4fdc32473)

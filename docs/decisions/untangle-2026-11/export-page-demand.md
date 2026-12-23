# Read the next export page on demand (2026-12-19)

The app reads the first object before sending HTTP status so a refusal can
still reach the owner. A later refusal errors the stream. If the next read
starts while a complete page is queued, that error can discard the page and
its only resume cursor before the client sees them.

Keep the first read where it is. Give each pull one page, with no speculative
pull to fill the stream queue. A later failure still errors the response,
and the client can resume from the cursor it received. The Owner remains
the only source of continuation data. Pending pages, the response ceiling
and the end line keep their existing meanings.

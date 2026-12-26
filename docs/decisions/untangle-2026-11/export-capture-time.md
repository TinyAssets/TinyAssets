# Export capture time as built (2026-12-18)

For a generation captured here, the header uses the persisted start even when the first page runs later. The end line uses the final page's time. Both recover whole milliseconds by rounding the stored seconds after conversion.

The nightly pass tests eligibility at entry. It records the capture start inside the write unit after the sweep, when the change log opens.

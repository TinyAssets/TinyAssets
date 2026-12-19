# manifest-log-span as built (2026-12-18)

Each segment covers the changes after its lower bound through its upper bound. The shared manifest reader now requires those ranges to cover the declared log exactly once in order. An empty log ends immediately before its first sequence.

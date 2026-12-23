# Wait queue delivery as built (2026-12-19)

The ring consumer acknowledges both a delivered message and one it drops as
malformed. A busy Owner needs a retry for its message alone. Acknowledgements
by themselves cannot tell these outcomes apart.

Use the existing Owner gate to refuse one call in a two-owner batch. Check
which message the queue retries, which Owner leaves the line, and what
happens on the second delivery. Check the gate directly through `reached` for
a malformed ring naming a valid owner. These assertions cover delivery after
enqueue. The producer's alarm and the consumer's retry are separate.

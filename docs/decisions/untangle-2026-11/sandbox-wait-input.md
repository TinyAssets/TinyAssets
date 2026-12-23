# Sandbox wait input as built (2026-12-20)

A sandbox start needs the full prompt. When the sandbox reports no space, the
Owner used that same text as the waiting input. For mail this charged a second
copy of the envelope and body against the queue. ADR-035 keeps the mail until
settlement, and the lane already reads it again on the next turn.

Keep the waiting input beside the outgoing request inside the Owner. Mail takes
one row and zero prompt bytes. For other runs the waiting input is the admitted
prompt. The sandbox still gets the complete request on both attempts.

- [ ] `codex/sandbox-input-reservation` — reserve room across admission and
  the wait answer in Runs once #6173 clears. Another submission can consume
  the last row or prompt bytes while a start is out. The failed insert leaves
  a waiting receipt without input and its grant and lease still present.
  Failing an accepted run at that point would lose its turn.

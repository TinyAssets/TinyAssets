# Sandbox wait queue wake deadline as built (2026-12-12)

The queue alarm is the fallback when capacity returns without a release notification. An arrival or retry may bring that deadline forward. It must keep an earlier alarm already owed to the head. Delivery computes the next backoff, and an empty queue clears the alarm.

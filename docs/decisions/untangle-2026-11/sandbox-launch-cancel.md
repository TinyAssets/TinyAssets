# Cancellation after an uncertain sandbox start

Open. The SandboxControl Worker records a run in `launched` after the runner command returns. Test 5aa269b4 exercises a fake runner that takes the command and loses its reply. Ordinary cancellation returns false without issuing a stop. Another acknowledged run on the same lease remains independently cancellable.

On main 4e6d1ac7 and the staged branch, the new assertion failed and two existing controls passed. Full platform TypeScript passed on the staged branch. The first offline installation omitted two locked optional packages and stopped before collecting tests. The retry used the versions from the lockfile.

Three local Worker comparisons separated failure before execution, lost acknowledgement, and acknowledged launch. Two SQLite interruption controls stopped the Worker immediately before the launch row was inserted or on the following heartbeat update. Cancellation could address the run in the latter case only. These are synthetic runner replies through the real SandboxControl Worker.

A disposable experiment recorded the attempt before dispatch. Five Worker cases passed, including the new cancellation assertion. Both an unexecuted command and an executed command with a lost reply then left the same row. This experiment has no runtime change on this branch. The design still needs a durable way to identify the intended runner across restart, lease release and replacement, without treating an attempt as proof of execution. Restore must continue to refuse the prior runner's callback and preserve an unknown outcome where execution cannot be established.

## Where the reply was lost

Six local Workerd cases connected the real Owner and SandboxControl through the normal service entry. The Owner launcher, sandbox adapter, SandboxControl and fake E2B matched main 4e6d1ac7 by blob. The test wiring alone joined their ordinary fixtures. No provider or live engine was used.

In the first three cases the Owner sent one start. When the runner command failed before execution or executed and lost its reply, the Owner sent a cancel and the retry of the original send returned the same run as unknown. No stop command reached the runner. Acknowledged launch and ordinary cancellation sent one stop for the right run.

In the other three cases the fake runner acknowledged the launch and SandboxControl recorded it. Only then did the gate lose the reply on its way to the Owner. The Owner waited for its stop request before releasing. Losing that stop before delivery produced zero runner stops. Losing it on the return path produced one. Once release reached the sandbox, a diagnostic stop of the exact same run returned false in both cases, even while the fixture still reported a live job. Holding the same release before delivery preserved the target and the diagnostic stop reached it. Ordinary retries returned the original unknown result without another start or stop. The six checks passed, including the expected lost-reply errors.

Recording the launch target earlier addresses a different interruption. Here the target was already recorded; release discarded it after the stop's outcome became uncertain. The open decision includes what evidence survives an uncertain stop and when it can be discarded. Keeping an old lease or grant active is unnecessary for these observations.

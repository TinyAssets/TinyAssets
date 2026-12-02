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

## What the Owner and SandboxControl retain about a stop

Two joined Workerd cases sealed an Owner generation on either side of delivering the same stop, with the Owner still awaiting its reply. The original launch had been acknowledged by SandboxControl and the start reply to the Owner had been lost. Before delivery the fake runner recorded zero stops; after delivery it recorded one. The distinct generations reconstructed identical exported tables, keys and row images, including the unknown run, with equal logical digests. Returning or losing the stop reply left the original submission unknown. Neither a command receipt nor a successful stop response establishes process exit.

Three SandboxControl cases compared all application SQL tables before and after an acknowledged stop, a stop whose response was lost and a command that never executed. In every case the rows compared equal on either side of the stop. Releasing while the fake runner still reported live work removed the launch row and a diagnostic stop then returned false. Three more cases exercised a delayed stop after a new lease with the same epoch. Reusing the old run ID routed the stop to the new launch on the same sandbox or on a replacement. Giving the replacement a distinct run ID left it untouched by the old stop; its own stop reached it. A repeated release of the first lease preserved the second.

On current-main sandbox code the three routing checks passed. The three row comparisons and two earlier SQLite interruption checks initially satisfied their assertions but the commands exited nonzero with unhandled rejections from the rejected test RPCs. Both injections were rerun with an explicit rejection handler on the RPC promise and the expected error checked. All five then exited cleanly. On 5aa269b4 all six row and routing cases also exited cleanly after the same correction. The actual pinned-generation replay and a stop issued against a prior launch are separate from this direct SandboxControl comparison.

### Stop held through pin and wipe

A local joined fixture attached the real Owner to SandboxControl and the fake runner. The first two pairs of attempts stopped before the first launch. The Owner reported sandbox_waiting. One pair used a scripted placement refusal and one used the real capacity line. Using the normal sign-in binding and driving the due work from the waiting run enabled the replay with the scripted initial refusal.

Both replays sealed the waiting generation, launched its run, held the owner's cancel before SandboxControl, pinned and wiped, restored the wait and rang the Owner. The same ID launched under a distinct lease on the original or replacement sandbox. Both assertions predicting one additional stop on letting the old call go failed: only the pin's stop had reached the runner at the observation point. This differs from explicitly sending the previous request again after the newer launch. The full check of forwarding and deliberate redelivery remains open.

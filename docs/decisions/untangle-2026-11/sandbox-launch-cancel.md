# Cancellation after an uncertain sandbox start

Open. The SandboxControl Worker records a run in `launched` after the runner command returns. Test 5aa269b4 exercises a fake runner that takes the command and loses its reply. Ordinary cancellation returns false without issuing a stop. Another acknowledged run on the same lease remains independently cancellable.

On main 4e6d1ac7 and the staged branch, the new assertion failed and two existing controls passed. Full platform TypeScript passed on the staged branch. The first offline installation omitted two locked optional packages and stopped before collecting tests. The retry used the versions from the lockfile.

Three local Worker comparisons separated failure before execution, lost acknowledgement, and acknowledged launch. Two SQLite interruption controls stopped the Worker immediately before the launch row was inserted or on the following heartbeat update. Cancellation could address the run in the latter case only. These are synthetic runner replies through the real SandboxControl Worker.

A disposable experiment recorded the attempt before dispatch. Five Worker cases passed, including the new cancellation assertion. Both an unexecuted command and an executed command with a lost reply then left the same row. This experiment has no runtime change on this branch. The design still needs a durable way to identify the intended runner across restart, lease release and replacement, without treating an attempt as proof of execution. Restore must continue to refuse the prior runner's callback and preserve an unknown outcome where execution cannot be established.

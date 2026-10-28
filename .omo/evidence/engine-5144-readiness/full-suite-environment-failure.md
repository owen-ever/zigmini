# First combined invocation: invalid inherited Git index

`candidate-full-suite.log` preserves the original output.
The command began at 2026-10-23 21:44:14 KST.
Its typecheck completed and unit tests started.

The lead supplied `GIT_INDEX_FILE=/tmp/zgw5144-security/submitted.index`
to include untracked submission files. The pre-push fixture spreads the caller
environment into its separate temporary repositories
(`test/unit/pre-push-hook.test.ts:16-20`).
Those repositories cannot resolve the source checkout's index objects.
All three pre-push tests failed with `invalid object` and `Error building trees`.
The lead stopped this owned invocation after confirming that input error.
There is no completed full-suite pass, final test count or successful exit receipt.

Correction: stage submitted files in the normal index of the owned isolated
checkout, and omit `GIT_INDEX_FILE` from the test environment.
This does not create a commit or change any remote ref.
The same canonical security check still receives all submitted files and the
full 149-ref mirror with the actual private-string list.
The next complete invocation is separate evidence.

# Runtime lane execution journal

Source: `0ed126c20c7b107367f8db2e2f997d6e70d64109`.
Branch: `test/compaction-runtime`.
Immutable plan SHA256:
`418926aa92b9a1eed95f77714e4aa6db725c4849318b01de7a06377bbda7ad14`.
Candidate: `/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.6`.
Manifest SHA256:
`0d5edba12fd9db942eff4d1b3dc7f0aee587e2c18447201efa25eae0dc60c949`.
Candidate tree receipt:
`bda5d536432ccecccdf5c44205932f70daf9685f4cfecd896cd2a0835c50510d`.

## Planned checks and ownership

- Contract: actual candidate launcher, bridge and RPC, production catalog geometry,
  valid synthetic user/assistant/tool transcript, manual and automatic boundaries,
  old records versus active messages versus observed HTTP payload.
- Runtime: actual gateway, bridge and candidate. Failure, concurrent input,
  restart and explicit recovery. Existing ownership fixture retains native
  goal/todo/child tests. Tighten its stale deterministic-fallback assertion.
- Contract and runtime groups each have a 600000 ms runtime deadline after the
  shared heavy test slot is acquired. Subscribe before each operation.
- Run genuine `bun run typecheck`; LSP failure is not a typecheck pass.
- Mutation: existing executable mutation runner, fresh seed, maximum eight
  mutants, 150-second outer bound, owned lock; no candidate mutation.
- Security: existing fixed private-strings tests and package scanner, actual
  HOME and USER retained; no private list inspection or scanner modifications.
- Parent owns UI, Android, actual provider live calls and task8 test:all.
  This lane never claims those gates.

## Initial environment

The worktree is clean at the source commit. Plan and manifest hashes were
recalculated and match. Initial disk availability: 44 GiB. Largest Bun RSS:
1814832 KiB; largest process RSS: 2673888 KiB. No owned processes exist yet.
The worktree lacked node_modules. A disposable relative symlink to the existing
shared dependency directory was created; no installation or dependency edits.
Initial shell probe used a nonfunctional cwd option and read the shared root
status only. It made no changes there. All later commands use explicit cd.

## Cleanup ledger

Each harness owns a random temporary home and drains/kills its process tree in
finally. Do not set ZGW_TEST_EVIDENCE_DIR: its raw archive contains private paths.
Persist only selected synthetic observations through the new fixture.
Remove the owned dependency symlink and command scratch/lock root at handoff.
Retain the candidate and committed source/evidence. No operational DB access.

## Initial failures and corrections

- First genuine typecheck exited 1 with five diagnostics: two uses of findLast
  unsupported by the repository lib target, two resulting implicit parameter
  types, and a readonly-array mismatch in Bun's assertion overload. Use the
  repository-compatible reverse/find and a copied expected array. No type
  suppression or compiler configuration change.
- The initial gateway manual-normal scenario timed out waiting for its provider
  entry. It issued compact on the observer rather than the gateway's owning
  connection. The replay sends `/compact` through the actual gateway websocket.
  Candidate fault is not established by this harness failure.
- Synthetic SessionManager creation now awaits its public persistHeaderNow
  completion before another process opens the transcript.
- Geometry copies only contextWindow/maxTokens. A typed subset does not strip a
  larger runtime object: spreading the complete catalog object could otherwise
  overwrite the fake model's ID/provider. Preserve transport identity explicitly.
- Parent reported an inherited operational runtime slot in its separate UI
  start. All subsequent lane commands place env-i after the heavy wrapper and
  retain only HOME, USER, PATH, TMPDIR and explicit test variables. No product fix.

## Reused executable guards

The candidate is immutable. Reuse the existing preservation and intent code
mutant loaders rather than mutate the installed candidate or invent a second
mutator. They execute actual patched producer/apply/convertToLlm bodies.
There are 78 preservation guards and 40 intent guards. This lane adds ten
contract/runtime scenarios. Combined relevant guards are 118/128 (92.1875%),
above the requested 20%. This accounting does not relabel the ten new runtime
scenarios as mutation guards or replace their real runtime evidence.
Run each existing bundle with a fresh seed and at most eight executable mutants.
Initial failing seeds and survivors, if any, must remain in the evidence.

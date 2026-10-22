# Task 7 live utility execution journal

Scope: `~/Developer/zigmini-gateway-compaction-784504a7-live`,
`test/compaction-live`, input `0ed126c20c7b107367f8db2e2f997d6e70d64109`.
No real provider call is authorized for this lane. Synthetic answers are generated
only by offline provider boundaries and enter history through the real agent loop.

## Initial observations

- Full immutable plan read; SHA256
  `418926aa92b9a1eed95f77714e4aa6db725c4849318b01de7a06377bbda7ad14` verified.
- Parent execution delta, task6 DoneClaim and independent confirmation read.
- Prototype read only for factory, auth API, RPC and SDK boundary patterns.
  Old fixture values, installed-engine selection and raw logging were not reused.
- Worktree initially clean on the assigned branch and input SHA.
- Disk available: 44 GiB. Largest observed Bun RSS: 2358480 KiB.
  Existing VM RSS: 1869072 KiB. No owned engine, SDK or test process existed.
  The process snapshot did not return a visible fseventsd row.
- Read-only candidate manifest SHA:
  `0d5edba12fd9db942eff4d1b3dc7f0aee587e2c18447201efa25eae0dc60c949`.
  All 61 final manifest hashes match.

## Candidate identity discrepancy, before any runtime operation

The supplied task6 tree is not currently byte-identical to its recorded full tree:

| Observation | Task6 receipt | This lane's initial read |
| --- | --- | --- |
| Tree SHA256 | `bda5d536432ccecccdf5c44205932f70daf9685f4cfecd896cd2a0835c50510d` | `4bdfdbd56d6869a38555941baadda336120e19920d5b14797f23a2a6722a2792` |
| Files | 28592 | 28593 |
| Regular bytes | 459066951 | 459067443 |
| Links | 13 | 13 |
| Launcher graph SHA256 | `9f1e259c4e6a2118dedca3c1f9a6729f627b1e5896aee3b5385e1279f9490df6` | `5f968bc0cae2824f4fcdbbfb0bcb43c9d6f403ff6b25122dcd6920d380c432eb` |
| Graph nodes / edges | 1745 / 5915 | 1745 / 5915 |

The actual resolver still selects `node_modules/@code-yeongyu/senpi/dist/cli.js`.
Its SHA remains `b99f4ea56abecc7950f06c67fb0f538148e9baae4027c9b55f5debf130479686`.
An additional `node_modules/@code-yeongyu/senpi/.omo-engine-prepared` file is
present. Its existence alone does not explain the full byte or graph difference.
Repeating only the graph calculation with `LC_ALL=C` returned the same observed
graph SHA, so that hypothesis did not explain the discrepancy.
No candidate file, patch, installed engine or current link was changed here.

The live entry point rejects this discrepancy with `candidate_tree_binding`
before credentials, SDK loading or any provider operation. It does not silently
accept a new candidate identity. Parent must resolve this source binding before
using either separately authorized real invocation.

Read-only reproduction, from this worktree:

```sh
bun -e 'import {treeIdentity,launcherIdentity} from "./test/fixtures/engine-compaction-package-provenance.ts"; const root="/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.6"; console.log(treeIdentity(root)); const x=await launcherIdentity(root); console.log({sha256:x.sha256,nodeCount:x.nodeCount,edgeCount:x.edgeCount,resolverSha256:x.resolverSha256});'
```

Offline native orchestration verifies the 61 manifest files and uses the actual
unbundled modules read-only. It deliberately does not claim that the full-tree
live candidate binding passed.

## Initial failures and corrections

1. Initial typecheck exited 127: this worktree had no dependencies and `tsc`
   was unavailable. Added an owned temporary `node_modules` symlink to the
   existing repository dependencies. No install or lockfile change.
2. Typecheck then found one boundary narrowing error: `object` was not a
   `Record<string, unknown>`. Added an explicit type predicate.
3. Unit/typecheck bundle then exited 0: 11 tests passed, 0 failed.
4. First native offline attempt stopped at `native_runtime_diagnostics`.
   The CLI requires `--model` when `--provider` is supplied. The factory now
   initializes with its isolated registry and the model is selected through
   native RPC after builtin provider registration.
5. Next native attempt stopped at `registry_provider_boundary`. Inspection
   found the builtin Cursor CLI lane outside pi-ai's catalog. The isolated
   disabled list now includes that lane and Anthropic's builtin lane.
6. Subsequent native attempts failed at `assistant_not_normal_stop`.
   The diagnostic observer recorded zero network attempts and an aborted
   synthetic turn. Investigation continued with event kinds and start/finish
   counts only; no raw summary, credential or private conversation was logged.

## Verification contract

Use the existing shared heavy wrapper. Slot wait is outside each actual command's
runtime limit. Native offline fixture has a 60-second cancellation deadline.
Mutation has at most 8 executable changes, a fresh seed, 10-second children,
120-second Bun test and 150-second runner/file limits, with a test-local lock.
Security uses the existing tracked/history/package tests and fixed shipping-set
scanner with actual HOME and USER, without reading private-list values.

## Resolved preparation provenance

Parent supplied and this lane read
`~/Developer/zigmini-gateway-compaction-784504a7/.omo/evidence/gateway-provider-compaction/attempt-07-preparation/proof.md`
and `proof.json`. Parent rebuilt a disposable candidate from pristine and obtained
the original as-built digest. Exact upstream preparation then reproduced the
observed prepared tree and graph. `rpc-mode.js` gains 485 bytes and the stamp
adds 7 bytes, accounting for all 492 bytes. Repeating preparation is unchanged.
The live utility now requires that exact prepared tree and graph, still verifies
all 61 manifest hashes, and records both as-built and prepared identities.
This is a source-binding correction backed by the parent proof, not a weakened
hash check. This lane neither rebuilt nor modified the candidate.

## Offline findings and completed replays

- The first synthetic model picked the catalog's first Spark model, whose
  context/output geometry differed from the intended Luna lane. The offline
  provider now preserves the actual registered Luna model's window/output cap.
- A native bookkeeping entry moved the cut into the preceding turn's prefix.
  A fixed fact-free turn between the original facts and long public notes puts
  all four facts in `messagesToSummarize`, absent retained tail and turn prefix.
  The finite sequence has three history prompts, one manual compact and one
  follow-up. No adaptive success loop or extra provider retry was added.
- JSONL prefix and all persisted ID records were unchanged. Materialized
  `getEntry()` differs for two bookkeeping records only in `parentId`; all IDs
  remain present. The utility records this separately, rather than claiming
  whole JS object identity or treating persisted file checks as memory checks.
  Parent owns any further assessment of that engine behavior.
- Native factory/RPC offline replay passed: five synthetic provider starts,
  zero external network attempts, exact first JSON answer, native dispose.
- Separate native dispatch/query exhaustion replays passed: one synthetic
  provider start each, second start prevented, native dispose on both failures.
- Claude SDK observer replay passed with a synthetic SDK boundary and synthetic
  upstream transport: one query start, second refused, original maxTurns/output
  cap preserved, one real owned loopback HTTP observation, auxiliary HTTP counted,
  query close executed. No real provider request.
- Mutation seeds 3914539988, 504829902 and final 14751352 killed 8/8 executable
  admission mutants; survivor/timeout/equivalent-exclusion counts are zero.
  The first seed preceded the final five-operation sequence. Final seed 14751352
  includes the added deterministic deadline cleanup guard, with control 68 ms.

Pending results are not completion evidence. The final DoneClaim records only
completed checks and resource cleanup.

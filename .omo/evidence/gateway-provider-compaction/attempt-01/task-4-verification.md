# Task 4 verification ledger

Scope: task4 only, in `~/Developer/zigmini-gateway-compaction-784504a7-preservation`.
Input HEAD: `343d045ad430a0b3ac3c60ff1d577dc807596dad`.
Canonical task3 independent verdict begins `confirmed` and closes B1 and the routed-model/Cursor concerns. Archived initial needs-fix reports are not the gate.

## Reproduction

The actual pre-task4 `extractTaskIntent` returned 4094 metadata bytes from a 9900-byte public Unicode intent block. The final sentinel was absent. Its parsed body did not contain the original block.

The task4 regression was then run against the same actual modules without task4:

```sh
env ZGW_COMPACTION_BASELINE=1 bun test test/unit/engine-compaction-intent.test.ts -t "full original intent survives actual default and keep 2048"
```

Exit 1, expected: 0 passed, 1 failed. Stored-body original-block count was 0 instead of 1.

## Mechanism and scope

The old parser discarded the task-intent block from the body and capped the only retained metadata. The inherited-intent reader then reused that capped metadata. The text producer now preserves the full body anchor independently of display metadata. It rejects a changed inherited model anchor. The split prompt uses the whole-history handoff contract, with original provenance separate from latest explicit steering and answer-local restrictions.

Native compaction cannot expose encrypted facts. It retains source-ID user records in a valid quoted user block outside the opaque item. The request includes that block, so a returned retained block has explicit source provenance. Replay only consolidates an exact canonical block whose IDs and text match persisted sources. It does not infer source identity from an arbitrary equal-looking raw user string. The stored protection sources survive restart and recompaction; the final rewrite adds the block exactly once.

In addition to the four planned modules, the patch touches four minimal native seams:

- `openai-remote-schema.js`: retain optional protection metadata on reopen.
- `openai-remote-convert.js`: include protection in branch-to-native conversion.
- `rejected-recovery.js`: size the actual native replacement plus pending input rather than the human-readable checkpoint description.
- `openai-remote-responses-v2.js`: propagate an actually observed response model when present. The requested model is never used as a fabricated observed model.

The existing task3 accepted/failed/ineligible result contract, stale/revision/physical-model/pending barriers and terminal after-dispatch failures remain in place. Native WebSocket requests use `streamKind: "auxiliary"` like text/v2 compaction. Earlier request-rule patches, async Claude payload hooks and installed bytes are not edited.

## Fixture limits

The fixture runs actual producer, parser, common apply, session projection, `convertToLlm`, Responses converter, provenance sealing and final remote rewrite bodies. Network/auth/persistence boundaries are synthetic. The same public software transcript supplies stable source IDs, whole/split/update inputs, different keep boundaries, Unicode, a block larger than 4096 bytes, later direction change and an expired answer-local restriction.

The synthetic text provider returns a handoff, not a continuation answer. Direction assertions verify transport of fixture-provided handoff information and the full original input. They are not evidence that a real model obeyed the new direction or recalled encrypted facts. No expected continuation answer is inserted into a request. No plaintext is fabricated inside encrypted content.

The native fit estimate serializes the real replacement input and pending messages conservatively. It includes both the opaque envelope bytes and protection. The common fit barrier rejects oversized post-dispatch output. Before-dispatch protection/request overflow is ineligible and may consider the existing same-model text route.

## Commands and intermediate results

All test commands run through the existing shared heavy wrapper with inherited `ZIGMINI_*`, `ZGW_*`, `OMO_RPC_*` and `SENPI_RPC_*` controls removed. Test-only values are set after slot acquisition. Long passes use native monitor deadlines. The owned temporary root is a task4-only `/tmp/zgw-mutant-task4-*` directory with isolated tmp/cache/home directories.

- First task4 suite: exit 1, 2 passed and 28 failed. The loader lacked the real retry module's empty-response constants. The first native wrapper also failed to unwrap task3's tagged result. Both harness/contract defects were corrected; assertions were not weakened.
- Second suite: exit 1, 25 passed and 5 failed. Repeat fixtures attempted to compact a checkpoint without new input; valid new user/assistant turns now precede recompaction. The quota expectation now preserves the actual structured quota kind. The native oversize case now actually exceeds the model budget instead of incorrectly expecting a smaller valid envelope to fail.
- Next task4 suite and genuine `bun run typecheck`: exit 0, 30 passed, 0 failed; TypeScript exited 0.
- Combined task4 plus earlier preservation/model/refusal/request-rules suites and genuine typecheck: exit 0, 254 passed, 0 failed; TypeScript exited 0.
- The next 34 behavior checks passed, but typecheck found a fixture timer callback inferred as `() => never`. Its explicit `() => void` type fixed the error; no type suppression was added.
- The actual whole-turn boundary was calculated with the production estimator. That boundary and the expanded 35-check suite passed with genuine typecheck.
- A direct actual-module probe of normal-summary to native WebSocket conversion found two `<task-intent>` blocks and two user items. The accepted native envelope already covers the old checkpoint. The final native result now removes only byte-identical checkpoint text derived from that request's session projection, retaining the full original anchor and source records outside the envelope once. Endpoint/v2/WebSocket after-normal guards and transformed-source negative controls then passed: 39 behavior checks and typecheck, exit 0.
- Reopen order is explicit: seed source IDs from the latest stored protection before adding retained/new records. Retained recent records cannot move before older provenance or change which steering is latest.
- A control-prompt probe found that the inherited anchor template included its explanatory instruction inside the protected block. Both Claude/GPT templates now put that instruction outside the closing tag. The repeat guard parses each actual control anchor containing the public end sentinel and compares its data bytes with the original anchor; it does not pin explanatory prose.

Later final changed-input checks, mutation receipts, fixed security results and cleanup are recorded in the completion evidence. No DoneClaim is issued while any required gate is pending.

The first fresh mutation seed `1638999921` killed 7/8 actual mutants. The source-ID equality-flip mutant survived because normal final replay could still deduplicate its own known source block, masking unsafe removal of an unproven equal-text item. The retained failure JSON is unchanged. A negative control now supplies a valid foreign retained user item with the same public text but a different/unproven item ID. The real code must preserve that item unchanged as well as the known source record. No production check or existing assertion was weakened, and the survivor is not excluded as equivalent.

## Final verified input

The final task4 suite passed 40/40 checks, followed by genuine `tsc --noEmit`, both exit 0. There are 36 accepted and 12 rejected boundary observations because repeat guards perform multiple compactions.

Seed `1638999921` replayed the same eight mutant IDs and killed all eight after the negative control was added. Fresh seed `3853458976` also killed 8/8. Both commands exited 0. Survivors, timeout kills and equivalent exclusions are zero. Controls took 250ms and 244ms within their 10000ms child limit. All 40 behavior tests are guards; including the separate mutation driver, the ratio is 40/41 (97.56%). Each run uses a maximum-eight sample, 120s test bound and 150s file/total runner bounds after shared-slot acquisition.

The fixed shipping-file scanner reported total=0, failing=0, secret=0 and personal=0. The complete `private-strings.test.ts` suite passed 19/19, including tracked files, all reachable Git objects, package and APK-source checks. No allowlist or scanner was changed.

`git diff --cached --check` found one trailing blank line in the task-local evaluator. Only that blank line was removed. The corrected whitespace check exited 0; executed function bodies and fixture hashes did not change.

One read-only Git inspection chain was terminated after an interactive pager stayed open. Pager-disabled inspections and whitespace checks then exited 0. This is not a failed test. Runtime test/mutation process count was zero before temporary-root removal. The initial shell removal returned exit 1 without a diagnostic; `node:fs/promises.rm` then completed the owned-root removal. `task-4-cleanup.json` records cleanup and resource observations. The final evidence files are included in the fixed shipping-file scan immediately before commit.

Each authored fixture has one responsibility: source pins, actual-module evaluation, common apply, public transcript, boundary dispatch, assertions or bounded mutation execution. No authored source file exceeds 250 nonblank/noncomment lines. The 200-250-line guard file remains one assertion registry; no further behavior is added after this verified unit. Larger `.txt` files are exact upstream source fixtures, not new implementation modules.

## Open gates

Task6 candidate/manifest/package gates, task7 real gateway/RPC/provider/web/Android gates, and task8 integrated checks/review/dev integration remain open. This task makes no live-provider, UI, deployment or installed-engine claim.

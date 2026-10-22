# Task 3 verification receipt

This receipt records the original task3 increment. The later parent-requested partial-output retry correction and its latest counts are recorded in `task-3-partial-output-review.md`.

Worktree: `~/Developer/zigmini-gateway-compaction-784504a7-preservation`.
Branch: `fix/compaction-preservation`.
Input integration: `36dddb53b1c668979f5e992480ba9167dd9d7360`.
The immutable engine baseline is `5.1.35-zgw.5`, reconstructed from pristine with all 36 manifest hashes matching. Model and refusal patch hashes match the Wave B assignment. The installed revision 4 was not an engine source.

## Behavior and implementation

- The actual extension summary producer rejects refusal, length, partial error, tool use, unsignalled aborted output and empty parsed bodies. The actual default core stream has the same response validator, auxiliary purpose and no refusal fallback model.
- `AgentSession._executeCompaction` remains the shared application boundary. Failure cancellation carries `accepted:false`, `aborted:false` and structured failure. Actual controller cancellation alone carries `aborted:true`. The current model's fit and revision are checked before saving. The additional post-fit check protects an asynchronous fit boundary.
- No failure creates a compaction entry, successful checkpoint/event, successful SDK invalidation call or automatic continuation. The diagnostic failure event and breaker accounting remain allowed.
- Deterministic checkpoint recovery was removed from extension core/blocking routes. Context-event and emergency paths preserve input and block or request a valid compaction instead of pruning. Failed idle work is inherited once; it is not replaced by another billed request.
- Native remote results remain envelopes, not parsed text summaries. Endpoint, Responses v2 and WebSocket success each reach common apply. HTTP 429/structured quota, a deterministic watchdog timeout, and malformed output each produce remote=1, text=0 and accepted=0. A remote-ineligible request before dispatch may use same-model text.
- Old model-visible messages, source-ID records and pending identities are checked independently. Concurrent persisted input makes an attempted summary stale without rewind. Successful application deduplicates repeated references to the same pending message.

The task-local loader executes hash-checked shipped modules and exact AgentSession method bodies. Persistence uses an in-memory append-only store with the actual session projection. The external provider, SDK process, auth/settings and clock boundaries are synthetic. The timeout clock fires the actual remote watchdog after dispatch; it does not sleep or poll. Known missing fixture imports fail the fixture, even when a product error boundary catches them.

These are module-level tests with actual common execution, adapters, lifecycle, projection, geometry and fit functions. They are not the later production-size RPC, live provider, resident SDK or UI gates.

## Commands and results

All long passes used native monitor and shared heavy slots. Before each command, inherited `ZGW_*`, `ZIGMINI_*`, `OMO_RPC_*` and `SENPI_RPC_*` control variables were removed. No live provider, installed service or production database was opened.

| Command | Exit | Result |
| --- | --- | --- |
| `bun install --frozen-lockfile` | 0 | 10 locked packages restored; lockfile and package manifest unchanged |
| `ZGW_COMPACTION_BASELINE=1 bun test test/unit/engine-compaction-preservation.test.ts -t 'when length fails'` | 1, expected | The same assertion observes acceptance of a length-truncated summary on the pre-task3 chain |
| `bun test test/unit/engine-compaction-preservation.test.ts test/unit/engine-compaction-model.test.ts test/unit/engine-compaction-refusal.test.ts test/unit/engine-request-rules.test.ts` | 0 | 203 passed at that increment; all 146 prior engine guards passed |
| `bun test test/unit/engine-compaction-preservation.test.ts` | 0 | Final 65 passed, 0 failed |
| `bun run typecheck` | 0 | Genuine TypeScript 7 `tsc --noEmit`; repeated after final loader changes |
| `bun scripts/mutation-run.ts engine-compaction-preservation` | 0 | Fresh seed 238513311; control 306 ms; 8/8 actual code mutants killed, 0 survivors, 0 timeout kills |
| `bun scripts/secret-scan.ts --pack .omo/evidence/gateway-provider-compaction/attempt-01/task-3-shippable.txt --out .omo/evidence/gateway-provider-compaction/attempt-01/task-3-security.json` | 0 | Fixed documented scanner, no rule or allowlist changes; zero findings |
| `bun test test/unit/private-strings.test.ts` | 0 | 19 passed: tracked files, reachable history, npm package and APK sources; the final shippable scan also covers the later manual-caller delta |
| `git diff --cached --check` | 0 | Source fixtures restore exact upstream whitespace from explicit metadata without adding Git whitespace errors |

The 65 behavior tests are mutation guards: 100% of behavior tests and 65/66 (98.48%) including the mutation-driver test. The existing fixture runner mutates added executable patch lines, not test inputs or source hashes. All eight kills identify assertion failures. No equivalent mutation was excluded in this run. The bounded bundle uses a 120-second internal limit and 10-second child limits. The existing runner starts its 150-second file/total limits after the shared mutation slot is acquired:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_OMO_BIN \
  TMPDIR="$TASK_TMP" ZGW_HEAVY_LOCK=.omo/task3-temp/mutation.lock \
  ZGW_MUTATION_FILE_S=150 ZGW_MUTATION_TOTAL_S=150 \
  ZGW_MUTATION_EVIDENCE_DIR="$PWD/.omo/evidence/gateway-provider-compaction/attempt-01" \
  bun run heavy mutation -- bun scripts/mutation-run.ts engine-compaction-preservation
```

`TASK_TMP` is the owned runner-compatible temporary root named in the cleanup receipt. Other test and scanner passes use `bun run heavy test -- COMMAND`. Native monitor deadlines are 300 seconds for scoped final tests and scanner passes, and 600 seconds covering shared mutation-slot acquisition. The latter is not the mutation computation limit.

The final preservation patch applies exactly to all 16 input files; all 11 JavaScript outputs also passed parsing as full modules. The `.5` request-rules bytes and prior model/refusal patch bytes are unchanged. No compat/manifest, gateway notices/TPS, package version or live installation file changed.

## Failed attempts and corrections

- The first loader run incorrectly treated reexports as general export declarations. The import grammar was narrowed. Missing policy/schema dependencies were then supplied as actual modules, not success stubs.
- An initial synthetic transcript did not contain enough retained tail for the real non-overflow cut-point algorithm. Valid public tail messages were enlarged; product thresholds were not lowered.
- The first typecheck found the repository's target library does not expose `Array.findLast`. The fixture uses `slice().reverse().find()` instead. TypeScript 7 has no tsserver; no dependency was installed to hide that limitation.
- The first mutation invocation failed the existing temp-path safety guard before its control test. Worktree-based temporary roots are not accepted by that runner. It was rerun under an owned `/tmp/zgw-mutant-*` root. No timeout or queue wait is reported as a test failure.
- The first fixed security scan reported two internal-host matches in a fixture property access and one authorization match in an unrelated upstream type-documentation example. The property was renamed and the type fixture narrowed to hash-checked patch-relevant windows. No allowlist or scanner was changed.
- Exact upstream whitespace produced three Git whitespace findings. Explicit fixture restoration metadata preserves the same decoded bytes and original hashes while the stored files pass `git diff --check`.

The earlier seed 167199628 killed 8/8 mutants before the final manual-caller correction. Final review found that the manual error wrapper still replaced a structured failure with a cancellation message. The wrapper now preserves the failure kind; a new caller-level guard passed. The final 65-test run, genuine typecheck and fresh seed 238513311 all passed after that product change.

## Evidence and later gates

`task-3-accepted.json` has nine accepted scenarios. `task-3-preserved.json` has 54 rejected/cancelled scenarios plus both breaker/context handoff observations. `task-3-provenance.json` records exact patch/input/output hashes. `task-3-mutation-seed238513311.json` records every sampled code mutation and its killing assertion. Security and cleanup have separate receipts.

Task 4 durable intent, task 6 manifest/candidate packaging, task 7 real gateway/RPC/UI/Android/provider tests, and task 8 integrated test:all/security/review/dev integration remain open. This unit makes no live correctness, production-size automatic geometry, first-response recall, resident SDK invalidation or UI claim. The parent owns independent integration review and cross-lane integration.

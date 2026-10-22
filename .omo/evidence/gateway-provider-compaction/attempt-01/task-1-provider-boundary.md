# Task 1 provider identity correction

Parent review found a missing command-1 criterion in the original task-1 commit: an unknown provider with familiar Claude/GPT model IDs could select its Sonnet/Luna neighbor. The original worker reproduced both cases, added the provider identity restriction and five dispatch-level guards, then handed unfinished verification to the parent.

The correction only enables family preference for `anthropic`, `anthropic-subscription`, `openai` and `chatgpt-subscription`. Unknown providers keep the current model. Explicit cross-provider selection remains supported. The two native identities and both subscription identities retain their expected family behavior.

## Verified results

- `bun test test/unit/engine-compaction-model.test.ts test/unit/engine-request-rules.test.ts`: exit 0, 88 passed, zero failures. This includes 74 model guards and 14 existing request-rule guards.
- `bun run typecheck`: exit 0 with the actual TypeScript compiler.
- The current patch applied to all seven actual `.5` modules in memory. Every input hash matched the recorded baseline; every output parsed successfully.
- Fresh mutation seed `4063377976`: eight sampled code mutants, eight killed, no survivors or equivalent exclusions. Both the unknown-Claude-provider identity-removal mutant and unknown-GPT-provider logical mutant were killed by their dispatch guards. The existing runner reported one file passed, zero failures/timeouts/not-run, exit 0.
- New behavior tests are 74 mutation guards. Including the mutation driver, the ratio is 74/75.

The patch SHA and complete module hashes are in `task-1-source-provenance.json`. This is deterministic module/adapter evidence, not live-provider, full gateway, UI, Android or full active-context preservation evidence.

## Execution and timeout handling

The worker's first follow-up unit/type and mutation monitors reached their 150-second limits while waiting for shared slots. Those runs did not prove the tests and are not counted as passes.

The parent ran the fast scoped unit and type checks directly under separate native monitors with 150-second limits. These checks do not run the full suite or start services. The mutation command obtained the shared slot before starting its bounded existing runner:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT \
  bun run heavy mutation -- \
  env -i PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  HOME="$TASK_TMP/home" TMPDIR="$TASK_TMP/tmp" \
  NODE_COMPILE_CACHE="$TASK_TMP/cache/node" \
  BUN_RUNTIME_TRANSPILER_CACHE_PATH="$TASK_TMP/cache/bun" \
  ZGW_HEAVY_LOCK="$TASK_TMP/mutation-lock" \
  ZGW_MUTATION_FILE_S=150 ZGW_MUTATION_TOTAL_S=150 \
  ZGW_MUTATION_EVIDENCE_DIR="$PWD/.omo/evidence/gateway-provider-compaction/attempt-01" \
  bun run test:mutation engine-compaction-model
```

`TASK_TMP` is the adopted owned root `/tmp/zgw-compaction-provider-d5u3je`. The lock above is private to this invocation; it is not the retired common lock. A one-hour native monitor bounds slot acquisition. The inner 150-second limits begin only after acquisition.

The fixed repository security gate passed with the correction and evidence staged: `bun test test/unit/private-strings.test.ts -t "every file git tracks|every commit, tag|files npm would pack"`, three passed, zero failed, exit 0. It checked tracked files, all reachable history in the clean clone and npm/APK sources. The test used the existing operator private-list path without printing its contents. No scanner or allowlist was changed.

The parent found zero remaining processes referencing the adopted scratch root. The root, caches and task-local mutation lock were removed. All unit, typecheck, mutation and security monitors exited. Disk free space was 44 GiB. Source worktree and sanitized evidence remain for integration and independent verification.

The original `6a0762715a8c359041ad4f8d094b5168aca88c7f` commit is retained; no amend or history rewrite is used. This correction ships as a separate verified increment.

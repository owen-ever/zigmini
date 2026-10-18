# Improvement 77 engine mutation evidence

- Branch: `feat/zero-downtime-77-engine`
- Verified implementation commit: `c0d6024`
- Command: `bun run heavy mutation -- bun test test/mutation/engine-revision.test.ts`
- Fresh random seed: `1920965726`
- Requested bound: 20 mutants, 120 seconds; candidate set: 14.
- Result: 14/14 killed; 0 survivors; no equivalent mutants excluded. Control passed. Runner: 1 test passed, exit 0.
- Five of seven new revision unit tests are mutation-watch guards (71%).
- Reproduce with `ZGW_MUTATION_SEED=1920965726 bun run heavy mutation -- bun test test/mutation/engine-revision.test.ts`.

## Mutants

1. `src/engine/build-id.ts:3`, logical-flip.
   - Before: `if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) throw new Error("engine_revision_invalid");`
   - After: `if (typeof revision !== "number" && !Number.isSafeInteger(revision) || revision < 1) throw new Error("engine_revision_invalid");`
   - Killed by: revision boundary rejects invalid manifest values: Missing expected exception.

2. `src/engine/build-id.ts:3`, relational-flip.
   - Before: `if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) throw new Error("engine_revision_invalid");`
   - After: `if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision <= 1) throw new Error("engine_revision_invalid");`
   - Killed by: absent revision keeps the published folder: engine_revision_invalid

3. `src/engine/build-id.ts:9`, equality-flip.
   - Before: `return value === 1 ? `${version}-zgw` : `${version}-zgw.${value}`;`
   - After: `return value !== 1 ? `${version}-zgw` : `${version}-zgw.${value}`;`
   - Killed by: absent revision keeps the published folder: Expected values to be strictly equal:

4. `src/engine/build-id.ts:9`, statement-deletion.
   - Before: `return value === 1 ? `${version}-zgw` : `${version}-zgw.${value}`;`
   - After: `(deleted)`
   - Killed by: absent revision keeps the published folder: Expected values to be strictly equal:

5. `src/engine/build-id.ts:3`, logical-flip.
   - Before: `if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) throw new Error("engine_revision_invalid");`
   - After: `if (typeof revision !== "number" || !Number.isSafeInteger(revision) && revision < 1) throw new Error("engine_revision_invalid");`
   - Killed by: revision boundary rejects invalid manifest values: Missing expected exception.

6. `src/update/request.ts:76`, equality-flip.
   - Before: `const engineChanged = input.target.engine !== null && (input.current.engineOmo === null ||`
   - After: `const engineChanged = input.target.engine === null && (input.current.engineOmo === null ||`
   - Killed by: engine change compares version and normalized revision: Expected values to be strictly deep-equal:

7. `src/update/request.ts:77`, equality-flip.
   - Before: `engineBuildId(input.target.engine.omo, input.target.engine.revision) !== engineBuildId(input.current.engineOmo, input.current.engineRevision));`
   - After: `engineBuildId(input.target.engine.omo, input.target.engine.revision) === engineBuildId(input.current.engineOmo, input.current.engineRevision));`
   - Killed by: engine change compares version and normalized revision: Expected values to be strictly deep-equal:

8. `src/update/request.ts:76`, logical-flip.
   - Before: `const engineChanged = input.target.engine !== null && (input.current.engineOmo === null ||`
   - After: `const engineChanged = input.target.engine !== null || (input.current.engineOmo === null ||`
   - Killed by: engine change compares version and normalized revision: Expected values to be strictly deep-equal:

9. `src/engine/build-id.ts:3`, equality-flip.
   - Before: `if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) throw new Error("engine_revision_invalid");`
   - After: `if (typeof revision === "number" || !Number.isSafeInteger(revision) || revision < 1) throw new Error("engine_revision_invalid");`
   - Killed by: absent revision keeps the published folder: engine_revision_invalid

10. `src/engine/build-id.ts:3`, statement-deletion.
   - Before: `if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) throw new Error("engine_revision_invalid");`
   - After: `(deleted)`
   - Killed by: revision boundary rejects invalid manifest values: Missing expected exception.

11. `src/engine/build-id.ts:4`, statement-deletion.
   - Before: `return revision;`
   - After: `(deleted)`
   - Killed by: absent revision keeps the published folder: Expected values to be strictly equal:

12. `src/update/request.ts:76`, logical-flip.
   - Before: `const engineChanged = input.target.engine !== null && (input.current.engineOmo === null ||`
   - After: `const engineChanged = input.target.engine !== null && (input.current.engineOmo === null &&`
   - Killed by: engine change compares version and normalized revision: Expected values to be strictly deep-equal:

13. `src/update/request.ts:76`, equality-flip.
   - Before: `const engineChanged = input.target.engine !== null && (input.current.engineOmo === null ||`
   - After: `const engineChanged = input.target.engine !== null && (input.current.engineOmo !== null ||`
   - Killed by: engine change compares version and normalized revision: Expected values to be strictly deep-equal:

14. `src/engine/build-id.ts:3`, negation-removal.
   - Before: `if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) throw new Error("engine_revision_invalid");`
   - After: `if (typeof revision !== "number" || Number.isSafeInteger(revision) || revision < 1) throw new Error("engine_revision_invalid");`
   - Killed by: absent revision keeps the published folder: engine_revision_invalid

## Other verification

- `bun run heavy test -- bun test test/unit/engine-revision.test.ts test/unit/engine-install.test.ts test/unit/update-helper.test.ts`: 61 passed, 0 failed, exit 0.
- `bun run heavy test -- bunx tsc --noEmit`: exit 0 for the revision increment. Final `bunx tsc --noEmit` also passed with the native contract and UI fixture.
- `bun run heavy test -- bun test test/unit/cli-migrate.test.ts test/unit/omo-check*.test.ts`: 105 passed, 0 failed, exit 0.
- Isolated `npm install omo-ai@5.1.30` and checker `buildPatched("5.1.30")`: succeeded; all original/patched manifest hashes verified; candidate `5.1.30-zgw.2`.

## Initial pause and resumed verification

The first pre-contract check found Bun PID 25645 at RSS 4,668,048 KB. I incorrectly applied the cutoff to this production host and paused the run. The parent clarified that the approximately 3 GB cutoff applies only to task-owned processes. Production PID 25645 was never signalled. The initial candidate home and fixture were cleaned before resuming with a fresh isolated candidate.

Resumed heavy commands use one run at a time. After the machine-wide lock instruction, each heavy command uses `sh /tmp/zgw77/heavy.sh` around the repository slot tool. Live contract results and observed identifiers are recorded in `engine-contracts.md`.

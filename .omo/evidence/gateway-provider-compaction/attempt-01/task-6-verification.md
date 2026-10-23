# Task 6 verification contract

Date: 2026-10-21. Scope: `~/Developer/zigmini-gateway-compaction-784504a7-package`,
branch `build/compaction-package`, input commit
`643835c056576cb85180daaf069ef3e3f634d3e1`, tree
`c2c4ba482a2290a62b217bcff281a4302e424f16`.

## Prerequisites

The complete immutable approved plan was read. Its computed SHA256 is
`418926aa92b9a1eed95f77714e4aa6db725c4849318b01de7a06377bbda7ad14`.
The execution delta and task4 DoneClaim, independent confirmed report and
provenance were read. Revision 6 is exclusively reserved by command 3.

Before any edit, all 36 existing manifest entries were checked against the
read-only pristine `/tmp/zgw-request-rules-d7b6cc2e/5.1.35` and previous
`/tmp/zgw-request-rules-d7b6cc2e/5.1.35-zgw.5`: zero original mismatches and
zero previous-output mismatches. All four compaction patches apply exactly
to complete .5 package files in memory, in model/refusal/preservation/intent
order. No sparse fixture hash will be used as a production manifest hash.

## Finite checks defined before implementation

1. Record both read-only source tree identities, all nine patch SHA256 values,
   per-patch complete-file input/output hashes, original/final full manifest
   hashes, unchanged pins and source tree identity. Use the exact existing
   patch applier. Retain complete .5 identity before and after.
2. Unit fixture uses sparse dist windows already maintained by task4 and a
   minimal launcher/license, not a complete installed package. Exercise real
   `buildPatched`, including wrong original hash, reversed dependent patch
   order, wrong final hash and atomic cleanup. Fixture hashes are explicitly
   not production full-file hashes.
3. Run `bun test test/unit/engine-compaction-package.test.ts
   test/unit/engine-revision.test.ts test/unit/engine-install.test.ts`.
   Also run affected existing package assertions and request-rule guards.
   Run real `bun run typecheck`; expected exit 0. Check LSP first; if the
   locked compiler lacks tsserver, record that and use the genuine typecheck.
4. Copy pristine once into task-owned
   `/tmp/zgw-compaction-task6-784504a7/omo/5.1.35`.
   Run existing `buildPatched("5.1.35", explicitRoot)` once under heavy
   `omo-check`, after full manifest construction. Verify every manifest hash,
   internal executable links, actual launcher `--version`, and its patched
   unbundled entry/import graph. No provider request, RPC host or UI.
5. New mutation guards cover at least 20% of new tests. Use existing
   `scripts/mutation-run.ts` and `test/fixtures/mutation.ts`, fresh random
   uint32 seed, maximum 8 actual code mutants, passing control, zero survivors,
   explicit exclusions (none unless justified). Child limit 10 seconds,
   test limit 120 seconds, runner/outer runtime limit 150 seconds.
   A failed seed is retained and replayed only after a genuine guard gap fix.
6. Stage only owned paths. Run unchanged
   `bun test test/unit/private-strings.test.ts` for tracked/all-ref/package
   checks, keeping `USER` in the scrubbed environment. Run the existing
   secret scanner over every shipping file. Never read private-list contents
   or modify scanner rules/allowlists. Expected findings 0 and exit 0.
7. Inspect staged diff, `git diff --cached --check`, unchanged prior patch
   bytes and gateway/Android/provider/schema pins. Commit one verified
   increment with CHANGELOG and the specified author/title. Write final
   DoneClaim after obtaining the commit SHA; this post-commit claim is local.

## Runtime limits and ownership

Long commands use native monitor and the existing wrapper:
`env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT bun run --silent heavy TYPE -- CMD`.
Slot acquisition is outside the bounded child runtime. Total heavy cap is 2.
Mutation uses task-local `ZGW_HEAVY_LOCK`, never the legacy global lock.
Scrub inherited gateway/RPC controls without removing `USER`.

The only retained runtime artifact is the standalone `.6` candidate under
the task root, for task7. Remove the copied pristine, scratch home/cache/tmp
and mutation lock after checks. Stop all owned child processes and monitors.
Do not touch the read-only sources, installed engine, current link, shared
services, other worktrees or unrelated processes.

Baseline disk: 43 GiB available. Pristine and previous candidate each occupy
515 MiB. Baseline fseventsd RSS: 7408 KiB. Largest Bun RSS values:
1350720, 1333264 and 658512 KiB; these are not task-owned.

## Execution receipts

Receipts and any failed attempts will be appended below. Task7, final review,
dev integration, push and release remain outside this claim.

### Results and corrections

- Initial focused run: 56 passed, 1 failed, exit 1. The new fixture guard
  compared a canonical macOS temporary path with its lexical alias. The
  installer was correct. Compare real executable identities instead. The
  same focused command plus genuine `tsc --noEmit` then passed: 57/57, exit 0.
- First graph scan rejected the launcher's shebang with
  `Unexpected #!/usr/bin/env node`. Only the scanner input strips this line;
  exact whole-file hashes retain it. The corrected graph passed. It includes
  the actual resolved pi-ai and pi-agent-core roots, 1745 nodes and 5915 edges.
- Affected fixture defaults and response-only request rules: 53/53 passed,
  exit 0. Genuine typecheck passed. Real .6 metadata wrapper, extension hook,
  Claude async payload construction and both auth lanes match .5 bytes.
- Full source provenance review added an assertion that each shipped patch
  SHA equals its full-file receipt. This closes the gap between a golden
  manifest table and the actual patch files. Only the affected package guards
  and typecheck were rerun: 6/6 and tsc passed, exit 0. The actual candidate
  was not rebuilt; no package/manifest/patch bytes changed.
- Existing mutation machinery passed a fresh 8/8 sample at seed 2598681711.
  After the patch-digest assertion changed the guard input, a new seed
  3360341402 also killed 8/8. Final control 223 ms; all kills 63-143 ms.
  Survivors, timeout kills and equivalent exclusions are all zero.
  Guards are 6/7 new tests including the driver, 85.71%.
- Fixed tracked/all-ref/package security tests: 19/19, exit 0, 44.11 seconds.
  Actual HOME and USER were retained for this gate, so the existing private
  list and user-name checks were not bypassed. Private-list values were not
  inspected or copied into evidence.
- A whole-file evidence edit failed because a read had reached its 50 KB
  output limit. The patch tool made no changes. The missing tail was read and
  the source-binding fields were updated with small exact hunks instead.
- LSP was unavailable: the locked TypeScript 7.0.2 has no tsserver.js; the
  optional JSON biome server is also absent. Genuine `bun run typecheck`
  passed. No LSP installation or scanner change was made.

The final source-only tree is
`5cd889e876a6b09dec69b31a076876344ebeb596`.
An owned alternate index based on the input commit stages only the twelve
source paths, excluding task6 evidence. The final commit tree will be bound
by the post-commit DoneClaim.

The unchanged shipping scanner inspected all 20 source/evidence files and
reported zero findings, exit 0. Its generated JSON is then added to the final
21-file shipping list for a read-only final scan, including that report.
The private list was active; only its counts are recorded.

Source review found no placeholders, skipped/only tests, type suppressions
or untyped escape casts. The largest touched source is 145 nonblank,
noncomment lines. Fixture assembly, provenance calculation, installer guards
and mutation driving remain separate responsibilities. Boundary JSON follows
the repository's existing typed fixture pattern. Fixture cleanup rethrows
errors. No production source bug blocked packaging.

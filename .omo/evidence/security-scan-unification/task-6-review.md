# Todo 6 contract review

## Scope and downstream integration

- CONFIRMED: `src/security/baseline.ts:8-52` exports schema version 1, the file and result types, and compatibility source constructors. The four implementation entry points are at lines 60, 112, 124, and 147.
- `BaselineSource` uses `kind`: `baseline`, `legacy-list`, `hash-only`, or `missing`.
- A `baseline` source includes `path` and `explicit`. `readBaseline` accepts this narrowed source only. The legacy-list parser and hash-only consumer remain later todos.
- `resolveBaselineSource({ baselineFlag, env, paths })` accepts optional `paths` with the existing `RuntimePaths.secrets` field. Explicit baseline flags and environment paths remain selected even when absent. The selected default is never replaced by a legacy list merely because its contents or permissions are invalid.
- `securityBaselinePaths(env, paths?)` in `src/runtime/paths.ts:142` resolves the JSON file and legacy-list file paths. The existing `runtimePaths()` object retains its exact shape.
- `BaselineAllow` contains `value` and `scopes`. Only the transport scope and an optional repository scope are valid. Parsing projects these scanner-facing fields; it does not expose store metadata.
- Parsing validates the file shape. Store term normalization and forbidden-term policy remain the store/import responsibilities. Empty term arrays return `empty`; malformed entries return `invalid`.
- The installation identifier is an opaque nonblank string, not a UUID-format constraint. Revision is a nonnegative safe integer. Version 1 is supported; another integer schema version returns `unsupported`.
- `writeBaselineAtomic` returns `{ ok: true }` or `{ ok: false, error: "write_failed" }`. It does not leak filesystem exception text or implement CLI exit codes.

## File guarantees

- CONFIRMED: `readBaseline` checks the path with `lstat`, then opens with no-follow and nonblocking flags and checks the opened descriptor. This prevents a final-component symlink or a file replacement from bypassing the regular-file, exact-mode, and owner checks.
- CONFIRMED: a directory is `unreadable`, a symlink is `insecure`, and a missing file is `missing`. Files with modes 0644, 0400, 0000, executable bits, or special mode bits are `insecure`.
- CONFIRMED: the writer creates a random exclusive temporary file in the destination directory with mode 0600 at open time. It writes, flushes, closes, and then renames. It creates or repairs the destination directory to 0700.
- CONFIRMED: failure guards interrupt the actual writer at fsync and rename. The old bytes remain unchanged, the owned temporary file is removed, and an unrelated temporary file remains.
- CONFIRMED: the creation-time guard observes mode 0600 before the writer's later chmod. A later permission repair cannot hide a permissive initial open.
- CONFIRMED: the first mutation run exposed two missing observations: nonregular opened-descriptor metadata and a symlink introduced after `lstat`. Separate guards now exercise both. The symlink guard replaces the path inside the intercepted open call and then calls the real `openSync`, so the kernel produces the actual no-follow error without a timing race.
- The expanded 120-candidate run then exposed two further observation gaps: propagation of unexpected non-filesystem errors, and private modes for intermediate directories created recursively. The guards now check both. No product condition was removed and no mutant was excluded.
- Filesystem test doubles replace only the exact failing syscall. All content, paths, descriptors, permissions, replacement, and cleanup otherwise use isolated real files.

## Verification scope

- The new baseline unit suite exercises the real module through shared mutation guards.
- The existing runtime-path suite checks that the helper addition did not alter the gateway's established path object.
- The mutation bundle copies only `src/security/baseline.ts` and `src/runtime/paths.ts`. Its mutation regions cover only the four planned functions in `src/security/baseline.ts`.
- Every run includes schema and permission equality mutations, plus a fresh-seed random sample. It records the control result, seed, candidate count, mutants, kill reasons, and survivors.
- Budgets are 240 seconds per bundle and the existing 10-second supervised limit per mutant. The unmutated control must finish within one tenth of the mutant limit.
- No gateway, browser, database, HTTP endpoint, published package, shared setting, or other worktree is used.

## Review limits and decisions

- An independent reviewer launch was rejected by the tool: `Subagent nesting limit reached`, depth 2 exceeds maximum depth 1. No reviewer ran and no independent approval is claimed. This document records the implementation owner's separate inspection pass.
- Existing TypeScript LSP initialization fails because the installed TypeScript 7.0.2 package provides no `tsserver.js`. The required `tsc --noEmit` check is used instead. Shared dependencies and tooling are outside this node's scope.
- Adding fields directly to `RuntimePaths` caused two existing exact-object assertions to fail. Rather than editing tests outside the allowed scope or weakening them, this implementation added the dedicated path helper. Both existing assertions then passed.
- The requested `timeout` executable is absent on this macOS host. The upstream handoff already existed when checked and began with `DONE`; there was no unresolved upstream wait.
- No unrelated product bug was found.
- During the mutation-slot wait, unrelated unstaged edits appeared in `docs/security-check.md`, `scripts/package-shape.ts`, and `test/unit/private-strings.test.ts`. This node does not edit, revert, stage, or commit those files.

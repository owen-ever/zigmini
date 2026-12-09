# ffix-mut: mutation survivors of the stopped final gate (work 8a5b5044)

Run tree of the final gate: aa372c2e (tree 07b7f6f3). Run records: [runs.json](runs.json).

## 1. agent-api, seed 1323315208: deleting src/agent/files.ts:301 survived

Line 301 was `if (!lstatSync(source).isDirectory()) throw new AgentFileError("path", "Trash entry is not a folder");` in `restoreAs`.

Code flow (confirmed):
- On origin/dev, `restoreAs` moved the entry with `renameSync(source, this.folder(id))`. That moves a plain file too, so the lstat check was the only refusal.
- On this branch, `restoreAs` moves with `core.move({ kind: "directory" })` (src/agent/file-core.ts `move`). `move` opens the source with `DIRECTORY = O_RDONLY | O_DIRECTORY | O_NOFOLLOW` (file-core.ts:39). `open` throws `AgentContentError("unsafe_path", 400, errno)` when `openat` fails (file-core.ts:190). A plain file fails with ENOTDIR and a link fails with ELOOP. This happens before the rename and before anything is created. Between line 301 and the move there are only reads (`randomUUID`, `existsSync(this.folder(id))`, opening the root). API `restoreAs` (src/agent/api.ts:380) calls `files.restoreAs` before `startManaged`, `setConversationAgent` and `createConversation`, so the throw leaves the store alone.
- The same-id restore (`restore`, files.ts:285) never had the lstat check. It already relies on the same `move` refusal and answers `unsafe_path` for the same entry.
- So line 301 refuses exactly the inputs that `move` refuses, with no side effect in between. It is reachable but redundant. Its only effect was a different body code (`path` instead of `unsafe_path`), both with status 400. The web shows neither code with its own text (web/agents.js `ERROR_LINES` has no `path` or `unsafe_path`), so the user sees "rejected (path)" before and "rejected (unsafe_path)" after.

Fix: removed line 301. `checked()` stays, because it still refuses an entry path that escapes the root or is a dangling link. The guard at test/unit/agent-api.guards.ts now checks `[status, body]` = `[400, { error: "unsafe_path" }]` instead of the status alone. The other assertions of that case (no agent created, entry kept) are unchanged.

Evidence: `unit-before-src-change` fails with the guard change and line 301 still present (body `path`). `unit-after` passes 77/0. Replaying seed 1323315208 after the fix: 16/16 killed, and the removed line is no longer a candidate (118 -> 117). Fresh seed 919212101: 16/16 killed.

## 2. agent-tool-catalog, seed 440085398: src/agent/tool-catalog.ts:407 and :408 survived

- 407 `tool.name === "zgw_aside" && args !== null && typeof args === "object"` flipped to `||`. With the flip, a non-Aside tool's `operation` argument is mapped. A `read` call with `{ operation: "list_tabs" }` would then map to `list`, which is one of read's operations, instead of staying `read`. With the flip, a `zgw_aside` call with `null` arguments reads `null.operation` and throws.
- 408 `typeof asked === "string" && Object.hasOwn(ASIDE_OPERATIONS, asked)` flipped to `||`. With the flip, `["click"]` passes `Object.hasOwn` through key coercion and maps to `click`. The real code keeps the first operation, `read`.

Guard cases added in D2 (test/unit/agent-tool-catalog.guards.ts), with the outcomes from the real code: `zgw_aside` with `{ operation: ["click"] }` gives `read`, and `zgw_aside` with `null` arguments gives `read`. Read's operations include `list`, and `read` with `{ operation: "list_tabs" }` gives `read`. No existing assertion changed. Replaying seed 440085398 after the fix: 20/20 killed, and 407 and 408 were both killed by D2. Fresh seed 1053918082: 20/20 killed.

## 3. formal-verification, seed 577395203: deleting `return this.emit();` (src/formal-verification.ts:244) survived

Replayed on a clean detached origin/dev worktree (6d14d9cb, tree f028b536): it survives there identically. Same 164 candidates, same 16 sampled mutants, same killed/survived verdicts, and the same sha256 of the [id, killed] list on dev and on this branch. The difference in test/fixtures/mutation.ts (the MODULE_ASSET import closure) does not cause it. It already exists on dev and is not fixed here.

Patch-notes bug text for the orchestrator (number to be assigned):
- Title: formal-verification mutation guard misses the early return of `setEnabled(false)`
- Symptom: `bun run test:mutation` (test/mutation/formal-verification.test.ts) fails with seed 577395203. The statement-deletion mutant of `return this.emit();` at src/formal-verification.ts:244 (the `if (!enabled)` branch of `setEnabled`) survives: 15/16 killed.
- Cause (likely, not proven): once that return is deleted, the code falls through to `this.start(<tools whose switch is on>)`. The save just above turned every switch off, so `start` gets an empty list and the following `emit()` returns the same state. No guard in test/unit/formal-verification.guards.ts can see the difference. Before adding the mutant to EQUIVALENT, check whether `start([])` has an effect a guard can see.
- Scope: mutation guard coverage only. No product behavior change is known.
- Evidence: seed 577395203 on origin/dev 6d14d9cb and on aa372c2e, runs `dev-formal-verification-seed577395203` and `before-formal-verification-seed577395203` in runs.json.

## Shared files

src/agent/files.ts (one line removed in `restoreAs`) is a product file. It lies under src/agent, the same area as the ffix-g19 lane's collaboration source copy. ffix-g19 does not own `restoreAs`, but a merge should check that file.

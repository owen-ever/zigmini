# Independent gate review: agent-ux-ae654616 todos 6 and 7

## Decision

- recommendation: APPROVE for todos 6 and 7 at the pinned commits only.
- blockers: []
- originalIntent: Preserve unfinished new-agent definitions on the gateway and let an operator recover an archived agent despite an existing agent using its old ID.
- desiredOutcome: Draft text survives reopening and can be listed, loaded, and archived without escaping the agent root. Old drafts are operator-selected Trash candidates. Restoring with a new ID preserves live agents and either reconnects the hidden conversation or creates a separate conversation.
- userOutcomeReview: These server outcomes passed independent execution. This review does not claim completion of the later editor UI, the full 27-todo plan, dev integration, or deployment.

Reviewed commits: `1891420a402e66fa448d58f27cb59ac94dea488f` and `04c35fea8f43da23e51ad431848521678ccc0b2b`. The active worker worktree was not modified. Commit diffs were read with `git show`; all execution used a separate detached checkout of `04c35fea`, with the main checkout's `node_modules` symlinked into it. Its tracked status was clean before cleanup, and HEAD was verified explicitly.

No JS eval tool was exposed. The equivalent SDK status call was executed with `bun -e`; it returned `ULW_LOOP_PLAN_MISSING`. This report therefore uses the requested fallback evidence path.

## AdversarialVerify

```json
[
  {
    "type": "AdversarialVerify",
    "goalId": "agent-ux-ae654616",
    "todoId": 6,
    "commit": "1891420a",
    "verifiedTree": "04c35fea",
    "recommendation": "APPROVE",
    "status": "pass",
    "needsFix": [],
    "blockers": [],
    "checkedCriteria": [
      "12-character lowercase alphanumeric draft IDs; malformed IDs rejected before storage",
      "Path traversal, malformed percent encodings, and draft-file symlinks rejected",
      "Unvalidated source round-trip; newest updatedAt first; 65536-byte acceptance and 65537-byte rejection with 413",
      "Successful agent creation and DELETE archive drafts outside agent .trash",
      "Rejected creation preserves its draft; missing draft does not prevent creation",
      "Collector uses updatedAt before file mtime and only selects drafts older than 30 days",
      "Operator confirmation, Trash disposition, and existing agent-trash isolation"
    ],
    "adversarialClasses": {
      "stale_state": "pass: independent API instance loads the saved draft; repeated DELETE is 404; rejected creation keeps draft",
      "dirty_worktree": "pass: execution pinned to a clean detached commit, not the concurrently edited worker tree",
      "misleading_success_output": "pass: HTTP status, returned content, lists, archive state, and test exits checked independently",
      "malformed_input": "pass: IDs, percent encodings, JSON/body shape, UTF-8 byte limit, authorization, and symlinks"
    },
    "evidencePointers": [
      "src/agent/api.ts:25",
      "src/agent/api.ts:33",
      "src/agent/api.ts:230",
      "src/agent/api.ts:320",
      "src/housekeeping/collectors/agent-drafts.ts:12",
      "test/unit/agent-api.test.ts:12",
      "test/unit/housekeeping-collectors.guards.ts:133",
      "test/unit/gc.test.ts:61",
      "This report: Independent execution"
    ]
  },
  {
    "type": "AdversarialVerify",
    "goalId": "agent-ux-ae654616",
    "todoId": 7,
    "commit": "04c35fea",
    "verifiedTree": "04c35fea",
    "recommendation": "APPROVE",
    "status": "pass",
    "needsFix": [],
    "blockers": [],
    "checkedCriteria": [
      "Two archived entries of one ID: first restores normally, second returns 409 with the conflicting id",
      "newId true restores under a different eight-character ID without overwriting the live agent",
      "Visible conversation remains with the live agent; restored entry receives its own conversation",
      "Hidden conversation is rebound and unhidden with its event history preserved",
      "Non-boolean newId and malformed JSON return 400 without consuming the archive",
      "Repeated new-ID restoration returns 404 instead of another success"
    ],
    "adversarialClasses": {
      "stale_state": "pass: visible and hidden ownership branches, repeated restore, and missing archive checked",
      "dirty_worktree": "pass: pinned detached checkout",
      "misleading_success_output": "pass: both agents, distinct IDs/conversations, downloaded MEMORY.md bytes, and empty archive checked",
      "malformed_input": "pass: string/number/null newId, array body, invalid JSON, plain-file archive, and malformed entry name"
    },
    "evidencePointers": [
      "src/agent/api.ts:298",
      "src/agent/api.ts:360",
      "src/agent/files.ts:227",
      "src/store.ts:1230",
      "src/store.ts:1261",
      "test/unit/agent-api.guards.ts:93",
      "test/unit/agent-api.test.ts:65",
      "This report: Independent execution"
    ]
  }
]
```

## Independent execution

The following acceptance command completed with exit 0: **211 passed, 0 failed**, across 11 files, 854 expect calls.

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/agent-api.test.ts test/unit/housekeeping-*.test.ts test/unit/gc*.test.ts
```

The following contract command completed with exit 0: **11 passed, 0 failed**, 89 expect calls. `bun run typecheck` then completed with exit 0.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/contract/agent-api.contract.test.ts
bun run typecheck
```

Initial background invocations did not expose their terminal results through this child's available tool set. They are not counted as passing evidence. Foreground invocations recovered complete output and exit codes; there was no code change or observed failing-test retry to obtain the reported pass.

Independent direct probes imported the real `AgentApi`, file store, Store, and Hub through `test/unit/agent-api.guards.ts`'s isolated fixture. All assertions passed:

- Six additional malformed ID encodings, including NUL, malformed UTF-8, a lone percent sign, double encoding, and a backslash, returned 400.
- Untrusted draft PUT returned 403. Invalid agent-definition creation retained its draft. A fresh API object read the same persisted draft. A second DELETE returned 404.
- Replacing the draft path with a symlink caused GET, PUT, and DELETE to return 400; the draft list did not follow it.
- New-ID restore without a live conflict reused the hidden conversation. Repeating it returned 404 and did not allocate another agent. Invalid JSON left the next archive intact.
- Eight distinct archive paths, including literal `%2F`, literal `%25`, `%`, nested paths, spaces, and Korean text, round-tripped exactly and produced distinct names without `/`. A 180-byte upload name fit the filename limit.

An additional real HTTP scenario ran through the existing isolated gateway/native-RPC harness under `bun run heavy test`. It independently asserted both new route families, rather than treating the legacy contract pass as new-route coverage:

| Scenario | Observed result |
| --- | --- |
| Draft PUT, GET, second draft, list | 200; list newest first |
| Draft source 65537 bytes | 413 |
| Encoded `../x` ID | 400 |
| Create using draftId | 201; draft subsequently 404 |
| DELETE other draft | 200; draft list empty |
| Two archive entries for one agent ID | First restored 200; second 409 with exact id |
| `newId: "x"` | 400 |
| `newId: true` | 200; distinct ID and conversation |
| Live versus recovered MEMORY.md download | Live remained empty; recovered entry contained `Second` |
| Agent list and archive list | Two agents, archive empty |
| Repeated restore | 404 |
| Delete recovered agent, restore with newId | Original hidden conversation reused |

The HTTP gateway and fake RPC were stopped in `finally`; its isolated home was moved to macOS Trash successfully. No production DB was opened or production service restarted.

## Archive-name deviation

**Accepted as reversible and safe for accepted paths.** `src/agent/files.ts:23-34` replaces `%` with `%25` before replacing `/` with `%2F`, and decodes recognized tokens in one pass. Thus a literal `%2F` cannot collide with a directory separator. The fixed timestamp prefix is parsed independently. `src/agent/api.ts:127-139,199-222` rechecks entry and decoded path components, rejects traversal and symlinks, and selects a free destination rather than overwriting one. Timestamp collisions are also checked before archiving.

A timestamp plus base64url of a 180-byte upload name and `source/` exceeds 255 bytes; the chosen encoding fits the ordinary upload case. It does not make every arbitrarily long nested output path archivable: `src/agent/api.ts:190` explicitly returns `path_too_long` when the resulting filename exceeds 255 bytes. This is a documented observation, not a traversal or collision defect and not a blocker for these two todos.

## Existing assertions and collector behavior

Compared the relevant snapshots against `15cabaaa` as well as the two scoped commits. Cleanup-kind dictionaries and ordered registry lists gained only the new kinds. Collector count changed 11 to 12 to 13. The contract file-row expectation gained `area: "source"` and its TypeScript shape gained `area`. Test labels were clarified, but no existing assertion was removed, converted to a weaker matcher, skipped, or disabled.

`src/housekeeping/collectors/agent-trash.ts` has no diff from the base. Its root remains `.trash`; drafts and draft archives remain separate siblings. The new collector's 31-day/29-day, exact 30-day boundary, unreadable JSON, invalid date, missing updatedAt, and conflicting-mtime cases passed. `gcCollector` still declares path collectors operator-confirmed and Trash-reversible, and `src/gc.ts:146` delegates removal to the Trash implementation. Existing engine tests also verified that scans do not automatically act on operator collectors and that cleaning rechecks current candidates.

## Direct remove-ai-slops and programming review

Neither named skill was available in the exposed skill catalog/root or the checked user skill directories. Applied the supplied criteria directly to the production diff, ordinary tests, and mutation guards.

- No deletion-only tests, requested-removal-only tests, or tautologies were added. Tests assert observable storage, API responses, ownership, preserved bytes/history, and cleanup outcomes.
- Some guard and ordinary-test scenarios overlap, but the guards are independently invoked against mutated modules; ordinary tests add persistence/history and HTTP-shape evidence. This is bounded duplication, not excessive test scaffolding.
- Archive writer/parser assertions pin a persisted format consumed by another module, rather than duplicating the production algorithm as the test oracle.
- The collector's fake dependencies retain both timestamps and actual removal calls, so they can expose a wrong priority or removal target. Real-files tests complement them.
- Draft name parsing is justified by the required list name. JSON/date parsing and body validation serve explicit persistence or API boundaries. No general parsing framework, unnecessary normalization, compatibility shim, or unrelated production extraction was added.
- The new guards meet the plan's 20 percent threshold: todo 6 adds two guards among six new tests; todo 7 adds one guard among three new tests. The new scenarios use no sleep-based ordering.
- No scope drift into Android, delegation, automatic daily-note writing, production changes, or permanent draft deletion was found.

No blocking maintenance or false-confidence finding was identified. A separate code-review report was not supplied or present in the pinned task evidence directory, so its explicit skill-perspective coverage cannot be confirmed. This review supplies the direct check; it does not invent another reviewer's approval.

## Checked artifacts and evidence limits

All source references above refer to `04c35fea`. Checked artifacts include:

- `.omo/plans/agent-ux-ae654616.md`: todos 2, 6, 7, Must NOT have, and Verification strategy.
- Both commit diffs; production `src/agent/api.ts`, `src/agent/files.ts`, `src/store.ts`, `src/housekeeping/collectors/agent-drafts.ts`, `agent-trash.ts`, `shared.ts`, `src/housekeeping/registry.ts`, `src/housekeeping/trash.ts`, relevant `src/gc.ts` removal wiring, and the changed GC label entries.
- `test/unit/agent-api.test.ts`, `agent-api.guards.ts`, `housekeeping-collectors.guards.ts`, changed housekeeping/gc expectations, and `test/contract/agent-api.contract.test.ts`.
- `.omo/evidence/agent-ux-ae654616/task-6-before.txt`, `task-6-after.txt`, `task-6-drafts.txt`, `task-7-before.txt`, `task-7-after.txt`, `task-7-restore.txt`, and `mutation-1285933429.txt`.
- The three collector mutation JSON files under that directory: `2026-11-05T040237.686Z-housekeeping-collectors-seed386131653.json`, `2026-11-05T040434.997Z-housekeeping-collectors-seed1582152005.json`, and `2026-11-05T040620.578Z-housekeeping-collectors-seed386131653.json`. Inspected the failed and corrected outcomes, including the archive-name return deletion and updatedAt fallback survivor becoming killed.

Exact evidence limits, all non-blocking for this scoped verdict:

1. No separate original-conversation transcript, code-review report, or notepad path was provided. Intent was reconstructed from the committed plan and this review brief. The committed task QA logs supply the scenario matrix, but their scratch drivers are explicitly not retained in the repository. The independent HTTP reproduction above covers those behaviors.
2. The existing contract file contains no dedicated draft/newId tests; its pass alone does not establish those behaviors. Independent HTTP QA and the new unit/guard cases do establish them here. This report does not claim the new scenarios were added to the contract file.
3. Mutation runs were inspected, not rerun by this reviewer. Collector JSON artifacts support the recorded survivor fixes. Agent API/file mutation success and seed replays are retained as textual summaries rather than complete JSON payloads. No independent fresh mutation campaign is claimed.
4. The executor's `task-7-after.txt` reports an out-of-scope `decision-reconcile.test.ts` timing failure from a broader unit run. It was not independently reproduced, dismissed as green, or fixed. The full `test:all`/final plan gate was not run here.
5. No before/after production-home file marker was supplied or created for this review. Isolation is established by fixture construction and the clean test environment, not by a claim that every concurrent write under the running production home was audited.
6. `git diff --check` flags raw HTTP CRLF/trailing spaces and blank EOF lines in the committed evidence text. The production/test/web-only diff check passed. These are evidence formatting notes, not behavioral failures.
7. The macOS Trash test reported inability to enumerate `~/.Trash` without Full Disk Access; it still passed its command/result and source-removal checks. The reviewer checkout cleanup likewise verified Trash command success and absence at the source, not a directory enumeration inside Trash.

## Cleanup

`/usr/bin/trash` moved the detached `$TMPDIR/verify-t67` checkout using its absolute path. The source was verified absent, and `git -C ~/Developer/zigmini-gateway worktree prune` completed successfully. No source or test file was edited. This gate report is the only persistent review artifact written by the reviewer.

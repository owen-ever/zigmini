# Todo 26 independent verification, attempt 3 (gateway work 8a5b5044)

Verifier: senpi-task st_01a2446d (Claude Opus 5.5). This attempt only verified. No product or test file in the worktree was edited, and nothing was committed or pushed. The machine-readable verdict is ../verify-attempt-3.json, and the QA matrix is task-26-manual-qa.md.

## Bytes and trees

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t26, HEAD 474dcca5, uncommitted.
  - All 27 files match `../attempt-3/doneclaim.json` (27/27).
  - The changed and untracked set outside .omo equals the doneclaim list.
  - `../attempt-3/gates/gate-bytes.json` equals the doneclaim.
- Snapshot `../attempt-3/fail-first/bytes`: 24 files, 24/24 equal to `../attempt-2/doneclaim.json`. Its `sha256.json` equals the attempt-2 doneclaim.
  - Attempt 3 changed 6 of those files: agents.js, app.js, agents.d.ts, the two t26 guards and the agent-tool-web unit test.
  - It added 3: src/hub.ts, the todo-25 contract and the t05 guards.
- Own scratch: ~/Developer/zigmini-gateway-wt/t26-verify3-root, outside $TMPDIR. It holds these trees:
  - `headg`: a git clone at 474dcca5.
  - `finalg`: headg plus the 27 files. `diff -rq` against the worktree (excluding .omo/.git/node_modules) is empty.
  - `a2g`: headg plus the 24 snapshot files (attempt 2).
  - `a2t`: final tests on attempt-2 product bytes, for test-level fail-first.
  - `headfix`: pristine plus the three mutation tree-list fixes, for the B-t26-3 pristine comparison.
  - node_modules in each tree is an APFS clone of the int worktree's. package.json and bun.lock sha256 are equal.
- Engines are my own, built offline from the shared read-only stock 5.1.79. The shared stock's digest was the same before and after (logs/engine-build.log).
  - Contract engine 5.1.79-zgw.10 (key 5.1.79-3be88f96dda4a94a).
  - E2 revision 3, from `git archive 5a774c7f host/omo-check/patches`.
  - The E2r3 digest never changed. The contract-engine digest (names, sizes, mtimes) changed once, during g7-known-final, through the fixture's own prepared/last-used markers, and then stayed fixed.
  - No bug-449 message appeared.

## Judgements

1. F1 is fixed.
   - `newAgentToolAccess()` returns `toolAccess()` of an empty managed list: {mode managed, blocked false, granted [], waiting [], baseline []}. These are the same keys as a saved agent's access (logs/p-newagent-capabilities.log).
   - `capabilities()` reads `baseline`, `blocked`, `granted`, `waiting` and `mode`, and all are present.
   - `editorToolAccess` has one caller (web/app.js:5669); the saved-agent branch is unchanged.
   - Real surface, final: the create screen's box is ready with CAN ask and CANNOT read/write/history/web ("No permission yet…") on desktop and mobile, and stays ready after a second preview.
   - Fail-first, a2: the box stays "Checking what this agent can do…" (loading, aria-busy true), and the probe shows `capabilities()` throwing "list.some".
2. F2 is fixed.
   - `menuSkillNames` (src/hub.ts:416) is the one definition (ready or missing_resource). `appliedSkills` (the `/` menu) and `agentRuntime` (`skills.menu`) both call it.
   - `missing_resource` appears in no other src/web/android main file. The web reads `skills.menu` through `stringList`. An applied answer whose menu is missing or malformed is unknown.
   - Real surface, final, three report shapes: `skills.menu` = `/api/commands` skills = the rows of the real `/` menu (`#slash-menu`) = the box's "In the / menu" list.
   - Fail-first, a2: in each shape the box contradicts the real menu.
   - The older-gateway case (oldserver) shows unknown. Forged answers (absent, not a list, non-string, null) show unknown; a beta-only menu is shown as is.
   - Compatibility: the todo-25 top-level keys are unchanged, and only `skills.menu` was added. The attempt-2 web on the final server renders with no page errors. Android does not read `/runtime` and ignores unknown keys.
   - The todo-25 contract and t05 guard diffs only add `menu: [...]` to the existing exact/partial matches (the same matcher in each place), so nothing was weakened. The N1 guard's expected list changed from [alpha] to [alpha, beta]; that change is the F2 fix itself.
3. Every attempt-1/2 confirmation still holds on the final bytes (qa/final/qa.json): the 9-tool owner catalog, thread ownership, the 51st grant, block-all with an empty and a pending-only list, N1-N3, the stale cursor, session expiry, gateway-down Retry, the other agent's cursor 400, double click 1 POST, the late old card 409, no automatic replay, V1, V2, B-t26-1, the N4 regions and N5 order independence.

## Pre-existing, outside todo 26 (not blocking it)

- B-t26-3 (known): the same 4 survivor ids on final and on pristine+tree-fix. About 45% of default runs fail on it.
- t05 spec: on every candidate, 14 gateway survivors (all in host/omo-bridge/agent-control.ts) and 1 engine survivor (the t05 patch). They are identical on pristine 474dcca5 and on final. The 19/18 hub.ts mutants (incl. the 5 menuSkillNames mutants) are all killed. Default sampling of 12 of 122 plus 8 of 39 fails about 83% of runs; my default run failed on agent-control.ts:201. Owner: todo 5 / todo 30 (test:mutation gate), not todo 26.
- Unit suite: 2 shared-run failures, the same as the executor and the previous verifier. T12 generate_image passes alone (8/0, final). Bug 418 lab engine fails the same way on pristine (7/1).

## Launch notes

- The first a2 QA run used a synchronous curl inside the process that hosts the engine double. That deadlocked the curl channel and produced empty transcripts. The run was discarded (logs/failed-launch/qa-a2-curl-sync.log) and rerun with async spawn.
- Two direct `bun test -t gateway` mutation runs with a scratch TMPDIR were refused by mutation-safe.ts (temp must be under /tmp or /var/folders): logs/failed-launch/m3*, m4*. They were replaced by runner runs m3b/m4b.

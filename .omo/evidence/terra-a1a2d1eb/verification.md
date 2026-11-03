# Terra verification

Branch: `feat/gpt61-terra`.
Base: `origin/dev` at `1efeddab` (refreshed before the gates; merge reported already up to date).
Worktree: `~/Developer/zigmini-wt/terra-a1a2d1eb`.
Evidence date: 2026-11-03.

## Completed checks

- CONFIRMED: before the patch existed, `bun test test/unit/engine-5151-terra.test.ts`
  exited 1 with 0 pass and 4 fail (missing Terra patch).
- CONFIRMED: after the patch, `bun test test/unit/engine-5151-terra.test.ts
  test/unit/engine-5151-failover.test.ts` exited 0 with 32 pass and 0 fail.
  The three catalog guards also require Terra to be absent before replay and
  every existing subscription model to remain identical after replay.
- CONFIRMED: the first `bun run typecheck` exited 1 on TS2551 because
  `deepStrictEqual` narrowed a record before an absent-key assertion. The assertion
  order was corrected; the full gate below includes the corrected typecheck.
- CONFIRMED: `bun run heavy omo-check -- bun
  .omo/evidence/terra-a1a2d1eb/build-and-check.ts
  ~/.zigmini/omo/5.1.51 /tmp/terra-engine-a1a2d1eb` exited 0.
  It checked all 71 original/patched file hash pairs, the generated provider
  catalog, the real in-memory available-model registry and both bundled catalogs.
  Terra Fast was absent. The real engine RPC extension smoke passed.
  The build copied the pristine engine into the isolated root and did not select
  an engine or change the production `omo/current` link. Model calls: 0.
- CONFIRMED: `zigmini scan <worktree>` exited 127 because the installed CLI was
  not on the session PATH. Running the repository launcher with
  `PATH="$PWD/bin:$PATH" zigmini scan "$PWD"` exited 0 after staging all proposed
  source, fixture, patch, documentation and initial evidence files.
  Result: 0 findings, baseline source, revision 4, freshness verified.
- LSP diagnostics were unavailable: TypeScript 7.0.2 has no `tsserver.js` for the
  installed language server. No dependency was added. The repository's `tsc`
  gate is the typecheck of record.

## Gate environment

Commands run from the worktree with `env -i`, preserving real `HOME`, `PATH`,
`USER`, `LOGNAME`, `SHELL`, `TMPDIR` and `LANG=en_US.UTF-8`.
`test:all` uses `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --
bun run test:all` and the isolated candidate through `ZGW_OMO_BIN`.
No security baseline override or private-string override is set.
`bun run heavy mutation -- bun run test:mutation` uses fresh random seeds and
`ZGW_MUTATION_EVIDENCE_DIR` in this folder's `mutation/` subfolder.
The native smoke and candidate registry use only isolated configuration and
in-memory test credentials. They do not make subscription or paid model calls.

## Resumed verification

- CONFIRMED: the assigned worktree already contained the staged implementation;
  its HEAD and refreshed `origin/dev` both equal `1efeddab9503058d8b2fb9ad5b45d248fc6cafa2`.
  The existing changes were retained.
- CONFIRMED: a complete read of all 208 JavaScript files in the pristine engine's
  `dist/bundle/chunks` found exactly two `chatgpt_subscription_default` catalog
  definitions: `chunk-ZAS4NBVK.js` and `session-worker.js`. The shared catalog
  loader imports the provider JSON through `chatgpt-subscription.models.js`;
  `models.generated.js` has no independent subscription catalog.
- CONFIRMED: the isolated build command above was repeated after inspection and
  exited 0. All 71 file hash pairs, the generated catalog, available registry,
  both bundled catalogs, Terra Fast exclusion and the real engine RPC extension
  smoke passed. It made zero model requests.
- CONFIRMED: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8`
  with `PATH="$PWD/bin:$PATH" zigmini scan "$PWD"` exited 0 on the staged change.
  It reported 0 findings, baseline revision 4 and verified freshness. The final
  scan must include generated mutation evidence before any commit or merge.

## Final gate results

- CONFIRMED: the required clean `test:all` command exited 1.
  TypeScript completed successfully. Unit tests passed 3465/3465 across 211 files.
  The contract suite had one failure:
  `update-restart-continuity.contract.test.ts`, "bug 118: a restarted gateway
  waits out the previous OMO host's session claim instead of failing the turn",
  with `old bridge exit did not complete within 30000ms`.
  The unchanged contract suite has 199 cases (the latest dev baseline was
  198 pass, 1 skip); therefore this run was 197 pass, 1 skip, 1 fail.
  This is the already recorded bug 264. It is unrelated to the Terra files.
- CONFIRMED: the required fresh full mutation command exited 1 after all 149
  mutation files ran. It passed 144 files and failed 5; no file timed out and
  no file was left unrun. Failures:
  `agent-rules.test.ts` seed 976300883 (9/16),
  `formal-verification.test.ts` seed 1779452542 (15/16),
  `release-pack.test.ts` seed 1414439244 (19/20),
  `release-publish.test.ts` seed 769934922 (control load failure), and
  `security-web.test.ts` seed 381271651 (control load failure).
  The last three are recorded as bugs 246, 247 and 269. The first two are
  recorded as bugs 274 and 275.
- CONFIRMED: Terra's fresh mutation sentinel used seed 1803063776, changed six
  metadata values across the three runtime catalog copies, killed 6/6 mutants
  and had zero survivors. Evidence:
  `mutation-final/engine-5151-terra-seed1803063776.json`.
- CONFIRMED: the final `zigmini scan <worktree>` exited 0 after staging the
  implementation, documentation, blocker records and complete fresh mutation
  evidence. Result: 0 findings, baseline source, revision 4, freshness verified.
- CONFIRMED: no commit, dev merge or push is permitted while either required
  gate is red. The branch remains at the refreshed `origin/dev` base with the
  Terra implementation uncommitted.
- CONFIRMED: after the long gates, `origin/dev` advanced from `1efeddab` to
  `d074c9f2`. The new commits change `CHANGELOG.md`, both manuals and
  `docs/patch-notes-next.md`, which overlap this staged change. A required
  `git merge --no-edit origin/dev` attempt was refused before changing the
  worktree because those local files would be overwritten. A temporary commit
  or stash is forbidden while the required gates are red, so no latest-dev
  combined tree was created or retested. The task's patch-note entries were
  renumbered to 272-275 after reading the latest dev assignments 270-271.

## Earlier mutation blockers observed during execution

- CONFIRMED: the full mutation gate reported
  `MUTATION_FILE_FAILED file=agent-android.test.ts seed=1811338114`.
  Gradle ran, but `AgentConversationMutationTest >
  seededCodeMutantsOfTheAgentFilterAreKilledByTheGuardTests` failed;
  `:app:testDebugUnitTest` returned 1. The wrapper assertion is
  `test/unit/agent-android.guards.ts:22`. No Android file is changed by Terra.
  The exact underlying mutant cause is unconfirmed. Recorded as bug 273 in
  `docs/patch-notes-next.md`; this is not the missing-image symptom of bug 245.
- CONFIRMED: the same run also reported
  `MUTATION_FILE_FAILED file=agent-name.test.ts seed=898918040` and
  `MUTATION_FILE_FAILED file=agent-rules.test.ts seed=426242316`.
  These were from the earlier preliminary run. The final fresh run above is the
  required gate result. No failure was waived.

## Exception attempt (user decision "dev 머지: 예외 허가 머지", 2026-11-03)

Allowed failures: contract bug 264; mutation bugs 246, 247, 269, 271, 274, 275.
Branch: Terra commit `7d6351ff`, latest-dev merge `ba6b4392` (origin/dev `d074c9f2`).

- Isolated `5.1.51-zgw.4` rebuild on the merged tree: passed (71 hash pairs, registries, both bundles, RPC smoke, 0 model calls).
- `test:all` (clean env, heavy slot, once): exit 1. Typecheck passed; unit 3468 run, 0 failed; contract 197 pass, 1 skip, 1 fail:
  "bug 118: a restarted gateway waits out the previous OMO host's session claim instead of failing the turn" (bug 264 class). Allowed.
- `test:mutation` (clean env, heavy slot, once): exit 1; 149 files, 144 passed, 5 failed, 0 timed out:
  - `agent-rules.test.ts` seed 1302068666 - bug 274, allowed.
  - `release-publish.test.ts` seed 905059851 - bugs 247/269, allowed.
  - `security-web.test.ts` seed 883820203 - bug 269, allowed.
  - `mutation-runner.test.ts` seed 1440735894 (failing sweep script-run seed 1658671972) - NOT allowed; recorded as bug 276.
  - `ui-language.test.ts` seed 2069510751 - NOT allowed; recorded as bug 277.
- Both non-allowed failures reproduce with the same seeds on a clean origin/dev `d074c9f2` copy (no Terra). Terra did not change those files.
- Terra mutation sentinel in this run: passed (no failure reported for `engine-5151-terra.test.ts`).
- `zigmini scan <worktree>`: exit 0, 0 findings, baseline revision 4, freshness verified.
- Decision: per the exception rule, any failure outside the allowed list stops the merge. No dev merge, no push.

## Exception extended (user decision "두 버그를 작업 예정에 추가하고 이번은 예외로 설정", 2026-11-03)

- Bugs 276 and 277 are recorded in `docs/patch-notes-next.md` (status 미착수, owner 미배정) as scheduled work.
- They are added to this one-time exception list: contract 264; mutation 246, 247, 269, 271, 274, 275, 276, 277.
  - `mutation-runner.test.ts` seed 1440735894 (failing sweep script-run seed 1658671972) - bug 276.
  - `ui-language.test.ts` seed 2069510751 - bug 277.
- Gates were not rerun (user instruction). origin/dev was still `d074c9f2`, the tested base, at merge time.
- Decision: merge feat/gpt61-terra into dev and push origin dev and the branch.

import { CORE_NAME, ENGINE_PACKAGE } from "./engine/index.ts";

/** The scheduler may select a version, not commands, permissions, or a different workflow. */
export function omoCheckInstructions(version: string, checkedAt: string): string {
	return `OMO verification-only scheduled work. Target ${ENGINE_PACKAGE} ${version}, resolved at ${checkedAt}.
The target is frozen; do not query latest again or change it during this work.
Follow host/omo-check/patches/README.md, section "임시 OMO 검증 전용 절차", in the repository cwd.
This is the ee398023 candidate-porting workflow, not the old stock-only nightly.

Authorization: candidate-only OMO patch porting and isolated tests. No production replacement.
Never run --accept, --nightly, --install-nightly, deploy.sh, start.sh, stop.sh,
bridge restart, launchctl changes, production current/compat changes, account pinning,
authentication or shared-settings changes. Do not open the production SQLite database.
No automatic gateway code/test edits, commits, merges, pushes or releases.
If gateway code/test changes are needed, STOP that portion, ask through the existing
confirmation inbox with concrete cause, files and scope, and report requiresUserAction:true.
Do not treat prior ee398023 gateway fixes as authorization for new changes.

1. Record source branch, exact SHA/tree, production current symlink and absolute executable,
   target OMO/${CORE_NAME} versions, runtime, time and isolated evidence directory.
   Make a dev-based isolated worktree for candidate patch files and comparisons; do not edit main.
2. Read existing omo/checks JSON, omo-check.log and omo/blocked failures.
   For each gateway patch inspect upstream code and regression evidence, and explain retain,
   port or remove. Applying cleanly is not proof that upstream still needs the patch.
3. Keep stock and loaded installations unchanged. Port only candidate OMO patches/manifests.
   Verify original and patched SHA-256, then use existing buildPatched for <version>-zgw.
   Preserve candidates and evidence, including failed attempts; never overwrite another work's candidate.
4. Run check-omo.sh ${version} WITHOUT any apply/nightly flags. On the SAME frozen source tree,
   compare production and candidate with ZGW_OMO_BIN=<absolute executable> bun run test:all.
   Use existing test/contract/harness.ts and test/fixtures/fake-model.ts, isolated HOME,
   agent/session/DB/ports and no paid test-model calls. Reuse valid same-input evidence.
   A changed approved source requires only the affected comparisons to be repeated.
5. Record actual exit codes, pass/fail counts and complete log paths for check.ts and both
   comparisons. Known versions-contract mismatches are failures, not passes.
   CI built against the old production version is NOT candidate-version CI.
6. Stop and clean only owned test processes and temporary environments. Preserve stock/candidate
   installs, patch/manifests, logs and result JSON. Never stop production or peer resources.
7. Report with zgw_work_report using the received command_seq. details must include
   verdict ("가능", "조건부 가능", or "불가"), requiresUserAction (boolean), targetVersion,
   productionVersion, sourceSha, candidatePath, patchEvidence, checks (commands/runtime/
   exit codes/counts/log paths), remainingConditions, cleanup and productionUnchanged.
   "가능" requires all planned checks and candidate-version CI proven; otherwise identify
   conditions or unresolved regression. Never describe verification as production replacement.

Progress goes only to persisted work state. Successful completion is silent.
The gateway delays this work's actionable reports and confirmation notifications until
07:00 KST. Do not bypass that gate with /api/notify, external messages or a main chat write.
Same-version failures/confirmation stay in this work; the daily scheduler will not re-run it.
`;
}

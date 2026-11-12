# Todos 25 and 26: independent gate review

## Decision

- recommendation: REJECT
- phase: AdversarialVerify
- status: needs-fix (both todos)
- reviewedCommit: bb399e0035eca117c5cd5158b5bdeff64073573b
- documentationCommit: afe1ba340678ef301f104bde28ef507bf20328fb
- scenarioCommit: 99d6a7f27670c432b825bd356910e76fe4c0c217
- reviewerTask: st_01a1abbc
- reviewDate: 2026-11-05

The main E2E path has credible native execution evidence, and 172 independently run tests passed. Rejection is for specific documentation inaccuracies, a required missing rendered-manual artifact, and two assertions that do not establish their claimed conditions. It is not a claim that the uploaded-file path failed or that production was modified.

The explicit report destination overrides the generic attempt-directory instruction. No eval, todo, monitor, or background-output tool was exposed; no SDK attempt-directory lookup was performed. Only this report was written as a review artifact. Source inspection and regression execution used a detached throwaway checkout at `$TMPDIR/verify-t2526`, with shared node_modules symlinked. The checkout was unchanged before being moved to Trash and pruned. The live integration worktree was read, not edited. No browser tabs were opened.

## originalIntent

The original plan makes agent creation and use understandable: create an agent, queue uploaded material, ask about that material without naming files, receive results in outputs/, and apply definition changes in a new session without sending another message. Todo 25 must explain the shipped behavior accurately in English and Korean. Todo 26 must prove the complete path against the real gateway and isolated native OMO, with only the HTTP model replaced, while preserving other test behavior and establishing the required production-home isolation evidence.

## desiredOutcome

An operator can follow the manual using labels actually present in the selected language. A developer can reproduce the scenario and trust each CHECK, the native tool evidence, the download, the session application result, and the production-home checks. The plan specifically requires a rendered manual diagram capture for IS-27 and at least 14 desktop/mobile E2E captures for todo 26.

## userOutcomeReview

The bilingual additions cover the requested editor, skills, drafts, uploads, files, outputs, definition application, identity, daily notes, conflict recovery, and tour topics. The new flow diagrams are valid, with one new diagram in each language. Most cited labels match the dictionaries. However, the English sidebar paragraph still uses a Korean label with a parenthesized translation, and both manuals omit the tour's required Next step while describing interaction with the highlighted control as the way to advance. No required manual-render screenshot was found.

For todo 26, the retained normal artifacts show three queued uploads, a filename-free user request, actual injected source paths, native read and write execution, outputs visible in the UI, a matching attachment download, and one new session per apply without an extra prompt. The failed-injection artifacts reach the intended semantic failure rather than failing at startup. The production inventory cannot establish its full advertised condition because it excludes the agents tree. The tour-suppression CHECK queries a class that production never creates.

## Blockers

### T25-B1: inaccurate tour instructions

- violatedCriterion: IS-27 / todo 25, describe the new screen and actual behavior accurately in both languages.
- evidencePointer: `docs/manual.md:358`; `docs/manual.ko.md:359`; `web/tour.js:28-35,166-171,251-268`; `web/i18n/tour.js:9,12,25`.
- Observation: The English manual says each step advances by using the highlighted part or pressing Skip. The Korean paragraph likewise describes interacting with the highlight, with Skip ending the tour. The New session step has `advance: "next"`; its real target is made inert, and the tour's Next button advances it. Skip ends the tour, not the next step. Following the English instruction can end the walkthrough prematurely; clicking the highlighted New session control cannot advance this step.
- Required correction: Explain the Next button for New session, and distinguish advancing from ending the tour in both languages. This is a prose correction, not a request for prose-pinning tests.

### T25-B2: changed English section retains a translated Korean UI label

- violatedCriterion: todo 25 UI labels must use the English dictionary in English documentation, without bracketed/parenthesized translations; the explicit review brief repeats this requirement.
- evidencePointer: `docs/manual.md:22`; `web/i18n/main.js:41`.
- Observation: The changed sidebar paragraph still identifies the engine badge by the Korean label followed by `(engine)`. The English dictionary label is `Engine`.
- Required correction: Use the actual English label in this changed paragraph. This does not request cleanup of unrelated older sections elsewhere in the manual.

### T25-B3: required rendered-manual evidence is missing

- violatedCriterion: todo 25 happy QA and IS-27 proving scenario, rendered manual diagram with `task-25-*.png` evidence.
- evidencePointer: `.omo/plans/agent-ux-ae654616.md:465-467,532`; missing `.omo/evidence/agent-ux-ae654616/task-25-*.png`; existing `.omo/evidence/agent-ux-ae654616/task-25.txt:1-232`.
- Observation: Full directory listings, including ignored files, of the integration, orchestration, and todo-25 evidence directories contain only task-25.txt for this task. That file records tests and parser results, not a rendered manual capture. The E2E screenshots show agent screens, not the manual.
- Required correction: Supply the requested capture from the real manual surface, showing the added diagram. Parser success alone does not establish the rendered result. This reviewer did not open a browser, as instructed.

### T26-B1: production-file CHECK excludes the very agent subtree under test

- violatedCriterion: todo 26 execution-before/after production new-file check; Verification strategy permits exclusions for heavy-slots/, data/, and logs/, not agents/. The review brief also requires each CHECK to assert what it claims.
- evidencePointer: `test/fixtures/agent-ux-qa.ts:25-40,244-249`; `.omo/evidence/agent-ux-ae654616/e2e/production-before.json`; `e2e/production-after.json:66643-66647`; the equivalent mutant inventories.
- Observation: `productionSnapshot()` skips `agents` entirely during recursion. Its separate agent check compares only immediate directory names. A new file under an existing agent's knowledge directory, or under an already-existing .drafts directory, is absent from both comparisons. Consequently `no production files created` can pass without examining all paths required by the plan.
- Independent evidence: `cmp -s` returned 0 for both the normal before/after pair and the mutant pair. That verifies equality of the saved inventories, not coverage of their omitted subtree. No actual production write was observed or alleged.
- Required correction: Include the agent subtree in the allowed read-only inventory and repeat the before/after evidence. Keep production data/ and logs/ excluded; do not open the production DB or change running services.

### T26-B2: tour-suppression CHECK queries a nonexistent overlay

- violatedCriterion: todo 26 startup tour suppression and the explicit review requirement that each CHECK assert its claimed condition.
- evidencePointer: `test/fixtures/agent-ux-qa.ts:105`; `web/tour.js:16-17,166-171`; `e2e/report.json:10-12`.
- Observation: The CHECK asserts absence of `.tour-overlay`, but production creates `#zgw-tour` with class `tour`. No `.tour-overlay` exists anywhere in the inspected web source. The expression therefore tests the localStorage assignment and absence of an unrelated selector, not whether the real tour is hidden. It could pass while the real tour is visible.
- Required correction: Inspect visibility/state of the actual tour root. The existing bootstrap assignment is correct; the defect is the false-confidence assertion, not evidence that the tour appeared in this run.

## Criterion and artifact matrix

| Criterion | Independent review | Result |
| --- | --- | --- |
| IS-27 bilingual coverage | Compared the complete documentation diff and both agent sections with the named production files and dictionaries. | Broad coverage delivered; T25-B1/B2 remain. |
| Apply labels | `agents.apply.now` matches Apply now and its Korean counterpart. `head.newSession.apply` at bb399e00 is Apply with new session, matching docs/manual.md:37,350. | Matches actual dictionary; see wording note below. |
| New diagram | Passed both exact added JSON bodies through the actual web/diagram.js parser. Each diff adds one flow diagram; pre-existing diagrams remain. | Pass. |
| Documentation rendering | No task-25 PNG in any of the three relevant evidence directories. | T25-B3. |
| Bilingual commit and privacy literals | Both manuals and READMEs are in afe1ba34. Scoped search found no home absolute paths or workstation account name in these four files. | Pass for this literal check; not a fresh full privacy gate. |
| IS-17 / E2E-1 inventory | First normal model request contains agent-files with alpha.txt, beta.md, gamma.csv. User prompt is the filename-free request. | Supported by raw HTTP request and native command artifacts. |
| Native read/write | native-events.json:2068-2083 records read returning Alpha: 11 with isError false; :3525-3544 records native write of outputs/summary.md, patch and isError false. | Real execution, not fake lifecycle messages. |
| Outputs and download | Both transcripts record 200, attachment disposition and exact body; inspected mobile outputs capture shows all three sources and summary output. | Supported by actual surface artifacts and fixture assertions. |
| Identity and apply | Raw commands contain five opens (main, desktop initial/replacement, mobile initial/replacement), two prompts, and no prompt after either apply. Transcripts record matching saved/applied SHA and clearing UI. | Supported; raw history payload itself was not retained separately. |
| Screenshots | All 15 exist. sips independently reports eight 1440x900 and seven 390x844 PNGs. Opened four contrasting captures. | Pass; no claim to have visually inspected all 15. |
| Injection-off failure | Mutant first request lacks agent-files; native events contain QA_NO_FILES; desktop transcript fails scripted-tools CHECK after successful uploads; report pass is false. | Intended semantic failure supported. |
| Production isolation evidence | Isolated HOME/ZGW_HOME/ZIGMINI_HOME and ephemeral ports are wired through the real harness; saved inventories match byte-for-byte. | Incomplete inventory coverage: T26-B1. |
| Shared harness preservation | Cleanup hook is optional; default cleanup paths and ownership/drain conditions remain. Existing agent-web QA only gains the explicitly requested same-origin tour bootstrap. | No weakening found in diff or reproduced dependent checks. |
| Commit attribution | git show confirms author/committer owen-ever for both commits, with the required public email and no Co-authored-by trailer. | Pass. |

## Independent execution

All commands below ran in the detached bb399e00 checkout using Bun 1.4.2. Test commands used this clean prefix, exactly preserving the real account variables:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test --
```

1. `bun test test/unit/doc-links.test.ts test/unit/diagram-web.test.ts test/unit/manual.test.ts test/unit/manual-compact.test.ts test/contract/manual.contract.test.ts`: exit 0; 83 pass, 0 fail, 146 assertions.
2. `bun test test/contract/harness-cleanup.contract.test.ts test/contract/harness-isolation.contract.test.ts test/unit/agent-control.test.ts test/unit/agent-session.test.ts test/unit/inbox-chat-question.test.ts`: exit 0; 88 pass, 0 fail, 123 assertions. Expected injected-warning messages were not test failures. Native cleanup tests proved owned process termination, preservation on archive failure, and cleanup after a pipe-read failure.
3. `bun test test/contract/agent-maintenance.contract.test.ts`: exit 0; 1 pass, 0 fail, 12 assertions. This directly exercised startInboxServer with real gateway/bridge/native sessions and verified cleanup.
4. Imported the real `parseDiagram` and submitted the two exact new diagram objects read from the documentation. Both returned valid diagrams; exit 0. No file or test was added.
5. `git diff --check` for each task commit passed. Before cleanup, `git diff --quiet bb399e00 -- <nine scoped document/fixture files>` passed and tracked status was empty.
6. `cmp -s` on each normal/mutant production before/after pair returned 0. `sips -g pixelWidth -g pixelHeight` independently verified all 15 normal capture dimensions.
7. `trash "$TMPDIR/verify-t2526"`, followed by `git worktree prune` and an absence check, completed successfully. Output: `VERIFY_T2526_CHECKOUT_TRASHED_AND_PRUNED`.

An initial combined test run was started as background handle bash_4. Its launch output was available, but no completion receipt or output-retrieval tool was exposed. One process inspection showed it was no longer active. Its result is not counted. The three captured runs above replaced that unverified result; they were not retries of a reported failing test.

## Direct remove-ai-slops and programming review

Read and applied the installed `remove-ai-slops/SKILL.md`, `programming/SKILL.md`, and `programming/references/typescript/README.md` under `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/`. Their implementation/refactoring procedures do not authorize edits in this report-only review.

- Excessive/useless tests: no unit-test proliferation in these commits. The scenario is one intentionally connected user journey, as required by todo 26. Desktop/mobile repetition observes distinct layouts. PNG ratio/dimension checks are meaningful for the required capture sizes, although their count must not be presented as 30 independent behavioral proofs.
- Deletion-only/removal-verification tests: none added. Documentation is not guarded by new prose pins.
- Tautologies and false confidence: T26-B1 and T26-B2 are direct findings. The `three uploads saved` CHECK uses literal true only after a throwing bounded wait for three done rows and the source list, so it is not unconditionally passing as a scenario. SHA comparison uses the pre-apply saved definition and the post-apply event, not a value compared to itself.
- Implementation-mirroring: the HTTP fake parses the injected inventory to choose a real read path. It does not construct the inventory or synthesize tool results. The injected-list mutation exposes that seam. The scripted summary is constant by design; it proves the write/download path, not model reasoning or reading every source file. Todo 26 explicitly asks for reading the first file, so this is not a blocker.
- Production extraction/parsing/normalization: neither task changes production implementation. The only shared test API addition is the cleanup callback needed for Trash semantics. Screenshot normalization is restricted to equal aspect ratio and followed by exact dimensions; it does not repair a malformed UI layout.
- Async behavior: the new scenario uses bounded MutationObserver/state waits, retained protocol history, and explicit teardown. No fixed sleep or test retry was introduced. Catching STEP_ERROR still fails the aggregate result; it does not turn failures green.
- Maintenance burden: a long generated Aside script has quoting complexity, but follows the existing fixture pattern and requested real-surface workflow. No alternative architecture, package, schema library, or unrelated split is required by this gate.
- Typechecking: LSP initialization failed because the workspace TypeScript 7.0.2 installation has no tsserver.js. This review did not rerun the repository typechecker; task-26.txt's typecheck claim is executor evidence only.

No separate todo-25/26 code-review report or notepad path was supplied or found in the relevant review directories. task-26.txt has an adversarial checklist but does not explicitly cover the complete remove-ai-slops/programming overfit criteria. Therefore I cannot confirm that a separate code-review report performed the same pass. This input gap is a NOTE, not an additional blocker: no todo-specific acceptance criterion requires that separate report. The direct review above is not delegated to earlier reports.

## Notes and exact evidence gaps

1. **Apply wording discrepancy in the review brief:** the requested English phrase is Apply in a new session, but the actual bb399e00 dictionary and documentation both use Apply with new session. Apply now is an exact match. This report does not falsely classify the documentation as mismatching that dictionary. If the brief intends to mandate the alternative English copy, the dictionary and documentation need a coordinated change outside a documentation-only label correction.
2. **Fresh-create preview:** desktop-01-create.png visibly says the preview is unavailable even after the fixture has filled the name and purpose. This is the worker's reported observation, independently confirmed. Per the explicit task direction it is NOTE ONLY; another worker is fixing it. This review neither investigated that worker's fix nor changed UI code.
3. **Full-suite gate:** todo 25 mentions test:all and todo 27 owns the integration-wide run. No completed test-all evidence was provided to this review, and this reviewer did not run it. The 172 passing tests above are scoped evidence, not full-plan approval.
4. **Browser/mutation reruns:** neither E2E run was repeated because this assignment forbids browser tabs and implementation edits. Normal and mutant reports, transcripts, model requests and native events were inspected instead. Raw mutant artifacts prove the missing-inventory failure; the claim that the removed invocation was the scratch tree's only source delta is recorded only in task-26.txt, because the scratch source was already trashed.
5. **Production safety:** no production database was opened and no operating process was restarted. Inventory comparison supports no additions in the recorded coverage. It cannot prove absence of changes in omitted agents paths, and path-only inventories do not prove unchanged content of existing files. The plan requests a new-file check, not an unsolicited content-integrity redesign.
6. **Manual wording scope:** the retained same-ID conflict example is not a demonstrated API-only reproduction. The plan's todo 7 explicitly uses a fixture-created second archive entry. The useful documented result (explain conflict and restore under a new ID without overwriting) agrees with src/agent/api.ts. Avoid treating the parenthetical as a tested reproduction recipe.

## Checked artifact paths

Source paths refer to the frozen bb399e00 checkout, now in Trash, not later edits to the integration branch:

- `docs/manual.md`, `docs/manual.ko.md`, `README.md`, `README.ko.md`: complete task diff, added/changed sections and diagram bodies.
- `test/fixtures/agent-ux-qa.ts`, `test/fixtures/agent-ux-model.ts`: complete files.
- `test/fixtures/agent-web-qa.ts:1-92` and its complete task diff.
- `test/contract/harness.ts:85-309`, `test/fixtures/inbox-server.ts:129-323` and their complete task diffs.
- `web/app.js:4700-4799,4990-5039,6376-6507`; `web/agents.js:520-654`; `web/tour.js:1-270`; `web/i18n/agents.js`; relevant `web/i18n/main.js` and `web/i18n/tour.js` labels; `web/diagram.js:1-100`.
- `src/agent/api.ts:1-517`; complete `host/omo-bridge/agent-control.ts`.
- `test/contract/harness-cleanup.contract.test.ts`; `test/contract/agent-maintenance.contract.test.ts`; the other test files listed in the executed commands.

Plan path under `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616/`:

- `.omo/plans/agent-ux-ae654616.md`: intent, IS-17, IS-27, Verification strategy/E2E-1, todos 25/26, success matrix and attribution rule.

Evidence under `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-int/.omo/evidence/agent-ux-ae654616/`:

- `task-25.txt`, `task-26.txt`.
- `e2e/report.json`, `e2e/desktop.txt`, `e2e/mobile.txt`, `e2e/model-requests.json` (first request and tool-result excerpts), `e2e/native-commands.json` (complete), `e2e/native-events.json` (read/write excerpts).
- `e2e/production-before.json`, `e2e/production-after.json`: inspected inventory structure and compared complete bytes.
- All 15 `e2e/*.png`: existence/dimensions checked. Visually opened `desktop-01-create.png`, `desktop-06-stale.png`, `mobile-02-drop.png`, `mobile-05-outputs.png`.
- `e2e-mutation/report.json`, `e2e-mutation/desktop.txt`, `e2e-mutation/model-requests.json` (first request), `e2e-mutation/native-events.json` and `native-commands.json` (failure/request evidence), both mutant production inventories (complete byte comparison).
- Full listings of the orchestration, integration and todo-25 evidence directories and relevant review directories. The only required missing artifact established as a blocker is the todo-25 manual-render PNG.

## AdversarialVerify JSON

```json
[
  {
    "phase": "AdversarialVerify",
    "todo": 25,
    "commit": "afe1ba34",
    "reviewedTree": "bb399e00",
    "status": "needs-fix",
    "recommendation": "REJECT",
    "blockers": [
      {
        "id": "T25-B1",
        "violatedCriterion": "IS-27 / T25-DOC-FACT",
        "observation": "Tour instructions omit the required Next step and misdescribe Skip as advancing in English.",
        "evidencePointer": "docs/manual.md:358; docs/manual.ko.md:359; web/tour.js:31,251-268"
      },
      {
        "id": "T25-B2",
        "violatedCriterion": "T25-UI-LABELS",
        "observation": "Changed English sidebar paragraph retains a Korean label plus parenthesized translation instead of Engine.",
        "evidencePointer": "docs/manual.md:22; web/i18n/main.js:41"
      },
      {
        "id": "T25-B3",
        "violatedCriterion": "IS-27 / T25-MANUAL-RENDER-QA",
        "observation": "Required rendered-manual diagram capture is absent; parser and test output are not a rendering capture.",
        "evidencePointer": ".omo/plans/agent-ux-ae654616.md:466,532; missing .omo/evidence/agent-ux-ae654616/task-25-*.png"
      }
    ]
  },
  {
    "phase": "AdversarialVerify",
    "todo": 26,
    "commit": "99d6a7f2",
    "reviewedTree": "bb399e00",
    "status": "needs-fix",
    "recommendation": "REJECT",
    "blockers": [
      {
        "id": "T26-B1",
        "violatedCriterion": "T26-PRODUCTION-NEW-FILES",
        "observation": "Production inventory excludes agents recursively, so new files under existing agents or drafts are never checked.",
        "evidencePointer": "test/fixtures/agent-ux-qa.ts:34,248-249"
      },
      {
        "id": "T26-B2",
        "violatedCriterion": "T26-CHECK-FIDELITY / TOUR-SUPPRESSION",
        "observation": "Tour suppression queries nonexistent .tour-overlay instead of the real #zgw-tour visibility.",
        "evidencePointer": "test/fixtures/agent-ux-qa.ts:105; web/tour.js:16-17,166-171"
      }
    ]
  }
]
```

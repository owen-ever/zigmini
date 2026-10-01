# Final independent gate / F2 - Confirmation inbox

recommendation: **APPROVE**
confidence: **HIGH**
codeQualityStatus: **APPROVED including fixture-readiness correction and beta.2 packaging**
reviewer: `st_01a0f46c`, `omo-native-gate-reviewer`
reviewed: 2026-09-30 UTC

blockers: []
initialRecommendation: **REJECT**, B1 only; retained below as historical evidence.

## Current decision - fixture readiness 67ff164 and beta.2 packaging

**APPROVE, HIGH confidence; blockers: [].** The bounded post-release correction and fresh beta.2 artifact satisfy the requested gate. This is the same reviewer continuing the existing gate, not a new panel. B1 remains closed. The beta.1 CI failures and all prior verdicts remain historical; approval does not erase them or claim beta.2 tag CI has already passed.

### Exact scope and checked artifacts

R remains detached at fb395f8 and locked `review:work-inbox-final`. It contains the prior B1 correction plus the exact fixture delta from `67ff1644fa6e4ebe7f6d57e4b74d5b3fa0f7efde` and the designated beta.2 release overlay. Both fixture files match commit67ff164 and A byte-for-byte. All three current release files (package.json, android/app/build.gradle.kts, android/README.md) match A. The previous six-path beta.1 overlay description below is historical, not the current status inventory.

Directly inspected: `test/fixtures/{maintenance-gateway,maintenance-server,maintenance-native}.ts`; unchanged `test/contract/maintenance-guard.contract.test.ts`; all production `admitWorkRequest` callers; `src/hub.ts:453-544`, `src/main.ts:79-95,143-152,340-382,531-563`, `src/work.ts:568-604`; `test/contract/harness.ts:82-114`; `E/final/fixture-readiness-fix.md`; `E/task-11/release-beta.2/{release-artifact-notes.md,apk-metadata.txt}`; actual standard/versioned APKs and generated BuildConfig.

| Identity | Reproduced value |
|---|---|
| maintenance-gateway.ts SHA256 | `78fb7d7e0d7d8be3f0690757e1613df41516418ce726a167bc8c99764cd90cf1` |
| maintenance-server.ts SHA256 | `9e913b0116894794d59fcfd903af8e63821f9bcb4045d482044cdd27c4315eff` |
| unchanged maintenance-guard.contract.test.ts SHA256 | `621e98ed67baaa6c150b62606aafc3992c9aa020f60a4b31b027072e62b07b39` |
| package.json SHA256 | `8345ce28efbadf6f60dc9259071383624f3f65829fb6355b8cf373a69016aea6` |
| android/app/build.gradle.kts SHA256 | `4cd5c440e84b018af3e014796580f83c86c21a09dda48158eac74baeec856658` |
| android/README.md SHA256 | `c7a41eaa19647f593607ef5ce77162288486c3bda80e599c1b3c76a2e05133a0` |

The contract file is byte-identical to fb395f8 and A: no skipped/deleted/weakened assertion. Gateway, Hub, maintenance controllers, bridge, checker and web runtime files checked remain byte-identical to fb395f8 and A. Commit67ff164 changes two fixture files and its evidence report only. This is not a production readiness change.

### Barrier and first-caller assumption - verified

1. The old public `omo.status=ready` is emitted inside `Hub.onOmoStatus` before recovery finishes (`hub.ts:453-479`). `main.ts:85-94` separately reserves admission while awaiting main recovery, work reconciliation and UI resume. Therefore the observed early `maintenance_admission_pending` is a correct product refusal, not permission to bypass the guard.
2. The wrapper imports the real Hub class, saves its original method, invokes that method with the original `this` and operation, and awaits its actual promise. The original `try { return await operation(); } finally { release(); }` completes before the wrapper emits `ZGW_MAINTENANCE_INITIAL_RECOVERY_SETTLED`. It neither substitutes the operation nor invents a response. A rejection propagates without emitting the marker.
3. The checked caller set is startup/reconnect recovery, maintenance-release recovery, internal-work HTTP, and native-route HTTP. In this **fresh fixture**, no client or observer receives the URLs until `launch(wrapper, marker)` completes; `connect()` occurs afterward. Its new data directory has no hold, work or unfinished input, and the controlled native peer does not initiate external gateway HTTP. Release callbacks require an earlier maintenance action, which has not happened. Thus no other admission can finish first during this initial setup. The flag technically selects the first returned admission; this caller ordering is what makes it the initial recovery boundary here.
4. `waitForLine` drains buffered stdout/stderr and awaits an exact sentinel with a bounded failure timeout, not polling. The process-launch/log observer is armed before fixture clients connect. The wrapper's prototype change is confined to that disposable gateway subprocess; parent/test process Hub is not patched.
5. The marker means initial recovery admission settled, not that arbitrary future activity is idle. All unchanged HTTP/bridge checks still determine actual maintenance authority. Later native restart runs while maintenance is already held; it does not reuse this startup marker as a new idle certificate. This is not a general-purpose readiness API for arbitrary persisted or concurrently driven gateways.

### Failed release history and fresh verification

Independently fetched both beta.1 CI conclusions and failed logs:

- tag run https://github.com/owen-ever/zigmini-gateway/actions/runs/36789036327
- branch run https://github.com/owen-ever/zigmini-gateway/actions/runs/36789034650

Both are **failure** at exact `8e0999400dd1dc3381e04ff21f28fbacdcbd44e9`, with 59 pass / 1 fail / 506 assertions. Both show:

```text
error: guard:409:{"error":"maintenance_admission_pending","held":false}
... test/contract/maintenance-guard.contract.test.ts:134:23
(fail) owned native restart keeps the fence and rejects old-generation release with no input replay
```

The fixture race is now corrected; those historical failures are not relabeled PASS. From R, independently ran this chain once:

```sh
A/node_modules/.bin/tsc --noEmit --project tsconfig.json --typeRoots A/node_modules/@types &&
bun test test/contract/maintenance-guard.contract.test.ts &&
git diff --check && git diff --check 67ff164^ 67ff164
```

Here A expands to the full acceptance path documented below. **Exit0; 5 pass / 0 fail / 52 assertions, 2.21s; `FIXTURE_DELTA_VALIDATION_EXIT=0`.** No sleep, polling, retry or skip was added. The affected actual gateway entrypoint ran through the new wrapper, actual HTTP/WS bridge fence and controlled native wire peer. This is not an actual OMO-native rerun, and none is claimed.

Observed assertions include auth/Origin/LAN denial, no pre-acceptance prompt, unknown readiness refusal, pending RPC and duplicate-ID refusal, plus restart under the same fence. Fresh restart generations were `a225a04d-763a-49fc-b637-dadb3d68d20a` -> `04376b09-f5a6-4c3f-b5fd-408d73bbe88d`, stale release409 and prompt count0.

LSP diagnostics on both changed fixtures again report adapter unavailable. Compiler passed; no adapter install or diagnostic suppression. Linux branch CI was independently queried: run https://github.com/owen-ever/zigmini-gateway/actions/runs/36789895763 is **completed/success** at exact67ff164. It is not beta.2 release-tag CI.

### Fresh beta.2 packaging identity

The release author changed package/Android metadata only; runtime/client implementation is unchanged. Independently hashed the actual APKs and inspected the **versioned beta.2 APK** in a read-only Docker mount using both aapt and apkanalyzer:

```sh
docker run --rm --platform linux/amd64 --memory 3584m \
  -v A/android/dist:/review:ro zigmini-android-toolchain sh -lc 'set -eu;
  /opt/android-sdk/build-tools/35.0.0/aapt dump badging /review/zigmini-0.7.0-beta.2-debug.apk;
  /opt/android-sdk/cmdline-tools/latest/bin/apkanalyzer manifest application-id /review/zigmini-0.7.0-beta.2-debug.apk;
  /opt/android-sdk/cmdline-tools/latest/bin/apkanalyzer manifest version-name /review/zigmini-0.7.0-beta.2-debug.apk;
  /opt/android-sdk/cmdline-tools/latest/bin/apkanalyzer manifest version-code /review/zigmini-0.7.0-beta.2-debug.apk'
```

Inspection exit0: **dev.zigmini.app / 0.7.0-beta.2 / code4**, min26/target36. Actual generated `A/android/app/build/generated/source/buildConfig/debug/dev/zigmini/app/BuildConfig.java:8-11` agrees. Root package and Android manifest agree.

| Actual artifact | Size / SHA256 |
|---|---|
| `A/android/dist/zigmini-0.7.0-beta.2-debug.apk` | 12,100,602 bytes; `2365e1a1f237bda172fef8b74aca013f7fdb54c6b113ad1e9afea7bf123f955f` |
| `A/android/dist/zigmini-debug.apk` | Byte-identical to the beta.2 versioned copy, same size/hash |
| Preserved `A/android/dist/zigmini-0.7.0-beta.1-debug.apk` | 12,100,602 bytes; `fde878385db0ed0a64836760e791b74b332e34bc828a615f9130fba4dce5781a` |

The beta.2 file is not the beta.1 bytes under a new name: embedded version/code and digest differ. The original beta.1 hash still identifies its preserved versioned copy; earlier references to the standard filename below describe its earlier contents. Release author records `./android/build.sh apk` exit0 in the beta.2 metadata/notes; reviewer reproduced artifact identity rather than rerunning the APK build. No unchanged Android, browser or actual-native QA was rerun or newly claimed.

### Direct remove-ai-slops / programming delta pass

Applied the already consulted skills directly to the two fixture files, unchanged contract tests, production callers and metadata delta. No additional reviewer was spawned.

- Synchronization observes a real awaited operation/finally boundary. It does not mock out admission, synthesize native state, relax guard responses or pass by elapsed time.
- No new redundant, deletion-only, tautological, implementation-mirroring or prose-pinning test. The new console token is a machine-consumed fixture signal, not a prose assertion. Existing five scenarios still execute all52 assertions.
- The16-line wrapper is a test-only observation seam required by this race; no production extraction, parsing, normalization, scheduler or new dependency. Original errors/return values and receiver are preserved. No suppression or assertion deletion.
- Caller coupling is explicit and bounded to the fresh fixture. If future setup admits another operation before recovery completes, this assumption needs revision; no hypothetical extension was added now.

### Owned-resource cleanup and current obligations

All five fresh fixture cleanup records reported removed:true/errors:0. Independently checked absent roots `zgw-maintenance-http-{eMD87k,zW62UH,cIuh33,bKF6AM,9lTmVJ}` under the OS temp directory. None of the ten recorded gateway/bridge PIDs10456,10459,10460,10464,10465,10467,10468,10470,10472,10474 or exact-root command fingerprints remained. Pipe-drain teardown covered their controlled peer. The inspection container used--rm, completed, and the subsequent toolchain container query was empty. No browser or actual-native fixture was started in this delta.

**Remaining:** parent/designated release author must integrate beta.2 manifests/artifacts, commit/tag/push the release and verify **beta.2 tag CI**, deliver the versioned APK/reports, then complete original parent-owned cleanup. Preserve both published beta and beta.1 tags/artifacts and failed-run history. This gate does not authorize production deployment, phone installation, native candidate activation, pin/auth/model/global changes, or the separate two-item continuity rollout. R remains locked for parent removal. Only these reports were edited by the reviewer.

---

## Previous B1 closure - 23d0091 (retained history)

This section and the initial full review below record earlier beta.1 snapshots. Their artifact paths, CI obligations and prior status statements are historical; the beta.2 section above is the current disposition.

**APPROVE the original confirmation-inbox pre-release gate. B1 is CLOSED; no blockers remain.** This is a bounded continuation by the same reviewer, not another panel or a re-certification of unchanged runtime work. The original complete audit and rejection remain below. This section supersedes their open-B1 statements, not their evidence limits or operational exclusions.

### Reviewed correction and provenance

- Source remains the locked, detached R at `fb395f829861f5ac55e5a07e6fecd2c0fd447872`, with the already authorized release overlay and the exact two-file B1 delta from `23d00912ee15f7ff23e7795a3deb322698295aa0`.
- Read current `R/web/decisions.d.ts:1-94`, all `R/test/unit/decisions-web.test.ts`, unchanged `R/web/decisions.js`, the reused `R/src/protocol.ts:42-102` contracts, and `E/final/typing-fix.md`.
- Byte comparison with both commit23d0091 and A matched. Comparing the test to R HEAD after deleting only its suppression line gave exact equality: no assertion, test, fixture or test count changed.
- Commit inspection and byte checks confirm no runtime JS, protocol DTO, tsconfig, release manifest or APK change from this correction. The adjacent declaration is a type-only API boundary, not a new runtime layer.

| Artifact | Independently recomputed SHA256 |
|---|---|
| `web/decisions.d.ts` | `75b333036d228395452bb506a4f45734e24fb3ae32de940664e101070f730265` |
| `test/unit/decisions-web.test.ts` | `bfc03b43968266b27b5c8a903ef3ddb9b18db5840ea843d853d36eb1aed91870` |
| `web/decisions.js` (unchanged) | `7bb821a536fcb3e7c743391b3b53e1f94cad6e644cdf7f7766188b9dc8cf2e87` |
| `tsconfig.json` (unchanged) | `37bfbecb98347c7023c02c20aaeeccbfaaa44e25591c23a85673890a95e5e43c` |

### B1 closure / direct skill-perspective delta check

**violatedCriterion previously:** F2 / no diagnostic suppressions. **Closure evidence:** `decisions-web.test.ts:3-7` now imports without a directive; `web/decisions.d.ts:1-94` supplies the real exported API and the independent compiler/test command below passes.

Applied the already consulted remove-ai-slops and programming perspectives directly to the current delta:

- All **32 runtime exports** have matching declarations; no missing or invented runtime export. Inbox/maps use protocol decision DTOs, drafts and explicit transport alternatives rather than ambient any. Mutable state is explicitly owned by the reducer; the declaration contains no `any`, `@ts-ignore` or `@ts-expect-error` escape.
- `buildRequest` accepts a discriminated argument tuple and returns the existing `DecisionAnswerRequest` union. Control modes cannot carry an old answer; resume cannot carry cancellation. No duplicate server DTO/request schema was introduced.
- HTTP interpretation is honestly structural: accepted guarantees an id; conflict/rejected guarantee only an object or null plus the checked error string. It does **not** pretend arbitrary HTTP bodies are fully parsed DecisionInfo objects. The unchanged runtime performs the corresponding checks.
- Presentation, state/update results, nullable speech lookup and label maps correspond to the existing runtime. The declaration is89 nonblank/non-line-comment lines, confined to the missing type boundary requested by B1.
- No new test was added merely to prove removal. Existing behavior assertions were preserved and executed. No deletion-only, tautological, implementation-mirroring, prose-pinning or excessive new tests; no production extraction/parsing/normalization or new dependency/runtime abstraction.
- A handwritten declaration does not make the JS implementation compiler-checked. It restores a typed consumer boundary and remains paired with actual runtime tests; it is not claimed as full JSON validation or exhaustive static proof. No B1 criterion requires expanding the unchanged JS build configuration.

This report explicitly records the same skill-perspective and overfit coverage; no new independent reviewer or source edit was used.

### Fresh bounded verification

From R, one chained run:

```sh
/Users/janos/Developer/zigmini-gateway-wt/work-routing-confirmation-inbox-acceptance/node_modules/.bin/tsc --noEmit --project tsconfig.json --typeRoots /Users/janos/Developer/zigmini-gateway-wt/work-routing-confirmation-inbox-acceptance/node_modules/@types
bun test test/unit/decisions-web.test.ts
git diff --check
git diff --check 23d0091^ 23d0091
```

Executed with `&&`: **exit0**, **16 pass / 0 fail / 99 assertions**, 6ms; final sentinel `B1_DELTA_VALIDATION_EXIT=0`. No skip, retry or suppression. Diagnostics requested on both changed files again reported the missing LSP adapter; that remains unavailable, not passed. No installation was performed.

`gh run view 36787564283 --repo owen-ever/zigmini-gateway --json headSha,status,conclusion,url` independently returned **completed / success** for exact `23d00912ee15f7ff23e7795a3deb322698295aa0`:
https://github.com/owen-ever/zigmini-gateway/actions/runs/36787564283

The parent's real TS7016 RED is retained at `P:1797` (exit1; missing declaration and implicit any), with monitor/bash association at `P:1794`. The intermediate declaration failure and parent GREEN are retained in typing-fix.md with bash170/bash172 references; the current passing result above is the reviewer's own reproduction, not reliance on that prose. The initial failed old-TypeScript-API probe below remains historical and is not recast as a successful reproduction.

No native/Android/browser rerun or bundle build was needed for this non-runtime declaration/import change. The earlier 420-test,22-E2E, build and manual surface evidence remains applicable, not newly rerun.

### Evidence-note corrections independently confirmed

- `E/final/manual.md:66` now says A5 **17/17**; actual `offline-state-qa.json` has17 assertions, all true.
- `E/final/traces/source-hashes.txt:80` now matches actual unchanged `task20-1440x900.png`: `0e67f0d4d7ea4a66c136767b5e203af6a07bfe84429394d47f3b12d3fc1fc754`.
- Actual APK remains12,100,602 bytes, SHA256 `fde878385db0ed0a64836760e791b74b332e34bc828a615f9130fba4dce5781a`. No rebuild or installation is claimed.
- Original partial browser timeout/reused-evidence and physical-device limitations remain unchanged. The count/hash notes are corrected, not retroactively erased from the initial review.

### Current outcome, obligations and cleanup

F1 acceptance evidence is supported; F2 now passes; F3 remains supported with its recorded limits. Task11 technical/artifact acceptance is supported. Release commit/tag/push/that-tag CI, final artifact delivery and original parent-owned cleanup remain **post-gate obligations**, not completed actions. CI for the typing increment is not CI for a future release tag. Preserve original32 identities and the separate two-item continuity follow-up; no todo was mutated.

No reviewer-owned server, browser, native process, container or temporary root was created by this delta review. Only report files are edited. R remains locked; no production/native/vendor/auth/model/pin/deployment/device action is authorized by APPROVE.

---

## Initial decision - REJECT, superseded only by the B1 closure above

The remaining full audit is the initial review record at fb395f8 plus release overlay. Its open-B1, count-typo and stale-PNG-hash statements describe that earlier snapshot. They are preserved for audit history; the current disposition is APPROVE with blockers=[] above.

The functional implementation, Task11 maintenance behavior and prepared APK are supported by direct source review, fresh execution and inspected artifacts. **One final-gate blocker remains: a diagnostic suppression in the newly added web test violates the assignment's explicit no-suppressions requirement.** No runtime test failed in this review. The rejection is not a demand for deployment, an architecture rewrite, a physical-device test, or a new feature.

This is one combined review after the designated F3 QA. `compliance.md` contains the F1 Tasks1-20 / IS-1..7 matrix, exact original 32 todo identities, evidence aliases and pending obligations. It is not a second panel verdict.

## Initial blocker history - B1 now CLOSED

### B1 - Browser test suppresses its JS import diagnostic

- **violatedCriterion:** `F2` / explicit final-gate constraint: meaningful tests with no diagnostic suppressions; programming skill's no `@ts-expect-error` rule.
- **evidencePointer:** `R/test/unit/decisions-web.test.ts:3-8`, especially line 7; `git diff d411950 -- test/unit/decisions-web.test.ts` shows this is a new file introduced by `8beccab`. `R/tsconfig.json:14-16` includes tests but does not enable JS checking. Prior `C/.omo/evidence/work-routing-confirmation-inbox-task-8-state-fix-code-review.md`, LOW L1, independently identifies the same import escape.
- **Observation:** `// @ts-expect-error plain browser module without type declarations` suppresses the import diagnostic for `../../web/decisions.js`. Consequently the successful compiler run is not static verification of the imported browser API. The source contradicts the final brief's no-suppression assertion. This is inherited from the web increment, not introduced by Task11; the earlier bounded web gate recorded it as a NOTE, not a fix. The present whole-plan gate explicitly asks for no suppressions.
- **Minimal fix:** provide a real typed boundary for the browser exports used by this test, then remove the suppression. Preserve all behavior assertions. Do not replace it with ambient `any`, an ignored/excluded test, relaxed compiler checks, or another suppression.
- **Verification needed:** project typecheck plus `bun test test/unit/decisions-web.test.ts`, once reliably. If production JS changes, also exercise the affected browser surface; a declaration-only correction does not require repeating native/Android runs.

No other blocking finding is asserted. Notes below are not silently promoted into requirements.

## originalIntent

One main assistant should remain responsive while independent native OMO workers execute long work. Commands, ownership and results must persist without double execution after ambiguous delivery. Unresolved questions must remain in a global inbox after expiry/restart; web and Android must apply one answer with visible submission/delivery state. Approval needs explicit persisted choice plus matching actual-source native receipt. The user also wants an installable artifact and safe maintenance.

The latest continuity instruction controls: active/uncertain parents remain unchanged, native automatic compaction owns continuity, manual rotation cannot bypass readiness, and only proven idle retirement is allowed. No new scheduler/executor or native continuity patch is authorized. The separately approved Task7 runtime modification is confined to its isolated candidate.

## desiredOutcome / userOutcomeReview

**Behavior demonstrated; final quality closure not yet satisfied.** Fresh installed-runtime unit/contracts passed 420 tests with 2,341 assertions. Fresh candidate E2E passed 22 tests with 412 assertions. Actual main responsiveness under a held worker, ordered followups, expired permission replacement, HTTP CAS, native-source receipts, same-owner gateway recovery, conservative native-host loss and maintenance restart are all exercised through real surfaces. The APK independently reports `dev.zigmini.app`, `0.7.0-beta.1`, code 3 and the supplied hash.

This does not mean the operational installation now supports the isolated candidate's additional receipt contract. It does not mean a release tag was published, nightly auto-apply restored, the protected production parent changed, or a phone installation occurred.

## Reviewed roots and exact snapshot

Abbreviations match `compliance.md`:

- `R`: `/Users/janos/Developer/zigmini-gateway-wt/work-inbox-final-review` - source of truth.
- `A`: `/Users/janos/Developer/zigmini-gateway-wt/work-routing-confirmation-inbox-acceptance` - external artifacts/compiler only.
- `F`, `I`, `C`: sibling `work-routing-confirmation-inbox-{foundation,integration,clients}` trees - historical evidence only.
- `E`: `A/.omo/evidence/work-routing-confirmation-inbox`.
- `P`: `/Users/janos/.zigmini-gateway/omo-agent/sessions/zgw-main-20260930T115358Z.jsonl` - read-only parent command/todo evidence.
- `U`: `/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/pi-bash-d566110e5e4bd4af.log` - tool-retained fresh installed test transcript.
- `Q`: `/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/pi-bash-b9a16ee4b460ad31.log` - tool-retained fresh candidate transcript.

R and A are at `fb395f829861f5ac55e5a07e6fecd2c0fd447872`. R remains detached and locked `review:work-inbox-final`. All six designated release overlay files match byte-for-byte. R's android-build.log is ignored, so five paths appear in short status while A has all six staged. Intentional overlay dirtiness is not a defect.

SDK status was evaluated with the requested import and `agentToolkit.status()` via `bun -e`. Result: `ULW_LOOP_PLAN_MISSING`, no currentAttemptDir. No plan was bootstrapped. The task-specific requested `final/review.md` is the canonical gate artifact, paired with `final/compliance.md`; no additional generic report/panel is created.

Notepad context consulted: `E/task-11/maintenance-guard/journal.md`; earlier recovery logs, Task7 races/provenance report and client correction reports. No standalone final notepad was supplied, and none is invented.

## Fresh execution and artifact reproduction

Commands ran on darwin/arm64 using Bun 1.4.2. There were no source edits, test skips, retry-until-green runs, new agents, native/vendor modifications, auth/model/pin changes, production operations or device actions.

| Check | Exact execution / result |
|---|---|
| Installed unchanged native suite | From R: `ZGW_OMO_BIN=/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/.bin/omo ZGW_TEST_EVIDENCE_DIR=E/final/gate-native bun test test/unit test/contract`. Exit 0, **420 pass / 0 fail / 2341 assertions**, 36 files, 249.88s. No skipped test. U:547-550. |
| Candidate E2E | From R: `ZGW_OMO_BIN=I/.omo/runtime/omo-5.0.1-task7/node_modules/.bin/omo ZGW_TEST_EVIDENCE_DIR=E/final/gate-candidate bun test test/e2e/work-inbox.test.ts`. Exit 0, **22 pass / 0 fail / 412 assertions**, 215.27s. Q:49-52. Imports execute the real contract/runtime cases; they are not skipped. |
| Compiler | `A/node_modules/.bin/tsc --noEmit --project tsconfig.json --typeRoots A/node_modules/@types`, cwd R. Exit 0 using existing TypeScript 7.0.2. B1 limits what this establishes for imported JS. No dependency install or source symlink. |
| Bundles | `bun build src/main.ts --target=bun --outfile=/dev/null`; same for `host/omo-bridge/bridge.ts` and `host/omo-check/check.ts`. All exit 0; 18/3/2 modules, 0.29 MB / 24.80 KB / 15.27 KB. |
| Diff validation | `git diff --check d411950`, cwd R: exit 0. |
| LSP | Direct diagnostics on `src/maintenance.ts`: adapter unavailable (`typescript-language-server` not installed). Not a successful LSP result; no install authorized. Compiler covers included TS files. |
| Actual APK | Fresh host SHA256/size plus Docker `aapt dump badging` on read-only mounted `A/android/dist/zigmini-debug.apk`: exit 0, package `dev.zigmini.app`, versionName `0.7.0-beta.1`, versionCode `3`, min26/target36. 12,100,602 bytes; SHA256 `fde878385db0ed0a64836760e791b74b332e34bc828a615f9130fba4dce5781a`. |
| APK inspector | `docker run --rm --platform linux/amd64 --memory 3584m -v A/android/dist:/review:ro zigmini-android-toolchain /opt/android-sdk/build-tools/35.0.0/aapt dump badging /review/zigmini-debug.apk`. Completed; no install/emulator/host JDK or SDK. |
| Built image | `docker image inspect zigmini-gateway:work-inbox-qa`: image ID `sha256:9687d18c09680c483059bf90c603c3d0147e4d0178f5f48e3340215320fba93f`, created 2026-09-30T21:50:32.186981845Z, matches parent chain. Not rebuilt by this reviewer. |
| Remote CI | `gh run view 36783664506 --repo owen-ever/zigmini-gateway --json headSha,status,conclusion,url`: completed/success, exact fb395f8 HEAD. This is NOT CI for a future release commit/tag. |
| Runtime integrity boundary | Recomputed every non-null input in `test/runtime/omo-5.0.1-task7.json`: all **16 base** file hashes and **17 candidate** file hashes match. No claim of a complete vendor-tree audit beyond this manifest. |

The fresh installed run includes the strengthened maintenance case, so 420 = parent's earlier 419 plus that additional case. I did not retroactively call the earlier 419-test chain a 420-test run. Parent's chain result was found at `P:1622`: 419/2324, 22/412, Android7/0skip, Docker export and `TASK11_FINAL_CHAIN_EXIT=0`.

An optional in-memory unsuppressed-diagnostic probe failed BEFORE compilation because it assumed the old TypeScript `lib/typescript.js` API path; installed 7.0.2 uses a different API layout. No source was written. I do not claim an unsuppressed compiler error code from that failed probe. B1 is established by the actual directive, new-file diff and prior independent code review, not by that failed command.

## Direct maintenance and continuity audit

Read the complete new `src/maintenance.ts`, bridge maintenance state machine, bridge source, checker, new unit/contract tests, relevant Hub/main admission diff and callers.

1. **Admission before proof:** Hub holds synchronously before bridge checking. Work, decision HTTP, text/action/interrupt/rotate, voice, model/command opens, summary worker ingress, reconnect recovery and wakes have gateway guards. Bridge rejects normal mutating RPC for every frontend, including unidentified observers, while allowing only readiness reads. `src/main.ts:375-382` reserves native routes before parsing bodies.
2. **Positive full ownership:** `nativeMaintenanceBlocker` requires protocol capability, worker-inclusive registry, unique handles/paths, durable identity, current gateway ownership, initialized task readiness and explicitly idle state. Unknown worker, paused/unfinished goal, todo, wake, unresolved tool or pending question cannot become idle. `task-control.ts:50-100,149-176` supplies conservative readiness; no native continuity patch was added.
3. **Lease lifecycle:** acquire/checking/held/begin/mutating/release is bound to ID/epoch/generation. No timer clears a hold. Persisted malformed or prior-epoch holds remain fenced; stale release cannot unlock a newer generation. Restart duplicate step is idempotent, and a rolled-back generation cannot be restarted by an old step. Checker never rolls back after attempting release, including a lost reply.
4. **Transport accounting:** per-ID counters preserve duplicate outstanding RPC IDs; partial output, queued writes, unknown writes and unreceived private UI writes block acquisition. Readiness/auth are not confused with synthetic native receipt. Existing large-frame/private UI retention remains intact. Fresh cases accepted 12,606,321-byte history and 9,437,184-byte client command, while subsequent backlog overload failed explicitly.
5. **Real native positive control:** fresh `U:446-447` acquired/cancelled, refused observer prompt, began/restarted under fence, observed gateway disconnect/reconnect, verified old PID 75162 gone, released, and sent one fresh input. Durable UUID `01a0f468-1691-7ebb-b6b8-7a152a590daa` and canonical session path survived; exactly **3** gateway prompt writes. Raw archive: `E/final/gate-native/zgw-contract-pZlJcs/`.
6. **Failures are conservative:** new tests exercise old/malformed/denied capability, active/unknown registry, pending pre-fence RPC, duplicate IDs, restart failure, persisted stale epoch, wrong owner/generation, rollback and lost release reply. Controlled-wire HTTP tests are not described as native runtime proof; the real installed-native case supplies that separate authority.
7. **Latest retirement override:** fresh E2E refuses active-main rotation, rotates only an idle unrelated conversation, preserves worker through gateway restart and does not resend accepted commands. Native auto-compaction normal/failure/cancellation ownership cases pass in installed contracts. No cross-parent goal/todo transfer is introduced.

Privileged OS/direct private Unix administration is outside the normal-ingress promise. A bridge-process crash leaves an unreleasable prior-epoch hold requiring ownership-safe administration; this is not automatic recovery or live-cutover approval. Only the parent may unlock/remove the reviewtree.

## Command, decision and permission audit

- Store immediate transactions own work/request-key/sequence allocation, decision revision/submission CAS, answer route plus followup creation, replacement linkage, required-decision completion gating and publication. `src/store.ts:887-984,1053-1152,1395-1427,1505-1551` were read directly. A command receipt is reconciled before completion checks in the same transaction.
- WorkRouter serializes only to ACK/timeout, uses durable envelopes for positive receipt reconciliation, and does not equate an empty queue, disconnect or ended turn with failure/completion. Per-work bindings and generation checks survive asynchronous reads. Native worker tools cannot publish another work's result or gain main's control roles.
- DecisionService commits the selected route before external transmission. Timeout/cancel keeps unresolved state; it does not switch a live attempt to an automatic followup. Changed options, incomplete groups, comment-only submissions, stale/foreign source and terminal work are guarded.
- Permission delivery requires the persisted explicit choice and later matching scope/path/request/session/correlation receipt with `source:user`. Deny+reject is a negative answer; missing intent, cancellation, Allow+reject and uncorrelated receipt remain unresolved. Report-born permission cannot fabricate authority. Replacement links are explicit and scoped, not matched by title or next arrival.
- Internal work/maintenance endpoints retain token/trusted-listener/Origin checks; LAN maintenance404 and unauthorized/Origin failures were freshly executed. Device revocation, legacy live cards and chat/memo regressions remain covered. Auth/model control and compat pin files were unchanged from the baseline; package diff changes version only, no added dependency.

Representative real scenarios: (a) held admitted worker while main answers; (b) expired permission -> new explicit approval -> linked replacement -> completion; (c) concurrent real HTTP CAS200/409; (d) same native UUID through maintenance restart. Edges additionally cover uncertain ACK, stale completion, backfill rollback, partial/comment-only answer, submitted-before/after-timeout, native host death, old-generation release, duplicate RPC IDs, private UI replay and oversized transport frames. Counts alone were not used as approval.

## F3 and release evidence audit

### What the manual report actually proves

- `final/traces/final-qa.json` has **20** completed true assertions. `web-run.log` records an earlier ENOENT trace-path failure and a later CDP `Runtime.callFunctionOn` timeout. Only assertions completed before the later grouped-question timeout count. Neither invocation is called a clean full PASS.
- `offline-state-qa.json` contains **17** passing state/reconnect assertions, not 16 as one A5 description says. Real sent request/answer frames and independent before/after chat rows support conflict reconfirmation, shared locks, no offline history send, exact-report lookup ownership and reconnect.
- `task20-qa.json` has **10** passing assertions and empty errors. Raw actual-native journals independently corroborate its three Allow once choices. Main journal `zgw-contract-uY2hk4/sessions/zgw-main.jsonl:18-20,28-30` matches permission request/session/correlation and publish seq47. Worker journal lines14-17 matches its distinct request, native receipt and completed report. Completion seq50 names47; TTS body equals the actual published text, and ordinary speech selects itself. No synthetic completion frame is credited.
- Retained grouped-answer and worker-replacement browser cases are historical, not fresh. The replacement's `sourceSha=fac535e...` names **src/work.ts**, whose current hash matches; it is not a hash of web/app.js. Current web hashes match the retained final web gate. Fresh native replacement tests also passed. Later driver over-waits/errors are excluded, rather than treating a partial run as wholly successful.
- Current app XML independently parses to **36** tests: 6 AppModel +25 Screens +2 Attachments +3 Reminder, all failures/errors/skips zero. Current live XML has one JUnit test containing seven named actual GatewayApi/GatewaySocket scenarios, skipped0. The ordinary core 37-pass + one missing-live-env skip is retained build evidence; the later live target replaced its core XML directory. The separate live run prevents a skip-only acceptance claim.
- I independently opened desktop/mobile, Android expired/conflict and actual report-result screenshots. Designated F3 QA's own artifact audit lists all20 Compose images it opened. I do not claim to have opened all20 myself or to have run a physical phone, TalkBack, IME, microphone or audible synthesis test.

### Hash discrepancy - NOTE, not a behavioral blocker

Every listed current source/APK/Android image/prior trace hash checked from `final/traces/source-hashes.txt` matched except `final/screenshots/task20-1440x900.png`:

- recorded: `62f1aa7924f78be7c02b78914b43c3ebae1bbf48f168f89a9b8faef8dfeba9d6`
- actual: `0e67f0d4d7ea4a66c136767b5e203af6a07bfe84429394d47f3b12d3fc1fc754`

The actual opened PNG shows `ZGW_PUBLISHED_1a4859ec-a472-4985-91a8-6a12c8f4c643` and `ORDINARY_USER_SPEECH`, matching the successful raw trace/native journals. Exact TTS proof does not depend on that stale image hash. Parent/QA should correct the evidence table; the existing screenshot and raw proof satisfy the requested artifact/behavior rather than being missing.

### Packaging evidence

`task-11/container-smoke.json:1-19` records the built real image: health/inbox200, resume200 persisted submitted (NOT delivered), identical retry200, stale conflict409, nativeDeliveryClaimed=false. Container log confirms native URL was deliberately offline. Image ID matches the independently located parent chain. This is packaging/durable acceptance evidence, not proof of native execution from seeds. The APK was freshly hashed and inspected, with no installation. Releaseworker notes correctly keep manifest/release commit/tag/push/that-tag CI pending.

## Direct remove-ai-slops / programming review

Loaded and read installed OMO5.0.1 `remove-ai-slops/SKILL.md`, `programming/SKILL.md`, and `programming/references/typescript/README.md`. Applied the perspectives to the actual diff, important production state/authority seams, current browser/Android state and tests, not merely to report checklists. No fixes/refactors were permitted.

| Perspective | Direct finding |
|---|---|
| Excessive/useless tests | New tests generally distinguish a named behavior: CAS, independently supplied identities, receipt outcomes, persistence rollback, blocked admission or exact event ordering. Full E2E imports existing native scenarios instead of copying their bodies. The suite is broad but no requirement-linked useless-test blocker was established. |
| Deletion-only / tests merely verifying a requested removal | No new grep/source-removal test was found. No-rotation/no-replay cases assert surviving identity, counts and explicit input behavior. Required teardown absence checks test the promised cleanup outcome, not deleted source names. |
| Tautologies | NOTE: `expect(server.mainPath).toBe(sourceSessionPath)` in `test/e2e/work-inbox.test.ts:185,201` compares an immutable fixture property, not live Store ownership. It is not used here as ownership proof; real refused/rotated events, native registry and raw wire provide that proof. No complete scenario depends solely on that equality. |
| Implementation-mirroring / over-mocking | Store tests use real SQLite and fault triggers. Native delivery tests use actual runtime, independent outgoing choice and journal receipt. Controlled maintenance wire peers are bounded transport/admission tests; real installed-native case is separate. Checker mocks replace external package/test commands and operational clock, while running the real CLI and HTTP fence state machine. They do not prove candidate suites themselves passed. |
| Prose pins | No introduced prompt/document wording pin was found in the inspected behavioral coverage. Permission choice values, error codes, envelope tokens and fake-model sentinels are machine-consumed contract values. UI text locators are not prompt prose tests. |
| Type suppression | **B1.** New web test import suppresses its diagnostic. Other existing casts, non-null assertions and loosely typed external records are maintenance notes; compiler success is not overstated. |
| Unnecessary extraction | New maintenance module is shared by actual gateway, bridge and checker; bridge state machine has an actual durable ownership responsibility. Browser/Android pure state supports real rendering/transport and tests. No speculative scheduler or parser framework was introduced. |
| Parsing / normalization | UUID, route/payload, cursor, native evidence and persisted-lease parsing are at actual external/storage boundaries. Browser displayed-card normalization serves revision-safe legacy/chat binding. Repeated whole-decision/history scans and schema-shaped casts are debt, not a proven criterion failure under the demonstrated single-user workload. |
| Errors / defensiveness | Unknown acquisition/receipt/owner/release paths stay explicit or conservatively held. Broad boundary catches and string-coded errors remain existing-style debt. The new maintenance controller does not turn lost authority into idle. No test failure was swallowed in fresh runs. |
| Async determinism / resources | New reviewed scenarios subscribe to exact events/latches before actions, with bounded failure limits. Checker tests acknowledge their fake operational timer rather than sleeping to pass. Expiry deadlines and the actual operational minute interval are time behavior, not arbitrary test sleeps. Real fixture teardown ran and was audited. |
| Size / complexity | Measured nonblank/non-line-comment lines: Hub1712, Store1533, Work578, Decisions468, bridge413, checker260, browser decisions335, Kotlin decisions446; new maintenance175 and bridge maintenance86. Oversized modules and long integrated scenarios are maintenance burden. No unrelated extraction is authorized, and size alone is not substituted for a stated outcome failure. |
| Scope / dependencies / security | No React/new UI library, queue/DB service, native continuity patch, pin/auth/model change or production deployment. Candidate patch/manifest retained only as explicitly approved isolated validation artifact. Missing readiness fails closed instead of forcing active-parent replacement. |

### Code-review report perspective coverage

The inspected Task7 provenance, web state-fix and Android pass2 reports explicitly discuss skill perspectives; the Task10 gate also contains a direct category table. The web report explicitly records the same typing escape (L1). Older client reports do **not** enumerate every excessive/useless/deletion-only/tautological/implementation-mirroring/normalization category; their coverage cannot replace this direct pass. No separate final code-review report was supplied: this task expressly combines F1 and F2 under one reviewer, and this `review.md` is that report with explicit complete category coverage. No extra review panel is implied.

## Cleanup and source preservation

- Existing fixtures retained their raw native journals and gateway wire archives in `E/final/gate-native` and `E/final/gate-candidate`, then stopped their own runtime trees.
- Independently collected **49** owned native/gateway/transport/maintenance roots from the fresh logs; all were absent after completion. The existing `owned-processes.py` read-only audit returned no remaining process for all44 supported `zgw-contract*` / `zgw-inbox-server*` roots.
- That helper correctly rejected the five `zgw-maintenance-http-*` roots as outside its allowlist. This was NOT treated as a successful process check. A separate `ps -axo pid,ppid,command` check then found none of their ten recorded gateway/bridge PIDs or exact maintenance-root command fingerprints; all five root paths were absent. Fresh fixture logs had `errors:0` and awaited exits/pipe drains.
- Native installed positive-control old PID was asserted gone by the test. All fresh test commands ended with exit0. No reviewer browser/profile was created. The read-only APK inspection container used `--rm` and completed; the toolchain running-container query was empty before inspection.
- R's final short status still contains only the intentional release overlay; no product/test file was changed. Parent owns the lock and eventual worktree removal. No cleanup of peer evidence, candidate runtime, production parent or unrelated temp root was performed.

The reviewer authored only these two report documents; execution-generated fixture archives and automatic tool transcripts are retained evidence, not implementation edits.

## Checked artifact paths

In addition to every explicit path above:

- R: `AGENTS.md`, `.omo/plans/work-routing-confirmation-inbox.md`, `package.json`, `tsconfig.json`, `README.md`, `android/README.md`, `docs/task-routing-design.md`; root main `.omo/boulder.json` read-only.
- Production: complete `src/{maintenance,work,decisions}.ts`, `host/omo-bridge/{bridge,maintenance,task-control}.ts`, `host/omo-check/check.ts`, relevant changed/current `src/{hub,main,store}.ts` sections/callers, complete `web/decisions.js`, relevant Android `core/Decisions.kt` and `app/AppModel.kt` state/submit/report seams.
- Tests: complete new maintenance unit/CLI/HTTP/native cases, `test/fixtures/maintenance-server.ts`, `test/e2e/work-inbox.test.ts`, `test/unit/decisions-web.test.ts`; relevant current Store/decision/Hub/work test names and assertions, runtime README/patch manifest, harness/native ownership and transport execution artifacts.
- Historical: F task1 capabilities, task2 store.log, task3 decisions.log, task4 corrected scopes.log, task12 verification.json, task13 verification.json/canary session/exit/diffs, task14 full-contract.log; I task5 routing.log and task6 recovery.log; R task7 races.json/provenance code review; C web code review/final delta gate and Android pass2 code review.
- Current acceptance: task10 combined-policy gate; task11 parent acceptance, guard verification/journal, release notes, apk metadata/android-build.log/container-smoke.{json,log}; final manual, source hashes, core/state/actual-native/prior browser JSON, run log, actual native journals, selected images; current app/live JUnit XML; actual APK.

Not every line of the 23k-line branch diff was independently re-executed or reread. Review concentrated on each requested behavioral/authority boundary and used current full suites plus retained lineage; there is no claim of formal exhaustive correctness.

## Initial gaps and post-gate obligations (historical snapshot)

1. Correct B1 before final gate approval; focused verification described above. No failing test was hidden by this review.
2. LSP unavailable. The failed optional old-API diagnostic probe provides no additional compiler result. Project compiler passed under the current configuration.
3. F3 partial-run failures, one count typo and one stale screenshot hash are explicitly bounded above. Reused UI evidence is historical, not new execution. No physical-device/audible-quality claim.
4. Android full rebuild and Docker build/smoke are inspected executor evidence, not reviewer reruns. Actual APK identity and image existence were freshly reproduced; parent chain output and current app/live XML support build/test claims.
5. Release manifest commit/tag/push and that tag's CI intentionally follow this pre-release gate. The existing fb395f8 CI run is success. Published v0.7.0-beta remains outside any rewrite authority.
6. Final APK delivery, original worktree cleanup and parent todo reconciliation remain pending. F1 report creation and supported F3 evidence are not silently converted into 32/32 completed.
7. Separate continuity follow-up has two items, not three. Its operational rollout, protected production parent, nightly argument restoration and any candidate activation remain outside this original32 gate. No full-inbox deployment is authorized.

**Initial disposition: REJECT on B1 only (now superseded by APPROVE above).** Preserve successful behavior evidence and all original todo identities; make the narrow typing correction, verify it, and then complete the authorized release/final-delivery obligations without changing operational scope.

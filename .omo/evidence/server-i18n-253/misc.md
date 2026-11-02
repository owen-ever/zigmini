# server-i18n-253 misc: handoff

## 1. Translated texts (file:line -> English)

- src/main.ts:776 consent route (non-trusted caller) -> "Permission consent is only accepted on the Mac"
- src/manual.ts:12,32 -> "lang must be ko or en."
- src/manual.ts:13,35 -> "This installation has no manual file. Update the gateway."
- src/question-notifications.ts:4,41 default title -> "An answer is needed"
- src/engine/schema-guard.ts:21,221 NOTICE_TITLE (now a Text; `pendingNotice` calls say) -> "Engine schema conflict: the bridge was stopped"
- src/engine/schema-guard.ts:23-29,140 `tooNewMessage` (stored in schema-guard.json, made when the refusal is recorded) -> "The shared folder schema is {schema}, which this gateway engine cannot read (global OMO installed now: {version}; who raised the schema was not checked). Get a matching version with `zigmini update`, or use an agent folder only for this gateway (`zigmini setup --agent-dir`)"; version fallback -> "version unknown"
- src/repo-security-setting.ts:13 en text now ends with `Turn on "Output check" to scan.` (English label of settings.security.repo.title in web/i18n/main.js:411); ko text unchanged
- src/security-check.ts:73-84 `KIND_LABELS` is now a Text record: Private key / Token / API key / Password / auth / cookie value / Home folder path / Internal IP / host / Email address / Phone number / Device identifier / Other security value. Labels are made with say() when a finding is counted (kind ids unchanged)
- src/security-check.ts:85,165 finding count -> "{label}: {count}" (ko keeps "{label} {count}건")
- src/security-check.ts:86,169 hold message -> "The security check held this message and did not send it to the engine: {summary}."
- src/store.ts:18,2619 -> "Untitled question"
- src/persona/files.ts:25,164 clone suffix -> " copy" (ko " 사본")

## 2. Left untranslated

- src/app-download.ts:22 `INSTALL_HINT`: no reader in src sends it to an HTTP reply (only tests read it; the web page has its own text in web/i18n/app-download.js). `APK_INSTALL_HINT` (src/cli/pair.ts:18) is terminal CLI output and pair.ts is outside my scope.
- src/engine/schema-guard.ts log lines (`schema guard: ...`), `attemptRefusal`, `globalEngineWarning`, `updateSchemaNotice`: logs and terminal/update CLI output (design rules 3 and 4). Note: log lines embed `check.message`, which now follows the UI language.
- Comments, error codes, kind ids, SCAN_DISABLED_EXIT: machine values.

## 3. Tests

Added:
- test/unit/misc-text.guards.ts: 8 guards (GUARDS + MUTATION_REGIONS + load), each checks both languages.
- test/unit/misc-text.test.ts: runs the guards.
- test/mutation/misc-text.test.ts: copy of the server-text mutation test.
- All 8 new tests are mutation-guard tests.

Updated to the English default (they asserted Korean text): test/unit/schema-guard.guards.ts, security-check.guards.ts, security-check.backend.guards.ts (label), persona-files.guards.ts, decision-store.test.ts.

Commands (env -i clean env):
- `bun test test/unit/misc-text.test.ts test/unit/manual.test.ts test/unit/manual-compact.test.ts test/unit/question-notifications.test.ts test/unit/schema-guard.test.ts test/unit/security-check.test.ts test/unit/security-check.backend.test.ts test/unit/persona-files.test.ts test/unit/decision-store.test.ts test/unit/formal-verification.test.ts test/unit/app-download.test.ts` -> 241 pass, 0 fail, 11 files.

## 4. Mutation

- Final run: seed 947597930, killed 8/8, 0 survivors, 18 candidates, EQUIVALENT empty.
- Evidence: .omo/evidence/mutation/2026-11-01T110816.556Z-misc-text-seed947597930.json
- Earlier runs (seeds 1792077743, 457874965, 1471284359, 1337419392, 709545095) had survivors because my regions were too wide or my guards missed a case (real title kept, `-h`, enabled setting). I narrowed the regions and added those assertions; no EQUIVALENT entries were used. Their evidence files stay in the same folder.

## 5. tsc

`bunx tsc --noEmit`: no error in my files. Errors remain only in other workers' files (update-helper.guards.ts, usage-command.test.ts, web-i18n-c.test.ts).

## 6. Other areas must change

- test/contract/persona-api.contract.test.ts:90 expects "Coach 사본"; the clone name is now "Coach copy" by default (set the server language to ko for the old text).
- `KIND_LABELS` in src/security-check.ts is now `Record<string, Text>`; any reader of it outside my scope must use say() (none found in src or test besides the backend guard I updated).
- Stored schema-guard.json message keeps the language it was made in (design rule 7).

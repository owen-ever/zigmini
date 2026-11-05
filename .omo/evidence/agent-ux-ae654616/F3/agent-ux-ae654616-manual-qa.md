# F3 manualQa

Commit: `d2c14363`. Overall: **FAIL** due to V1 and V2 visual defects; requested functional scenarios passed. Executed 2026-11-05 using rank-1 Aside CLI on isolated loopback origins, never the production tab. The caller's evidence directory is used because no JS eval tool was exposed to read toolkit status.

Invocation aliases I1 and I2 expand to the full clean-environment `bun run heavy test -- ...` commands in `F3-qa.txt`. Both startInboxServer fixtures use a temp home, free port and fake HTTP model. Every browser action, selected surface and tab ID is in the referenced action log. No HTTP-specific acceptance verdict is inferred from CLI output: download data and native protocol observations supplement the real browser flows.

## surfaceEvidence

| scenario id | criterion reference | surface | exact invocation | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S01 | IS-23 | Browser 1440x900 and 390x844 | I2 -> `aside repl`; clear `zgw.tour.done` on owned isolated tab, navigate app, fill `#input`, press Enter on `#conv-list li`, press Enter on `.tour-next`, click `#toggle-inbox`, `#toggle-agents`, `#pe-new`, `#toggle-settings` | PASS functional seven-step completion and keyboard use | A01, A02, A03 |
| S02 | IS-1, IS-3, IS-4 | Create editor, both sizes | I2 -> click `#toggle-agents`, `#pe-new`; inspect `#pe-field-schema`, `.pe-label`, `#pe-field-tools-bash`, `#pe-field-tools-eval` and associated help | PASS | A01, A02, A04 |
| S03 | IS-2, IS-5 | Create editor, both sizes | I2 -> inspect open `#pe-role-guide` four items and `#pe-field-skills input[type=checkbox]` | PASS | A01, A02, A05 |
| S04 | IS-24 | Fresh nameless editor, both sizes | I2 -> before filling fields, wait for `#pe-capabilities[data-state=ready]`; inspect both `.pe-cap` columns while name is empty | PASS | A01, A02, A06 |
| S05 | IS-6 | Draft persistence UI, both sizes | I2 -> fill name/description/body, blur, observe `#pe-draft-status.ok`; close/reopen agents, click `#pe-drafts-open`, then `[data-act=load]`; compare retained fields | PASS | A01, A02, A07 |
| S06 | IS-7, IS-8, IS-9, IS-10 | Create/upload UI, both sizes | I2 -> drop DataTransfer containing one.txt and two.md on `#pe-new-upload`; click `#pe-save`; observe source rows and completed upload state | PASS | A01, A02, A08 |
| S07 | IS-11 | Knowledge delete/restore UI, both sizes | I2 -> click source/one.txt `[data-act=delete-file-open]`, confirm `[data-act=delete-file]`; open `#pe-file-trash summary`, click `[data-act=restore-file]`; source row returns | PASS | A01, A02, A09 |
| S08 | IS-20 | Empty outputs UI, both sizes | I2 -> inspect `#pe-files-outputs .pe-empty` after create and before any model turn | PASS | A01, A02, A08 |
| S09 | IS-16 | Agent conversation, both sizes | I1 -> create named agent, close editor, fill `#input` and click `#send`; inspect `.msg-name.bot` and matching initial avatar/header/sidebar | PASS | A10, A11, A12 |
| S10 | IS-13, IS-15 | Save/apply UI, both sizes | I1 -> modify `#pe-body`, save, close editor; inspect `#agent-stale` span/status and `#rotate-session.attention`; reopen/edit/save then click `#agents-apply-now` | PASS status, success line, clear and one native open_session | A10, A11, A13 |
| S11 | IS-22 | Archive conflict UI, both sizes | I2 -> seed duplicate archive for a live synthetic agent; click `#agents-nav-trash`, `[data-act=restore]`, then `[data-act=restore-new-id]` | PASS | A01, A02, A14 |
| S12 | One-theme requirement | Owned desktop browser tab | I1 -> `owned.emulateMedia({colorScheme:'light'})`, compare computed body background/text colors, capture, `owned.emulateMedia({colorScheme:null})` | PASS unchanged app theme and cleared emulation | A10, A15 |
| S13 | IS-17, IS-20, E2E-1 | Real browser and native model/tool data | I1 -> send uploaded-material request without file names; observe real source read/output write; inspect outputs list and browser same-origin download response | PASS | A10, A11, A16 |
| V1 | IS-12 mobile legibility | Mobile source rows | I1 at 390x844 -> create with alpha.txt, beta.md and gamma.csv; scroll knowledge/source/ | FAIL short alpha.txt filename truncated by row layout | A17 |
| V2 | IS-23 tour readability | Desktop/mobile tour step 4 | I2 -> Enter sidebar at step 2, Enter Next at step 3; observe focused inbox tooltip at step 4 arrival | FAIL tooltip overlaps tour instruction | A18 |

## adversarialCases

| scenario id | criterion reference | adversarial class | expected behavior | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| ADV01 | IS-22 | ID collision | Live agent must not be overwritten; explain cause and offer/succeed with new-ID restore | PASS real UI conflict and retry | A01, A02, A14 |
| ADV02 | IS-13, IS-15 | Stale saved versus running definition | Stale state persists after save until actual new session applies matching SHA; no extra prompt | PASS | A10, A11, A13, A16 |
| ADV03 | IS-6 | Close/reopen interruption | Autosaved draft fields survive closing the editor and reopening from server draft list | PASS | A01, A02, A07 |
| ADV04 | IS-24 | Missing required name on fresh create | Permissions preview still shows usable can/cannot lists rather than an error or blank area | PASS | A01, A02, A06 |
| ADV05 | IS-4 | Forbidden capability | Shell/code controls are non-editable and off, with visible reason | PASS | A01, A02, A04 |
| ADV06 | IS-12 | Narrow viewport | Upload/file controls and meaningful file names remain readable without overlap | FAIL filename truncation V1; buttons remain operable | A17 |
| ADV07 | IS-23 | Focus tooltip layering | Tour instruction remains unobscured when the target receives keyboard focus | FAIL V2 | A18 |
| ADV08 | Theme requirement | OS light preference | Single app theme remains unchanged and emulation is restored | PASS | A10, A15 |

No adversarial class is silently treated as passed from an unrun test. Mutation/fuzzing and model prompt injection were not part of this F3 browser request; this matrix makes no verdict about them.

## artifactRefs

All paths below are relative to this report. Every PASS references a non-empty action log or capture.

| id | kind | description | path |
| --- | --- | --- | --- |
| A01 | browser action log | Desktop actions, snapshots, checks, keyboard invocations and owned tab closure | `manual/desktop-steps.txt` |
| A02 | browser action log | Mobile actions, snapshots, checks, keyboard invocations and owned tab closure | `manual/mobile-steps.txt` |
| A03 | PNG captures | Seven steps at each size; IDs expand to 14 existing PNG files | `manual/desktop-tour-1.png` through `manual/desktop-tour-7.png`; `manual/mobile-tour-1.png` through `manual/mobile-tour-7.png` |
| A04 | PNG captures | Disabled switches, visible reason and named rule switches | `manual/desktop-rules.png`, `manual/mobile-rules.png` |
| A05 | PNG captures | Role guide and installed skills checklist | `manual/desktop-role-guide.png`, `manual/mobile-role-guide.png`, `manual/desktop-skills.png`, `manual/mobile-skills.png` |
| A06 | PNG captures | Fresh empty name and ready capability lists | `manual/desktop-nameless-capabilities.png`, `manual/mobile-nameless-capabilities.png` |
| A07 | PNG captures | Draft autosave status and reopened fields | `manual/desktop-draft-saved.png`, `manual/mobile-draft-saved.png`, `manual/desktop-draft-reopened.png`, `manual/mobile-draft-reopened.png` |
| A08 | PNG captures | Two-file create drop and saved source/empty outputs | `manual/desktop-drop-two.png`, `manual/mobile-drop-two.png`, `manual/desktop-source-and-empty-outputs.png`, `manual/mobile-source-and-empty-outputs.png` |
| A09 | PNG captures | Confirmation, archive and restored source file | `manual/desktop-delete-confirm.png`, `manual/mobile-delete-confirm.png`, `manual/desktop-file-archive.png`, `manual/mobile-file-archive.png`, `manual/desktop-file-restored.png`, `manual/mobile-file-restored.png` |
| A10 | browser action log | E2E desktop including exact success status in snapshot at lines 1293-1306 | `e2e/desktop.txt` |
| A11 | browser action log | E2E mobile including exact success status at lines 1249-1250 | `e2e/mobile.txt` |
| A12 | PNG captures | Agent bubble/header/avatar identity | `e2e/desktop-04-answer.png`, `e2e/mobile-04-answer.png` |
| A13 | PNG captures | Stale header then cleared status/new-session control | `e2e/desktop-06-stale.png`, `e2e/mobile-06-stale.png`, `e2e/desktop-07-applied.png`, `e2e/mobile-07-applied.png` |
| A14 | PNG captures | Real conflict explanation/action then new-ID success | `manual/desktop-restore-conflict.png`, `manual/mobile-restore-conflict.png`, `manual/desktop-new-id-restored.png`, `manual/mobile-new-id-restored.png` |
| A15 | PNG capture | App remains dark with emulated light preference | `e2e/desktop-08-light-preference.png` |
| A16 | native/data evidence | Actual model requests and source read/output write/lifecycle frames, independently checked alongside browser logs | `e2e/model-requests.json`, `e2e/native-events.json`, `e2e/native-commands.json` |
| A17 | PNG capture | Short alpha.txt filename truncated in mobile saved row | `e2e/mobile-03-created.png` |
| A18 | PNG captures | Inbox focus tooltip overlaps tour instruction, both sizes | `manual/desktop-tour-4.png`, `manual/mobile-tour-4.png` |
| A19 | fixture reports | Machine checks passed; visual review overrides overall F3 verdict | `e2e/report.json`, `manual/report.json` |
| A20 | step log | Full command invocations, individual PASS/FAIL checks, reproductions and owned tabs | `F3-qa.txt` |
| A21 | cleanup evidence | Gateway/listener/tab/temp-root/worktree cleanup | `cleanup.txt` |

## Failures and reproduction

**V1 (low severity):** At 390x844, create with alpha.txt (9 characters), beta.md and gamma.csv. In knowledge/source/, timestamp, size, download and delete controls crowd the filename to `alpha.t...`. The progress list above shows the full filename; stored content and file actions work. See A17.

**V2 (medium severity):** In a fresh tour, type in the composer, press Enter on main in step 2, then Enter on Next in step 3. The focused inbox tooltip appears above the step-4 tour bubble and covers part of its first instruction line. Reproduced in both captured viewport runs. See A18. Functional tour completion does not make the visual result a PASS.

## Cleanup

Both fixture finally blocks stopped native/gateway processes and moved their owned roots to Trash. Final lsof checks found no listening processes on isolated ports 60284 and 60882. Owned tabs are absent from the final browser tab inventory; viewport/media emulation was cleared. The production tab was never attached to or acted on. Detached checkout removal and prune are recorded in A21. No product changes, commits or deployments were made.

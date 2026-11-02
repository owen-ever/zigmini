# F3 manualQa

Verdict: REJECT. Thirteen of fourteen criteria passed. F3-08 failed in the real browser and native event stream; it is not skipped or inferred.

Evidence base: `.omo/evidence/persona-sessions/F3/`. All artifact paths below are relative to that base. Browser pixels were individually opened with the read tool, not judged from the driver's checks alone. Final run used the supplied fixture, transformed only in an evidence driver. No product files were edited.

## Invocation and surfaces

Working directory: `~/Developer/zigmini-gateway-wt/persona-sessions-59305b88`.

```sh
.omo/ulw-execute/cleanrun.sh test "$PWD" bun .omo/evidence/persona-sessions/F3/launch.ts
```

The final run acquired one heavy test slot, started the supplied `startInboxServer({})` fixture with its fake model, and ran five `aside repl <JavaScript>` invocations sequentially inside that command. The complete JavaScript for each invocation is preserved in artifacts I1-I5. The target was exclusively `http://127.0.0.1:59076`; desktop viewport was 1280x900 CSS pixels and mobile was 390x844. PNGs are at device scale 2. Each tab was owned, had its viewport override cleared with `page.emulate(null)`, and was closed. Aside worked, so BrowserSkill and owned headless Chrome fallback were legitimately not triggered.

The exact HTTP invocation and complete headers/body are embedded in each `.http` artifact. A separate normal web WebSocket collected real events and `history.get` responses; no native response was synthesized.

## manualQa.surfaceEvidence

| scenario id | criterion reference | surface | exact invocation/action | verdict | artifactRefs |
|---|---|---|---|---|---|
| S01 | F3-01 create with description | Desktop browser + HTTP | I1: click `#new-persona`; fill `#pe-field-name` with `면접관`, description and body; click `#pe-save`. `curl -i --silent --show-error http://127.0.0.1:59076/api/personas/203ca395` | PASS | P02, P03, H01, I1 |
| S02 | F3-02 send message | Desktop browser + web events | I1: fill `#input` with `안녕하세요. 모의 면접을 시작해 주세요.`; click `#send` | PASS | P04A, E01, I1 |
| S03 | F3-03 see reply | Desktop browser + web events | I1: observe `.msg-text` containing `Hello from the fake model. Done.` | PASS | P04, E01, I1 |
| S04 | F3-04 edit definition | Desktop editor + API JSON | I2: click `#persona-edit`; check `#pe-field-notify`; click `#pe-save` | PASS | P05A, P05, J05, I2 |
| S05 | F3-05 stale badge | Desktop browser + API JSON | I2: click `#personas-close`; observe `#persona-stale`; screenshot-time GET detail reports `stale:true` | PASS | P06, J06, I2 |
| S06 | F3-06 new session | Desktop browser + web events | I2: click `#persona-stale`; observe new thread and rotation notice | PASS | P07A, E02, I2 |
| S07 | F3-07 new message, applied SHA, badge gone | Desktop browser + HTTP + web events | I2: send `새 세션 확인`; observe reply and hidden `#persona-stale`; `curl -i --silent --show-error http://127.0.0.1:59076/api/personas/203ca395`; compare detail SHA with latest post-rotation `persona.applied` | PASS | P07, H02, E02, I2 |
| S08 | F3-08 compact | Desktop browser + web events | I3: fill `#input` with `/compact`; click `#send`; observe terminal compaction result | FAIL | P18, E03, L01, I3 |
| S09 | F3-09 upload source/resume.md | Desktop file input + HTTP | I3: populate `#pe-source-file` with a browser File named `resume.md` using DataTransfer; click `#pe-source-upload`; `curl -i --silent --show-error http://127.0.0.1:59076/api/personas/203ca395/files` | PASS | P19, H03, I3 |
| S10 | F3-10 wrong delete name | Desktop browser + API JSON | I4: click `#pe-delete-open`; fill `#pe-delete-name` with `면접`; inspect disabled `#pe-delete-confirm` | PASS | P08, J08, I4 |
| S11 | F3-11 exact delete name | Desktop browser + API JSON | I4: fill `#pe-delete-name` with `면접관`; observe enabled confirmation; click `#pe-delete-confirm`; observe empty list | PASS | P09, P10, J10, I4 |
| S12 | F3-12 trash | Desktop browser + API JSON | I4: click `#personas-nav-trash`; observe deleted persona with restore control and empty active-persona API list | PASS | P11, J11, I4 |
| S13 | F3-13 restore conversation | Desktop browser + HTTP + web events | I4: click `#pe-trash-list [data-act='restore']`; close modal; observe original messages and replies; GET active personas and history | PASS | P12, H04, E04, I4 |
| S14 | F3-14 mobile 390px | Mobile browser + API JSON | I5: set 390x844; open `#toggle-personas`; edit via `[data-act='edit']`; test `면접관X`; reopen via `[data-act='open']` | PASS | P14, P15, P16, P17, J17, I5 |

## manualQa.adversarialCases

| scenario id | criterion reference | adversarial class | expected behavior | verdict | artifactRefs |
|---|---|---|---|---|---|
| A01 | F3-10 | Destructive action with partial-name confirmation | `면접` must leave deletion disabled and retain the persona | PASS | P08, J08, I4 |
| A02 | F3-14 | Destructive action with extra-character confirmation on mobile | `면접관X` must leave deletion disabled | PASS | P16, I5 |
| A03 | F3-04 through F3-07 | Changed definition versus already-open session | Existing session becomes stale; next session applies the edited SHA; badge clears after new session opens on input | PASS | P06, J06, P07, H02, E02, I2 |
| A04 | F3-11 through F3-13 | Delete/restore conversation retention | Active persona disappears; trash can restore the same conversation and its messages | PASS | P10, P11, P12, H04, E04, I4 |
| A05 | F3-08 | Provider compaction failure | Surface the failure without falsely reporting completion; preserve existing conversation | PASS for failure visibility/retention; required successful compact remains FAIL in S08 | P18, P12, E03, L01 |
| A06 | F3-14 | Narrow viewport | Persona title/actions must not overlap, editor must not overflow, delete controls remain usable | PASS | P14, P15, P16, P17, I5 |
| A07 | F3 browser order | Browser backend fallback | not_applicable: Aside REPL successfully executed real scenarios, so fallback backends were not needed | not_applicable | I1, I5 |

## manualQa.artifactRefs

| id | kind | description | path |
|---|---|---|---|
| I1 | browser invocation/action log | Exact creation/chat JavaScript and observed checks | `desktop-create-chat-invocation.js`; `desktop-create-chat-actions.txt` |
| I2 | browser invocation/action log | Exact edit/rotation JavaScript and observed checks | `desktop-edit-stale-rotate-invocation.js`; `desktop-edit-stale-rotate-actions.txt` |
| I3 | browser invocation/action log | Exact compact/upload JavaScript and observed failure/success | `desktop-compact-upload-invocation.js`; `desktop-compact-upload-actions.txt` |
| I4 | browser invocation/action log | Exact delete/restore JavaScript and observed checks | `desktop-delete-restore-invocation.js`; `desktop-delete-restore-actions.txt` |
| I5 | browser invocation/action log | Exact 390px JavaScript and observed checks | `mobile-390-invocation.js`; `mobile-390-actions.txt` |
| P02 | screenshot | New definition description/body | `02-desktop-editor-new.png` |
| P03 | screenshot | Created persona header/sidebar | `03-desktop-persona-conversation.png` |
| P04A | screenshot | Sent message; fake reply already arrived by capture | `04a-desktop-message-sent.png` |
| P04 | screenshot | Fake-model reply | `04-desktop-chat-reply.png` |
| P05A | screenshot | Notification definition field changed | `05a-desktop-definition-edited.png` |
| P05 | screenshot | Saved definition and next-session rule | `05-desktop-editor-saved.png` |
| P06 | screenshot | Yellow definition-changed badge | `06-desktop-stale-badge.png` |
| P07A | screenshot | Rotation notice before next input; stale badge not yet cleared | `07a-desktop-new-session.png` |
| P07 | screenshot | Reply after new session; stale badge gone | `07-desktop-stale-cleared.png` |
| P08 | screenshot | Partial name; disabled confirmation | `08-desktop-delete-wrong-name.png` |
| P09 | screenshot | Exact name; enabled confirmation | `09-desktop-delete-right-name.png` |
| P10 | screenshot | Active list empty after delete | `10-desktop-after-delete.png` |
| P11 | screenshot | Trash row with restore action | `11-desktop-trash.png` |
| P12 | screenshot | Restored original conversation and replies | `12-desktop-restored.png` |
| P14 | screenshot | Mobile persona list | `14-mobile-persona-list.png` |
| P15 | screenshot | Mobile definition editor | `15-mobile-editor.png` |
| P16 | screenshot | Mobile wrong-name delete disabled | `16-mobile-delete-wrong-name.png` |
| P17 | screenshot | Mobile persona conversation/title/actions | `17-mobile-persona-conversation.png` |
| P18 | screenshot | Red compaction failure, prior conversation retained | `18-desktop-compact.png` |
| P19 | screenshot | source/resume.md listed, 30 bytes | `19-desktop-upload-resume.png` |
| J05 | API JSON | Edited definition SHA; notify true; stale true | `05-desktop-editor-saved-api.json` |
| J06 | API JSON | Stale definition detail at badge screenshot | `06-desktop-stale-badge-api.json` |
| J08 | API JSON | Persona remains active with wrong name | `08-desktop-delete-wrong-name-api.json` |
| J10 | API JSON | Empty active list after delete | `10-desktop-after-delete-api.json` |
| J11 | API JSON | Active list stays empty while trash is displayed | `11-desktop-trash-api.json` |
| J17 | API JSON | Restored persona state during mobile conversation | `17-mobile-persona-conversation-api.json` |
| H01 | HTTP transcript | GET created persona, HTTP 200 with JSON | `01-created-api-2.http` |
| H02 | HTTP transcript | GET rotated persona, edited SHA and stale false | `02-rotated-api-2.http` |
| H03 | HTTP transcript | GET knowledge files, source/resume.md 30 bytes | `03-uploaded-api-3.http` |
| H04 | HTTP transcript | GET active restored persona, same conversation id | `04-restored-api-0.http` |
| E01 | WebSocket JSON | Real initial message/reply and history | `01-created-events.json` |
| E02 | WebSocket JSON | Real rotation, post-rotation persona.applied and history | `02-rotated-events.json` |
| E03 | WebSocket JSON | Manual compaction failed, provider classification | `03-uploaded-events.json` |
| E04 | WebSocket JSON | Events through delete/restore and final history | `04-restored-events.json` |
| L01 | gateway log | Native compaction provider failure diagnostic | `gateway.log` |
| R01 | JSON report | Driver results: four groups pass, compact/upload group fails solely compact checks | `report.json` |
| C01 | cleanup JSON | Gateway/observer stopped and temporary homes removed | `cleanup.json` |
| C02 | cleanup receipt | Owned bridge/native descendants stopped, remaining empty | `owned-cleanup.txt` |
| C03 | verification receipt | Independent ps, port, tab and temporary-root checks | `cleanup-verification.txt` |
| R00 | historical attempt | First attempt preserved; unsupported reset and missing upload are not accepted as final evidence | `attempt1/report.json` |

Each screenshot also has a same-stem `-api.json` snapshot of the active personas and their detail responses. The compact step is failed despite complete evidence; no partial attempt was promoted to PASS.

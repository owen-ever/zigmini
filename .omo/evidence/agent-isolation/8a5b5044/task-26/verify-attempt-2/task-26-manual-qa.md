# Todo 26 attempt 2: independent manual QA (verifier, attempt 2)

Verifier: senpi-task st_01a24369 (Claude Opus 5.5). Paths are relative to this folder (`verify-attempt-2/`). Bytes: final = HEAD 474dcca5 plus the 24 files of `../attempt-2/doneclaim.json` (24/24 sha256 equal, changed-file set equal). Pristine = git clone at 474dcca5.

Surface: the real gateway (`bun src/main.ts` of each tree, own home, own free loopback port, PATH without tailscale, owned empty ZGW_TAILSCALE_ROOT). It is wired to a wire-level engine double (todo 25's two-step install/activate boundary; activate can be held, acknowledged or refused; controllable `zgw.agent_skills` report and `get_commands` list). The owner API is driven with fetch; the browser is the Aside CLI.

Browser rank: rank 1, the Aside CLI. One persistent `aside repl` per run drives one tab the run opens (`openTab`) and closes (`closeTab`). The cleanup restored the 1440x900 viewport and cleared emulation; OPEN 0 at the end of every run. BrowserSkill and owned Chrome were not needed. Desktop is 1280x900 and mobile 390x844, each light and dark.

In-page fetch wrappers only count requests and hold a request or its answer; they never invent an answer. A "failed read" is a real network failure: the gateway is stopped while the request is held.

Runs (each in the `test` slot, logs/qa-*.log, script probes/qa.ts.txt; the final run used probes/qa-as-run-final.ts.txt, whose only later change is the added `newagent` mode):

| Run | Tree | Mode | Exit | qa.json |
| --- | --- | --- | --- | --- |
| logs/qa-pristine.log | pristine 474dcca5 | fail-first subset | 0 (records) | qa/pristine/qa.json |
| logs/qa-final.log | final | all scenarios | 0, scenarioFailures [] | qa/final/qa.json |
| logs/qa-newagent-final.log / -pristine.log | final / pristine | new-agent box, 30 s wait | 0 | qa/newagent-final/qa.json, qa/newagent-pristine/qa.json |
| logs/qa-racemut.log | final with `if (agentView.runtime.seq !== seq) return;` removed (hand mutant) | race only | 0 (records) | qa/racemut/qa.json |

Why not the attempt-1 bytes: the attempt-1 snapshot (`~/Developer/zigmini-gateway-wt/.t26-root/a1`) was removed by the attempt-2 executor (`../attempt-2/cleanup.md`). The 21 attempt-1 hashes (`../doneclaim.json`) match no unreachable git blob (2047 checked), no file under ~/Developer, $TMPDIR or /tmp, and there are no local APFS snapshots.

Fail-first therefore uses three substitutes:
- Pristine 474dcca5 for the UI. Attempt 1 did not add the runtime read or the application-aware chips and box, so pristine shows the same defects.
- A copy of the final tree carrying the attempt-1 mutation regions (taken from the previous verifier's logs/p-regions-final.jsonl) and the attempt-1 order assertion (taken from its g3 failure text).
- The previous verifier's real-surface records on the hash-verified attempt-1 bytes (`../verify-attempt-1/qa/qa.json`).

## surfaceEvidence

| Scenario | Criterion | Surface | Invocation | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| N1-nosession | H-G02 (QA-T26/operator-contracts:H-G02/H) | editor can/cannot box (DOM) + GET /api/agents/:id/runtime | open S (saved alpha, beta; no session) | PASS: 1 page read of /runtime; CAN "2 allowed skills: alpha, beta", tip "No session is open. These skills appear in the / menu when the next session opens." | Q-final, P-n1-nosession |
| N1-applied | H-G02/H | box + /runtime + real `/` menu (GET /api/commands) | engine applied [alpha ready], lists skill:alpha, skill:beta; reopen S | PASS: CAN "In the / menu now (1): alpha", CANNOT "Saved, not in the open session yet (1): beta"; menu [skill:alpha]. Beta never shown as in the menu. Fail-first, pristine: "2 allowed skills: alpha, beta" with tip "Only the checked skills appear in this agent's / menu", 0 /runtime reads | Q-final, Q-pristine, P-n1-applied (4) |
| N1-not_ready | H-G02/F | box + /runtime | engine ready:false | PASS: CANNOT "2 allowed skills" with tip "hasn't loaded its skills yet"; menu has no skill | Q-final |
| N1-unknown | H-G02/F | box + /runtime | engine report malformed (runtime skills.state unknown) | PASS: CANNOT with tip "couldn't confirm" | Q-final, P-n1-unknown |
| N1-failed-read | H-G02/F | box | /runtime held, gateway stopped, released (network-error) | PASS: CANNOT, "couldn't confirm" tip, never applied | Q-final, P-f-runtime |
| N1-missing_resource | H-G02/H | box + /runtime + real `/` menu | engine: alpha ready, beta missing_resource | **FAIL (new finding F2)**: menu lists skill:alpha and skill:beta; box says "In the / menu now (1): alpha" and "Saved, not in the open session yet (1): beta" | Q-final, P-n1-missing |
| N2-pending | H-G04 | permission search + add note + row chip | activate held; DOM "Add" on read | PASS: search chip "Applying" (chip-applying), row "Applying", note "Read the knowledge folder was added. Its chip in the list shows when the open sessions apply it.", 1 POST. Fail-first, pristine: search chip "Allowed" (chip-allowed), note "Access to Read the knowledge folder was added and applies at once." | Q-final, Q-pristine, P-n2-pending (2) |
| N2-applied | H-G04 | search + row | release, API application applied, reopen | PASS: "Allowed" in both only after the applied ACK | Q-final, P-n2-applied |
| N2-refused | H-G04/F | search + row | activate refused; DOM add of history search | PASS: "Applying" right after the add and after reopening; never "Allowed" | Q-final |
| N2-nosession | H-G04 | search + row + note | agent with no session; DOM add read | PASS: search and row "Saved" (chip-saved), line "No session is open, so it applies when the next one opens." | Q-final, P-n2-nosession |
| N3 | H-G01/H-G04 | can/cannot box | pending, refused, no session, applied | PASS: read and history are CANNOT with "Allowed, but the open sessions haven't applied it yet" until applied; CAN only after the applied ACK. Fail-first, pristine: CAN read/write/history for every agent, from the definition | Q-final, Q-pristine, P-n3 (2) |
| V1 | visual / H-G06 | Revoke all button (computed style) | block agent B from the DOM, then hover and force-click the disabled button | PASS: disabled bg rgb(56,58,64), opacity 0.5, cursor default (also on hover); click sends 0 requests, no confirmation. Fail-first, pristine: rgb(218,55,60), opacity 1, cursor pointer | Q-final, Q-pristine, P-v1 (3) |
| V2 | wording | tool section of a fresh agent | open B (revision 0) | PASS: "No tool permission has been saved yet." | Q-final, P-v2 |
| NEW-agent | can/cannot box (todo-26 code path) | create screen `#pe-new` | open the create screen, wait 30 s, type a name | **FAIL (new finding F1)**: final stays "Checking what this agent can do…" (data-state loading, aria-busy true) 30 s after POST /api/agents/preview answered 200 at about 2.4 s, and again after a second 200. Pristine shows CAN/CANNOT at once. Cause: editorToolAccess() gives a new agent no `waiting` list and capabilities() calls `access.waiting.some` | Q-newagent-final, Q-newagent-pristine, P-new (3), L-newagent |
| R-9tools | API (attempt-1 judge) | GET .../tool-permissions/catalog; owner add | catalog, 4 excluded adds | PASS: 9 tools (7 + thread_close, thread_archive); excluded tools 404 tool_not_found, 0 grants, revision 0; AGENT_TOOLS 7; agentToolKey("thread_close") null | Q-final |
| R-thread-own | ownership | real engine contract | test/contract/agent-thread-owner-grant x10 | PASS: 10/10; not_owned x2, self_refused x2, own archived+closed every run | L-n5-final |
| R-51 | H-G05 | DOM + API | 51 grants over 2 pages; revoke the 51st by switch | PASS: 51 rows, 1 POST, the 51st gone, API 51 active | Q-final, P-h51 (2) |
| R-block-empty / pending-only | H-G06 | DOM | revoke-all on 0 grants (double click) and on pending-only | PASS: 1 POST each, blocked; late card 409 decision_conflict, 0 grants | Q-final |
| R-recovery | H-G03 | DOM | "Find a tool to add" | PASS: focus on #pe-tool-search, 0 requests | Q-final |
| R-stale | QA-T26-F | DOM + API | page 2 held, policy changes, release | PASS: 409 then restart, 52 rows at the new revision; API stale cursor 409 cursor_stale | Q-final |
| R-expiry | QA-T26-F | DOM | new gateway process | PASS: 403, client issue 200, 200 | Q-final |
| R-down | QA-T26-F | DOM | gateway down mid-load, then Retry | PASS: list dropped, Retry; after restart Retry loads with no permission POST | Q-final, P-f (2) |
| R-cursor | QA-T26-A | API | A's cursor on B | PASS: 400 cursor_invalid | Q-final |

## adversarialCases

| Scenario | Criterion | Class | Expected | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| A-race-same | H-G02 (newest read only) | race / stale answer | old not_ready answer released after the newer applied read must not repaint | PASS on final (applied lines stay). The same scenario on the hand mutant shows the old answer overwriting ("hasn't loaded"), so the scenario can fail | Q-final, Q-racemut, P-race |
| A-race-other | H-G02 | cross-agent stale answer | S's late read must not paint B's box | PASS: B's line unchanged | Q-final |
| A-double-click | QA-T26-A | duplicate submit | 1 POST | PASS | Q-final |
| A-concurrent | QA-T26-A | concurrent policy change | revoke-all 409, reload, no resend | PASS: 1 POST 409, "The permission policy changed in the meantime." | Q-final |
| A-old-switch | QA-T26-A | late old action after block | 409, stays blocked | PASS | Q-final |
| A-late-card | QA-T26-A | late old card allow | 409, no grant | PASS (A 52nd card and C card) | Q-final |
| A-no-replay | QA-T26-F | auto replay | no POST repeated after failure or restart | PASS: retry sends only GETs (and the session client POST) | Q-final |
| A-foreign-cursor | QA-T26-A | identity mix | 400 | PASS | Q-final |
| A-excluded-tools | operator decision 2026-11-21/12-04 | privilege escalation | js_kernel_guard and the 3 browser/desktop tools cannot be added or found | PASS | Q-final |
| A-disabled-control | V1 | disabled control acting | no request, no confirmation | PASS | Q-final |
| A-unknown-state | H-G04/F | invented applied | refused or unknown ACK is never "Allowed" or CAN | PASS | Q-final |
| A-injection | n/a | not_applicable | the change adds no new free-text input; search text is rendered with textContent (unchanged path) | not_applicable | - |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| Q-final | json | final-bytes QA record | qa/final/qa.json |
| Q-pristine | json | pristine fail-first QA record | qa/pristine/qa.json |
| Q-newagent-final | json | new-agent box, final, 30 s | qa/newagent-final/qa.json |
| Q-newagent-pristine | json | new-agent box, pristine | qa/newagent-pristine/qa.json |
| Q-racemut | json | race on the hand mutant | qa/racemut/qa.json |
| P-n1-nosession | png | no-session skill line | qa/final/n1-nosession-desktop.png |
| P-n1-applied | png | saved vs applied, desktop/mobile light/dark | qa/final/n1-applied-{desktop,mobile}-{light,dark}.png |
| P-n1-unknown | png | unknown skill line | qa/final/n1-unknown-desktop.png |
| P-n1-missing | png | missing_resource mismatch | qa/final/n1-missing-resource-desktop.png |
| P-race | png | after the old answer (final) | qa/final/n1-race-after-old-final.png, qa/racemut/n1-race-after-old-racemut.png |
| P-n2-pending | png | pending chips, desktop/mobile | qa/final/n2-pending-desktop.png, qa/final/n2-pending-mobile.png |
| P-n2-applied | png | applied chips | qa/final/n2-applied-desktop.png |
| P-n2-nosession | png | saved chip | qa/final/n2-nosession-desktop.png |
| P-n3 | png | box pending / refused | qa/final/n3-pending-capabilities-desktop.png, qa/final/n3-refused-capabilities-desktop.png |
| P-v1 | png | disabled Revoke all | qa/final/v1-blocked-{desktop-light,desktop-dark,mobile-light}.png |
| P-v2 | png | fresh agent | qa/final/v2-fresh-desktop.png |
| P-new | png | create screen box stuck (final) vs shown (pristine) | qa/final/new-agent-desktop.png, qa/final/new-agent-mobile.png, qa/newagent-final/new-agent-longwait-newagent.png, qa/pristine/new-agent-desktop.png |
| P-h51 | png | 51 grants | qa/final/h-51-desktop-light.png, qa/final/h-51-mobile-dark.png |
| P-f | png | unavailable + Retry | qa/final/f-unavailable-desktop.png, qa/final/f-unavailable-mobile.png |
| P-f-runtime | png | failed runtime read box | qa/final/f-runtime-failed-capabilities-desktop.png |
| L-newagent | log | function probe: capabilities() throws on final, not on pristine | logs/p-newagent-capabilities.log |
| L-n5-final | log | owner-grant contract x10 on final | logs/n5-contract-x10-final.log |

The PNGs and *.log files are gitignored by the repository rules (kept on disk, not proposed); every PASS above also points at a non-ignored qa.json record.

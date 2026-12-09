# Todo 26, attempt 3: independent manual QA matrix (verifier, gateway work 8a5b5044)

Verifier: senpi-task st_01a2446d (Claude Opus 5.5). This attempt only verified. No product or test file in the worktree was edited, and nothing was committed. Paths are relative to `verify-attempt-3/` unless they start with `~`.

## Surface and channel

- Surface: an isolated gateway (`bun src/main.ts`) with its own home under the scratch root, a free loopback port, PATH without tailscale and `ZGW_TAILSCALE_ROOT` set to an owned empty folder. Its engine is the previous verifier's stand-in: a wire-level engine double that does install and then activate (hold, confirm or refuse), returns a controllable `zgw.agent_skills` report and answers `get_commands` with a controllable list. The owner API and the web page are real.
- Browser: the Aside CLI, rank 1 of the plan's order (Aside CLI -> BrowserSkill -> owned headless Chrome). I read `aside guide repl` first. Each run used one persistent `aside repl`, opened one tab of its own and closed it at the end (OPEN 0). The viewport went back to 1440x900 and colour-scheme emulation was cleared. No lower rank was needed, and Bun.WebView/WebKit was not used.
- HTTP: `curl -i` against the isolated gateway, with transcripts in `qa/*/curl-*.txt` (address shown as `<base>`). In-page fetch wrappers only count, hold or (in the labelled FORGED case) rewrite responses.
- Script: `probes/qa.ts`. It is derived from the attempt-2 verifier's script by `probes/patch-qa.ts`, which adds the F1/F2 scenarios, the `/` menu read from `#slash-menu`, curl and the forged answers. It runs under the test slot via `probes/heavy.sh`.
- Modes, each a separate gateway and tab:
  - `a2`: the attempt-2 bytes (hash-verified snapshot), used for fail-first.
  - `final`: the worktree bytes.
  - `oldserver`: the attempt-2 server, which has no `skills.menu`, with the final web.
  - `oldweb`: the final server with the attempt-2 web, an older client of `/runtime`.

## surfaceEvidence

| scenario | criterion | surface | invocation | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S1 F1 new-agent box (final) | verify-attempt-2 F1; Acceptance "the saved grant and the applied ACK look different" (new agent = no grant) | web create screen via Aside | `heavy.sh finalg test 2400 qa-final "bun qa.ts finalg finalg/web qa/final … final"`; Agents → List → New; read `#pe-capabilities` | PASS: data-state ready, aria-busy false. CAN: ask. CANNOT: shell, source, outside, works, others, read, write, history, web, skills. The read/write/history/web tips say "No permission yet…". The box is still ready after typing a name (second preview). Desktop 1280x900 and mobile 390x844. | A1, A2, A3, A4 |
| S1-ff F1 fail-first (a2) | same | same | same command with `a2g a2g/web … a2` | FAIL as expected on attempt 2: data-state loading, aria-busy true, no CAN/CANNOT items, also after a name was typed | A5, A6 |
| S2 F2 missing_resource (final) | H-G02 (/ menu = applied skills) | `/runtime` (curl -i), `/api/commands` (curl -i), real `/` menu (sidebar agent → "/" typed in `#input` → `#slash-menu` rows), editor box | report alpha ready + beta missing_resource | PASS: `skills.menu` is [alpha, beta]. `/api/commands` skills are alpha and beta. The `/` menu shows /skill:alpha and /skill:beta. The box shows CAN "2 allowed skills: alpha, beta". | A1, A7, A8, A9, A10 |
| S2-ff F2 fail-first (a2) | H-G02 | same | same, a2 | FAIL as expected: the `/` menu shows /skill:beta, but the box says CANNOT "Saved, not in the open session yet (1): beta" | A5, A11, A12 |
| S3 F2 missing_resource + pending (final) | H-G02 | same | report alpha missing_resource + beta pending | PASS: `skills.menu` is [alpha] = `/api/commands` = `/` menu [/skill:alpha]. The box shows CAN "In the / menu now (1): alpha" and CANNOT "Saved, not in the open session yet (1): beta". (a2: the box says alpha is not in the session, while the menu shows it.) | A1, A13, A5 |
| S4 F2 all 8 SkillStates (final) | H-G02; one rule | same | report s-ready, s-missing_resource, s-changed, s-rebound, s-unavailable, s-untrusted, s-over_cap, s-pending; engine lists all 10 skill commands | PASS: `skills.menu` is [s-ready, s-missing_resource] = `/api/commands` = `/` menu. The box shows CAN "In the / menu now (2): s-ready, s-missing_resource" and CANNOT for saved alpha and beta. (a2: the box names s-ready only, while the menu shows both.) | A1, A14, A15, A5 |
| S5 todo-25 compat keys | todo-25 contract; old clients | `/runtime` curl -i | final, oldweb | PASS: the top-level keys are unchanged (convId, definitionSha, recordedSha, session, skills). Inside `skills` there are state, appliedSha, manifest and items, plus the one added `menu`. | A16, A8 |
| S6 old client on new server (oldweb) | must not break old clients | attempt-2 web on the final server | `heavy.sh finalg test … qa-oldweb "bun qa.ts finalg a2g/web … oldweb"` | PASS: no page errors in the run. The editor, N2/N3 (applied: "Allowed", read CAN) and the F2 matrix all render. The old web keeps its own (attempt-2) behaviour; the added field changes nothing in it. | A17 |
| S7 regression set (final) | attempts 1-2 confirmations | owner API + DOM | final run | PASS on every item: <br>• 9-tool owner catalog, thread_close/thread_archive addable; js_kernel_guard blocked, 3 tools not_offered, 4 excluded refused 404 with 0 grants; AGENT_TOOLS 7.<br>• 51 grants over 2 pages; the 51st is listed and revoked with 1 POST.<br>• Stale cursor: DOM 409 → restart → 52 rows; API 409 cursor_stale. Other agent's cursor: 400 cursor_invalid.<br>• Block-all on an empty list: 1 POST from a double click. Block-all on a pending-only list: blocked, pending 0. Late card 409.<br>• V1 disabled style; a forced click sends 0 requests. V2 revision 0 wording.<br>• H-G03 recovery focus moves to the search, 0 requests.<br>• Concurrent change: revoke-all 409, reload, 1 POST. Old switch after block → blocked; late old card 409.<br>• Session expiry: 403 → client → 200. Gateway down: Retry, then reload with only the client POST, no grant POST replay.<br>• N1 no-session/not_ready/unknown/race (same and other agent).<br>• N2/N3 chips Applying/Allowed/Applying(refused)/Saved; read CAN only after the applied ACK. | A1, A18 |
| S8 N5 order independence | N5 | owner-grant contract x10 (final) | `bun test --rerun-each 10 test/contract/agent-thread-owner-grant.contract.test.ts` | PASS 10/0. Every run shows not_owned x2, self_refused x2 and the own thread closed/archived, with the grant order varying between runs. | A19 |

## adversarialCases

| scenario | criterion | adversarial class | expected behaviour | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| X1 older gateway (no `skills.menu`) | F2 "applied answer without menu = unknown" | version skew: new client, old server | box says it couldn't confirm (CANNOT); never "In the / menu" | PASS (oldserver run): all three report cases show CANNOT "2 allowed skills: alpha, beta" with "The gateway couldn't confirm which skills the open session uses.", while the real menu lists skills | A20 |
| X2 forged answers | F2 malformed menu | forged/malformed client-side input (in-page rewrite, labelled FORGED) | menu absent, not a list, with a non-string, or null → unknown; a menu naming beta only → the box follows the hub list as is | PASS: four unknown, and "In the / menu now (1): beta" / "Saved, not in the open session yet (1): alpha" for the beta-only menu | A1, A21 |
| X3 the editor's own derivation | F2 "no second copy of the rule" | duplicate logic | the web has no state filter of its own; one definition on the server | PASS: `missing_resource` appears in src/web/android main only in `menuSkillNames` (src/hub.ts:417). Both `appliedSkills` and `agentRuntime` call it. The web reads `skills.menu` through `stringList`. | A22 |
| X4 new agent: other callers | F1 "no other caller broke" | shared helper regression | `editorToolAccess` has one caller (`capabilities` in `renderCapabilities`); the saved-agent path is unchanged | PASS: one call site (web/app.js:5669). The saved-agent box (N2/N3, H 51) works on the real surface. The probe gives identical key sets for new and saved access on final; on a2 `capabilities` throws "list.some". | A22, A23, A1 |
| X5 stale/late read | N1 race | race / reordering | an old not_ready answer released late must not repaint; another agent's late read must not touch the open box | PASS (final) | A1 |
| X6 replay | "POST not auto-replayed" | retry/replay after a failure | gateway down → Retry → 0 grant POST replay | PASS: the requests after Retry are 403 → POST /api/agent-tool-client → 200 | A1 |
| X7 duplicate submission | double click | double submit | 1 POST | PASS: 1 POST for the double click on confirm | A1 |
| X8 cross-agent cursor | QA-T26-A | identity confusion | 400 | PASS: 400 cursor_invalid | A1 |
| X9 Android client | must not break Android | old/other client | Android does not read `/runtime`; its JSON ignores unknown keys | PASS (static): no Android source names `/runtime` or `menu`; `ignoreUnknownKeys = true` in Protocol.kt. Android was not rebuilt because no Android file changed. | A22 |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| A1 | log+json | final QA run: heavy log with every QA line and qa.json | logs/qa-final.log, qa/final/qa.json |
| A2 | png | F1 create screen desktop (final) | qa/final/new-agent-desktop.png |
| A3 | png | F1 create screen mobile (final) | qa/final/new-agent-mobile.png |
| A4 | png | V2/H/N/V1/F screenshots (final, desktop/mobile, light/dark) | qa/final/*.png |
| A5 | log+json | a2 (attempt-2 bytes) QA run | logs/qa-a2.log, qa/a2/qa.json |
| A6 | png | F1 create screen on a2 (stuck "Checking…") | qa/a2/new-agent-desktop.png |
| A7 | txt | curl -i /runtime, missing_resource (final) | qa/final/curl-runtime-ready-missing-resource-final.txt |
| A8 | txt | curl -i /api/commands, missing_resource (final) | qa/final/curl-commands-ready-missing-resource-final.txt |
| A9 | png | box, missing_resource (final, desktop/mobile) | qa/final/f2-ready-missing-resource-box-final.png, qa/final/n1-missing-resource-mobile.png |
| A10 | png | real / menu, missing_resource (final) | qa/final/f2-ready-missing-resource-slash-final.png |
| A11 | png | box, missing_resource (a2) | qa/a2/f2-ready-missing-resource-box-a2.png |
| A12 | png | real / menu, missing_resource (a2) | qa/a2/f2-ready-missing-resource-slash-a2.png |
| A13 | png+txt | missing_resource+pending box, menu, curl (final) | qa/final/f2-missing-resource-pending-*-final.png, qa/final/curl-*-missing-resource-pending-final.txt |
| A14 | png | all 8 states box (final) | qa/final/f2-all-8-SkillStates-box-final.png |
| A15 | png+txt | all 8 states real / menu and curl (final) | qa/final/f2-all-8-SkillStates-slash-final.png, qa/final/curl-*-all-8-SkillStates-final.txt |
| A16 | txt | curl -i /runtime on a2 (todo-25 keys without menu) | qa/a2/curl-runtime-ready-missing-resource-a2.txt |
| A17 | log+json | oldweb run | logs/qa-oldweb.log, qa/oldweb/qa.json |
| A18 | png | regression screenshots (51 list, blocked, unavailable) | qa/final/h-51-*.png, qa/final/v1-*.png, qa/final/f-*.png, qa/final/a-blocked-after-race-desktop.png |
| A19 | log | owner-grant contract x10 | logs/g6b-owner-grant-x10.log |
| A20 | log+json | oldserver run | logs/qa-oldserver.log, qa/oldserver/qa.json |
| A21 | png | forged answer (menu absent) box | qa/final/f2-forged-menu-absent-desktop.png |
| A22 | log | static checks (rule definitions, callers, Android) | logs/static-checks.log |
| A23 | log | capabilities() probe with new-agent access, a2 vs final | logs/p-newagent-capabilities.log |

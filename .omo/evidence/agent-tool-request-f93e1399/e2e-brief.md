# E2E brief (work f93e1399)

Fixture to write: `test/fixtures/agent-tool-request-web-qa.ts` (local acceptance only; not in test:all), modelled on the committed
`test/fixtures/agent-tool-permissions-web-qa.ts` (isolated gateway, engine built from the patch manifest into a temp home,
scripted local model server, Aside CLI REPL rank 1, captures with masking, cleanup to the Trash).

Run command (one heavy test slot, background, log watched):

    env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test/fixtures/agent-tool-request-web-qa.ts .omo/evidence/agent-tool-request-f93e1399/e2e

Agents:
- NEW: created through `POST /api/agents` (managed, policy revision 0, zero grants).
- LEGACY: created through the API, then (gateway stopped) its `agent_permission_epochs` row is deleted in the ISOLATED test DB, so it is a pre-294 agent; after start its session open makes a migration card; the fixture captures that card (items visible), dismisses it through `POST /api/decisions/:id/dismiss`, restarts the gateway, and checks a NEW migration card exists (different decision id). The card is then dismissed again (cancelled state, like the operator's agent).

Scripted model (keys on the last user message; continuations start with `[agent_tool_permission]`):
- `ZGW_OPEN <url>` -> call `zgw_aside` `{operation:"open_owned", url}`; a held or pending result -> say `HELD`.
- `ZGW_REQUEST web_search search` -> call `zgw_tool_request {tool:"web_search", operation:"search"}`.
- `ZGW_READ` -> call `read {path:"MEMORY.md"}` (legacy tool; must run without a card).
- A continuation -> say `DONE` plus the first 300 chars of the result.
- Log every request's `tools` names (to prove `zgw_aside` is offered).

Rows (each a check with evidence; PASS needs all):
1. NEW and LEGACY: the first model request lists `zgw_aside`, `zgw_tool_request`.
2. `ZGW_OPEN` -> exactly one pending `agent_tool_grant` card; on the real inbox screen the card shows the readable tool name (ko "Aside 브라우저 제어", op "작업 탭 열기"); capture.
3. Allow on the real screen -> the fixture page is fetched exactly once; one continuation; the answer contains `DONE`.
4. A second `ZGW_OPEN` (new user message) -> no new card; the page is fetched again once (count 2).
5. Agent editor 'Tool permissions' shows the grant row with the readable name; revoke on the real screen (switch) -> a third `ZGW_OPEN` -> one new card.
6. LEGACY only: after its zgw_aside allow, `ZGW_READ` runs with no card (legacy tools stay); the agent's mode stays legacy (`GET /api/agents/:id/tool-permissions/catalog` `mode`).
7. `ZGW_REQUEST web_search search` (NEW) -> one card naming 웹 검색; allow -> the continuation text contains `"granted":["search"]`.
8. Editor search: empty box shows no results; type 브라우저 -> zgw_aside operation rows; 웹 -> 웹 검색 and 웹 페이지 가져오기; 파일 -> knowledge read/write/edit. Click Add for 작업 탭 열기 on an agent without that grant -> row shows 허용됨/added; a `ZGW_OPEN` then runs with no card. Captures desktop and phone width, ko and en.
9. Migration card capture shows each item (지식 폴더 읽기 ...) with its own allow/deny.
10. Cleanup: gateway, bridge, engine children stopped; fixture tabs closed; temp folders moved to the Trash; no new file under ~/.zigmini (compare listings before/after, the heavy-slots folder excepted).

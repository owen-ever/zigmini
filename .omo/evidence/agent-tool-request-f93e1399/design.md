# Agent tool request flow (work f93e1399) - design and contracts

Worktree: `~/Developer/zigmini-gateway-wt/tool-request-f93e1399`, branch `fix/agent-tool-request-f93e1399` (from origin/dev 599c1b44).

## Confirmed causes (code reading at 599c1b44)

| # | Defect | Cause (CONFIRMED by code) |
|---|---|---|
| 1 | Agent cannot ask for a permission | `src/agent/tool-catalog.ts:81-83` lists `zgw_tool_catalog/request/status` as `planned`; nothing registers them. |
| 2 | Edit screen cannot add a permission | `web/app.js renderToolPermissions` has revoke/edit/revoke-all only; no owner grant route exists in `agentToolHttp` (`src/agent/tool-permissions.ts`). |
| 3 | Legacy agent never sees `zgw_aside` | `host/omo-bridge/agent-control.ts:381-382` adds `zgw_aside` only when `grantedTools.revision >= 1`; `pushSessionPolicy` (`src/agent/tool-delivery.ts`) returns `legacy` without a push, so a legacy agent stays at revision 0. A managed agent gets revision >= 1 at open. |
| 3b | First allow on a legacy agent would hold all its tools | `deliverGrantedOperation` pushes `enginePolicy` (grants only, `missing: hold`) to the engine; a legacy session then holds read/write/edit/history/web. |
| 3c | Revoke and owner changes do not reach a live session | `publishToolPolicy` (`src/main.ts`) only broadcasts; the engine authority keeps the old policy until the session reopens. |
| 4 | Migration card shows only yes/no | `web/decisions.js toolGrantPayload` accepts only `agent_tool_grant`/`agent_tool_action`. |
| 4b | A deleted migration card is never made again | `Store.dismissDecision` closes the decision but leaves `agent_tool_migrations.state = 'pending'`; `currentMigration` returns it, so `ensureToolMigration` never makes a new card. |

## Gateway contracts (owner side, same owner auth as the existing list/revoke routes)

- `GET /api/agents/:id/tool-permissions/catalog` -> `200 { agentId, mode: "legacy"|"managed", tools: [{ toolName, toolKey, operations: string[], granted: string[] }] }`.
  `tools` is `AGENT_TOOLS` from `src/agent/tool-catalog.ts`: `zgw_aside`, `web_search`, `webfetch`, `read`, `write`, `edit`, `zgw_agent_history_search`.
  `operations` are catalog operations. `zgw_aside`: `read`, `view`, `open_owned`, `navigate`, `click`, `fill`, `close`. `web_search`: `search`. `webfetch`: `fetch`. `read`: `read`, `list`. `write`/`edit`: `write`. `zgw_agent_history_search`: `search`.
- `POST /api/agents/:id/tool-permissions/grant` body `{ operationId: <uuid v4>, toolName, operations: string[] }` -> `200 { grant, policyRevision }`.
  Idempotent by `operationId`. Errors: `400 tool_request_invalid`, `404 tool_not_found`. The owner's own action applies at once (no inbox card). It re-opens access after revoke-all, like an inbox allow.
- After an owner grant, revoke, revoke-all or edit, the gateway pushes the current policy to every live session of that agent.

## Agent side

- `zgw_aside`, `zgw_tool_catalog`, `zgw_tool_request`, `zgw_tool_status` are in the active tool list of every agent session (legacy and managed).
- A managed session also lists `web_search` and `webfetch`; the engine authority holds them until a grant exists.
- A legacy session gets the engine authority too. Its policy allows its legacy tools by name (read, write, edit, history search, web tools) plus its grants; any other tool is held for a card.
- `zgw_tool_request { tool, operation, reason? }` makes one `agent_tool_grant` card for that tool and operation. The session records the call as a held `zgw_tool_status` operation, so the allow runs that status call once and the agent continues with the result.
- The agent prompt says: when a needed tool is missing or not allowed, call it or use `zgw_tool_request`; never ask the owner to switch a setting on.

## Display names (web and Android dictionaries)

| toolName | ko | en |
|---|---|---|
| zgw_aside | Aside 브라우저 제어 | Aside browser control |
| web_search | 웹 검색 | Web search |
| webfetch | 웹 페이지 가져오기 | Web page fetch |
| read | 지식 폴더 읽기 | Read the knowledge folder |
| write | 지식 폴더에 파일 쓰기 | Write files in the knowledge folder |
| edit | 지식 폴더 파일 고치기 | Edit files in the knowledge folder |
| zgw_agent_history_search | 대화 기록 검색 | Conversation history search |

Migration items: `knowledge_read` 지식 폴더 읽기 / Read the knowledge folder; `knowledge_write` 지식 폴더에 쓰기(outputs, notes, MEMORY.md) / Write in the knowledge folder (outputs, notes, MEMORY.md); `history_search` 대화 기록 검색 / Conversation history search; `web` 웹 검색 / Web search.

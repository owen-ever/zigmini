# Tool-unit permissions (work 72f919fe) - design and contract

Owner decision (2026-11-13 KST, work commands 1-4): once an agent holds a permission for a tool, nothing inside that
tool asks the owner again. The unit of a permission is the tool, not the operation. Skills listed in the definition
never ask either. Fixed blocks that never ask (protected URLs, credential pages, frames, not-grantable tools, the
knowledge-folder write area) stay.

## Contract (gateway <-> web <-> app)

1. A grant always holds every catalog operation of its tool (`src/agent/tool-catalog.ts` CATALOG row operations).
   - Card allow (`answer`), owner add (`ownerGrant`), grant edit (`editGrant`) and the legacy migration store the full list.
   - Gateway start normalizes every existing grant row of a catalogued tool to the full list (idempotent). Reason: any
     operation of a tool already granted means the owner gave that tool; nothing he gave is lost, nothing outside the
     tool is added.
   - The zgw_aside schema gains `list_tabs`, so its registration digest changes; start rewrites existing zgw_aside grant
     keys to the current digest, so the permission stays one row and keeps working.
2. Session checks are tool-level: zgw_aside runs any operation when the policy names any zgw_aside operation
   (`asideCallDecision`, `asidePermits`); a collaboration recipient check needs the tool only.
3. Card payload shape is unchanged (`operation` stays: it is the held call's operation, used for execution). Screens
   show the tool only: no operation row, no "Tool - operation" text.
4. `GET .../tool-permissions/catalog` keeps its shape; `granted` lists the full operation list when the tool is held.
   `POST .../tool-permissions/grant` keeps its body; the server stores the full list whatever subset is sent. The editor
   adds a tool (one row per tool), not an operation.
5. `POST .../tool-permissions/:grantId/edit` keeps its body; the server replaces `operations` with the full list, so an
   edit only changes the scope. The editor has no per-operation switches.
6. The one-shot action confirmation (purpose agent_tool_action) is removed for new calls: no `/internal/agent-tools/action`
   route, no bridge requestAction, no adapter ticket check. Gateway start closes pending action cards as superseded
   (request state `superseded`, decision closed with reason `tool_action_superseded`). Reason: they only re-asked an
   action the agent already holds the tool for; allowing a stale click later is unsafe, and the agent can call again and
   run at once. Closed old cards still render in history (web/app keep the purpose for display).
7. The owner tab picker is removed: no `/api/decisions/:id/aside-targets|aside-target` routes, no web picker, no gateway
   target registry or carried target. The agent lists open tabs itself with `zgw_aside {operation:"list_tabs"}` and gets a
   handle per usable tab (protected and non-web tabs are never listed). Pending cards that waited for a tab become plain
   grant cards: allow grants the tool and runs the held call; the agent then lists tabs.
8. The managed outside-knowledge read/write block stays, but no deny-only card is shown (it never had another choice).

## Not changed (reported)

- Owner scope widening from the editor still asks once in the inbox (owner's own edit, not agent use).
- Legacy migration card (one time per pre-294 agent).
- Collaboration artifact security hold (security finding, not a tool permission).
- Fixed blocks listed above.

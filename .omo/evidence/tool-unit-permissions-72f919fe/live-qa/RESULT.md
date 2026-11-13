# Tool-unit permissions live QA

## Final result

CONFIRMED: PASS. The final live execution exited 0 and passed all 8 checks.
The repository TypeScript check (`bun run typecheck`, clean environment inside the heavy test slot) also exited 0
after both fixture changes. LSP initialization was unavailable because the installed TypeScript 7 package has no
`tsserver.js`; the successful compiler check covers both changed fixtures.

Final evidence directory:
`~/Developer/zigmini-gateway-wt/aside-action-no-reconfirm-72f919fe/.omo/evidence/tool-unit-permissions-72f919fe/live-qa/attempt-2/`.
Paths below are relative to this document.

| Check | Result | Evidence |
| --- | --- | --- |
| A fresh registered agent's first Aside call produces exactly one tool card | PASS | `attempt-2/first-call-decisions.json`, `attempt-2/agent-decision-events.json` |
| The inbox uses the whole-tool allow label | PASS | `attempt-2/tool-card-copy.json`: `Allow this tool` |
| One allow stores the whole Aside grant | PASS | `attempt-2/after-allow.json`: one active grant, operations `click, close, fill, list, navigate, open_owned, read, view` |
| The held open and subsequent read run with no second card | PASS | `attempt-2/after-allow.json`, `attempt-2/model.jsonl` |
| A later click turn produces no inbox card or action request | PASS | `attempt-2/click-decisions.json`: identical before/after lists, zero decision events |
| The actual browser click runs and its page-side effect is read back | PASS | `attempt-2/model.jsonl`: `acted:"click"` at 2026-11-13T08:11:29.518Z, then `Delete` in the page text at 08:11:29.704Z; absent in the earlier read |
| The complete agent flow has exactly one distinct tool card and no action card | PASS | `attempt-2/agent-decision-events.json`, `attempt-2/checks.json` |
| Owned resources are stopped/closed and no production-home file appears | PASS | `attempt-2/cleanup.json` |

## Runtime and target

CONFIRMED: Browser rank 1, official Aside CLI (`aside repl`). `aside guide repl` was read before REPL use.
No BrowserSkill fallback, Chrome, WebView or WebKit was used.

CONFIRMED: Final engine executable:
`~/.Trash/zgw-tool-unit-engine-yrnQ6H-f05f0022-1552-4e6d-acea-f7933f5f1524/omo/5.1.51-zgw.6/node_modules/omo-ai/bin/omo.js`.
This was the task's own manifest-built engine from the first run, reused after that run moved its temp folder to Trash.
The actual bridge executable selection is recorded in `attempt-2/gateway.log.json`.
The only model was the isolated harness's scripted localhost `fake/fake-1` server.

CONFIRMED: The isolated gateway API/web origin was `http://localhost:60557`; its home and data directory were temporary
(`attempt-2/checks.json`). No production gateway API or production database was used.

CONFIRMED: `src/agent/aside-targets.ts:90-100` blocks localhost tool targets. The requested harmless-public-page fallback
was therefore used: the public Add/Remove Elements browser demo. The agent opened its own fresh tab with a unique
fragment. `Add Element` inserts a `Delete` button in that tab's DOM. No LAN-page exception or product-policy change
was needed. Tab listings retained only IDs, active flags and this run's ownership flags; user titles and URLs were
not written to evidence. The pending LAN-origin question became unnecessary once this permitted fallback worked.

## Cleanup and preserved first failure

CONFIRMED: `attempt-2/cleanup.json` records the isolated gateway, bridge, OMO and scripted model shutdown; both fresh
harness temp folders moved to Trash; zero owned tabs remaining; browser tab count 15 before and 15 after; active tab
unchanged. A recursive directory-name-only inventory of `~/.zigmini` found 133319 entries before and after, with
zero additions (heavy-slots excluded). No production-home file contents were opened.

CONFIRMED: Root `checks.json` and `cleanup.json` preserve the first failed attempt. The failure was a fixture mistake:
it expected input operation names `list_tabs` and `close_owned` in the grant's catalog-operation list. The actual
stored names are `list` and `close`, as defined in `src/agent/tool-catalog.ts:155-157`. The complete actual grant was
already correct. That run also stopped its processes, closed its tabs and moved all 3 temp roots to Trash, with
zero production-home additions. It is not the final acceptance result.

## Changed scope and unrun work

CONFIRMED: Only these source fixtures changed:

- `test/fixtures/agent-tool-permissions-web-qa.ts`: replaces the obsolete operation/picker/action-card chain with the
  acceptance flow above, API/adapter/page evidence and cleanup reporting.
- `test/fixtures/agent-tool-request-web-qa.ts`: fixes the same now-stale operation-specific card labels, editor add
  selector and one-operation grant assertion; removes obsolete picker redaction and checks the new allow label.

The companion request fixture was typechecked but its separate live scenarios were not run. No product source,
host implementation, web implementation, Android files or docs changed. No commits or state-changing Git commands
were run. No acceptance check remains blocked.

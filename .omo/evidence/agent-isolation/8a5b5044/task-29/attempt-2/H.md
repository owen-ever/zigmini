# task-29 attempt 2 H

Input: verify-attempt-1.json (needs-fix 0.88). Scope from the orchestrator: F1, F2 (blocking); F3, F4, F6 (non-blocking); F7 skipped (no Android test pattern pins the thread tool names; recorded for todo 30 by the verifier).

## F1: the way back after Revoke all tool access
Code fact: while access is blocked every agent request is refused (src/agent/tool-permissions.ts:591 agent_access_blocked) and revoke-all closes the pending cards (tool-permissions.ts:1126-1146). Only the owner's add from the search opens access again.
Places fixed (every copy that offered the inbox path in the blocked state):
- web/i18n/agents.js agents.tool.blocked.help EN and KO: now only the search.
- web/i18n/agents.js agents.tool.all.confirm EN and KO: same wrong second path removed.
- web/app.js renderToolGrantRow: a revoked row showed agents.tool.reallow ("... or allow the agent's next request in the inbox") also while all access is blocked; the line now shows only while access is open (single revoke, where the inbox path is real). The blocked-help comment was corrected.
- docs/manual.md and docs/manual.ko.md (2.11 Tool permissions): blocked state refuses new requests with no card; the way back is **Search permissions** / **권한 검색**.
- docs/operator.md and docs/operator.ko.md (Agent tool permissions, Editing and revoking): revoke-all closes pending cards and refuses requests (agent_access_blocked) until the owner adds a tool from the search.
- Kept: agents.tool.reallow itself (after a single revoke access stays open, so the agent's next request does reach the inbox; test/unit/agent-tool-web.test.ts:406 pins it). Android has no revoke-all or blocked-recovery copy (grep of android/core strings: 0 hits).
Tests (repo pattern: test/unit/agent-tool-web.test.ts already pins shipped Korean copy for this view, line 489):
- Updated the all.confirm pin to the corrected copy.
- Added a shipped-copy pin for agents.tool.blocked.help in the existing T26 blocked-access test, and extended the same test with a revoked row: the row renders and has no .pe-tool-reallow.
- Fail-first: run 1 (pins changed, old dictionary): 61 pass / 2 fail (the two pinned cases). Run 2 (dictionary fixed, app.js not yet): 62 pass / 1 fail (reallow shown under blocked access). Final gate below passes.

## F2: bug 546 = bug 266
Removed entry 546 and its table row. Bug 266 gets one observation line with the seeds 1907890818400124 (ARETURN#0:returnNull) and 1912883953386024 (IFEQ#0:negate), the 474dcca5 reproduction and the task-28 evidence paths; its cause stays 추정. Number 546 is left unused (not renumbered). CHANGELOG now names bugs 522-545 and 547-550 and says 546 is the existing bug 266.

## F3, F4, F6
- F3: operator.ko.md "섷니다" -> "셉니다", "풀니다" -> "풉니다".
- F4: operator.md and operator.ko.md say background memory is off for every registered agent, with or without a tool policy, and only sessions that are not registered agents (main, work, ordinary CLI) keep it.
- F6: CHANGELOG bundle entry again says bug 434 (the image switch was process-wide) is fixed (base 4b0d0c0e wording: "Bug 434 (image switch was process-wide) is fixed").

## Gates on the final bytes (once)
- tsc: `bun run typecheck`, heavy test slot, clean env: exit 0 (gates/tsc-2.exit). A first try (gates/tsc.exit 127, "tsc: command not found") ran before node_modules was cloned; see F.md.
- Doc and i18n units, one heavy test slot: agent-tool-web, agent-web, agent-tool-names, agent-editor-update, agent-collaboration-web, settings-i18n-web, ui-language, web-i18n-c, manual, manual-layout, manual-compact: 285 pass / 0 fail, 11 files (gates/units.exit 0).
- Android: not run; no Android bytes changed in this attempt (ScreensStrings.kt hash equals attempt 1).
- Numbers 522-553: after a fresh fetch (origin/dev 693ebcbe), 921 refs and every other worktree have no heading in that range; origin/dev CHANGELOG mentions: (no output).
- Scan: see cleanup.md.

## Measurements
pre-failfirst at=2026-12-05T12:00:29Z free_kib=71359484 fseventsd cpu=0.6 rss_kib=12288
pre-gates at=2026-12-05T12:02:14Z free_kib=71335504 fseventsd cpu=0.0 rss_kib=5584
post-gates at=2026-12-05T12:03:05Z free_kib=71419804 fseventsd cpu=0.2 rss_kib=5824

# agent-ux-ae654616 wave 3 fix 3 (todo 12, gate review T12-C1/C2/C3) - mutation runs

Pairs: agent-api (test/unit/agent-api.guards.ts <-> test/mutation/agent-api.test.ts) and agent-web (test/unit/agent-web.guards.ts <-> test/mutation/agent-web.test.ts), run through the heavy mutation slot in a clean `env -i` environment, foreground, from the worktree.
Command: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 bun run heavy mutation -- bun run test:mutation agent-api agent-web` (replays with `ZGW_MUTATION_SEED=<seed>` and one pair name).
New regions: agent-api `function previewSource(`, `private preview(`, `if (path === "/api/agents/preview")` (5 lines); agent-web `export function previewRequest`, `export function previewState` (the region `export function effectiveFields` is gone with the function; `inheritedFields(` and `applyLayer(` stay, the rows still read them).

| run | agent-api | agent-web | note |
| --- | --- | --- | --- |
| 1 fresh | seed 755076725: 15/16 | seed 1725075417: 24/24 | survivor: `>` -> `>=` on the preview's 64 KB check (src/agent/api.ts previewSource); the guard probed 65537 bytes only. mutation-w3-fix3-run1.txt |
| 2 fresh, after the 65536-byte boundary assertion | seed 1613065478: 15/16 | seed 1358942135: 23/24 | survivors: deletion of the preview route's content-length pre-check (src/agent/api.ts); `===` -> `!==` in applyLayer's registry lookup (web/agents.js) - the keyed-layer coverage had gone with effectiveFields. mutation-w3-fix3-run2.txt |
| 3 replays after the guards | replay 1613065478: 16/16 | replay 1358942135: 24/24 | mutation-w3-fix3-run3-replay.txt |
| 4 fresh | seed 1912738949: 16/16 | seed 1363964074: 24/24 | mutation-w3-fix3-run4-fresh.txt |

Guards added for runs 3-4: agent-api `preview-evaluates-the-text-as-a-save-reads-it-back-and-writes-nothing` now pins 65536 bytes -> 200 beside 65537 -> 413, and a request announcing 327681 bytes (`content-length`) -> 413 beside 327680 -> 200; agent-web `web-research-moves-between-can-and-cannot-with-the-switch-and-no-skills-is-said-so` now pins the rows of a new editor under a keyed defaults.md layer (`rules: {install: false}` keeps the package `rules.gateway` row, `skills` replaces whole). The same assertions were added to the unit tests.
Survivors after run 4: 0. EQUIVALENT lists: unchanged (empty for both pairs). No time limit was raised.
JSON evidence of the agent-web runs (written by the runner to .omo/evidence/mutation/, moved beside this note): the four files named by their seeds (1725075417, 1358942135 x2, 1363964074). The agent-api runner prints its JSON into the run output (AGENT_API_MUTATION_JSON lines in the txt files).

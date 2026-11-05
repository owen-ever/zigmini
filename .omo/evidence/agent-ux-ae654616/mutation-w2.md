# agent-ux-ae654616 wave 2 (todos 9-13) - mutation runs

Command (heavy mutation slot, clean env): `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 bun run heavy mutation -- bun run test:mutation agent-web profile-prompt agent-control`. Seeds are random per run; a replay sets ZGW_MUTATION_SEED. Per-mutant JSON files of each run sit beside this file (`*-agent-web-seed*.json`, `*-profile-prompt-seed*.json`); agent-control prints its JSON into the run log.

## Run 1 (mutation-w2-run1.txt) - after the todo 13 commit
- agent-control seed 217656091: 29/30 killed. Survivor: host/omo-bridge/agent-control.ts:77 statement-deletion of `if (missing(error)) return { lines: [], more: 0 };` in listArea (region "function listArea(", wave 1 todo 4): a missing area folder must list as empty instead of failing the whole files block.
- agent-web seed 1931998952: 23/24 killed. Survivor: web/agents.js draftRows equality-flip (`typeof row.name === "string"` -> `!==`), region "export function draftRows" added in todo 11; the guard did not exercise draftRows.
- profile-prompt seed 1409246238: 16/16 killed (10 documented equivalents excluded, unchanged).

## Guards added (test/unit/*.guards.ts, no test weakened, no limit raised)
- agent-control.guards.ts "a missing area folder lists as (none) and keeps the files block instead of failing the listing": removes knowledge/source, expects the <agent-files> block with (none) for source/ and the outputs/ file, and no knowledge_listing_failed warning.
- agent-web.guards.ts "the-create-request-carries-the-draft-id-and-no-other-save-does": draftRows rows (string id only, null name, "" time), draftLoadRequest/discardDraftRequest, and the exact PUT requests of an existing agent and of the defaults (method, path, body).

## Replay (mutation-w2-replay.txt)
- agent-web seed 1931998952: 24/24 killed. agent-control seed 217656091: 30/30 killed.

## Run 2 (mutation-w2-run2.txt) - fresh seeds after the first guards
- agent-control seed 1591215556: 30/30. profile-prompt seed 154539237: 16/16.
- agent-web seed 282752324: 23/24. Survivor: web/agents.js saveRequest statement-deletion of the defaults branch (region "export function saveRequest", todo 11); the guard compared only the body keys of the defaults request. Guard extended to the exact method/path/body of the defaults and existing-agent requests.

## Run 3 (mutation-w2-run3.txt) - replay + fresh seeds after the second guard
- agent-web seed 282752324 (replay): 24/24.
- Fresh: agent-control seed 1057592954 30/30, agent-web seed 1607758810 24/24, profile-prompt seed 1012729460 16/16. MUTATION_RUN files=3 passed=3.

## Ratio for this wave
New test cases in todos 9-13: 7 unit tests (profile-prompt 2, agent-web 5) + 7 guard tests (profile-prompt 1, agent-control 2, agent-web 4) = 14; guards 7/14 = 50% (>= 20%). The guards run inside the unit files (GUARDS loops) and as the mutation pairs' kill criteria.

~/.zigmini: no new file outside heavy-slots/, data/ and logs/ before vs after each run (find -newer marker: 0).

# QA-T25-H (normal path)

Tree: feat/agent-isolation-8a5b5044-w5-t25 on d0103dc2, uncommitted; source SHA-256 per file in doneclaim.json (gates/gate-bytes.json).
Command: `bun test test/unit/agent-tool-web.test.ts test/unit/agent-control.test.ts test/contract/agent-api.contract.test.ts test/unit/agent-tool-application.test.ts test/contract/agent-tool-application.contract.test.ts` (gates/g-planqa.log), clean env, slot `test`.
Gateway: a real `bun src/main.ts` process in an isolated home (harness `startQuestionGateway`), talking to a wire-level engine that answers the two-step boundary the way permission-system/dispatch.js does (install ACK with content digest and binding digest, then the activate of exactly that install). No model runs.

## Scenario `QA-T25-H: zero grants, an allow waiting for the activate ACK, applied, then a revoke; saved and applied skills differ` (pass)

Observed through the owner API (`GET /api/agents/:id/tool-permissions`, owner cookie + page nonce):

| Step | Observed value |
| --- | --- |
| New agent, no session open | `mode: managed`, `baseline: []`, 0 grants, `application = { state: no_session, appliedRevision: null, sessions: [] }` |
| Session opens (`GET /api/commands`), engine installs and activates the zero-grant policy | `application.state = applied`, `appliedRevision = start`, session `{ state: applied, revision: start }` |
| Owner adds `read` while the engine holds the activate | add answers `policyRevision = start + 1`; list: `state = pending`, `appliedRevision = null`, session `{ state: installed, revision: start + 1 }`, `policy.appliedRevision = null` |
| Engine activates | `state = applied`, `application.appliedRevision = policy.appliedRevision = start + 1` |
| Owner revokes the grant | `state = applied` at `start + 2`, 0 grants |
| Catalog `all` | `read` addable, `bash` not_offered, `thread_bind` unsupported, `zgw_work_report` blocked, `zgw_tool_catalog` baseline |
| Saved vs applied skills | `GET /api/agents/:id` `fields.skills = [alpha, beta]`; `GET /api/agents/:id/runtime` `session: open`, `skills: { state: applied, manifest, items: [alpha ready] }` |

Each wait is a subscription to the exact engine frame (activate of revision N, or the exposure of revision N that follows the recorded activate) taken before the action; no sleep.

## Crosswalk rows (T25)

- tools-permissions:B-F04 (save -> current policy -> same-revision ACK -> expose): the list only says applied after the activate ACK of that revision was recorded and exposed (rows above).
- operator-contracts:H-G04 (saved grant vs session ACK): `installed`/`pending` while the activate is held.
- operator-contracts:H-G02, skills-engine:C04, collaboration:G20, roles-runtime:RR-09, operator-contracts:H-R03: `/runtime` shows the open session's applied manifest and definition SHA (`skills.appliedSha`) next to the saved definition SHA and the SHA recorded at the open (`recordedSha`); the command menu already follows the applied manifest (todo 5, now through the shared `agentSkillsReport` reader).
- tools-permissions:B-F01: the owner catalog now names every catalogued tool with its state (`all`); the add/request set itself is unchanged (decision candidate, progress.md).
- tools-permissions:B-F10, operator-contracts:H-R05: legacy agents show `mode: legacy` and the name-only `baseline` (LEGACY_SESSION_TOOLS), never as grants (guard "the owner list names the mode and the legacy baseline").
- roles-runtime:RR-03, collaboration:G01, operator-contracts:H-R06, operator-contracts:H-R01, operator-contracts:H-R02, files-data:D07: RETAIN/LIMIT rows. Not changed by this todo; their existing contracts pass (gates/g-planqa.log agent-control, gates/g-affected.log, gates/g-tool-contracts.log).

## Unit guards (normal cases)

`test/unit/agent-tool-application.test.ts` (17 guards, all pass in gates/g-units.log and gates/g-planqa.log): applied only with the activate ACK of this revision, digest and binding; lowest applied revision across sessions; owner list carries `application` and `policy.appliedRevision`; catalog state per tool; the full catalog row shows a grant of exactly that tool.

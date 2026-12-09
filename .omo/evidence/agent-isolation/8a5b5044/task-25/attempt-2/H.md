# QA-T25-H, attempt 2 (added cases only; attempt-1 H.md stays valid)

Bytes: attempt-1 product code unchanged; attempt 2 changes tests only (doneclaim.json sourceSha256; gates/gate-bytes.json).

## Contract `QA-T25-H/F: /runtime reports the open session's skill report: applied with its SHA, not_ready, unknown for a failed report` (pass, gates/g-planqa.log)

Real gateway process, wire-level engine. Saved `skills: [alpha]`.

| Step | `GET /api/agents/:id/runtime` |
| --- | --- |
| No session open | `session: none`, `skills: null` |
| Session open, engine reports ready with `appliedSha = definitionSha` | exact body: `convId`, `definitionSha`, `recordedSha = definitionSha`, `session: open`, `skills = { state: applied, appliedSha: definitionSha, manifest, items: [alpha ready] }` |
| Engine reports `ready: false` | `skills = { state: not_ready, appliedSha: null, manifest: null, items: [] }` |
| The report request fails | `skills = { state: unknown, appliedSha: null, manifest: null, items: [] }` |

## Guard `QA-T25 the runtime view reports the session's own skill report ...` (test/unit/agent-isolation-t05.guards.ts; pass in gates/g-planqa.log and gates/g-units.log)

Real Hub + OmoClient over the t05 wire double, the extension's real `zgw.agent_skills` handler: `hub.agentRuntime` without a session; the extension's own report (applied, `appliedSha` and `manifest` equal to the extension's values, items exact); `ready: false` with entries -> not_ready, nothing listed; non-string `appliedSha`/`manifest` -> null, extra entry fields dropped; malformed entries/lists (`{name}` only, `{state}` only, `[null]`, a string, no list, `null` report) -> unknown; a failed request -> unknown with the session still `open`.

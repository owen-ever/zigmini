# Task 30 A: misuse the final gate must catch

| Misuse | Where it is caught | Evidence |
| --- | --- | --- |
| An engine that only advertises `agent_tool_authority_binding` (or lacks it) is pinned | installer probe opens a managed session and requires the unbound refusal, an exact install and an exact activate; each wrong step is `engine_capability_missing` and the probe session is closed | `agent-tool-packaging.guards.ts` 2 new guards (9 wrong answers + 3 broken opens); real smoke on rev 10 fails, rev 11 passes |
| A shipped manifest drifts from the fixtures (same patch list, other bytes) | `isolationBaseManifest` throws `contract_engine_isolation_base_mismatch` for a changed patched or original hash, a missing or extra file, the base's own revision, a candidate whose original is not the base's patched | `contract-engine.guards.ts` 3 new guards + 1 for the cache readiness of the base build |
| A guard silently runs against the shipped engine (double patching) or the production engine | `isolationBaseRoot` is the base build next to the engine under test; missing base is `isolation_base_engine_missing`, never a fallback | contract-engine guards; agent-isolation units on the base |
| Grant of an engine browser/desktop tool without an enforcing adapter (held-call card, stored legacy grant, another source's key with the same engine name) | catalog `grantable: false` (NO_ADAPTER_TOOLS) -> `policyExclusion` `not_grantable` -> no card (403 `tool_not_grantable`), no engine policy entry, suspended in the list, recipient check denies | t01 guards, t01-gate API test, real-engine policy-gate contract (see F.md) |
| Owner pre-grant list widened | `OWNER_GRANT_TOOLS` = 7 + thread_close + thread_archive; the three are `ownerGrantable: false` and listed as `blocked` | t26 guard "nine tools owner-grantable", t01 routes guard |
| A mutation spec that throws before mutating counts as green | the runner reports `MUTATION_FILE_FAILED`; stale anchors fixed by meaning (bug 554, agent-api, extension, f4 copy) | mutation.md |
| Order-dependent turn guard passes only by luck | the guard resets onboarding through the engine's own RPC and checks `completed: false` first | t11 order run (F.md) |
| A test deletes an engine clone whose modules stay loaded, so a later file's import gets a module reading deleted files (T12 ENOENT) | in-process engine clones (t05, t08, t09, t12) are removed only at process exit (`removeOwnedTempAtExit`) | repro t05 -> T12 with `./` paths: 38/1 before, 39/0 after (F.md); owned-temp exit guard (single and double registration, folder already gone) |
| A thread control grant naming no session is refused (or a non-thread class treated as one) | `unnamedCovers` owned_session/owned_thread branch | t08 guard "a thread control grant naming no resource covers its session resource" (kills the :325 flip) |
| A blocked agent is offered an inbox way back | app.js lines guarded by actual-source mutants of the empty hint and the revoked-row line | `agent-tool-blocked-web` guards + mutation spec |
| Fake engines advertise capabilities other than the shipped ones | one shared source `test/fixtures/engine-capabilities.ts` reads `src/engine/compat.json`; t02/t16 negative guards kept | agent-api 4/8 -> 12/0 |
| Attachment scenarios run on an engine without isolation patches | `withAgentWorld` builds the isolation candidate clone | attachment-flow 10/0 |
| Code-tools contract silently skips when tsserver/ast-grep are missing | inputs from pinned devDependencies; missing input fails with a message | 0/5 -> 5/0; bad override fails |
| A non-candidate work runs a stall check | reconcile-stall guard | kills work.ts:1480 flip |
| A main Stop while a durable main turn exists leaves the provider retry armed (merge regression) | dev's bug-556 condition ahead of our idle branch | provider-retry-resume-native 6/1 -> 7/0 |
| An unlocked artifact move moves a file a live writer holds | t04 guard with a real kernel lock | kills file-core.ts:473 |

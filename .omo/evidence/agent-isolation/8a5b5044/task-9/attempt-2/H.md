# Task 9 attempt 2: happy paths

HEAD: `e80fe5afaf07eb0c25cb898c613335dfc2cc2e2b`, uncommitted changes. Candidate manifest: `4d53e1e5b470978e107fc5cc21cebe405dbbcba755cabfe457792cba97d8fe9f`. E2 shipped manifest: `6ba5b04bd562aab08cf1b82c4634cbcfe5ebf446b976a5519df348a06d1e3435`.

The orchestrator authorized an owned APFS clone of the full versioned E2 engine root. The remaining runs set AGENT_TOOL_ENGINE_SOURCE to `$RUN_TMP/zgw-contract-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw` and ZGW_CONTRACT_ENGINE_CACHE to `$RUN_TMP/zgw-contract-engine`, matching contractEngineDir's append-version contract. The shared tree is never a runner's cache or source after this change.

## Registered-path plan QA

Command: clean environment plus `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts`.

Exit 0. The isolated engine, authority boundary, restricted execution, network and provider suites passed: 22, 9, 11, 8 and 5 tests respectively. The outer run reported 8 passing tests, including the 3 cleanup contracts.

- P01 and P08: an allowed OpenAI request carried web_search_preview and image_generation. Its image was published once under outputs/generated-images through the output owner.
- P02, P09 and P10: Anthropic server search, bash and tool search followed their own grants. Deferred discovery did not permit execution.
- P03 through P07: the real-process scripted transports sent each allowed search variant once. Moonshot used its separate $web_search registration.
- Scoped image bypass stayed per session, not process-wide.
- Main/work without managed authority kept native dispatch behavior.

## Attempt-2 regressions

- `bun test test/unit/agent-isolation-t09.test.ts test/unit/agent-model-lanes.test.ts`: 14 pass, 0 fail after the runtime-reuse correction.
- The real `omo-ai/bin/omo.js --mode rpc` case refused a Sonar side request while the foreground session was on another model: side wire requests 0, retry/fallback events 0.
- The registered-path late Claude SDK test passed: governed sends 0, main sends 1, work sends 1, actual vendor calls 0. It uses a local SDK-shaped transport behind the real runtime and extension chain; it does not call Claude.
- API lane guards preserve saved records, refuse blocked saves and startup, and keep inherited/default, Devin, Cursor API and other checked lanes working. Main can still start on Cursor CLI.
- See `visual.md` for the actual web component captures and the reused Android error path.

## Audit coverage

This repeats the attempt-1 P01-P10 happy cases on the new candidate and adds V9-1 through V9-4. The task-8 network suite covers the shared T017/T018/T019 and T081/T082/T083 network/MCP paths. Native image publication remains the task-9 portion of S28; client image file handling remains task 12.

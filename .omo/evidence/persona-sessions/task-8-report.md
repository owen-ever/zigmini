# Task 8 report

```json
{
  "task": "8 main read-only tool zgw_persona_list",
  "changed_files": [
    "host/omo-bridge/task-control.ts",
    "src/main.ts",
    "src/persona/list.ts",
    "test/unit/persona-list-tool.test.ts",
    "test/unit/persona-list-tool.guards.ts",
    "test/mutation/persona-list-tool.test.ts",
    "test/contract/persona-list-tool.contract.test.ts"
  ],
  "tests": [
    {
      "command": "bun test test/unit/persona-list-tool.test.ts",
      "result": "6 pass, 0 fail"
    },
    {
      "command": "bun test test/unit/persona-list-tool.test.ts test/unit/agent-name.test.ts test/unit/work.test.ts test/unit/persona-api.test.ts",
      "result": "111 pass, 0 fail"
    },
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/contract/persona-list-tool.contract.test.ts",
      "result": "1 pass, 0 fail (isolated gateway: two personas listed, 401 wrong token, 405 POST, trashed persona absent, no knowledge/body text)"
    },
    {
      "command": "ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/persona-sessions env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun test test/mutation/persona-list-tool.test.ts",
      "result": "seed 1121519525, killed 3/3, survived 0"
    },
    {
      "command": "bunx tsc --noEmit",
      "result": "exit 0"
    }
  ],
  "manual_qa": [
    ".omo/evidence/persona-sessions/task-8.json",
    ".omo/evidence/persona-sessions/2026-10-30T141526.294Z-persona-list-tool-seed1121519525.json"
  ],
  "cleanup": [
    "contract test stopped its isolated gateway and fake RPC and removed its temp home (asserted in test); unit test closed its server and temp dir; no browser, bridge or OMO child started"
  ],
  "risks": [
    "link is gateway-relative \"/#conv=<convId>\": the gateway does not know its public origin and the web has no deep-link routing yet (todo 10 should read #conv=); change list.ts if todo 10 picks another form",
    "mutation sample is only 3 mutants because list.ts is tiny",
    "the one-sentence description of the tool lives in the tool description; main prompt text untouched"
  ]
}
```

Mutation: seed 1121519525, killed 3, survived 0.
Out-of-scope bugs found: none.

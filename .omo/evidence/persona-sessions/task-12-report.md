# Task 12 report

```json
{
 "task": 12,
 "changed_files": [
  "host/omo-bridge/persona-control.ts",
  "src/main.ts",
  "src/store.ts",
  "test/fixtures/fake-model.ts",
  "test/fixtures/persona-control.ts",
  "test/contract/persona-history.contract.test.ts",
  "test/contract/persona-research.contract.test.ts",
  "test/mutation/persona-history.test.ts",
  "test/unit/persona-history.guards.ts",
  "test/unit/persona-history.test.ts"
 ],
 "tests": [
  {
   "cmd": "bunx tsc --noEmit",
   "result": "exit 0, no output"
  },
  {
   "cmd": "bun run heavy test -- bun test test/contract/persona-history.contract.test.ts test/contract/persona-research.contract.test.ts test/unit/persona-history.test.ts",
   "result": "8 pass, 0 fail"
  },
  {
   "cmd": "bun test test/unit/persona-control.test.ts (with history unit)",
   "result": "24 pass, 0 fail"
  },
  {
   "cmd": "bun run heavy mutation -- bun test test/mutation/persona-history.test.ts",
   "result": "seed 118714807, killed 15, survived 0"
  }
 ],
 "manual_qa": [
  ".omo/evidence/persona-sessions/task-12.json",
  ".omo/evidence/persona-sessions/task-12-mutation.json"
 ],
 "cleanup": [
  "contract tests printed cleanup receipts: gateway exited, fake model exited, temp homes removed"
 ],
 "risks": [
  "Fixed fake-model.ts findLast typing error (tsc lib target)."
 ],
 "out_of_scope_bugs": []
}
```

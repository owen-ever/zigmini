# Q-07 (292 x 294) evidence

- base: e3e1118e; branch gap/q07-56c69b17
- typecheck: tsc --noEmit exit 0
- unit (new): test/unit/agent-collaboration-tool-permission.test.ts 9/9 pass after; 9/9 fail on a base copy (unit-fail-before-base.txt)
- contract (new, real pinned engine clone with agent-tool-authority patch): pass (contract-pass.log); fails with the bridge line signing activationId null (contract-fail-before-bridge-null.log)
- unit suite: agent-collaboration-*, hub, agent-web, agent-tool-* = 936 pass 0 fail (unit-suite.log)
- contract suite: agent-collaboration-*.contract + agent-tool-*.contract = 0 fail (contract-suite.log)
- mutation (fresh seeds): 4159250256 6/6 killed, 0 survivors, watchers 5/10; 3503234443 6/6 killed, 0 survivors, watchers 5/10 (mutation-run-1.log, mutation-run-2.log); existing admission (seed 3590363266, 0 survivors) and store (seed 2174009913, 40/40 killed) mutation suites still pass with the adapted fixtures
- equivalent mutants excluded: none

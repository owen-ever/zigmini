# Improvement 504 evidence (work 523319bd)

| File | What it shows |
| --- | --- |
| `before-fix-unit.txt` | The new guards on origin/dev `0c16686a` (no tool): 5 fail, 1 pass. The passing guard checks the owner and role refusals, which run before any operation and already existed. |
| `after-fix-unit.txt` | The same guards on this branch: 6 pass. |
| `contract-run1.txt` to `contract-run3.txt` | Failed runs of the new contract test while the test itself was wrong (a card read before the start command was accepted, request matching by user text, a final read racing main's work notice). No product change came from them. |
| `contract-run4.txt` | The contract test passes: real gateway (`bun src/main.ts`), bridge and OMO on the fake model, isolated temp home and free ports. |
| `isolated-gateway-retitle.json` | Before and after of that run: card, work row, commands, reports, native session, work model requests; the `work.status` frame; the work session's refused retitle (403 `role_forbidden`); the finished card. |
| `mutation-run.txt`, `mutation/*seed1221279669*`, `mutation/*seed1727757382*` | `bun run test:mutation work-retitle work-bounds`: new guards 20/20 killed (seed 1221279669, 23 candidates), work-bounds 20/20 (seed 1727757382). |
| `mutation-run-all23.txt` | Same seed 1221279669 with all 23 candidates: 23/23 killed. |
| `existing-mutation-regions.json` | Every existing guard region on the changed files gives the same mutant ids on origin/dev and on this branch (42 sets, 0 differing). |

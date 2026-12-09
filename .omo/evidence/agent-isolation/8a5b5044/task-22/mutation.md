# Mutation (todo 22, work 8a5b5044)

Command: `bun test test/mutation/agent-isolation-t22.test.ts` with ZGW_MUTATION_COUNT=1000 (every candidate), fresh random seeds, through the dev slot launcher (kind mutation). Regions: src/agent/collaboration.ts (scoped stage, receipts, owner transfer route), src/attachments/service.ts (selectExport, exportBytes), src/agent/collaboration-admission.ts (eligibility), host/omo-bridge/agent-control.ts peerScanCopy (D10).
Results: mutation-runs/*.json (seed, every mutant, killedBy, survivors).

| Run | Seed | Result | Note |
| --- | --- | --- | --- |
| 1 | 523607936 | 39/63 | first full run on these regions; 24 survivors |
| 2 | 1227604223 | 39/63 | same 24 survivors |
| 3 | - | not executed | waited the full alarm for the exclusive mutation slot (held by another process); no seed printed |
| 4 | 1928565959 | 56/59 | after the new guards; 3 survivors |
| 5 | 1690481686 | 56/58 | 2 survivors (exportBytes byte check) |
| 6 | 483912980 | 56/58 | same 2 |
| 7 | 439056620 | 58/58 | final bytes, 0 survivors |
| 8 | 1311988687 | 58/58 | final bytes, 0 survivors |

Survivors of runs 1-2 were gaps in the guards: owner answer validation, the GET/POST route split, a scoped artifact with and without the source's grant, the unknown-stage wire retry, staging with no exporter port, export preflight input validation, the exporter's byte check, and D10's absent request folder. Each now has a guard (test/unit/agent-isolation-t22.guards.ts).

EQUIVALENT (5, each with its reason in test/mutation/agent-isolation-t22.test.ts):
- collaboration.ts stageReceipt `if (!artifact) throw artifact_missing` deletion: staged is set only with its artifact row in one transaction, and no row is deleted.
- service.ts exportBytes `isDeepStrictEqual(current, receipt)` deletion: grantReceipt builds the same fields from the same rows, and a grant changes only by revocation, which grantReceipt refuses first.
- collaboration.ts answerTransfer provider check (deletion and && flip): the provider runs only for attachment and path stages; path stages never wait for an owner answer; without an exporter the admission gate refuses first (guarded).
- collaboration.ts stageScoped listConversations(true): beginAgentStage refuses the hidden target with the same agent_not_found; the extra preflight row can never be read back, because a newer grant needs a newer owner Send, which ends the old call's binding (binding_mismatch, observed).

New tests in todo 22: 17 unit guards (all mutation sentinels: the SPEC runs them against every mutant) + 4 contract cases (T22-H/F/A, T22-A peer scan D10) = 21; sentinels 17/21 = 81% (>= 20%).
Not in CI; local run only.

# Command 21 documentation lane

Checkout: ~/Developer/zigmini-gateway-compaction-784504a7, branch feat/gateway-provider-compaction, baseline 4d0f1b50cb78a951882c0cce052ebb19e9e72adc. No commit.

## Changed sections (one paragraph added to each file, 2 lines per file in numstat)

| File | Section | Placement |
| --- | --- | --- |
| docs/operator.md | "Keeping busy sessions" | After the native compaction paragraph, before "Summary model and recovery" |
| docs/operator.ko.md | Matching Korean section | After the native compaction paragraph, before "요약 모델과 실패 복구" |
| docs/manual.md | "Conversation summaries" | After the summary failure paragraph |
| docs/manual.ko.md | "대화 요약" | After the summary failure paragraph |

## Correspondence of claims

| Claim | EN | KO | Source basis |
| --- | --- | --- | --- |
| Main and work `open_session` set the existing `promptSurface: "app"` | operator | operator (manual: plain wording "app mode") | Approved command21 plan lane 1 (src/hub.ts, src/work.ts, owned by gateway lane); engine RPC field `open_session.promptSurface` (`terminal`/`app`/`chat`) in senpi rpc-mode.d.ts and custom-capability.d.ts |
| Engine builds the session prompt for an app screen, not a terminal | yes | yes | custom-capability.d.ts PROMPT_SURFACE_CAPABILITY comment |
| No new setting, no model-preset change | yes | yes | Plan immutable boundaries |
| No guarantee that every answer follows a requested format such as valid JSON | yes | yes | Task contract |
| Compaction failure recovery, explicit retry, provider isolation, precedence unchanged | operator: all four; manual: recovery | same | Existing adjacent sections left unchanged |

## Verification

- Read all four changed paragraphs against the contract and engine field names.
- `git diff --check` on the four docs: exit 0.
- Not touched: CHANGELOG, patch notes, source, tests, plan, budget ledger, live verifier files.
- No model calls, builds, tests or runtime resources. Nothing to clean up.

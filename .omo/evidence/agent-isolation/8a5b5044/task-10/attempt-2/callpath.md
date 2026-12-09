# Todo 10, attempt 2: call-path regressions, todo 1/7/8 QA, typecheck, boundary, known failures

All on the final source tree (HEAD `cf0ad1d8` + uncommitted todo 10 changes), clean `env -i` prefix, one heavy slot per command, foreground. Logs under `logs/` (home and temp roots replaced by `~`/`$RUN`).

Call-path search: `git grep -l` over `test/` for `agent-tool-adapters`, `agent-execution`, `agent-control`, `agent-code-probe`, `agent-isolation-candidate` (changed modules, fixture and manifest). Every listed test file below was run; guard/fixture files run through their test files.

| Batch | Command | Result | Log |
| --- | --- | --- | --- |
| Unit call path + todo 1 (catalog, t01-gate), todo 7 (agent-tool-execution), todo 8 (t08), todo 4/plan QA (agent-tool-adapters) | `bun test test/unit/{agent-collaboration-extension,agent-control,agent-history,agent-isolation-t01-gate,agent-isolation-t03,agent-isolation-t04,agent-isolation-t05,agent-isolation-t08,agent-isolation-t10,agent-tool-adapters,agent-tool-catalog,agent-tool-execution,agent-tool-held,agent-tool-permissions,agent-tool-request,profile-prompt,release-pack}.test.ts` | 461 pass, 0 fail, exit 0 | `resume-callpath-unit.log` |
| Plan QA (T10/T08) + T07 QA + todo 1 gate + t10 real engine | `bun test test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts test/contract/agent-tool-isolation.contract.test.ts test/contract/agent-code-tools.contract.test.ts test/contract/agent-tool-policy-gate.contract.test.ts` | exit 0. Wrapper processes: engine 22/22, authority-boundary 9/9, restricted-exec (T07 H/F/A incl. T07-F pre-abort, copy error, timeout, descendants, publish failure) 11/11, network (T08) 8/8; files 14/14 | `resume-callpath-contract-plan.log` |
| Contract consumers | `bun test test/contract/{agent-collaboration-tool-permission,agent-control-native,agent-research,agent-tool-aside-hold,agent-tool-registry,attachment-engine,agent-memory-identity}.contract.test.ts` | 42 pass, 0 fail, exit 0 | `resume-callpath-contract-consumers.log` |
| Known failures (compare only) | `bun test test/contract/{agent-api,agent-collaboration-gaps-restart,agent-maintenance,agent-session-resume,attachment-flow}.contract.test.ts` | 8 pass, 19 fail; the same 19 as e2-port/verify.md section A: agent-api 8, gaps-restart Q-10 x4, maintenance 1, session-resume 1 (stale QA 11/12/13), attachment-flow 5 (Q06, J01-ux/isolation/traversal/revoke); `agent_authority_unsupported` lines present. Unchanged | `resume-known-failures.log` |
| Engine boundary | `bun test test/unit/engine-boundary.test.ts` | 1 pass, 1 fail naming only `host/omo-bridge/agent-execution.ts`, the same as base (inherited todo 7 key). The diff adds 0 lines with an engine name in host files outside the allow-list; agent-execution.ts has 1 occurrence at HEAD and now | `resume-engine-boundary.log` |
| Typecheck | `bunx tsc --noEmit` | exit 0, no output | `resume-tsc.log` |

The 3 attachment-engine cases that fail only in the shared-process sweep did not fail here (file run in its own batch).

Registry key: the t10 code-runner registry key was `Symbol.for("senpi.restrictedCodeExecution")`, a new engine name in a host file. It is now `Symbol.for("zgw.agentCodeExecution")` in both the host and the t10 patch. Candidate hashes were recomputed with `src/engine/apply-patch.ts` (all candidate patches applied in manifest order to the E2 files; all 24 listed files patched, none unlisted): only `omo-ai/plugin/extensions/omo.js` (-> `afdb912b645a...`) and `mcp/expose/call.js` (-> `2e6c35f53ffe...`) changed. All contract batches above ran after this change.

## Final runs after the AST runtime change (same commands, final tree)

| Batch | Result | Log |
| --- | --- | --- |
| Plan QA + T07 (incl. T07-F) + T08 + todo 1 gate + both t10 contract cases | exit 0; engine 22/22, authority-boundary 9/9, restricted-exec 11/11, network 8/8, files 15/15 | `final-contract-plan.log` |
| Unit call path (17 files) | 463 pass, 0 fail | `final-callpath-unit.log` |
| Contract consumers (7 files) | 42 pass, 0 fail | `final-callpath-consumers.log` |
| `bunx tsc --noEmit` | exit 0 (after a type-only fix in the contract: the product `ToolKey` type) | `final-tsc-2.log` |
| engine-boundary | names only agent-execution.ts, as at base; diff adds 0 engine-name lines | `final-engine-boundary.log` |

Known-failure files were not re-run in this round: their 19 failures stop at `agent_authority_unsupported` before any code launch, and agent-control.ts is unchanged since that comparison (only agent-execution's code-launch functions changed).

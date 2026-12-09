# Todo 21 QA-T21-H: file selection, prepare, Send and the native attachment read

Base 39bcd9d2 (feat/agent-isolation-8a5b5044 wave-3 landing, contains origin/dev 54101fd7). Final source sha256: service.ts 1813c0cc...,
store.ts 876c8eb5..., types.ts e827103a.... No engine change; candidate manifest 78f9895e... unchanged (re-derive in doneclaim.json).
Runs: clean `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8` with my own ZGW_CONTRACT_ENGINE_CACHE (rev-7 5.1.79-zgw.7),
ATTACHMENT_ENGINE_CACHE (5.1.51-zgw.4) and AGENT_TOOL_ENGINE_SOURCE (my E2 revision-3 build), through
`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test ...`.

| Case | Surface | Pre-fix | Post-fix |
| --- | --- | --- | --- |
| T21-authority H part (attachment-flow.contract.test.ts) | real isolated gateway, real Hub, isolation candidate engine (E2 + t02..t18, BC1 binding), managed agent | own read true, 0 cards, 0 persistent grants, 0 pending requests | same; plus a new Send at the new epoch after a reopen is read (freshRead true) |
| T21-F control (attachment-engine.contract.test.ts) | real engine (rev-7) + real bridge extensions + real attachment routes | 200, bytes released, isError false | same |
| T21-A own read | same rig | 200, own bytes | same |
| unit guard T21-H | real Store, AttachmentService, attachment HTTP routes | pass (agent and main read; no persistent grant) | pass |

Native document representation for main (PDF native-document/pages/ocr routes, provider resolver) is the existing coverage in the same
plan QA files (Q01, Q02, Q07, Q08, F16, real RPC host scenarios): passed on the final bytes in the plan QA run (32 pass) and in the call-path
contracts (attachment-engine 22/22). The resolver path (`managedDocument`) and `dispatchDocuments` go through `grantReceipt`/`acquireRead`/
`releaseRead`, the same store gate this todo changed.

"Send-bound read is not approved again as a persistent read" (acceptance 1): observed on the real Hub (no action.request card, permission list
items 0 and pending 0 after the read). zgw_attachment_read stays a session baseline tool (src/agent/tool-delivery.ts SESSION_BASELINE_TOOLS).

Logs (not committed): fail-first-hub.log, postfix-t21.log, plan-qa.log, contracts-final.log.

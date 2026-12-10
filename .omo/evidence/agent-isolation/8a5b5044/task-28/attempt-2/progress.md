# Todo 28 attempt 2 progress (gateway work 8a5b5044)

Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t28, branch feat/agent-isolation-8a5b5044-w5-t28, base 474dcca5, not committed.
Model: Claude Opus 5.5 (claude-opus-5-5). Input: verify-attempt-1.json (needs-fix 0.9), verify-attempt-1/notes.md, probes/probe-reuse.diff.txt.

Scope (orchestrator, attempt 2): V-t28-1 only, its tests and sentinels, keep the probe as a committed live test, keep the fail-first source. Not in scope: B-t28-1, B-t28-2, B-t28-3, the gateway list showing old-incarnation grants as active.

## Resume point

- [x] Step 1: verifier findings read. V-t28-1 confirmed by code: gateway reuse on allow needs `incarnation = current lifecycle` and `authority_epoch = current` (src/agent/tool-permissions.ts:655-658; allow refuses a request of another lifecycle, :646); a trash restore advances the lifecycle (src/agent/api.ts:471-472) and leaves older grants `active` and first in list order; the app's reuse match (core Protocol.kt readToolGrant) compares agent, ToolKey and scope only. Each list page carries `policy.lifecycleEpoch` and `policy.authorityEpoch` (access(), tool-permissions.ts:286-294), each grant `incarnation` and `authorityEpoch`.
- [x] Step 2: fail-first (fail-first/): core 1 fail, app 2 fail (restore live, guard), same-incarnation live pass; source in fail-first/source/.
- [x] Step 3: fix in Protocol.kt readToolGrant.
- [x] Step 4: gates on the final bytes (gates/): android test + live 0 failures (live 10/10); mutation todo-28 0 survivors (Manual survivor = B-t28-3, replayed); tsc 0; scan total 0.
- [x] Step 5: H/F/A/mutation/cleanup, doneclaim.json.

Resume point: done, nothing running, not committed. Report sent.

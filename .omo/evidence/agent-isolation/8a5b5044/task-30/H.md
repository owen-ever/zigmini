# Task 30 H: normal paths on the deploy engine

## Engine (bug 522)

- Deploy manifest `host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json` revision 11: dev's 21 revision-10 patches in their
  order, then the 16 agent-isolation patches in candidate order; 170 files; `originalSha256` = stock 5.1.79, `patchedSha256` = after
  all 37 patches. Revision 11 was unused on every local and origin branch and every worktree (checked before writing and again
  after `git fetch` at resume; origin/dev 693ebcbe).
- Rebase: only the `core/agent-session.js` sections of t02, t03, t05, t07, t09, t10, t13, t14, t17, t18 needed it (dev's
  resume-release-barrier and account-hold-recheck). Three-way merge per patch step (`git merge-file`, 0 conflicts); the regenerated
  sections differ only in 34 hunk header lines. Re-applying the old chain on revision 3 reproduced the old candidate hash exactly.
  No agent-isolation hunk touches `beginResume` or the account-hold checks. `omo-task.js` applies unchanged over review-policy.
- Build: `host/omo-check/check.ts` `buildPatched("5.1.79", <own omo dir>)` built `5.1.79-zgw.11` in 6.9 s, hashes verified.
- Fixtures: baseline = revision 10, candidate = the 16 patches on it; deploy = baseline then candidate (enforced by
  `isolationBaseManifest`); the contract cache builds base `5.1.79-zgw.10` next to the deploy engine; guards start from it.

## Capability probe (install time, real engine)

`src/engine/compat.json` capabilities: `agent_tool_authority`, `agent_tool_authority_binding`. `smokeEngine` on 5.1.79-zgw.11 proved both:
the authority probe (exact policy ACK, QuickJS present) and the new binding probe (a session marked managed at creation refuses an
unbound policy, installs one bound to its durable session id with `phase: "installed"`, activates exactly that install with
`phase: "active"` and the same digest, then closes).

The other capabilities the brief names are behaviours, not advertised flags. They run on the same deploy bytes through the
contracts of test:all (the agent tool contracts clone base + candidate = the deploy bytes):

| Capability | Contract on the deploy bytes |
| --- | --- |
| first managed creation (pending-deny before the first policy) | `agent-tool-engine` (initial_authority barrier), `agent-authority-guard` |
| exact ToolKey | `agent-tool-registry`, `agent-tool-policy-gate` |
| workspace | `agent-skill-workspace` |
| child authority | `agent-native-children`, `agent-process-children` |
| provider final fence | `agent-tool-engine` (provider_send), `agent-tool-provider-process` |
| resume admission | `agent-tool-resume`, `agent-session-resume` |

(results in F.md "Final gates (2026-12-07, final bytes)", gate 8)

## Agent session and collaboration on the deploy engine

F3 live driver on this tree with the revision-11 engine: the owner types a start in main, the agent runs, the sent card reaches
"completed" with the result `요약: 세 문장 요약을 마쳤습니다.` while the listing route is blocked (live frames only), one card, recipient named;
gateway stopped, tabs closed by the steps (`f3-live/rev11-deploy/checks.json`, `cleanup.json`).

## QA-T30-H (attempt 3: one chained run)

Driver: `test/contract/agent-isolation-chain.contract.test.ts` (one test, one engine, one Hub, steps in order). Run alone through the test slot:
`env -u ZIGMINI_HOME -u ZGW_HOME bun ~/Developer/zigmini-gateway-wt/.8a5b5044-tmp/heavy-dev/host/heavy-slot.ts run test --clean-env -- sh .t30-root/runs/t30h-chain-a3.sh`;
the script runs `bun test ./test/contract/agent-isolation-chain.contract.test.ts` under HOME PATH USER LOGNAME SHELL, an own TMPDIR,
LANG=en_US.UTF-8, `ZGW_CONTRACT_ENGINE_CACHE=.t30-root/zgw-contract-engine`, `ZGW_OMO_BIN=<rev-11 build>/node_modules/.bin/omo`.
Result on the final driver bytes: 1 pass / 0 fail, exit 0 (`.t30-root/runs/t30h-chain-a3b.log`, the `real` block). The command was started
at 18:36:04 and waited for a slot; the test itself ran 5.8 s (bun: `Ran 1 test across 1 file. [14.99s]`); the log closed at 18:40:21.
(Attempt 2 wrote "18:12-18:16" for run 4: wrong; that run's command started about 18:11 and its log closed at 18:12:12.)
Isolated: own temp root, own Store, the harness's own home and loopback ports, fake-model fixture only, trash stand-in.

Engine: the rev-11 deploy build (`.t30-root/zgw-contract-engine/5.1.79-3818f32753508e48/omo/5.1.79-zgw.11`, built by check-omo from the
shipped manifest, digest prefix 3818f327), cloned as it is by `buildEngineClone(temp, contractEngineRoot(), undefined, null,
SHIPPED_MANIFEST)`, which first checks every patched hash of the shipped manifest; no test candidate patch. (The description line says
"E2 ... revision 10 verified": that label names the fixture's baseline file, not this engine.) Wiring as src/main.ts has it: real
bridge and extension, Hub with 294 tool bindings and `/internal/agent-tools`, DecisionService, collaboration ingress, 293 attachment service.

| Step | What ran | Observed |
|---|---|---|
| 1 register | POST /api/agents through `AgentApi.handle` (the handler src/main.ts routes): A (skills t30h-skill, ulw-research, dag-library; target B) and B | `{"a": {"status": 201, "grantsAtStart": 0}, "b": {"status": 201, "grantsAtStart": 0}}` |
| 2 skill script + SDK | A's eval cell: `tool.bash` runs the skill package script `$ZGW_SKILL_PACKAGES/t30h-skill/scripts/emit.mjs` in the restricted launch; the same QuickJS cell imports the DAG SDK and runs one node | `{"runId": true, "state": "bound", "result": "T30H_SKILL T30H_FACT_ALPHA {\"text\":\"T30H_EMIT_EXIT=0\\n[agent_exec_outputs] {\\\"published\\\":[\\\"outputs/.skill-workspaces/450a34ed-cb41-4482-81af-f0d53f963172/.omo/evidence/t30h-emit.txt\\\"],\\\"refused\\\":[]}\",\"details\":{\"status\":\"completed\"},\"images\":[],\"hasError\":false}", "workspaceFiles": [".omo/evidence/t30h-emit.txt"]}` |
| 3 native child | A's `task` (category worker, in-process) child writes `outputs/t30h-child.md`; A reads it | `{"child": ["", "Successfully wrote to outputs/t30h-child.md"], "task": "T30H CHILD DONE\n\n[task_id: st_01a24fdd - continue with task_send(to=\"st_01a24fdd\", message=\"...\")]", "read": "T30H_CHILD_BYTES"}` |
| 4a attachment stage | the owner's attachment comes with A's turn (`sendDocuments`); A's `zgw_agent_files stage` to B; the owner allows on POST /api/agent-collaboration/transfers/:id | `{"pending": true, "allowStatus": 200, "artifact": true, "sealedMatches": true}` |
| 4b peer request | A's `zgw_agent_request` to B; B writes and returns `zgw_agent_result` with an output; A's reply turn | `{"state": "completed", "manifest": 1, "bPublicOutputs": []}` |
| 5 stop | the owner's Stop (`Hub.interrupt`) while A's model request is held; then `close_session` | `{"aborted": true}` |
| 6 resume + final artifact | the next owner message reopens A's session from its file; reads the script and child bytes; writes `outputs/t30h-final.md` | `{"sameSession": false, "sameWorkspace": true, "state": "bound", "readEmit": true, "readChild": true, "final": "T30H_FINAL emit+child+peer", "emitDigestSame": true, "aPublicOutputs": ["t30h-child.md", "t30h-final.md"], "errors": []}` |
| 7 definition applied by confirmed SHA | PUT /api/agents/:id (A's definition edited) while A's session is open; GET /api/agents/:id/runtime and GET /api/agents/:id; close_session; next owner turn; again | `{"saveStatus": 200, "before": {"convId": "cmxd2sdpb4", "definitionSha": "b10970f4e234d9b1aef6aca1dd9a5e7d93ac97c31b8e26d4a51347e470982def", "recordedSha": "b10970f4e234d9b1aef6aca1dd9a5e7d93ac97c31b8e26d4a51347e470982def", "session": "open", "skills": {"state": "applied", "appliedSha": "b10970f4e234d9b1aef6aca1dd9a5e7d93ac97c31b8e26d4a51347e470982def", "manifest": "46ee38adb352233c8f69ecbcb9f630b7b4c782336ae4b0063dd58f081f55e9ff", "items": [{"name": "t30h-skill", "state": "ready"}, {"name": "ulw-research", "state":` |

Step 7 (crosswalk H-R03, RR-09, todo 30's part on the integrated path): before the save, saved = recorded = engine-applied SHA; after the
PUT (200) with the session open, the saved SHA changed while `recordedSha` and the engine's `skills.appliedSha` kept the started SHA and the
agent showed `stale: true`; the owner's grants were unchanged by the save (persisted controls: [7, 7, 7]); after the reopen,
recorded = engine-applied = the saved SHA and `stale: false`. Asserted in the driver.

Boundary assertions (W2): B's public outputs must stay empty right after the peer request settles (checked before its outcome), and A's
public outputs must be exactly `t30h-child.md` and `t30h-final.md` at the end. The assertion can fail: a copy of this worktree whose only
change is the request write tool's root in `host/omo-bridge/agent-collaboration-files.ts:249` (`const nativeCwd = cwd` instead of
`output ? privateRoot : cwd`, so a peer's `outputs/` write lands in the recipient's public outputs) fails the chain at that assertion
(`expected [] / received ["t30h-answer.md"]`, `.t30-root/runs/t30h-chain-leak2.log`). Two earlier copies did not leak and are not counted as
proof: `outputRoot()` returning undefined (the write is refused, the request ends `interrupted`, public outputs stay empty;
`runs/t30h-chain-a3b.log`, `leak` block) and `peerOutputs()` joined at the agent root (not on the write tool's path; the chain passed,
`runs/t30h-chain-leak.log`). The copy was removed after the runs.

Owner grants (W3): the chain makes tool grants with direct Store decisions (`createAgentToolRequest` + `answerAgentToolDecision`, owner
principal) and fixed fake registration digests, made after registration. It does not prove the owner card path (a held call's card, the
owner's answer on POST /api/decisions/:id/answer, the delivery); that path is proven by todos 18 and 19 (their contracts), not by this chain.

Earlier runs of this driver (driver bugs, no product change): attempt 2 run 1 `engineDescription` given no manifest path; runs 2/3 the
engine was the isolation base (revision 10, no isolation patches): the Hub refused A's managed session with `agent_authority_unsupported`
(`runs/t30h-chain-3.log`), the expected refusal on an engine without `agent_tool_authority_binding`.

Mutation: no mutation spec loads the driver (import-closure check over all specs: none), and no product file changed in attempts 2-3, so no
mutation rerun is due. The driver is a QA scenario, not a guard module.

The F3 live driver result above predates the final bytes (2026-12-06 09:19, before merges 3/4 and the bug-556 fix); see F.md.

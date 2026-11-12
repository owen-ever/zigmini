# 294 agent-tool-permissions - F1/F2 gate review

- Reviewer: independent gate reviewer (read-only, no edits to code, no commits, no heavy commands)
- Plan: ~/Developer/zigmini-gateway-wt/plan-agent-tools-22ac5b0f/.omo/plans/agent-tool-permissions-294.md
- Code: ~/Developer/zigmini-gateway-wt/exec-agent-tools-83f99d33, branch feat/agent-tool-permissions-294-83f99d33, range 653df59f..7ee758e8 (229 files)
- Ignored as instructed: uncommitted QA-worker files (test/fixtures/agent-tool-*-qa.ts, implementation/item15-rerun, ui-*, top-level aside-runtime.json)
- No ulw-loop plan was active (agentToolkit.status() returned no attempt dir), so this file uses the fallback path.

## recommendation

**REJECT** (F1: FAIL, F2: FAIL)

## originalIntent

The user decided (2026-11-05) that a registered agent asks once in the inbox, keeps the tool within the approved scope until the owner revokes it, and that the owner can edit or revoke it from the agent editor. After approval the gateway runs the real tool and the original work continues. The first shipping case is reading a Threads tab the owner already has open in Aside.

## desiredOutcome

Default-deny agent tools. One inbox approval creates a scoped, persistent grant. Edit, narrow, widen-by-consent, revoke and revoke-all work. An approved call runs exactly once and the original task resumes exactly once, also across restarts (Q05/Q07). External effects (Aside click/fill, posting) need a separate one-shot confirmation (C8). Shipped with docs, Android, packaging and full verification (items 12-16).

## userOutcomeReview

The core happy path is real and well tested: held call, inbox card, structured allow with an owner principal, then grant, ACKed policy, one start CAS, one engine execute, one resume. Revoke-before-start gives zero runs. Revoke-all blocks the agent and bumps the epoch. The owner routes are hardened. Three things a user would hit are not delivered:

1. If the gateway restarts after the result is stored but before the resume is accepted, the original work is never resumed in production. The ledger has the result, but no trigger delivers it again. The tests hide this by calling `deliver()` by hand after the restart.
2. Aside click/fill (C7 control plus the C8 action ticket) can never succeed in production, because nothing issues an action ticket. The `agent_tool_action` purpose and the `agent_tool_action_tickets` table exist but are never written. This fails closed, so it is safe, but the "allowed control" half of C7/C8 is missing.
3. Item 15 (real Aside run and UI QA) and item 16 (mutation.json and integration.md with test:all, Android and packaging at exit 0) have no committed artifacts yet.

## blockers

| # | violatedCriterion | observation | evidencePointer |
|---|---|---|---|
| B1 | Item 5 / C4 (queued -> received -> continued) / C5 ("결과 저장 뒤 연결이 끊어지면 저장 결과만 다시 전달") / Q07 / IS3 | After a crash between `result()` and an accepted `zgw.agent_tool_resume`, production never delivers the stored continuation again. `readyInvocations` only returns `ready`/`reserved` rows. The only triggers are the allow callback and session open (`deliverReady`). No code ever advances `agent_tool_continuations.state` past `queued`, so no durable "resume pending" record drives a retry. | src/agent/tool-permissions.ts:760-765 (readyInvocations filter), :1044 (only INSERT; no `UPDATE agent_tool_continuations` anywhere in src/host), src/main.ts:282,480 (the only two triggers), test/contract/agent-tool-races.contract.test.ts:197-203 (asserts `readyAfterRestart` is false for after_result/before_resume, then calls `recovered.deliver(invocationId)` by hand, which production never does) |
| B2 | C8 ("adapter의 effect 분류와 정확한 인자 digest로 agent_tool_action 확인을 만든다 ... ticket은 start에서 소비") / C2 `agent_tool_action_tickets` / C7 control / Q15 | Nothing in production issues an action ticket. `ActionTickets.issue` has no caller in src/ or host/, the `agent_tool_action` purpose never gets a card, and the C2 ticket table is created but never read or written. Every click/fill ends in `action_ticket_required`. Tickets live in host memory, not in the ledger's start transaction, which the plan requires. | src/agent/aside-targets.ts:196-210 (in-memory ActionTickets), host/omo-bridge/agent-control.ts:233 (`new ActionTickets()` with no issuer), host/omo-bridge/agent-aside.ts:455, src/agent/tool-permissions.ts:18,390 (purpose and table declared, unused) |
| B3 | Item 15 acceptance (evidence `aside-runtime.json`, `ui-checks.json`, files `test/fixtures/agent-tool-aside-qa.ts`, `test/fixtures/agent-tool-permissions-web-qa.ts`) | Both fixtures and `ui-checks.json` are uncommitted (QA worker still running). Only an earlier `aside-fixes-rerun/aside-runtime.json` is committed. Item 15 is not complete at HEAD. | `git ls-files test/fixtures` (only agent-tool-aside-model.ts, agent-tool-engine.ts), `git status` (untracked fixtures and ui-checks.json) |
| B4 | Item 16 acceptance (evidence `mutation.json`, `integration.md`; test:all, Android and packaging at exit 0) | Neither file exists. The per-target mutation JSONs show 0 survivors on the latest run of all 15 targets, which is good. But no committed artifact shows `bun run test:all` (with the security scan), `./android/build.sh test` and the package checks passing on the integration tree. | .omo/evidence/agent-tool-permissions-294/implementation/ (git ls-files list), .omo/evidence/mutation/*agent-tool-*.json |

## F1 - requirement map

### Items 1-16

| Item | Status | Evidence / reason |
|---|---|---|
| 1 baseline | MET | implementation/baseline.md (commit c161a82f) |
| 2 catalog and types | MET | src/agent/tool-catalog.ts (reconcileGrant :119-122 suspends on registrationDigest change; authorizeTool used by host/omo-bridge/agent-tool-adapters.ts:316-321), test/unit/agent-tool-catalog.test.ts, catalog-tests.txt:36 ("classifies all 83 catalog.md names") |
| 3 engine authority patch | MET | host/omo-check/patches/omo-5.1.51-agent-tool-authority.patch (checkExternalToolStart :256-264; executeAgentToolOperation runs once with a durable STARTED/RESULT entry, :104-145; raw RPC bash gated, :406+), engine-contract.json, src/engine/install.ts capability probe |
| 4 ledger and answers | MET | src/agent/tool-permissions.ts:537-597 (answer: digest check, lifecycle check, grant plus invocation plus outcome in one tx), src/decisions.ts answerToolGrant (plain confirm -> `tool_grant_response_required`; no principal -> 403), decision-tests.txt |
| 5 resume | **PARTIAL** | Happy path and redelivery while live are MET (src/agent/tool-delivery.ts:139-180, resume-contract.json). After-result restart recovery is missing (B1). outcome_unknown or started-without-result is only logged to the console (src/main.ts:478); there is no needs_review card as C5 requires. |
| 6 confined execution | MET | host/omo-bridge/agent-execution.sb (deny default, `deny network*`, appleevent, ptrace; writes only to WORK_ROOT), agent-execution.ts, isolation.json |
| 7 Aside | **PARTIAL** | Read path, borrowed-tab binding, origin, iframe and stale-ref checks are MET (host/omo-bridge/agent-aside.ts, src/agent/aside-target-routes.ts, aside-unit.txt). Control (click/fill) cannot run (B2). Known limits are judged below. |
| 8 adapters | MET | host/omo-bridge/agent-tool-adapters.ts, adapter-matrix.json |
| 9 web | MET (unit level) | web/decisions.js, web/agents.js (state labels incl. "Target needs confirmation" at web/i18n/agents.js:68,154), web-unit.txt. Real-screen QA belongs to item 15. |
| 10 Android | MET | android/core Decisions/Protocol/Gateway, AgentToolPermissionTest.kt, android.txt, android mutation txts |
| 11 migration | MET | Hub.ensureToolMigration, answerMigration, migration.json, migration-contract.json |
| 12 docs | MET | docs/manual(.ko).md, operator(.ko).md, README(.ko).md, android/README(.ko).md, gateway-rules.md, docs-check.md. gateway-request-rules.md is unchanged; the plan listed it as a candidate. NOTE only. |
| 13 packaging | MET | scripts/package-shape.ts, release-pack.ts, compat.json capabilities, package.json evidence |
| 14 races | MET as tests, but see B1 | test/contract/agent-tool-races.contract.test.ts, races.json. The after_result/before_resume cases pass only because the test calls deliver() by hand. |
| 15 real Aside and UI | **MISSING at HEAD** | B3 |
| 16 mutation and integration | **PARTIAL** | 15 mutation targets have 0 survivors on their latest seeds, which meets the 20% ratio (15 guard files vs 22 unit/contract files). mutation.json and integration.md are missing (B4). |

### Decisions C1-C12

The plan file defines C1-C10 (C10 is the last decision section). No C11 or C12 exists in the plan, so those two are reported as not applicable rather than missing.

| Decision | Status | Evidence / reason |
|---|---|---|
| C1 catalog, identity, default deny | MET | tool-catalog.ts; SESSION_BASELINE_TOOLS limited to ask_user_question and zgw_attachment_read (tool-delivery.ts:44-51). tool_changed is computed on read, not persisted as `suspended` (equivalent; NOTE). |
| C2 single ledger | PARTIAL | All tables exist in the existing Store (tool-permissions.ts:350-395). `agent_tool_action_tickets` is never used (B2). `agent_tool_continuations.state` never advances (B1). |
| C3 API and answer provenance | MET | Owner routes with cookie, nonce, Origin, Host and a custom header (tool-permissions.ts:1117-1205). Internal routes use AgentToolInternalApi with bearer, managed proof and binding (main.ts:470-473). WS answers to a tool purpose are refused outright (decisions.ts answerToolGrant with principal null). That is stricter than the plan; NOTE. |
| C4 states | PARTIAL | Request and invocation state machines are MET. Continuation states received/continued are not implemented (B1). |
| C5 revoke, disconnect, failure | PARTIAL | Revoke/start ordering (start re-checks in an IMMEDIATE tx, :1000-1026) and "outcome_unknown never re-sent" are MET. Re-delivery of a stored result after a restart is missing (B1). No needs_review surface for outcome_unknown (major, tied to item 5). |
| C6 engine enforcement | MET | patch, sandbox profile, isolation evidence |
| C7 Aside | PARTIAL | B2, plus the known limits below |
| C8 external action and edit UI | PARTIAL | Edit UI, narrow-now and widen-by-consent are MET (editGrant :845-890, answerEdit :920-944, edit-route.json). Action confirmation is MISSING (B2). |
| C9 migration | MET | item 11 evidence |
| C10 composition and revoke-all | MET | revokeAll :817-842 (blocked, epoch +1, revision +1, cancels unstarted runs, closes pending cards); proposal() refuses while blocked (:494); authorizeRecipientTool order (tool-delivery.ts:96-104) |
| C11, C12 | N/A | not defined in the plan |

### Known open limits (judged)

- **Aside target registry in gateway memory** (src/main.ts:445 `new AsideTargetRegistry()`; host keeps a second one at host/omo-bridge/agent-control.ts:233). After a restart, bound handles are gone and delivery returns `target_*` (tool-delivery.ts:268). The invocation stays `ready` and the user must pick the tab again. This fails closed and matches C7's "re-select" rule, so it is **minor**. Owned-tab cleanup receipts (`registry.receipts`) are also memory-only, so a bridge crash can leave an owned tab open without a stored receipt. That partly misses C7's "결과와 정리 영수증을 저장" (minor).
- **A ticket presented with a stale snapshot is consumed** (agent-aside.ts:453-459: the ticket is consumed before the snapshot revision check). This fails closed: the action does not run and the user must confirm again. It is deliberate, per the comment. **Minor.** It is moot until B2 is fixed.
- **Locator index ignores open shadow roots.** The plan only requires closed shadow roots and iframes to be marked excluded (C7). Missing open-shadow content means less is readable, not that more is exposed. **Minor / NOTE.** Being honest about partial reads (no claim of a full read) is the relevant criterion; the result carries `excludedFrames` but no shadow marker.

## F2 - code and boundary review

| Area | Verdict | Detail |
|---|---|---|
| src/ never imports host/ | **Fine** | No `import` of host/ anywhere in src/. The host/ string references in src/ (install.ts:12 patches dir, launchd/doctor/gc spawn paths) all predate this branch and are file paths, not module imports. The deliverer lives in src/agent/tool-delivery.ts (commit 6d0ac0c3 moved it there). |
| Owner routes: cookie, nonce, header, Origin | **Fine** | Trusted listener only, for web (`ctx.trusted && !ctx.device`). Exact Host allowlist. Sec-Fetch-Site must be same-origin when present. Origin is required for non-GET and must match exactly when sent. `x-zigmini-agent-tool-client: 1` required. HttpOnly SameSite=Strict cookie bound to the process generation. Page nonce from a 32-entry ring per session. Android re-reads the device row and revision on every call (tool-permissions.ts:1126-1205). The aside picker routes use the same principal (aside-target-routes.ts:304). |
| D8 missing-Origin GET | **Fine** | Only GET may omit Origin, and it still needs Host, the custom header, the Strict cookie and a nonce (:1128-1135). A cross-site page cannot set the custom header without a CORS preflight, and it cannot read the nonce. |
| Local-process self-approval | NOTE (by design) | A non-browser local process can forge Origin/Host and mint a cookie and nonce via POST /api/agent-tool-client. The plan says so explicitly (C3: "cookie만으로 보호한다고 주장하지 않는다"), and C6 relies on the sandbox (`deny network*`, agent-execution.sb:40) and QuickJS isolation. Not a defect. |
| Exactly-once delivery | **Major defect (B1)**; otherwise fine | Within a process: the `flying` set, reserve CAS, start CAS fenced on generation, a durable engine STARTED entry, an idempotent `result()` replay branch (:1035-1037), and continuation dedup through a durable session custom entry (patch :148-169). Across a restart after the result: never resumed (B1). |
| Revoke races | **Fine** | revokeGrant and revokeAll run in `.immediate()` transactions. start runs in `.immediate()` and returns `cancelled` first when a revoke won (:1004-1005). It re-checks access, epoch, lifecycle and grant revision (:1011-1018). A narrowing moves in-scope unstarted runs to the new revision and cancels the rest (:899-913). An ACK/revoke interleave is handled (tool-delivery.ts:151-157). |
| args_digest immutability | **Fine, with a NOTE** | The invocation copies `args_json/args_digest` from the request row (:578-581). No code ever updates args. A re-request with other args gives 409 `args_conflict` (:480-481). NOTE: the engine runs its own stored operation entry (patch :114 `operation.data.input`) and never compares it with the gateway's args_digest at execute time. C6's "공통 fence는 실행 직전에 인자 digest ... 대조" therefore rests on both copies coming from the same held call, not on an explicit comparison. Minor hardening; not tied to an observed failure. |
| Paid-model calls | **Fine** | Contract tests use a local scripted HTTP model (agent-tool-resume.contract.test.ts:301 "no paid or subscription model"). The only "anthropic/claude" strings in the diff are inside the pristine engine file fixture (test/fixtures/engine-5151-pristine.json), not calls. |
| Home paths and secrets in committed files | **Fine** | `git diff 653df59f..HEAD` has no `/Users/<name>` and no username. Evidence uses `~` (e.g. catalog-tests.txt:3). No token-shaped secrets matched. |
| Grant reuse on allow | Fine | Reuses an active grant only on the same tool_key_json, scope_json and epoch, and only when it already holds the operation; otherwise it inserts a new grant (:563-575). |
| outcome_unknown visibility | **Major** (part of the item 5 PARTIAL) | Only a console log (main.ts:478). C5 requires the existing needs_review surface. The user's original task stays silently pending. |
| Sandbox profile | Fine / minor | Global `file-read-metadata` lets a sandboxed command stat any path (names and sizes, no contents). Minor information leak, accepted by the comment at agent-execution.sb:16. |

### remove-ai-slops / programming pass (direct)

- Tests: the race and resume contract tests drive the real engine with barrier gates, not sleeps (good). The after_result/before_resume expectations encode a manual `deliver()` that production never performs. That is false confidence: the test passes while the production path cannot resume (B1). This is the one overfit finding.
- Paired `*.test.ts` and `*.guards.ts` files mirror the repo's existing mutation convention. Not excessive.
- No tautological, deletion-only or prose-pinning tests were found in the files read.
- Production: the dead artifacts are the `agent_tool_action_tickets` table, the `agent_tool_action` purpose and `ActionTickets.issue` (declared, never used; B2), plus the continuation `state` column that is never updated. These are scope gaps rather than slop, but they create false confidence that C2 and C8 exist.
- No code review report or manual QA matrix was handed to this gate, so its skill-coverage claim cannot be cross-checked. **Evidence gap.**

## Checked artifact paths

- Plan, sections C1-C10, items 1-16, F1-F4
- src/main.ts (diff), src/agent/tool-permissions.ts (:466-605, :770-1280), src/agent/tool-delivery.ts (whole file), src/agent/aside-targets.ts (:120-215), src/agent/aside-target-routes.ts (auth lines), src/agent/tool-catalog.ts (exports), src/decisions.ts (diff), src/engine/install.ts (diff)
- host/omo-check/patches/omo-5.1.51-agent-tool-authority.patch (:1-170, :205-360, :378-410), host/omo-bridge/agent-execution.sb, agent-aside.ts (ticket/snapshot lines), agent-control.ts:233,271, agent-tool-adapters.ts:316-321
- test/contract/agent-tool-races.contract.test.ts (:140-230), test/contract/agent-tool-resume.contract.test.ts (:300-340)
- .omo/evidence/agent-tool-permissions-294/implementation/* (git ls-files list), catalog-tests.txt, races.json and resume-contract.json (Q07 refs), .omo/evidence/mutation/*agent-tool-*.json (latest survivors = [])

## Exact evidence gaps

1. No artifact shows `bun run test:all`, `./android/build.sh test` or the package checks passing on the integration tree (item 16 `integration.md`).
2. `mutation.json` (item 16) is missing; only per-run files exist.
3. Item 15 fixtures and `ui-checks.json` are not committed.
4. No test exercises the production restart path for a stored but unresumed continuation without a manual `deliver()`.
5. No code-review report or manual QA matrix was provided to this gate.
6. final-f1.md and final-f2.md (the plan's named evidence) are this reviewer's output; this file serves that role.

## Verdict

- **F1: FAIL.** Blocking: B1 (item 5 / Q07), B2 (C8 action ticket / C7 control), B3 (item 15 missing at HEAD), B4 (item 16 integration and mutation evidence).
- **F2: FAIL.** Blocking: B1 (exactly-once resume across restart: a stored result is never re-delivered in production). Major but non-blocking: outcome_unknown has no needs_review surface. Fine: the engine boundary, owner-route security including the D8 missing-Origin GET, revoke races, args_digest immutability (with a NOTE), no paid-model calls, no home paths or secrets.

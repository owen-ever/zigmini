# F2-B1 fix (with N2, N4): no gateway copy of the engine fences

- Work 8a5b5044, owner todo 30. Branch `feat/agent-isolation-8a5b5044-ffix-adapters`, base `a9efac34`.
- Finding: `final/F2.md` B1 (dead `AgentToolAdapters` duplicating engine fences; helper-only tests and mutation suites), N2 (test-only
  production exports), N4 (silent Tailscale lookup failure).
- Run records: `runs.md`. Targeted mutants: `targeted-mutants.json`. Seeded mutation runs: `mutation/`.

## 1. Code flow (confirmed)

- Production importers of `host/omo-bridge/agent-tool-adapters.ts` at `a9efac34`: only `host/omo-bridge/agent-control.ts:21`
  (`CodeProject, codeCallArgs, codeWrites, scopeCodeResult`, the todo-10 part). No file under `src/`, `host/` or `web/` constructs
  `AgentToolAdapters` or calls `ledgerGrants`, `intersectGrants`, `childGrants`, `protectedHost`, `covers`, `realTarget`, `patchPaths`,
  `htmlPaths`, `argsDigest` or `execOwnerKey` (search over `src host web`, engine patches excluded).
- The class was already dead before this work (294 item 8): `src/agent/tool-catalog.ts:327` at `a9efac34` says "AgentToolAdapters has no
  production caller"; the engine policy authority (permission-system/dispatch.js checkStart) and the t08/t13/t14/t16 patches enforce.
- F2 CE-1 (class constructor throws): `agent-control.test.ts` 42/0, helper suites 3/90. On this branch the class does not exist.

## 2. Removed symbols and why

| Symbol (file at a9efac34) | Why removed | Enforcement that stays |
| --- | --- | --- |
| `AgentToolAdapters` class: `path`, `paths`, `url`, `mcpServers`, `mcpToolServers`, `unnamedCovers`, `grantCovers`, `resources`, `ownedSession`, `ownedThread`, `modelCeiling`, `ownedHandle`, `ownedHandles`, `rpcTarget`, `authorize`, `covered`, `attachment`, `run` (`host/omo-bridge/agent-tool-adapters.ts:253-574`) | no production constructor or caller | t08 `checkExternalToolResource`/`UNNAMED_COVERS`/`agentTargetRefusal`/`checkAgentHop`; t13 `agentHandleOwned`/`agentRpcTargetDecision`/`killOwned`; t16 `agentThreadRefusal`/`agentThreadModelRefusal`/`agentRelocationAllowed`; catalog `authorizeTool` in agent-control.ts |
| `protectedHost`, `ipv4Protected`, `ipv6Protected`, `IPV4_PROTECTED` (todo 8 address table) | second copy of the engine table | t08 `protectedAddress`, `localAddress` |
| `intersectGrants`, `childGrants` (todo 14 ceiling) | the engine has no ceiling intersection: a child asks its live parent's current authority | t14 `inheritedPermissionAuthority`, `agentParentView`, transfer |
| `ExecHandle`, `execOwnerKey` (todo 13) | the engine records the owner itself | t13 `noteAgentExecOwner`, `recordAgentHandle`, `agentHandleOwned` |
| `ledgerGrants`, `ScopedGrant`, `SelectedAttachment`, `AdapterContext`, `AdapterDeps`, `ToolCall`, `AdapterDeny`, `AdapterOutcome`, `AdapterDenied`, `AdapterGuard`, `covers`, `realTarget`, `patchPaths`, `htmlPaths`, `canonical`, `within`, `sameKey`, `str`, `list`, `WHOLE_WEB_TOOLS`, `MAX_DEPTH`, `SPAWN`, `SCHEDULE`, `THREAD_SELF_DEFAULT` | used only by the class or by tests | `AgentToolPermissionStore.policyGrants` + `enginePolicy` (resources reach the engine as stored) |
| `argsDigest` | test-only; moved to `test/fixtures/agent-tool-args.ts` (same formula as the t08 patch `agentArgsDigest`) | t08 `argsCovered` |
| N2 `toolStatus`, `ToolStatus` (`src/agent/tool-catalog.ts:367-381`) | test-only; the separation it showed is now asserted on `authorizeTool`, `descriptor.adapterReady`, `grantedOperations` and `enginePolicy` | same |
| N2 `PROVIDER_CAPABILITIES` (`src/agent/tool-catalog.ts:115-131`) | test-only and stale ("None is enforced", `adapterReady: false`) while t09 `assertAgentProviderRequest` enforces P01-P10 | t09 guards (`agent-isolation-t09.guards.ts`, "T09 P01-P10 ...") |
| N2 `machineHostNames` (`src/gateway-hosts.ts:95`) | test-only union of `gatewayHostNames`; its guards now assert `gatewayHostNames` machine and front sets directly | `gatewayHostNames`, `GatewayHostGuard` |
| Test files `test/unit/agent-tool-adapters.test.ts`, `test/unit/agent-tool-adapters.guards.ts`, `test/mutation/agent-tool-adapters.test.ts` | tested only the dead class (294 item 8 plus the todo 1/8/13/14/16 additions) | see table 3 |

Kept in `agent-tool-adapters.ts` (production, agent-control.ts): `CodeKind`, `CODE_TOOLS`, `codeWrites`, `OUTSIDE_SCOPE`, `CodeScopeError`,
`codeCallArgs`, `scopeCodeResult`, `CodeSnapshot`, `CodeChange`, `codeChanges`, `CodeProjectDeps`, `CodeProject`. The todo-10 and todo-22
regions of their mutation suites are unchanged.

Not changed: the comment in `host/omo-check/patches/omo-5.1.79-agent-isolation-t08.patch:116` that names "the gateway's
agent-tool-adapters.ts covers". Editing it changes the revision-15 manifest hashes of a deployed engine for a comment only.

## 3. Retarget table (old test -> production target -> mutant killed)

Targeted mutant results are in `targeted-mutants.json` (one chosen mutant of the production fence, only the named guard run). Seeded
sample kills are in `mutation/`.

| Old test (dead copy) | New production target (guard) | Mutant of the production fence |
| --- | --- | --- |
| t01 "T01-F ... runs zero times" (adapter `run`) | catalog `authorizeTool`/`reconcileGrant` as agent-control.ts applies them ("T01-F ... never allowed by the past grant") | `reconcile.state === "suspended"` flipped |
| t01 "T01 execution" (adapter `run` adapter_not_ready) | `authorizeTool` readyOutcome | `if (!descriptor.adapterReady)` flipped |
| t01 "T01 status" (`toolStatus`, N2) | `authorizeTool`, `adapterReady`, `grantedOperations`, `enginePolicy` ("T01 status ...") | `policyExclusion` not_grantable flipped |
| t01 "T01 BC4" (adapter `run` x5, exact args) | stateless `authorizeTool` + `enginePolicy` args resource; exact-args enforcement: t08 ENGINE "policy resources" (`argsCovered`) | `grant.operations.includes(operation)` flipped |
| t01 "T01 routes" adapter loop, zgw_aside `adapter_elsewhere` | `authorizeTool` not_grantable + `enginePolicy` excludes; zgw_aside has its own adapter (agent-aside, todo 20) | `policyExclusion` (seeded) |
| t01 "T01 5.1.79 absent" adapter run | `enginePolicy` excludes the not-provided tools | `usable`/`policyExclusion` (seeded) |
| t01 "T01 5.1.79 new" adapter run (owned/self/foreign threads) | `enginePolicy` pushes thread_close/archive; ownership: t16 ENGINE "T16 refusal" (F10 `thread_id` case added) | t16 `agentThreadRefusal` target |
| t01 "T01 relocation" adapter authorize/run | catalog row + `enginePolicy` pushes the named destination; t16 ENGINE "T16 relocation" (missing and empty target added) | `adapterReadyOf`; t16 `agentRelocationAllowed` |
| t01 "T01 5.1.79 role" adapter run | `authorizeTool` role_only + `enginePolicy` excludes | `policyExclusion` (seeded) |
| t01 "T01 metadata_only" adapter run | `authorizeTool` + `enginePolicy` `usable` | `grant.agentId === agentId` flipped |
| t08 "adapter url", "adapter protectedHost" | t08 ENGINE "encoded and literal targets" (`agentTargetRefusal`), "address classifier" (`protectedAddress`); gateway targets: new GUARD "QA-T08-A gateway targets" (`isProtectedUrl`, `credentialPath`) | `round < 3` in `credentialPath` |
| t08 "adapter mcp_list_resources", "MCP resource grant naming no server", "document MCP tool", "thread control grant naming no resource" | t08 ENGINE "policy resources", "MCP resources", "MCP mentions", "MCP grant identity" | t08 patch `UNNAMED_COVERS` |
| t08 "webfetch or web_search grant naming no site", "run guard re-checks every redirect hop" | t08 ENGINE "webfetch governed ..." (redirects, DNS, gateway), "web_search governed" | t08 patch regions (seeded) |
| t08 "policy push" (used the dead setup only for grants) | same guard on `enginePolicy` with ledger-shaped grants | `sourceKind === "mcp"` flipped |
| t08 ENGINE "gateway checker and engine authority agree" | ENGINE "ledger grants through the gateway's enginePolicy get the decided verdicts" (46 rows counted, allow list unchanged) | t08 patch `UNNAMED_COVERS` |
| t13 "T13 adapter: handle tool reaches only the binding's handles; kill all lists only those" | new ENGINE "kill_bash of a managed session stops only its current owner's handles" (patched kill-bash.js + context.js); handle ownership: ENGINE "a handle belongs to the owner ..." | `killOwned` owner filter; managed kill-all branch |
| t13 "T13 adapter: monitor rpc target" | ENGINE "an rpc target of a managed session ..." (`agentRpcTargetDecision`) | t13 regions (seeded) |
| t14 "T14 adapter: intersecting with a ceiling" | ENGINE "a child asks the parent's current authority", "a child's resources are the parent's" (no ceiling exists in production) | t14 regions (seeded) |
| t16 "T16 adapters: thread controls", "thread_set_model ...", "relocation ..." | ENGINE "T16 refusal" (+ F10 case), "T16 model ceiling", "T16 omo.js helper: models ...", "T16 relocation" (+ missing/empty target), "T16 relocate-session" | `agentRelocationAllowed`; `agentThreadRefusal` |
| `agent-tool-permissions.test.ts` "resources: the adapters consume the real ledger grants" | same test on `policyGrants` + `enginePolicy` (adapter reads dropped); resource decision: t08/t14 ENGINE guards | n/a (unit test; `enginePolicy` region is in the t08 gateway suite) |
| `agent-tool-catalog.test.ts` "T01-H ... provider-native transforms" (N2) | x_search part kept; P01-P10: t09 guards | n/a |
| `agent-tool-adapters.test.ts`/`.guards.ts` (294 item 8, 34 guards + unit cases on the dead class) | removed; the todo 1/8/13/14/16 parts map to the rows above. The 294 path/media/memory/child/attachment rules of the dead class have no production caller at a9efac34 either | n/a |

## 4. N2 and N4

- N2: `toolStatus`/`ToolStatus`, `PROVIDER_CAPABILITIES` and `machineHostNames` removed (table 2). No production code or web/android
  file used them.
- N4 (`src/gateway-hosts.ts` `GatewayHostGuard.refreshTailscale`): a failed lookup still names nothing (fails closed: the Tailscale
  Serve name is refused as forbidden_host) and is now logged as a warning through the gateway's log stream (`console.warn`, the same
  stderr the launchd gateway log captures; injectable as the 4th constructor argument). A lookup that keeps failing the same way is logged
  once until a lookup succeeds, so the 60 s refresh in `src/main.ts:1233` cannot fill the log. A missing Tailscale CLI is not a failure
  (`systemTailscaleAsync` returns null) and is not logged. Guard "F2-N4 ..." in `test/unit/gateway-hosts.guards.ts` asserts the exact
  lines, the dedupe and the reset after success; it runs in the gateway-hosts mutation suite.

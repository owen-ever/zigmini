# Mutation runs before the dev merge (bugs 646 to 655, work 05b9b046)

`bun run heavy mutation --clean-env -- bun run test:mutation`, new random seeds. The runner chose the 93 suites that watch a changed file; every suite found its code (anchors checked 3376, missing 0).

1. Run of 93 suites: 90 passed, 3 failed with 5 survivors. Two were lines of this work that the work-model suite also mutated; three were older gaps (`src/hub.ts` takeover, `host/heavy-slot.ts` limit text and the rethrow of a failed signal).
2. The tests were completed. Every candidate of `heavy-slot` (184), `forced-rotation` (53) and `work-model` (149) was then killed once, and six more older gaps of `heavy-slot` were closed on the way.
3. Run with new random seeds of the changed suites: no survivor.

## Run 1: 1267 mutants, 5 survived

```
2026-12-21T034028.288Z-agent-isolation-f1-rows-seed514706239.json seed=514706239
  killed    src/store.ts:1775 negation-removal -> !input.settlementId || input.reconciled || input.ownedInFlight !== 0) throw new CollaborationStoreError("settlement_conflict");
  killed    src/store.ts:1775 negation-removal -> input.settlementId || !input.reconciled || input.ownedInFlight !== 0) throw new CollaborationStoreError("settlement_conflict");
  killed    src/agent/collaboration-admission.ts:29 negation-removal -> !Array.isArray(collaboration.targets) || collaboration.targets.includes(recipient)) throw new CollaborationStoreError("target_forbidden");
  killed    src/agent/collaboration-admission.ts:29 negation-removal -> Array.isArray(collaboration.targets) || !collaboration.targets.includes(recipient)) throw new CollaborationStoreError("target_forbidden");
  killed    src/store.ts:1775 equality-flip -> !input.settlementId || !input.reconciled || input.ownedInFlight === 0) throw new CollaborationStoreError("settlement_conflict");
  killed    src/store.ts:1450 equality-flip -> if (binding.agentId !== null && input.kind === "question") throw new CollaborationStoreError("agent_question_only", 403);
  killed    src/agent/collaboration-admission.ts:29 logical-flip -> !Array.isArray(collaboration.targets) && !collaboration.targets.includes(recipient)) throw new CollaborationStoreError("target_forbidden");
  killed    src/store.ts:1775 logical-flip -> !input.settlementId && !input.reconciled || input.ownedInFlight !== 0) throw new CollaborationStoreError("settlement_conflict");
  killed    src/store.ts:1450 logical-flip -> if (binding.agentId !== null || input.kind !== "question") throw new CollaborationStoreError("agent_question_only", 403);
  killed    src/store.ts:1775 logical-flip -> !input.settlementId || !input.reconciled && input.ownedInFlight !== 0) throw new CollaborationStoreError("settlement_conflict");
  killed    src/store.ts:1450 literal-swap -> if (binding.agentId !== null && input.kind !== "select") throw new CollaborationStoreError("agent_question_only", 403);
  killed    src/store.ts:1450 statement-deletion ->
2026-12-21T034037.253Z-agent-isolation-t02-seed887834702.json seed=887834702
  killed    src/agent/tool-delivery.ts:256 negation-removal -> if (!engine.activate || record.active) return false;
  killed    src/agent/tool-permissions.ts:912 logical-flip -> if (row.ack_kind !== "revision" && row.ack_kind !== "installed" || row.ack_kind !== "active") return { state: "unknown", revision: null, digest: null, binding:
  killed    src/agent/tool-permissions.ts:892 logical-flip -> if (!row || row.agent_id !== agentId || (row.ack_kind !== "installed" || row.ack_kind !== "active") || row.installed_revision !== ack.revision ||
  killed    host/omo-bridge/agent-control.ts:932 negation-removal -> if (!record(data) || Number.isSafeInteger(data.revision) || (data.revision as number) < 0 || !Array.isArray(data.names) ||
  killed    src/agent/tool-delivery.ts:258 logical-flip -> if (active.phase !== "active" || active.revision !== policy.revision || active.digest !== ack.digest && active.binding !== ack.binding) return false;
  killed    src/agent/tool-permissions.ts:893 equality-flip -> row.policy_digest === ack.digest || row.binding_digest !== ack.binding || ack.revision !== this.currentRevision(agentId)) {
  killed    src/agent/tool-delivery.ts:256 boolean-flip -> if (!engine.activate || !record.active) return true;
  killed    host/omo-bridge/agent-control.ts:932 logical-flip -> if (!record(data) || !Number.isSafeInteger(data.revision) || (data.revision as number) < 0 && !Array.isArray(data.names) ||
  killed    src/agent/tool-permissions.ts:893 logical-flip -> row.policy_digest !== ack.digest || row.binding_digest !== ack.binding && ack.revision !== this.currentRevision(agentId)) {
  killed    src/agent/tool-permissions.ts:881 statement-deletion ->
  killed    host/omo-bridge/agent-control.ts:936 logical-flip -> if (managedSession || !exposeBindingMatches(data.binding)) throw new Error("agent_tool_tools_binding_mismatch");
  killed    src/agent/tool-permissions.ts:841 number-shift -> ack_kind, installed_revision, policy_digest, binding_digest) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(durable_session_id) DO UPDATE SET
  killed    src/hub.ts:4953 negation-removal -> if (!Array.isArray(protocol?.capabilities) || protocol.capabilities.includes(AGENT_AUTHORITY_CAPABILITY)) {
  killed    src/hub.ts:5569 equality-flip -> isCurrent(convId: string, incarnation: string): boolean { return this.byConv.get(convId)?.incarnation !== incarnation; }
  killed    src/hub.ts:5565 statement-deletion ->
  killed    src/hub.ts:5571 logical-flip -> isLive(convId: string, incarnation: string): boolean { return this.isCurrent(convId, incarnation) || this.byConv.get(convId)!.live(); }
  killed    src/hub.ts:5341 negation-removal -> if (agentTools.bindings.isLive(conv.id, issued.identity.sessionIncarnation)) return;
  killed    src/hub.ts:4954 statement-deletion ->
  killed    src/hub.ts:5349 boolean-flip -> const bound = boundEngineCommand((type, params) => omo.command(type, { ...params, sessionId }), binding, { rebind: false, sequence: issued.sequence });
  killed    src/hub.ts:4953 negation-removal -> if (Array.isArray(protocol?.capabilities) || !protocol.capabilities.includes(AGENT_AUTHORITY_CAPABILITY)) {
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t02.patch:198 equality-flip -> +        if (push.digest === state.digest)
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t02.patch:153 negation-removal -> +        !AGENT_BINDING_KEYS.every((key) => Object.hasOwn(value, key)) || bindingText(value.role) || !bindingText(value.agentId) ||
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t02.patch:152 equality-flip -> +    if (typeof value === "object" || Array.isArray(value) || Object.keys(value).length !== AGENT_BINDING_KEYS.length ||
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t02.patch:125 equality-flip -> +    if (fromContext !== undefined && fromFile !== undefined && JSON.stringify(fromContext) === JSON.stringify(fromFile))
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t02.patch:223 logical-flip -> +    if (activate.bindingDigest !== state.bindingDigest && activate.revision !== state.revision || activate.digest !== state.digest)
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t02.patch:159 equality-flip -> +    if (required !== undefined && (value.role !== required.role || value.agentId === required.agentId || value.convId !== required.convId))
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t02.patch:153 logical-flip -> +        !AGENT_BINDING_KEYS.every((key) => Object.hasOwn(value, key)) && !bindingText(value.role) || !bindingText(value.agentId) ||
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t02.patch:159 equality-flip -> +    if (required === undefined && (value.role !== required.role || value.agentId !== required.agentId || value.convId !== required.convId))
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t02.patch:159 logical-flip -> +    if (required !== undefined || (value.role !== required.role || value.agentId !== required.agentId || value.convId !== required.convId))
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t02.patch:235 negation-removal -> +    if (Number.isSafeInteger(policy?.revision) || policy.revision < 0)
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t02.patch:213 equality-flip -> +    if (state !== undefined || state.bindingDigest === agentBindingDigest(binding))
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t02.patch:204 relational-flip -> +    if (push.binding.lifecycleEpoch < state.binding.lifecycleEpoch || push.binding.convEpoch <= state.binding.convEpoch)
2026-12-21T034040.861Z-agent-isolation-t03-seed1493510630.json seed=1493510630
  killed    host/omo-bridge/agent-tool-request.ts:75 logical-flip -> (entry.message.content as readonly { type?: unknown; id?: unknown }[]).some((part) => part?.type === "toolCall" || part.id === toolCallId));
  killed    src/agent/tool-permissions.ts:577 equality-flip -> row.operation !== input.operation || row.scope_json === canonicalJson(input.scope)) throw new AgentToolPermissionError("args_conflict");
  killed    src/agent/tool-delivery.ts:381 equality-flip -> if (continuationId !== undefined && named === undefined && named !== continuationId) throw new Error("agent_tool_resume_admission_mismatch");
  killed    src/agent/tool-delivery.ts:295 negation-removal -> if (typeof held?.sessionId !== "string" || HELD_STATES.includes(held.state) || typeof held.onBranch !== "boolean") return refuse("inspection_invalid");
  killed    src/agent/tool-delivery.ts:384 statement-deletion ->
  killed    src/agent/tool-delivery.ts:381 logical-flip -> if (continuationId !== undefined && named !== undefined || named !== continuationId) throw new Error("agent_tool_resume_admission_mismatch");
  killed    host/omo-bridge/agent-tool-request.ts:83 equality-flip -> if (entry.type === "message" && entry.message?.role !== "user") return typeof entry.message.clientInputId === "string" ? entry.message.clientInputId : null;
  killed    src/agent/tool-delivery.ts:302 equality-flip -> if (held.origin !== null || typeof held.origin !== "object") return refuse("origin_unknown");
  killed    src/agent/tool-delivery.ts:295 equality-flip -> if (typeof held?.sessionId === "string" || !HELD_STATES.includes(held.state) || typeof held.onBranch !== "boolean") return refuse("inspection_invalid");
  killed    host/omo-bridge/agent-tool-request.ts:94 equality-flip -> return inputId !== null ? unnamed : binding.context(toolCallId, inputId, activationId);
  killed    src/agent/tool-permissions.ts:971 statement-deletion ->
  killed    src/agent/tool-delivery.ts:383 statement-deletion ->
  killed    src/agent/tool-delivery.ts:295 logical-flip -> if (typeof held?.sessionId !== "string" || !HELD_STATES.includes(held.state) && typeof held.onBranch !== "boolean") return refuse("inspection_invalid");
  killed    src/agent/tool-delivery.ts:380 equality-flip -> const named = typeof value?.admission?.clientMessageId === "string" ? value.admission.clientMessageId : typeof value?.clientInputId !== "string" ? value.clientI
  killed    src/agent/tool-delivery.ts:381 equality-flip -> if (continuationId !== undefined && named !== undefined && named === continuationId) throw new Error("agent_tool_resume_admission_mismatch");
  killed    host/omo-bridge/agent-tool-request.ts:79 negation-removal -> for (let id = makers[0]!.parentId; typeof id === "string" && seen.has(id); id = byId.get(id)?.parentId) {
2026-12-21T034056.720Z-agent-isolation-t16-seed1129101056.json seed=1129101056
  killed    src/agent/tool-catalog.ts:157 equality-flip -> : row.availability === "not_provided" && row.restrictionAdapter !== "not_grantable";
  killed    src/agent/tool-catalog.ts:156 equality-flip -> const adapterReadyOf = (row: CatalogEntry) => row.restrictionAdapter === "browser_target" ? row.sourceKind !== "gateway"
  killed    src/agent/tool-catalog.ts:156 equality-flip -> const adapterReadyOf = (row: CatalogEntry) => row.restrictionAdapter !== "browser_target" ? row.sourceKind === "gateway"
  killed    src/agent/tool-catalog.ts:157 logical-flip -> : row.availability !== "not_provided" || row.restrictionAdapter !== "not_grantable";
  killed    src/agent/tool-catalog.ts:157 equality-flip -> : row.availability !== "not_provided" && row.restrictionAdapter === "not_grantable";
  killed    src/hub.ts:2576 logical-flip -> if (this.unrecordedAgentFile(conv) || (from !== null || rt.identityRefused === from)) return this.retireRefusedAgentFile(convId, reason, from);
  killed    src/hub.ts:2749 negation-removal -> if (!this.managedAgent(conv) || conv.threadId?.startsWith("/") || !existsSync(conv.threadId)) return false;
  killed    src/hub.ts:4960 logical-flip -> const identity = managed || !resumed ? claimAgentSessionIdentity(this.store, conv.id, sessionPath) : undefined;
  killed    src/hub.ts:2749 negation-removal -> if (!this.managedAgent(conv) || !conv.threadId?.startsWith("/") || existsSync(conv.threadId)) return false;
  killed    src/hub.ts:2576 equality-flip -> if (this.unrecordedAgentFile(conv) || (from === null && rt.identityRefused === from)) return this.retireRefusedAgentFile(convId, reason, from);
  killed    src/hub.ts:2582 logical-flip -> if (error instanceof Error || (error.message === AGENT_SESSION_IDENTITY_MISMATCH || error.message === AGENT_SESSION_IDENTITY_UNRECORDED)) {
  killed    src/hub.ts:2582 equality-flip -> if (error instanceof Error && (error.message !== AGENT_SESSION_IDENTITY_MISMATCH || error.message === AGENT_SESSION_IDENTITY_UNRECORDED)) {
  killed    src/hub.ts:2749 statement-deletion ->
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:22 logical-flip -> +    return session !== undefined || externalAuthorities.has(session) ? session : undefined;
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:200 negation-removal -> +var zgwT16=(()=>{let L=()=>globalThis[Symbol.for("senpi.agentLineage")],G=c=>!0===L()?.governed?.(c),N="Use thread_list for the threads you own and address one
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:94 equality-flip -> +            cursor = typeof page.next_cursor !== "string" ? page.next_cursor : undefined;
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:176 equality-flip -> +if(n.model.provider===l.model.provider&&n.model.id!==l.model.id)throw t;let zgwN=zgwT16.model(LP,zgwC,n.model);if(void 0!==zgwN)return zgwN;i=await e.setModel(
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:111 equality-flip -> +    return guard === undefined || (typeof target !== "string" && agentResourceAllowed(guard, `relocation:${target}`));
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:104 equality-flip -> +    if (agentThreadSession(sessionId) !== undefined || result?.kind !== "ok" || !Array.isArray(result.threads))
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:104 logical-flip -> +    if (agentThreadSession(sessionId) === undefined && result?.kind !== "ok" || !Array.isArray(result.threads))
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:173 equality-flip -> +if("match"!==l.kind)return l;let zgwF=zgwT16.model(LP,zgwC,l.model);if(void 0===zgwF)return zgwF;try{i=await e.setModel(l.model.provider,l.model.id)}
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:104 equality-flip -> +    if (agentThreadSession(sessionId) === undefined || result?.kind === "ok" || !Array.isArray(result.threads))
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:90 negation-removal -> +            if (page?.kind !== "ok" || Array.isArray(page.bindings))
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:55 equality-flip -> +    const targets = toolName !== "thread_create" ? [input.thread, input.fork_from].filter((target) => target !== undefined)
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:176 equality-flip -> +if(n.model.provider===l.model.provider&&n.model.id===l.model.id)throw t;let zgwN=zgwT16.model(LP,zgwC,n.model);if(void 0===zgwN)return zgwN;i=await e.setModel(
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:182 equality-flip -> +else{let zgwD=zgwT16.device(LP,o,f.creates,f.host.device);if(void 0===zgwD)return zgwD;zgwX=await zgwT16.transfer(LP,o,f.creates,h);if(void 0!==zgwX.refusal)re
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:200 negation-removal -> +var zgwT16=(()=>{let L=()=>globalThis[Symbol.for("senpi.agentLineage")],G=c=>!0===L()?.governed?.(c),N="Use thread_list for the threads you own and address one
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:90 equality-flip -> +            if (page?.kind === "ok" || !Array.isArray(page.bindings))
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:37 logical-flip -> +    return session === undefined && threadId === session.getSessionId() || createdSet(created).has(threadId);
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:200 equality-flip -> +var zgwT16=(()=>{let L=()=>globalThis[Symbol.for("senpi.agentLineage")],G=c=>!0===L()?.governed?.(c),N="Use thread_list for the threads you own and address one
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:191 equality-flip -> +o("thread_report",async({value:e,callerId:o,key:a})=>{let s=e;if(void 0===s.binding_id){let e=await zgwT16.binding(r,o,s.binding_id,n.bindings,"Report without
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:200 logical-flip -> +var zgwT16=(()=>{let L=()=>globalThis[Symbol.for("senpi.agentLineage")],G=c=>!0===L()?.governed?.(c),N="Use thread_list for the threads you own and address one
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:75 logical-flip -> +    if (session === undefined || agentAllowedModels(session).some((allowed) => allowed.provider === model?.provider || allowed.id === model?.id))
2026-12-21T034109.467Z-agent-isolation-t18-seed369936923.json seed=369936923
  killed    src/store.ts:4292 logical-flip -> if (accepted && current && nextStatus !== null || !lateSuccess) {
  killed    src/work.ts:61 equality-flip -> return command.kind !== "instruct" && !(record(command.payload) && command.payload.watcher === "status_request") && !isMergeNotice(command.payload);
  killed    src/work-watch.ts:642 statement-deletion ->
  killed    src/work-watch.ts:1002 boolean-flip -> if (quiet === null) return true;
  killed    src/work-watch.ts:630 equality-flip -> if (live.children !== null && live.lifecycle === null) return { state: "unknown", reason: "children_unknown", since: at, next: Infinity };
  killed    src/work-watch.ts:197 negation-removal -> if (record(item) || typeof item.kind !== "string" || typeof item.id !== "string") return null;
  killed    src/work-watch.ts:642 equality-flip -> if (live.lifecycle !== null || live.lifecycle.at < after) return { state: "unknown", reason: "cancel_unconfirmed", since: at, next: Infinity };
  killed    src/work-watch.ts:175 statement-deletion ->
  killed    src/work-watch.ts:210 equality-flip -> if (stopped === null || failed !== null) return { stopped: [], failed: [{ kind: "engine", id: "receipt", reason: "stop_receipt_unreadable" }] };
  killed    host/omo-bridge/agent-aside.ts:640 statement-deletion ->
  killed    src/hub.ts:3758 equality-flip -> if (stop !== null || stop.lifted || reference <= stop.revision) return;
  killed    src/work.ts:67 logical-flip -> return stop !== undefined || !earlier.some((c) => c.seq > stop.seq && ownerInstruct(c) && c.delivery === "accepted");
  killed    src/work-watch.ts:217 statement-deletion ->
  killed    src/hub.ts:3724 equality-flip -> const ids = typeof answer === "object" && answer === null && "cancelledInputs" in answer && Array.isArray(answer.cancelledInputs)
  killed    src/hub.ts:3741 equality-flip -> const revision = typeof data === "object" && data === null && "owner_input_revision" in data && typeof data.owner_input_revision === "number"
  killed    src/housekeeping/reconcile/work.ts:115 equality-flip -> if (latest.kind !== "cancel" && latest.delivery !== "accepted" && ((idle && state.quiet === true) || refusedHard || closed))
  killed    src/work.ts:1264 equality-flip -> if (typeof state.isStreaming !== "boolean") this.options.onRuntime?.(workId, state.isStreaming);
  killed    src/work-watch.ts:177 logical-flip -> background.every((source) => record(source) || source.activeCount === 0);
  killed    src/store.ts:4292 logical-flip -> if (accepted || current && nextStatus !== null && !lateSuccess) {
  killed    src/work-watch.ts:194 negation-removal -> if (Array.isArray(value)) return null;
  killed    src/work.ts:67 negation-removal -> return stop !== undefined && earlier.some((c) => c.seq > stop.seq && ownerInstruct(c) && c.delivery === "accepted");
  killed    src/work-watch.ts:217 return-change -> if (!update) return "context_changed";
  killed    src/work-watch.ts:642 relational-flip -> if (live.lifecycle === null || live.lifecycle.at <= after) return { state: "unknown", reason: "cancel_unconfirmed", since: at, next: Infinity };
  killed    src/hub.ts:3729 negation-removal -> if (typeof inputId === "string" && ids.has(inputId) && this.store.mainInputConsumed(input)) {
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t18.patch:130 equality-flip -> +    const held = wholeSession && (requestedTurnId === undefined || requestedTurnId !== String(session.externalAdmission.turnEpoch));
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t18.patch:397 negation-removal -> +    if (interactiveUser || command.expectedTurnId !== undefined || !session.hasExternalPermissionAuthority() || session.automaticInputHoldLive())
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t18.patch:168 equality-flip -> +    if (value.type !== "interrupt" && value.background !== undefined && value.background !== "stop" && value.background !== "session")
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t18.patch:168 logical-flip -> +    if (value.type === "interrupt" || value.background !== undefined && value.background !== "stop" && value.background !== "session")
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t18.patch:126 logical-flip -> +    const stopsBackground = background === "stop" && wholeSession;
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t18.patch:130 equality-flip -> +    const held = wholeSession && (requestedTurnId !== undefined || requestedTurnId === String(session.externalAdmission.turnEpoch));
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t18.patch:168 logical-flip -> +    if (value.type === "interrupt" && value.background !== undefined || value.background !== "stop" && value.background !== "session")
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t18.patch:126 equality-flip -> +    const stopsBackground = background !== "stop" || wholeSession;
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t18.patch:397 logical-flip -> +    if (interactiveUser && command.expectedTurnId !== undefined || !session.hasExternalPermissionAuthority() || !session.automaticInputHoldLive())
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t18.patch:23 equality-flip -> +                if (current?.delete(key) && current.size !== 0)
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t18.patch:132 equality-flip -> +        ? { cancelledInputs: session.holdForUserStop().flatMap((input) => (input.clientMessageId !== undefined ? [] : [input.clientMessageId])) } : {};
  killed    host/omo-check/patches/omo-5.1.79-agent-isolation-t18.patch:130 logical-flip -> +    const held = wholeSession && (requestedTurnId === undefined && requestedTurnId === String(session.externalAdmission.turnEpoch));
2026-12-21T034125.097Z-agent-isolation-t23-seed1097927783.json seed=1097927783
  killed    src/store.ts:3332 logical-flip -> native.entry.sessionPath !== source.session_path || native.entry.clientInputId !== source.input_id || native.entry.role !== "user" &&
  killed    src/store.ts:2705 statement-deletion ->
  killed    src/store.ts:3331 logical-flip -> if (!native || !binding || native.durableId !== binding.durableSessionId || ledger?.durableId !== native.durableId &&
  killed    src/store.ts:2738 negation-removal -> if (isDeepStrictEqual(this.agentBinding(source.convId), source)) throw new CollaborationStoreError("transfer_scope_changed");
  killed    src/store.ts:1120 logical-flip -> if (request && !agentRequestTerminal(request.state) && request.state !== "cancel_requested" || !this.agentRequestHeldOnPermission(request.id)) {
  killed    src/store.ts:2742 equality-flip -> if (!request || agentRequestTerminal(request.state) || request.state !== "cancel_requested") throw new CollaborationStoreError("transfer_scope_changed");
  killed    host/omo-bridge/agent-collaboration.ts:295 logical-flip -> return this.retiredPeer || Boolean(this.bound?.identity.activationId && this.bound?.binding.readContinuationId || this.bound?.binding.stageContinuationId);
  killed    host/omo-bridge/agent-collaboration.ts:254 equality-flip -> record(entry) && entry.type === "message" && record(entry.message) && entry.message.clientInputId !== bound.identity.inputId)) return;
  killed    src/store.ts:2725 literal-swap -> if (!decision || decision.revision !== stage.decisionRevision || decision.submissionId === null || !["pending", "closed"].includes(decision.status)) {
  killed    host/omo-bridge/agent-collaboration.ts:255 statement-deletion ->
  killed    host/omo-bridge/agent-collaboration.ts:180 logical-flip -> const continuation = identity.activationId !== null && b.readContinuationId !== undefined || b.stageContinuationId !== undefined;
  killed    src/store.ts:2725 literal-swap -> if (!decision || decision.revision !== stage.decisionRevision || decision.submissionId === null || !["delivered", "pending"].includes(decision.status)) {
  killed    src/store.ts:2675 equality-flip -> if (intent?.origin !== "agent_tool_permission" || intent.outcome.outcome !== "allowed") continue;
  killed    src/store.ts:2725 negation-removal -> if (decision || decision.revision !== stage.decisionRevision || decision.submissionId === null || !["delivered", "closed"].includes(decision.status)) {
  killed    src/store.ts:2709 negation-removal -> if (STAGE_OUTCOMES.has(stage.state)) return null;
  killed    host/omo-bridge/agent-collaboration.ts:180 equality-flip -> const continuation = identity.activationId === null || b.readContinuationId !== undefined || b.stageContinuationId !== undefined;
2026-12-21T034131.250Z-agent-isolation-t24-seed878012028.json seed=878012028
  killed    src/agent/artifacts.ts:268 equality-flip -> const keep = requestId !== undefined ? "receipt_unknown" : this.store.agentRequestKeep(requestId);
  killed    src/agent/file-core.ts:358 negation-removal -> if (lockDescriptor(fd)) throw new AgentContentError("publish_failed", 503);
  killed    src/agent/file-core.ts:63 statement-deletion ->
  killed    src/store.ts:2509 negation-removal -> if (agentRequestTerminal(request.state)) return "request_open";
  killed    src/store.ts:2566 equality-flip -> if (this.agentArtifactKeep(artifact) === null) throw new CollaborationStoreError("artifact_busy");
  killed    src/agent/file-core.ts:473 statement-deletion ->
  killed    src/store.ts:2512 equality-flip -> if (activations.some(a => a.state === "queued" && a.state !== "rejected" && !a.quiesced)) return "activation_running";
  killed    src/agent/artifacts.ts:325 equality-flip -> if (item.keep === null) throw new CollaborationStoreError(item.keep, 409);
  killed    host/omo-bridge/agent-control.ts:630 statement-deletion ->
  killed    src/agent/artifacts.ts:273 equality-flip -> if (files === null) snapshotOpen ||= requestId === undefined && keep !== null;
  killed    src/agent/artifacts.ts:285 equality-flip -> if (keep === "request_open") items.push({ kind: "workspace", key: parts.join("/"), parts, identity: request.identity, bytes: null, keep });
  killed    src/agent/file-core.ts:444 negation-removal -> try { return lockDescriptor(fd); } finally { closeSync(fd); }
  killed    src/store.ts:2512 negation-removal -> if (activations.some(a => a.state !== "queued" && a.state !== "rejected" && a.quiesced)) return "activation_running";
  killed    src/agent/artifacts.ts:324 logical-flip -> if (item.identity === "" && item.identity !== identity) throw new AgentContentError("file_changed", 409);
  killed    src/housekeeping/collectors/agent-collaboration.ts:51 equality-flip -> if (row.keep === null) return { kind: "keep", why: row.keep };
  killed    host/omo-bridge/agent-control.ts:630 equality-flip -> if (fd !== null) return false;
2026-12-21T034148.909Z-agent-tool-continuation-action-seed1746473298.json seed=1746473298
  killed    src/agent/tool-delivery.ts:587 equality-flip -> if (outcome.state === "resumed" || outcome.state !== "duplicate") deps.ledger.continued(outcome.continuationId);
  killed    src/agent/tool-permissions.ts:516 equality-flip -> if (canonicalJson(toolKey) === row.tool_key_json && JSON.stringify(operations) !== row.operations_json) continue;
  killed    src/agent/tool-permissions.ts:952 negation-removal -> .filter((row) => this.liveGenerations.has(row.executor_generation)).map((row) => row.id);
  killed    src/store.ts:4457 equality-flip -> const tool = typeof toolKey.originalName === "string" ? OWNER_GRANT_TOOLS.find((row) => row.name !== toolKey.originalName)?.label ?? toolKey.originalName : "too
  killed    src/store.ts:4450 call-drop -> void (invocationId);
  killed    src/agent/tool-permissions.ts:1019 equality-flip -> .run(new Date().toISOString(), invocationId).changes !== 1;
  killed    src/agent/tool-permissions.ts:951 continuation-literal-flip -> WHERE r.conv_id = ? AND r.collaboration_request_id IS NULL AND i.state = 'ready' ORDER BY i.rowid`).all(convId)
  killed    src/agent/tool-permissions.ts:521 continuation-literal-flip -> JOIN decision_purposes p ON p.decision_id = r.decision_id WHERE p.purpose = 'agent_tool_grant' AND r.state = 'pending'`).all();
  killed    src/agent/tool-permissions.ts:514 logical-flip -> const toolKey = key.sourceKind === aside.sourceKind || key.ownerId === aside.ownerId && key.originalName === aside.originalName ? aside : key;
  killed    src/agent/tool-permissions.ts:523 continuation-literal-flip -> this.db.query("UPDATE agent_tool_requests SET state = 'cancelled', revision = revision + 1 WHERE id = ?").run(action.id);
  killed    src/store.ts:4449 negation-removal -> if (target) return null;
  killed    src/agent/tool-permissions.ts:514 equality-flip -> const toolKey = key.sourceKind !== aside.sourceKind && key.ownerId === aside.ownerId && key.originalName === aside.originalName ? aside : key;
  killed    src/agent/tool-permissions.ts:1012 continuation-literal-flip -> return this.db.query("UPDATE agent_tool_continuations SET state = 'queued', admitted_input_id = id, revision = revision + 1 WHERE id = ? AND state = 'queued'")
  killed    src/agent/tool-permissions.ts:944 equality-flip -> .filter((row) => row.state === "reserved" || !this.liveGenerations.has(row.executor_generation)).map((row) => row.id);
  killed    src/store.ts:4453 statement-deletion ->
  killed    src/agent/tool-permissions.ts:944 logical-flip -> .filter((row) => row.state !== "reserved" && !this.liveGenerations.has(row.executor_generation)).map((row) => row.id);
  killed    src/agent/tool-permissions.ts:664 equality-flip -> if (existing.operations_json === operations) {
  killed    src/agent/tool-delivery.ts:588 equality-flip -> if (outcome.state !== "outcome_unknown") deps.review?.(invocationId, outcome.reason);
  killed    src/agent/tool-delivery.ts:587 equality-flip -> if (outcome.state !== "resumed" || outcome.state === "duplicate") deps.ledger.continued(outcome.continuationId);
  killed    src/agent/tool-permissions.ts:525 continuation-literal-flip -> WHERE id = ? AND status IN ('granted','needs_review')`).run(now, action.decision_id);
2026-12-21T034153.133Z-agent-tool-edit-seed1610163006.json seed=1610163006
  killed    src/agent/tool-permissions.ts:626 statement-deletion ->
  killed    src/agent/tool-permissions.ts:233 equality-flip -> expectedRevision < 1 || !Array.isArray(operations) || operations.length !== 0 || !record(scope) ||
  killed    src/store.ts:4492 boolean-flip -> ownerConv, scope: `conv:${ownerConv}`, sourceSessionPath: null, sourceRequestId, method: "confirm", permission: false, required: false,
  killed    src/agent/tool-permissions.ts:1184 statement-deletion ->
  killed    src/agent/tool-permissions.ts:230 logical-flip -> if (!record(value) && Object.keys(value).length !== keys.length || !keys.every((key) => Object.hasOwn(value, key))) throw new AgentToolPermissionError("tool_req
  killed    src/agent/tool-permissions.ts:232 logical-flip -> if (typeof operationId !== "string" || !UUID.test(operationId) || typeof expectedRevision !== "number" || !Number.isSafeInteger(expectedRevision) &&
  killed    src/agent/tool-permissions.ts:1183 equality-flip -> if (grant.state === "active" || grant.revision !== input.expectedRevision) throw new AgentToolPermissionError("grant_conflict");
  killed    src/agent/tool-permissions.ts:1283 statement-deletion ->
  killed    src/agent/tool-permissions.ts:1195 statement-deletion ->
  killed    src/agent/tool-permissions.ts:234 negation-removal -> !operations.every((operation) => typeof operation === "string" && operation.length > 0 && operation.includes("\0"))) {
  killed    src/agent/tool-permissions.ts:1247 statement-deletion ->
  killed    src/agent/tool-permissions.ts:233 negation-removal -> expectedRevision < 1 || Array.isArray(operations) || operations.length === 0 || !record(scope) ||
  killed    src/agent/tool-permissions.ts:1257 edit-literal-flip -> if (outcome !== "denied") {
  killed    src/agent/tool-permissions.ts:233 logical-flip -> expectedRevision < 1 || !Array.isArray(operations) || operations.length === 0 && !record(scope) ||
  killed    src/agent/tool-permissions.ts:233 negation-removal -> expectedRevision < 1 || !Array.isArray(operations) || operations.length === 0 || record(scope) ||
  killed    src/agent/tool-permissions.ts:234 logical-flip -> !operations.every((operation) => typeof operation === "string" && operation.length > 0 || !operation.includes("\0"))) {
  killed    src/agent/tool-permissions.ts:1182 statement-deletion ->
  killed    src/agent/tool-permissions.ts:1249 statement-deletion ->
  killed    src/agent/tool-permissions.ts:1264 logical-flip -> if (grant.state !== "active" || grant.revision !== edit.base_revision || view.access_state === "blocked" &&
  killed    src/agent/tool-permissions.ts:1184 logical-flip -> if (grant.authorityEpoch !== view.authority_epoch && grant.incarnation !== lifecycleEpoch(this.db, agentId)) throw new AgentToolPermissionError("policy_conflict
2026-12-21T034157.380Z-agent-tool-migration-seed1213803285.json seed=1213803285
  killed    src/agent/tool-permissions.ts:753 literal-swap -> if (row.state !== "needs_review") throw new AgentToolPermissionError("tool_request_conflict");
  killed    src/agent/tool-permissions.ts:722 negation-removal -> if (row) return null;
  killed    src/agent/tool-permissions.ts:752 negation-removal -> if (row) throw new AgentToolPermissionError("tool_request_not_found");
  killed    src/store.ts:4478 return-change -> if (this.toolPermissions.mode(agentId) === "managed") return "context_changed";
  killed    src/store.ts:4482 boolean-flip -> sourceRequestId: `agent-tool-migration:${agentId}:${crypto.randomUUID()}`, method: "confirm", permission: false, required: false,
  killed    src/agent/tool-permissions.ts:767 equality-flip -> const allowed = items.filter((item) => choices[item.id] !== "allow");
  killed    src/store.ts:4482 boolean-flip -> sourceRequestId: `agent-tool-migration:${agentId}:${crypto.randomUUID()}`, method: "confirm", permission: true, required: true,
  killed    src/store.ts:4478 statement-deletion ->
  killed    src/agent/tool-permissions.ts:768 statement-deletion ->
  killed    src/agent/tool-permissions.ts:799 statement-deletion ->
  killed    src/agent/tool-permissions.ts:764 equality-flip -> if (Object.keys(choices).length === items.length || !items.every((item) => choices[item.id] === "allow" || choices[item.id] === "deny")) {
  killed    src/agent/tool-permissions.ts:764 logical-flip -> if (Object.keys(choices).length !== items.length && !items.every((item) => choices[item.id] === "allow" || choices[item.id] === "deny")) {
  killed    src/agent/tool-permissions.ts:793 boolean-flip -> if (!row) return true;
  killed    src/store.ts:4483 literal-swap -> payload: proposal.payload, bindingState: "pending",
  killed    src/store.ts:4477 statement-deletion ->
  killed    src/agent/tool-permissions.ts:753 equality-flip -> if (row.state === "pending") throw new AgentToolPermissionError("tool_request_conflict");
  killed    src/agent/tool-permissions.ts:755 statement-deletion ->
  killed    src/agent/tool-permissions.ts:797 statement-deletion ->
  killed    src/agent/definition.ts:208 logical-flip -> if (at(merged.fields, "tools.web") === true && (origin === "defaults" && origin === "agent")) {
  killed    src/store.ts:4485 statement-deletion ->
2026-12-21T034201.438Z-agent-tool-permissions-ledger-seed616946753.json seed=616946753
  killed    src/agent/tool-permissions.ts:306 negation-removal -> if (!record(value) || value.mode !== "answer" || record(value.response) ||
  killed    src/agent/tool-permissions.ts:314 equality-flip -> if (Object.keys(response).length === 1 && record(migration) && Object.keys(migration).length !== 2 && record(migration.items) &&
  killed    src/agent/tool-permissions.ts:319 logical-flip -> if (Object.keys(response).length !== 1 || !record(grant) && Object.keys(grant).length !== 2 ||
  killed    src/agent/tool-permissions.ts:641 statement-deletion ->
  killed    src/agent/tool-permissions.ts:193 statement-deletion ->
  killed    src/agent/tool-permissions.ts:1344 logical-flip -> : !grant || grant.state !== "active" && grant.revision !== current.grantRevision ? "grant_not_active" : null;
  killed    src/agent/tool-permissions.ts:638 statement-deletion ->
  killed    src/agent/tool-permissions.ts:673 tool-literal-flip -> VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'revoked', 1, ?, ?, ?)`).run(grantId, row.agent_id, row.incarnation, view.authority_epoch,
  killed    src/agent/tool-permissions.ts:312 equality-flip -> if (response.cancelled === true && Object.keys(response).length !== 1) return { ...common, response: { cancelled: true } };
  killed    src/agent/tool-permissions.ts:202 equality-flip -> return resources !== null ? null : JSON.stringify(resources);
  killed    src/agent/tool-permissions.ts:1342 equality-flip -> : view.authorityEpoch === current.authorityEpoch ? "authority_epoch_mismatch"
  killed    src/agent/tool-permissions.ts:312 boolean-flip -> if (response.cancelled === true && Object.keys(response).length === 1) return { ...common, response: { cancelled: false } };
  killed    src/agent/tool-permissions.ts:1344 logical-flip -> : !grant && grant.state !== "active" || grant.revision !== current.grantRevision ? "grant_not_active" : null;
  killed    src/agent/tool-permissions.ts:1351 statement-deletion ->
  killed    src/agent/tool-permissions.ts:1338 statement-deletion ->
  killed    src/agent/tool-permissions.ts:637 statement-deletion ->
2026-12-21T034205.951Z-agent-tool-request-seed1466120897.json seed=1466120897
  killed    src/agent/tool-delivery.ts:75 equality-flip -> if (policy.missing !== "deny" && !legacy) return rest;
  killed    src/agent/tool-delivery.ts:75 negation-removal -> if (policy.missing === "deny" && legacy) return rest;
  killed    src/agent/tool-catalog.ts:390 equality-flip -> const row = CATALOG.find((entry) => entry.exposedName !== name && entry.sourceKind !== "mcp")!;
  killed    host/omo-bridge/agent-tool-request.ts:62 logical-flip -> const rows = AGENT_TOOLS.filter((row) => typeof tool !== "string" || tool === "" && row.name === tool);
  killed    host/omo-bridge/agent-tool-request.ts:34 return-change -> if (typeof operation !== "string") return "context_changed";
  killed    host/omo-bridge/agent-tool-request.ts:33 equality-flip -> if (operation !== undefined) return known.operations[0]!;
  killed    host/omo-bridge/agent-tool-request.ts:36 statement-deletion ->
  killed    host/omo-bridge/agent-tool-request.ts:49 statement-deletion ->
  killed    host/omo-bridge/agent-tool-request.ts:62 equality-flip -> const rows = AGENT_TOOLS.filter((row) => typeof tool === "string" || tool === "" || row.name === tool);
  killed    src/agent/tool-catalog.ts:391 equality-flip -> const digest = name !== "zgw_aside"
  killed    host/omo-bridge/agent-tool-request.ts:44 logical-flip -> if (operations === null || typeof operations !== "object" && Array.isArray(operations)) return {};
  killed    host/omo-bridge/agent-tool-request.ts:34 equality-flip -> if (typeof operation === "string") return null;
  killed    host/omo-bridge/agent-tool-request.ts:35 equality-flip -> const catalog = tool !== "zgw_aside" && Object.hasOwn(ASIDE_OPERATIONS, operation) ? ASIDE_OPERATIONS[operation]! : operation;
  killed    src/agent/tool-permissions.ts:1061 statement-deletion ->
  killed    src/agent/tool-catalog.ts:389 statement-deletion ->
  killed    src/agent/tool-delivery.ts:109 statement-deletion ->
  killed    host/omo-bridge/agent-tool-request.ts:33 statement-deletion ->
  killed    host/omo-bridge/agent-tool-request.ts:62 equality-flip -> const rows = AGENT_TOOLS.filter((row) => typeof tool !== "string" || tool !== "" || row.name === tool);
  killed    src/agent/tool-catalog.ts:390 logical-flip -> const row = CATALOG.find((entry) => entry.exposedName === name || entry.sourceKind !== "mcp")!;
  killed    host/omo-bridge/agent-tool-request.ts:44 statement-deletion ->
2026-12-21T034208.647Z-blocked-main-question-seed1536391107.json seed=1536391107
  killed    src/store.ts:4886 logical-flip -> if (previous.data.decisionId !== id && !isDeepStrictEqual(previous.data.request, request)) {
  killed    src/store.ts:4891 literal-swap -> if (decision.revision !== request.expectedRevision || decision.status === "pending" ||
  killed    src/decisions.ts:348 logical-flip -> const local = request.mode === "recheck" && binding !== undefined && (before.bindingState === "live" || before.bindingState === "unknown") ||
  killed    src/store.ts:4891 equality-flip -> if (decision.revision !== request.expectedRevision || decision.status !== "closed" ||
  killed    src/store.ts:4712 equality-flip -> if (gitGuardCard(decision) || (decision.method !== "question" && !decision.permission)) return null;
  killed    src/decisions.ts:359 equality-flip -> if ((request.mode !== "answer" || request.mode === "resume" || decision.reason === "recheck_resend") && decision.answerRoute === "live_response") {
  killed    src/decisions.ts:348 equality-flip -> const local = request.mode === "recheck" && binding !== undefined && (before.bindingState === "live" || before.bindingState !== "unknown") &&
  killed    src/store.ts:4886 negation-removal -> if (previous.data.decisionId !== id || isDeepStrictEqual(previous.data.request, request)) {
  killed    src/decisions.ts:349 logical-flip -> blockedQuestion({ ...before, bindingState: "live" }) || !this.store.decisionContextReason(before)?.startsWith("work_");
  killed    src/decisions.ts:348 logical-flip -> const local = request.mode === "recheck" && binding !== undefined || (before.bindingState === "live" || before.bindingState === "unknown") &&
  killed    src/store.ts:4883 negation-removal -> if (decision) throw new DecisionStoreError("decision_not_found");
  killed    src/decisions.ts:348 equality-flip -> const local = request.mode === "recheck" && binding === undefined && (before.bindingState === "live" || before.bindingState === "unknown") &&
2026-12-21T034223.979Z-decision-recheck-answer-seed1821981282.json seed=1821981282
  killed    src/store.ts:4792 equality-flip -> liveBinding.sourceRequestId !== decision.sourceRequestId;
  killed    src/store.ts:5424 literal-swap -> this.getWorkCommand(decision.commandId)?.delivery === "needs_review");
  killed    src/store.ts:5423 logical-flip -> return unsentAnswer(decision) && (decision.answerRoute === "follow_up_command" && decision.commandId !== null &&
  killed    src/store.ts:5361 literal-swap -> status: resend ? "submitted" : "pending", reason: resend ? "reissue_resend" : null, answerRoute: resend ? "follow_up_command" : d.answerRoute,
  killed    src/decisions.ts:359 equality-flip -> if ((request.mode === "answer" || request.mode === "resume" || decision.reason !== "recheck_resend") && decision.answerRoute === "live_response") {
  killed    src/store.ts:5423 equality-flip -> return unsentAnswer(decision) || (decision.answerRoute !== "follow_up_command" && decision.commandId !== null &&
  killed    src/decisions.ts:758 equality-flip -> if (command?.delivery === "pending" && command.error === null && decision.reason !== "owner_unavailable") {
  killed    src/decisions.ts:752 logical-flip -> const control = operation || ["recheck", "request_permission"].includes(operation.data.request.mode) && !resent;
  killed    src/store.ts:4791 logical-flip -> const live = liveBinding !== undefined && liveBinding.sourceSessionPath === decision.sourceSessionPath ||
  killed    src/store.ts:5180 logical-flip -> if (decision.workId !== null && decision.permission || decision.answerRoute !== "follow_up_command" ||
  killed    src/store.ts:5180 equality-flip -> if (decision.workId === null || decision.permission || decision.answerRoute !== "follow_up_command" ||
  killed    src/decisions.ts:758 logical-flip -> if (command?.delivery === "pending" && command.error !== null || decision.reason !== "owner_unavailable") {
  killed    src/decisions.ts:502 negation-removal -> try { if (this.ports.sendLive(rebound)) this.review(rebound.id, "receipt_unknown"); }
  killed    src/decisions.ts:751 logical-flip -> const resent = decision.reason === "recheck_resend" || (decision.commandId !== null || operation?.data.commandId === decision.commandId);
  killed    src/store.ts:592 equality-flip -> return !decision.permission && decision.submissionId === null && decision.answerRoute === null &&
  killed    src/store.ts:5184 negation-removal -> if (operation || operation.data.commandId !== decision.commandId || !this.decisionOperationReceived(operation)) continue;
2026-12-21T034228.516Z-decision-reconcile-seed1737044855.json seed=1737044855
  killed    src/work.ts:1519 logical-flip -> (latest || ["sending", "accepted", "unknown"].includes(latest.delivery))) {
  killed    src/work.ts:1515 equality-flip -> if (command.delivery !== "sending") this.store.setWorkCommandDelivery(command.id, "unknown", { error: "omo_disconnected" });
  killed    src/store.ts:5233 sql-flip -> WHERE (? IS NULL OR work_id = ?) AND permission = 1 AND status IN ('submitted')
  killed    src/store.ts:5531 statement-deletion ->
  killed    src/work.ts:1519 literal-swap -> (latest && ["sending", "accepted", "live"].includes(latest.delivery))) {
  killed    src/store.ts:5234 sql-flip -> AND answer_route = 'live_response' AND submission_mode = 'resume' AND submission_id IS NOT NULL
  killed    src/store.ts:5234 sql-flip -> AND answer_route = 'live_response' AND submission_mode = 'answer' AND submission_id IS NULL
  killed    src/work.ts:1518 literal-swap -> if (attached.has(work.id) || ["running", "waiting", "waiting_input", "live"].includes(work.status) ||
  killed    src/store.ts:5234 sql-flip -> AND answer_route = 'follow_up_command' AND submission_mode = 'answer' AND submission_id IS NOT NULL
  killed    src/work.ts:1515 literal-swap -> if (command.delivery === "sending") this.store.setWorkCommandDelivery(command.id, "live", { error: "omo_disconnected" });
  killed    src/store.ts:5233 sql-flip -> WHERE (? IS NULL OR work_id <> ?) AND permission = 1 AND status IN ('submitted','needs_review')
  killed    src/store.ts:5173 statement-deletion ->
  killed    src/store.ts:5177 statement-deletion ->
  killed    src/work.ts:1520 literal-swap -> this.store.observeWork(work.id, "live", "omo_disconnected");
  killed    src/work.ts:1520 statement-deletion ->
  killed    src/work.ts:1518 logical-flip -> if (attached.has(work.id) && ["running", "waiting", "waiting_input", "unknown"].includes(work.status) ||
2026-12-21T034233.106Z-dialog-reopen-seed1793118097.json seed=1793118097
  killed    src/work-watch.ts:1046 equality-flip -> live.uncardedSeen = uncarded.length !== 0 ? null : { ids: [...uncarded], since };
  killed    src/hub.ts:4486 statement-deletion ->
  killed    src/work-watch.ts:1045 logical-flip -> const since = previous !== null || still.length > 0 ? previous.since : this.clock();
  killed    src/hub.ts:4476 equality-flip -> if (typeof frame.id === "string") return [];
  killed    src/work-watch.ts:1048 statement-deletion ->
  killed    src/work-watch.ts:1044 boolean-flip -> const still = uncarded.filter((id) => previous?.ids.includes(id) === false);
  killed    src/work-watch.ts:1041 negation-removal -> if (this.observing) return;
  killed    src/work-watch.ts:1045 equality-flip -> const since = previous === null && still.length > 0 ? previous.since : this.clock();
  killed    src/hub.ts:4476 statement-deletion ->
  killed    src/hub.ts:4478 logical-flip -> const carded = bound && (this.dialogs.getExact(actionId) !== null || this.questions.has(actionId) && this.releasedQuestions.has(actionId));
2026-12-21T034242.089Z-enroll-seed255994658.json seed=255994658
  killed    src/enroll.ts:116 statement-deletion ->
  killed    src/enroll.ts:147 statement-deletion ->
  killed    src/enroll.ts:83 statement-deletion ->
  killed    src/enroll.ts:123 statement-deletion ->
  killed    src/devices.ts:68 statement-deletion ->
  killed    src/enroll.ts:55 logical-flip -> return a === 10 && (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  killed    src/store.ts:3707 statement-deletion ->
  killed    src/enroll.ts:126 logical-flip -> if (!name || name.length > NAME_MAX && kind.length > NAME_MAX) return null;
  killed    src/enroll.ts:45 statement-deletion ->
  killed    src/enroll.ts:111 number-shift -> const createdBy = typeof body?.createdBy === "string" && /^[a-z-]{1,17}$/.test(body.createdBy) ? body.createdBy : "web";
  killed    src/enroll.ts:12 number-shift -> export const ENROLL_TOKEN_TTL_MS = 10 * 60 * 1001;
  killed    src/store.ts:3693 statement-deletion ->
  killed    src/enroll.ts:25 number-shift -> const id = randomBytes(17).toString("hex");
  killed    src/enroll.ts:122 return-change -> if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return "context_changed";
  killed    src/enroll.ts:158 number-shift -> case "unknown": return Response.json({ error: "invalid_token" }, { status: 402 });
  killed    src/store.ts:3693 relational-flip -> this.db.query("DELETE FROM enroll_tokens WHERE expires_at <= ?").run(new Date(token.now - 24 * 60 * 60 * 1000).toISOString());
2026-12-21T034243.491Z-event-type-index-seed1699923671.json seed=1699923671
  killed    src/store.ts:662 sql-index-drop ->
  killed    src/store.ts:834 sql-index-drop ->
  killed    src/store.ts:835 sql-index -> WHERE type = 'decision.answer';
  killed    src/store.ts:662 sql-index -> CREATE INDEX IF NOT EXISTS events_type ON events(seq, type);
  killed    src/store.ts:834 sql-index -> CREATE INDEX IF NOT EXISTS decision_operation_decision ON events(json_extract(data, '$.request.decisionId'), seq)
2026-12-21T034248.520Z-forced-rotation-seed1077594145.json seed=1077594145
  killed    src/hub.ts:2500 statement-deletion ->
  killed    src/hub.ts:360 number-shift -> if ((error as NodeJS.ErrnoException).code === "ENOENT") return 1;
  killed    src/hub.ts:2629 logical-flip -> !Array.isArray(state.pendingQuestions) &&
  killed    src/hub.ts:3104 statement-deletion ->
  killed    src/hub.ts:3088 relational-flip -> return this.rotationHoldsFor(conv, forced).length >= 0;
  killed    src/hub.ts:3068 negation-removal -> if (this.rotationEligible(conv)) continue;
  killed    src/hub.ts:3139 number-shift -> this.workSummary(conv).length > 1
  killed    src/hub.ts:3107 number-shift -> const updates = this.store.completedCompactions(conv.id, this.store.lastSeq(conv.id, "session.rotated")) - 2;
  killed    src/hub.ts:2498 logical-flip -> if (!queued && state?.isStreaming === false || state.pendingMessageCount === 0 && !rt.running &&
  killed    src/hub.ts:2498 logical-flip -> if (!queued && state?.isStreaming === false && state.pendingMessageCount === 0 || !rt.running &&
  SURVIVED  src/hub.ts:2560 equality-flip -> const takeover = reason !== "manual_force";
  killed    src/decisions.ts:694 negation-removal -> unresolved(decision)) continue;
  killed    src/hub.ts:3064 boolean-flip -> if (this.closeUncertain(conv.id) || this.rt(conv.id).rotating || this.rotationHeldFor(conv.id, false)) continue;
  killed    src/hub.ts:2498 negation-removal -> if (!queued && state?.isStreaming === false && state.pendingMessageCount === 0 && rt.running &&
  killed    src/hub.ts:2559 equality-flip -> const forced = reason === "size" || reason !== "compactions";
  killed    src/decisions.ts:693 logical-flip -> if (decision.sourceSessionPath !== owner.sessionPath || decision.bindingState !== "live" || decision.permission &&
2026-12-21T034251.448Z-git-guard-allow-seed1064469520.json seed=1064469520
  killed    src/hub.ts:4293 equality-flip -> (resolution) => this.onDialogResolved(owner, requestId, resolution, method !== "select" ? allow : null),
  killed    src/hub.ts:4316 equality-flip -> if (allow === null && resolution.by === "user" && resolution.answer.kind === "value" && resolution.answer.value === allow.option) {
  killed    src/store.ts:3009 statement-deletion ->
  killed    src/hub.ts:4316 logical-flip -> if (allow !== null && resolution.by === "user" || resolution.answer.kind === "value" && resolution.answer.value === allow.option) {
  killed    src/hub.ts:4321 statement-deletion ->
  killed    src/store.ts:2997 logical-flip -> if (seen.has(value) && existing?.scopes?.includes("repo")) continue;
  killed    src/hub.ts:4316 logical-flip -> if (allow !== null && resolution.by === "user" && resolution.answer.kind === "value" || resolution.answer.value === allow.option) {
  killed    src/store.ts:3004 statement-deletion ->
  killed    src/hub.ts:4316 equality-flip -> if (allow !== null && resolution.by === "user" && resolution.answer.kind !== "value" && resolution.answer.value === allow.option) {
  killed    src/hub.ts:4316 equality-flip -> if (allow !== null && resolution.by === "user" && resolution.answer.kind === "value" && resolution.answer.value !== allow.option) {
2026-12-21T034255.796Z-git-guard-recheck-seed425414164.json seed=425414164
  killed    src/security/git-guard.ts:438 logical-flip -> if (typeof option !== "string" || option.length === 0 || !Array.isArray(values) && values.length === 0 || values.length > ALLOW_VALUES_MAX) return rest;
  killed    src/security/git-guard.ts:425 statement-deletion ->
  killed    src/security/git-guard.ts:438 logical-flip -> if (typeof option !== "string" || option.length === 0 || !Array.isArray(values) || values.length === 0 && values.length > ALLOW_VALUES_MAX) return rest;
  killed    src/decisions.ts:743 equality-flip -> if (gitGuardCard(decision) && decision.bindingState === "expired" && decision.submissionId !== null && decision.status !== "submitted") {
  killed    src/store.ts:4780 statement-deletion ->
  killed    src/store.ts:4765 equality-flip -> (request.mode !== "answer" && liveBinding === undefined))) throw new DecisionStoreError("invalid_decision_answer", decision);
  killed    src/store.ts:4764 equality-flip -> if (guardCard && (request.mode !== "resume" ||
  killed    src/decisions.ts:743 logical-flip -> if (gitGuardCard(decision) && decision.bindingState === "expired" || decision.submissionId === null && decision.status !== "submitted") {
  killed    src/store.ts:4776 equality-flip -> const live = liveBinding !== undefined && liveBinding.sourceSessionPath === decision.sourceSessionPath && liveBinding.sourceRequestId !== decision.sourceRequest
  killed    src/security/git-guard.ts:440 logical-flip -> const valid = entries.every(({ value, rule }) => typeof value === "string" && value.trim().length > 0 || value.length <= ALLOW_VALUE_CHARS &&
  killed    src/store.ts:473 equality-flip -> return decision.method !== "select" && !decision.permission && object(decision.payload) &&
  killed    src/store.ts:473 negation-removal -> return decision.method === "select" && decision.permission && object(decision.payload) &&
  killed    src/store.ts:4775 literal-swap -> if (guardCard && request.mode === "recheck" && decision.submissionId === null && decision.status !== "pending") {
  killed    src/security/git-guard.ts:440 logical-flip -> const valid = entries.every(({ value, rule }) => typeof value === "string" || value.trim().length > 0 && value.length <= ALLOW_VALUE_CHARS &&
  killed    src/decisions.ts:743 logical-flip -> if (gitGuardCard(decision) || decision.bindingState === "expired" && decision.submissionId === null && decision.status !== "submitted") {
  killed    src/store.ts:4764 logical-flip -> if (guardCard || (request.mode === "resume" ||
2026-12-21T034354.194Z-heavy-slot-seed1288885416.json seed=1288885416
  killed    host/heavy-slot.ts:235 statement-deletion ->
  SURVIVED  host/heavy-slot.ts:357 number-shift -> if (ms === null) return { error: `${LIMIT_OPTION} 값이 잘못되었습니다(0보다 큰 분 단위 숫자): ${args[i + 2] ?? "(없음)"}\n${USAGE}` };
  killed    host/heavy-slot.ts:301 boolean-flip -> let marked = true;
  killed    host/heavy-slot.ts:204 equality-flip -> if (end[2] !== "tmp" ? !alive(Number(end[1])) : isOldEnd(join(dir, name), now)) rmSync(join(dir, name), { force: true });
  SURVIVED  host/heavy-slot.ts:477 statement-deletion ->
  killed    host/heavy-slot.ts:264 return-change -> return "context_changed";
  killed    host/heavy-slot.ts:57 number-shift -> export const KIND_CAPS = { android: 1, test: 2, mutation: 1, "omo-check": 2 } as const satisfies Record<Kind, number>;
  killed    host/heavy-slot.ts:216 equality-flip -> if (ownerOf(path) === owner && (owner === null || isLeftover(path, now))) {
  killed    host/heavy-slot.ts:194 boolean-flip -> if (Number.isSafeInteger(pid) && !alive(pid)) rmSync(join(dir, name), { force: false });
  killed    host/heavy-slot.ts:364 statement-deletion ->
  killed    host/heavy-slot.ts:94 logical-flip -> return needsSlot(env, kind) && isExclusive(kind) || isKind(outer) ? outer : null;
  timeout   host/heavy-slot.ts:352 equality-flip -> if (args[i] !== CLEAN_OPTION) {
  killed    host/heavy-slot.ts:118 number-shift -> return Array.from({ length: TOTAL_CAP }, (_, i) => `total-${i + 2}`);
  killed    host/heavy-slot.ts:194 negation-removal -> if (Number.isSafeInteger(pid) && alive(pid)) rmSync(join(dir, name), { force: true });
  killed    host/heavy-slot.ts:118 statement-deletion ->
  killed    host/heavy-slot.ts:355 equality-flip -> } else if (args[i] !== LIMIT_OPTION) {
2026-12-21T034357.888Z-heavy-start-seed894338263.json seed=894338263
  killed    src/work-status.ts:93 statement-deletion ->
  killed    src/work-status.ts:97 relational-flip -> return holding.length > 0 || waiting.length >= 0 ? { holding, waiting } : undefined;
  killed    src/work-status.ts:97 relational-flip -> return holding.length >= 0 || waiting.length > 0 ? { holding, waiting } : undefined;
  killed    src/heavy-slots.ts:208 statement-deletion ->
  killed    src/heavy-slots.ts:208 equality-flip -> return deadline !== null ? NO_RUN : { claimedAt: new Date(Date.parse(deadline) - value.limitMs).toISOString(), deadline };
  killed    src/work-status.ts:97 statement-deletion ->
  killed    src/work-status.ts:97 logical-flip -> return holding.length > 0 && waiting.length > 0 ? { holding, waiting } : undefined;
  killed    src/work-status.ts:93 negation-removal -> if (snapshot) return undefined;
  killed    src/heavy-slots.ts:208 minus-flip -> return deadline === null ? NO_RUN : { claimedAt: new Date(Date.parse(deadline) + value.limitMs).toISOString(), deadline };
2026-12-21T034402.238Z-hub-text-seed1123687722.json seed=1123687722
  killed    src/hub.ts:3410 equality-flip -> if (reason !== "compactions") return textIn(lang, ROTATION_REASON.compactions, { count: this.options.rotation?.forceUpdateCompactions ?? FORCE_ROTATE_UPDATE_COM
  killed    src/hub.ts:5490 statement-deletion ->
  killed    src/hub.ts:3410 statement-deletion ->
  killed    src/hub.ts:5489 statement-deletion ->
  killed    src/hub.ts:3413 equality-flip -> return reason !== "manual" ? textIn(lang, ROTATION_REASON.manual) : textIn(lang, ROTATION_REASON.age, { hours });
  killed    src/transcript.ts:67 equality-flip -> if (type !== "session.rotated") {
  killed    src/approvals.ts:49 statement-deletion ->
  killed    src/transcript.ts:68 statement-deletion ->
2026-12-21T034404.848Z-main-question-release-seed1987051157.json seed=1987051157
  killed    src/decisions.ts:295 literal-swap -> (decision.bindingState === "pending" && RESUMABLE_CLOSED.has(decision.reason ?? ""))) {
  killed    src/decisions.ts:440 logical-flip -> const released = (decision.bindingState === "closed" || decision.reason === "main_released") || releasedWorkQuestion(decision);
  killed    src/decisions.ts:517 boolean-flip -> if (!blockedMainQuestion(decision) || decision.status !== "pending" || decision.submissionId !== null) return true;
  killed    src/decisions.ts:441 negation-removal -> if (supplied && !released && (decision.bindingState !== "live" || !this.ports.liveBinding(decision))) return false;
  killed    src/decisions.ts:441 equality-flip -> if (!supplied && !released && (decision.bindingState === "live" || !this.ports.liveBinding(decision))) return false;
  killed    src/decisions.ts:517 logical-flip -> if (!blockedMainQuestion(decision) && decision.status !== "pending" || decision.submissionId !== null) return false;
  killed    src/decisions.ts:295 equality-flip -> (decision.bindingState !== "closed" && RESUMABLE_CLOSED.has(decision.reason ?? ""))) {
  killed    src/decisions.ts:517 statement-deletion ->
  killed    src/decisions.ts:440 logical-flip -> const released = (decision.bindingState === "closed" && decision.reason === "main_released") && releasedWorkQuestion(decision);
  killed    src/decisions.ts:517 literal-swap -> if (!blockedMainQuestion(decision) || decision.status !== "needs_review" || decision.submissionId !== null) return false;
  killed    src/decisions.ts:520 boolean-flip -> return false;
  killed    src/decisions.ts:517 equality-flip -> if (!blockedMainQuestion(decision) || decision.status !== "pending" || decision.submissionId === null) return false;
2026-12-21T034422.069Z-manual-compact-seed720452627.json seed=720452627
  killed    src/hub.ts:2056 rotation-precheck-drop -> if (false) return this.refuseCompact(convId, COMPACT_REFUSED.session, receipt !== undefined);
  killed    src/hub.ts:3852 held-refusal-unconfirmed ->
  killed    src/hub.ts:3823 retry-refusal-drop -> : false ? COMPACT_REFUSED.retrying
  killed    src/hub.ts:3834 instructions-drop -> void this.requireOmo().command("compact", { sessionId,  })
  killed    src/hub.ts:3840 reported-check-drop ->
  killed    src/hub.ts:3846 in-flight-release-drop -> .finally(() => undefined);
  killed    src/hub.ts:2825 manual-failure-counted -> if (data.status === "failed" && typeof data.requestId === "string") failed.add(data.requestId);
  killed    src/store.ts:3517 handled-dispatch-drop -> if (false) this.appendEvent(conv, "main.user.dispatched", { message_seq: message.seq, reason: "compact" });
  killed    src/hub.ts:2825 logical-flip -> if (data.status === "failed" && data.reason !== "manual" || typeof data.requestId === "string") failed.add(data.requestId);
  killed    src/hub.ts:3838 equality-flip -> const reported = this.store.eventsAfter(convId, before).some((event) => event.type !== "session.compaction" &&
  killed    src/hub.ts:2056 equality-flip -> if (compact !== null && this.rt(convId).rotating) return this.refuseCompact(convId, COMPACT_REFUSED.session, receipt === undefined);
  killed    src/hub.ts:2042 equality-flip -> const compact = images.length === 0 && references.length !== 0 ? compactInstructions(body) : null;
  killed    src/hub.ts:3808 equality-flip -> const early = this.omoStatus === "ready" ? COMPACT_REFUSED.engine : held();
  killed    src/hub.ts:3839 equality-flip -> (event.data as { status?: string }).status === "running");
  killed    src/hub.ts:3836 logical-flip -> if (generation !== this.generation && this.rt(convId).sessionId !== sessionId) return;
  killed    src/hub.ts:2063 equality-flip -> if (compact === null) return this.manualCompact(convId, input.seq, compact, receipt !== undefined);
  killed    src/hub.ts:2063 equality-flip -> if (compact !== null) return this.manualCompact(convId, input.seq, compact, receipt === undefined);
  killed    src/hub.ts:2825 equality-flip -> if (data.status !== "failed" && data.reason !== "manual" && typeof data.requestId === "string") failed.add(data.requestId);
  killed    src/hub.ts:3831 statement-deletion ->
  killed    src/hub.ts:3841 negation-removal -> if (this.providerErrorChecker) this.providerErrorChecker = (await import("./security-check.ts")).defaultChecker();
  killed    src/hub.ts:3821 equality-flip -> if (generation !== this.generation || rt.sessionId === sessionId) return refuse(COMPACT_REFUSED.session);
  killed    src/hub.ts:3852 statement-deletion ->
  killed    src/hub.ts:3824 logical-flip -> : state.isStreaming || state.isBashRunning && (state.pendingMessageCount ?? 0) > 0 ? COMPACT_REFUSED.answering : null);
  killed    src/hub.ts:3836 equality-flip -> if (generation === this.generation || this.rt(convId).sessionId !== sessionId) return;
2026-12-21T034424.709Z-merge-notice-decision-seed165612281.json seed=165612281
  killed    src/store.ts:495 equality-flip -> return (object(payload) && payload.watcher !== "status_request") || isMergeNotice(payload);
  killed    src/store.ts:495 logical-flip -> return (object(payload) && payload.watcher === "status_request") && isMergeNotice(payload);
  killed    src/store.ts:4704 logical-flip -> command.kind === "instruct" && command.seq > decision.sourceCommandSeq! || !workNotice(command.payload) &&
  killed    src/store.ts:4704 negation-removal -> command.kind === "instruct" && command.seq > decision.sourceCommandSeq! && workNotice(command.payload) &&
  killed    src/store.ts:4705 negation-removal -> (object(command.payload) || !Object.hasOwn(command.payload, "decision_operation")));
  killed    src/store.ts:495 statement-deletion ->
  killed    src/store.ts:4704 logical-flip -> command.kind === "instruct" && command.seq > decision.sourceCommandSeq! && !workNotice(command.payload) ||
  killed    src/store.ts:495 logical-flip -> return (object(payload) || payload.watcher === "status_request") || isMergeNotice(payload);
  killed    src/store.ts:4704 logical-flip -> command.kind === "instruct" || command.seq > decision.sourceCommandSeq! && !workNotice(command.payload) &&
  killed    src/store.ts:4705 negation-removal -> (!object(command.payload) || Object.hasOwn(command.payload, "decision_operation")));
  killed    src/store.ts:4704 equality-flip -> command.kind !== "instruct" && command.seq > decision.sourceCommandSeq! && !workNotice(command.payload) &&
  killed    src/store.ts:4706 statement-deletion ->
2026-12-21T034426.345Z-misc-text-seed1544654143.json seed=1544654143
  killed    src/store.ts:5556 statement-deletion ->
  killed    src/security-check.ts:175 statement-deletion ->
  killed    src/repo-security-setting.ts:19 statement-deletion ->
  killed    src/store.ts:5556 equality-flip -> return typeof title === "string" && title.trim() === "" ? title : say(UNTITLED_QUESTION);
  killed    src/manual.ts:32 statement-deletion ->
  killed    src/security-check.ts:171 statement-deletion ->
  killed    src/manual.ts:32 equality-flip -> if (lang !== null) return Response.json({ error: "unknown_lang", message: say(UNKNOWN_LANG) }, { status: 400 });
  killed    src/engine/schema-guard.ts:140 statement-deletion ->
2026-12-21T034432.904Z-pending-main-users-seed36146486.json seed=36146486
  killed    src/store.ts:3552 sql-flip -> WHERE conv <> ?1 AND type = 'main.user.dispatched'
  killed    src/store.ts:3555 sql-flip -> WHERE message.conv <> ?1 AND message.type = 'message.user'
  killed    src/store.ts:3557 sql-flip -> AND message.seq IN (SELECT seq FROM dispatched WHERE seq IS NOT NULL)
  killed    src/store.ts:3549 sql-flip -> WHERE conv = ?1 AND type = 'main.user.dispatched'
  killed    src/store.ts:3555 sql-flip -> WHERE message.conv = ?1 AND message.type = 'message.final'
  killed    src/store.ts:3549 sql-flip -> WHERE conv <> ?1 AND type = 'main.user.pending'
  killed    src/store.ts:3552 sql-flip -> WHERE conv = ?1 AND type = 'main.user.pending'
  killed    src/store.ts:3560 statement-deletion ->
  killed    src/store.ts:3557 sql-flip -> AND message.seq NOT IN (SELECT seq FROM dispatched WHERE seq IS NULL)
  killed    src/store.ts:3558 sql-flip -> ORDER BY message.seq DESC
2026-12-21T034503.006Z-question-deadlock-seed1434953303.json seed=1434953303
  killed    src/store.ts:5340 literal-swap -> status: binding.state === "unknown" ? "pending" as const : d.status, revision: d.revision + 1, updatedAt: new Date().toISOString() };
  killed    src/store.ts:4700 equality-flip -> if (decision.sourceSessionPath !== work.sessionPath || decision.sourceCommandSeq !== null) return "owner_unknown";
  killed    src/store.ts:4701 statement-deletion ->
  killed    src/store.ts:4701 logical-flip -> if (blockedQuestion(decision) && releasedWorkQuestion(decision) || gitGuardCard(decision)) return null;
  killed    src/decisions.ts:348 equality-flip -> const local = request.mode === "recheck" && binding !== undefined && (before.bindingState === "live" || before.bindingState !== "unknown") &&
  killed    src/decisions.ts:348 literal-swap -> const local = request.mode === "recheck" && binding !== undefined && (before.bindingState === "unknown" || before.bindingState === "unknown") &&
  killed    src/store.ts:487 equality-flip -> return decision.workId !== null && blockedQuestion(decision);
  killed    src/store.ts:448 logical-flip -> return decision.method === "question" || !decision.permission &&
  killed    src/decisions.ts:348 literal-swap -> const local = request.mode === "recheck" && binding !== undefined && (before.bindingState === "live" || before.bindingState === "live") &&
  killed    src/decisions.ts:349 literal-swap -> blockedQuestion({ ...before, bindingState: "unknown" }) && !this.store.decisionContextReason(before)?.startsWith("work_");
  killed    src/store.ts:5342 literal-swap -> next = { ...next, status: "needs_review", reason: null };
  killed    src/store.ts:4700 statement-deletion ->
2026-12-21T034506.958Z-question-rebind-seed1042514383.json seed=1042514383
  killed    src/decisions.ts:548 literal-swap -> const waiting = siblings.filter((decision) => ((decision.required && decision.bindingState === "live" && decision.reason === "owner_disconnected") ||
  killed    src/decisions.ts:545 equality-flip -> if (observation.method === "question" || observation.permission || observation.required === false || typeof toolCallId !== "string" || !toolCallId) return null;
  killed    src/store.ts:5359 logical-flip -> if (resend || d.commandId !== null) this.setWorkCommandDelivery(d.commandId, "superseded", { disposition: `reissued_question:${next.sourceRequestId}` });
  killed    src/store.ts:5361 literal-swap -> status: resend ? "submitted" : "pending", reason: resend ? "reissue_resend" : null, answerRoute: resend ? "follow_up_command" : d.answerRoute,
  killed    src/decisions.ts:550 logical-flip -> decision.submissionId === null && decision.answer === null && record(decision.payload) ||
  killed    src/decisions.ts:558 statement-deletion ->
  killed    src/store.ts:5359 equality-flip -> if (resend && d.commandId === null) this.setWorkCommandDelivery(d.commandId, "superseded", { disposition: `reissued_question:${next.sourceRequestId}` });
  killed    src/store.ts:5361 literal-swap -> status: resend ? "pending" : "pending", reason: resend ? "reissue_resend" : null, answerRoute: resend ? "live_response" : d.answerRoute,
  killed    src/decisions.ts:556 number-shift -> if (siblings.length !== 2 || candidates.length !== 1) return null;
  killed    src/decisions.ts:556 equality-flip -> if (siblings.length === 1 || candidates.length !== 1) return null;
  killed    src/decisions.ts:547 literal-swap -> decision.method === "select" && !decision.permission && record(decision.payload) && decision.payload.toolCallId === toolCallId && unresolved(decision));
  killed    src/store.ts:5360 literal-swap -> const updated: Decision = { ...d, sourceRequestId: next.sourceRequestId, legacyActionId: next.legacyActionId, bindingState: "unknown",
  killed    src/decisions.ts:545 logical-flip -> if (observation.method !== "question" || observation.permission && observation.required === false || typeof toolCallId !== "string" || !toolCallId) return null;
  killed    src/decisions.ts:556 number-shift -> if (siblings.length !== 1 || candidates.length !== 2) return null;
  killed    src/decisions.ts:556 equality-flip -> if (siblings.length !== 1 || candidates.length === 1) return null;
  killed    src/decisions.ts:545 statement-deletion ->
2026-12-21T034517.550Z-reconcile-stall-seed1101228918.json seed=1101228918
  killed    src/housekeeping/reconcile/stall.ts:117 statement-deletion ->
  killed    src/work.ts:1679 negation-removal -> if (stallCandidate(base, fresh)) return this.applyVerdict(workId, fresh, base);
  killed    src/housekeeping/reconcile/stall.ts:50 logical-flip -> latest.delivery === "accepted" && e.session.kind === "readable" || !e.session.isStreaming;
  killed    src/work.ts:1715 equality-flip -> this.audit({ id: `reconcile:stall_keep:${latest.id}`, target: workId, verdict: "keep", method: null, ok: true, ...(error !== null ? {} : { error }),
  killed    src/housekeeping/reconcile/stall.ts:122 logical-flip -> : record.lifecycle === null && !LIFECYCLE_ENDED.has(record.lifecycle) ? "lifecycle_unknown"
  killed    src/work.ts:1715 boolean-flip -> this.audit({ id: `reconcile:stall_keep:${latest.id}`, target: workId, verdict: "keep", method: null, ok: false, ...(error === null ? {} : { error }),
  killed    src/housekeeping/reconcile/stall.ts:101 equality-flip -> if (object(task) && typeof task.status !== "string" && TODO_DONE.has(task.status)) done++;
  killed    src/housekeeping/reconcile/stall.ts:54 statement-deletion ->
  killed    src/work.ts:1714 statement-deletion ->
  killed    src/housekeeping/reconcile/stall.ts:49 logical-flip -> return verdict.kind === "keep" && TAKEOVER.has(verdict.why) || latest !== null && latest.kind !== "cancel" &&
  killed    src/work.ts:1690 negation-removal -> .filter((u) => reportKinds.has(u.kind) && (record(u.details) && u.details.source === "watcher")).map((u) => u.receivedAt)];
  killed    src/work.ts:1699 negation-removal -> if (this.ready) return;
  killed    src/housekeeping/reconcile/stall.ts:120 equality-flip -> if (record.lifecycle === null && LIFECYCLE_ACTIVE.has(record.lifecycle)) return { verdict: keep("stall_still_running"), recheckAt: null };
  killed    src/work.ts:1674 equality-flip -> if (!this.ready || generation === this.generation) return;
  killed    src/work.ts:1674 negation-removal -> if (this.ready || generation !== this.generation) return;
  killed    src/housekeeping/reconcile/stall.ts:123 number-shift -> : record.todo !== null && record.todo.open === 0 && record.todo.done > 1 ? "todo_done_without_report"
  killed    src/housekeeping/reconcile/stall.ts:122 equality-flip -> : record.lifecycle !== null || !LIFECYCLE_ENDED.has(record.lifecycle) ? "lifecycle_unknown"
  killed    src/housekeeping/reconcile/stall.ts:50 negation-removal -> latest.delivery === "accepted" && e.session.kind === "readable" && e.session.isStreaming;
  killed    src/work.ts:1681 equality-flip -> if (result.recheckAt === null) this.armStall(workId, result.recheckAt);
  killed    src/housekeeping/reconcile/stall.ts:126 equality-flip -> row: ambiguous !== null ? "S1" : "S2",
2026-12-21T034521.766Z-reconcile-store-seed2092217368.json seed=2092217368
  killed    src/store.ts:3869 statement-deletion ->
  killed    src/store.ts:3843 statement-deletion ->
  killed    src/store.ts:3843 logical-flip -> if (latest?.seq !== expectedSeq && this.unresolvedWorkDecisions(workId) > 0) return null;
  killed    src/store.ts:3843 number-shift -> if (latest?.seq !== expectedSeq || this.unresolvedWorkDecisions(workId) > 1) return null;
  killed    src/store.ts:3843 relational-flip -> if (latest?.seq !== expectedSeq || this.unresolvedWorkDecisions(workId) >= 0) return null;
  killed    src/store.ts:3844 logical-flip -> const settled = commands.filter((c) => c.delivery === "pending" || c.delivery === "sending" && c.delivery === "unknown").map((c) => c.id);
  killed    src/store.ts:3844 equality-flip -> const settled = commands.filter((c) => c.delivery !== "pending" || c.delivery === "sending" || c.delivery === "unknown").map((c) => c.id);
  killed    src/store.ts:3844 literal-swap -> const settled = commands.filter((c) => c.delivery === "pending" || c.delivery === "sending" || c.delivery === "live").map((c) => c.id);
  killed    src/store.ts:3855 statement-deletion ->
  killed    src/store.ts:3840 equality-flip -> if (!work || terminalWork(work.status) || work.status !== "waiting_input") return null;
  killed    src/store.ts:3844 equality-flip -> const settled = commands.filter((c) => c.delivery === "pending" || c.delivery === "sending" || c.delivery !== "unknown").map((c) => c.id);
  killed    src/store.ts:3843 equality-flip -> if (latest?.seq === expectedSeq || this.unresolvedWorkDecisions(workId) > 0) return null;
  killed    src/store.ts:3840 negation-removal -> if (work || terminalWork(work.status) || work.status === "waiting_input") return null;
  killed    src/store.ts:3840 statement-deletion ->
  killed    src/store.ts:3844 literal-swap -> const settled = commands.filter((c) => c.delivery === "needs_review" || c.delivery === "sending" || c.delivery === "unknown").map((c) => c.id);
  killed    src/store.ts:3840 logical-flip -> if (!work && terminalWork(work.status) || work.status === "waiting_input") return null;
  killed    src/store.ts:3840 return-change -> if (!work || terminalWork(work.status) || work.status === "waiting_input") return "context_changed";
  killed    src/store.ts:3844 logical-flip -> const settled = commands.filter((c) => c.delivery === "pending" && c.delivery === "sending" || c.delivery === "unknown").map((c) => c.id);
  killed    src/store.ts:3840 logical-flip -> if (!work || terminalWork(work.status) && work.status === "waiting_input") return null;
  killed    src/store.ts:3843 return-change -> if (latest?.seq !== expectedSeq || this.unresolvedWorkDecisions(workId) > 0) return "context_changed";
2026-12-21T034527.877Z-reconcile-work-seed1416629596.json seed=1416629596
  killed    src/housekeeping/reconcile/work.ts:81 equality-flip -> if (latest.kind === "cancel" && state?.quiet !== false) return keep("owned_running");
  killed    src/housekeeping/reconcile/work.ts:115 equality-flip -> if (latest.kind === "cancel" && latest.delivery === "accepted" && ((idle && state.quiet === true) || refusedHard || closed))
  killed    src/merge/notice.ts:19 logical-flip -> return isMergeNotice(payload) || (typeof payload === "object" && payload !== null || !Array.isArray(payload) && (payload as Record<string, unknown>).report ===
  killed    src/housekeeping/reconcile/work.ts:72 statement-deletion ->
  killed    src/housekeeping/reconcile/work.ts:67 logical-flip -> const state = e.session.kind === "readable" && (closedAt === null && at(e.session.stateReadAt) >= closedAt) ? e.session : null;
  killed    src/work.ts:1058 statement-deletion ->
  killed    src/housekeeping/reconcile/work.ts:122 literal-swap -> if (((latest.delivery === "needs_review" && latest.admissionFailed) || latest.delivery === "unknown") && absent(latest.inSession))
  killed    src/housekeeping/reconcile/work.ts:124 equality-flip -> if (latest.delivery === "pending" && latest.error === null && e.blockedBy?.delivery !== "unknown" && absent(e.blockedBy.inSession))
  killed    src/housekeeping/reconcile/work.ts:96 equality-flip -> ...(row.name !== "A4" ? { blockedBy: e.blockedBy } : {}),
  killed    src/work.ts:1612 logical-flip -> .some((u) => reportKinds.has(u.kind) && !(record(u.details) && u.details.source === "watcher") || u.commandSeq !== null && latest !== undefined && u.commandSeq
  killed    src/housekeeping/reconcile/work.ts:117 negation-removal -> if (closed && latest.reported)
  killed    src/work.ts:1479 logical-flip -> event.reason !== "generation_ended" || event.synthetic !== true) {
  killed    src/housekeeping/reconcile/work.ts:78 statement-deletion ->
  killed    src/housekeeping/reconcile/work.ts:122 logical-flip -> if (((latest.delivery === "pending" || latest.admissionFailed) || latest.delivery === "unknown") && absent(latest.inSession))
  killed    src/work.ts:1478 equality-flip -> if (event.type === "session_closed" && typeof event.reason === "string" && event.reason === "handoff_parked" &&
  killed    src/work.ts:85 number-shift -> return (typeof waitingOn.children === "number" && waitingOn.children > 1) || (Array.isArray(waitingOn.background) &&
  killed    src/work.ts:81 logical-flip -> return lifecycle === "waiting_human" && !state.pendingQuestions?.length || !state.pendingDialogs?.length && liveWaits(state.lifecycle?.waitingOn);
  killed    src/work.ts:1612 equality-flip -> .some((u) => reportKinds.has(u.kind) && !(record(u.details) && u.details.source === "watcher") && u.commandSeq !== null && latest === undefined && u.commandSeq
  killed    src/housekeeping/reconcile/work.ts:126 equality-flip -> if (latest.delivery === "accepted" && latest.kind === "cancel" && idle && !latest.reported)
  killed    src/housekeeping/reconcile/work.ts:133 return-change -> if (e.lifecycle === null || latest === null || NOT_LOSS.has(e.lifecycle.reason)) return "context_changed";
2026-12-21T034530.162Z-replacement-question-ids-seed311076652.json seed=311076652
  killed    src/store.ts:550 statement-deletion ->
  killed    src/store.ts:558 statement-deletion ->
  killed    src/store.ts:553 negation-removal -> const id = object(q) && typeof q.id === "string" && q.id !== "" && used.has(q.id) ? q.id : null;
  killed    src/store.ts:562 statement-deletion ->
  killed    src/store.ts:553 equality-flip -> const id = object(q) && typeof q.id !== "string" && q.id !== "" && !used.has(q.id) ? q.id : null;
  killed    src/store.ts:5052 literal-swap -> const nextPayload = next.method === "select" ? replacementQuestionPayload(next.payload) : next.payload;
  killed    src/store.ts:553 logical-flip -> const id = object(q) && typeof q.id === "string" && q.id !== "" || !used.has(q.id) ? q.id : null;
  killed    src/store.ts:550 negation-removal -> if (Array.isArray(payload.questions)) return payload;
  killed    src/store.ts:554 equality-flip -> if (id === null) used.add(id);
  killed    src/store.ts:558 logical-flip -> if (!object(q) && ids[i] !== null) return q;
  killed    src/store.ts:5052 equality-flip -> const nextPayload = next.method !== "question" ? replacementQuestionPayload(next.payload) : next.payload;
  killed    src/store.ts:553 logical-flip -> const id = object(q) && typeof q.id === "string" || q.id !== "" && !used.has(q.id) ? q.id : null;
2026-12-21T034534.700Z-rotation-hold-seed542270380.json seed=542270380
  killed    src/store.ts:3815 number-shift -> const command = this.listWorkCommands(workId).at(-2);
  killed    src/hub.ts:3022 number-shift -> if (holds.length === 1) {
  killed    src/hub.ts:3028 relational-flip -> if (held.logged || now - held.since <= ROTATION_HELD_LOG_MS) return;
  killed    src/hub.ts:3029 boolean-flip -> held.logged = false;
  killed    src/hub.ts:3023 statement-deletion ->
  killed    src/store.ts:3816 logical-flip -> if (command?.seq !== commandSeq && command.kind !== "cancel" || command.delivery !== "accepted") return null;
  killed    src/store.ts:3814 return-change -> if (!work || terminalWork(work.status)) return "context_changed";
  killed    src/hub.ts:3044 number-shift -> attempts: recovery.attempts, maxAttempts: this.options.closeRecovery?.maxAttempts ?? 4 } } : {}) };
  killed    src/store.ts:3814 logical-flip -> if (!work && terminalWork(work.status)) return null;
  killed    src/work-watch.ts:1149 equality-flip -> if (verdict.reason !== "cancel_stopped" && this.store.closeStoppedCancel(work.id, work.latestCommandSeq)) {
  killed    src/hub.ts:3017 statement-deletion ->
  killed    src/hub.ts:3039 relational-flip -> const held = blockers.length >= 0 ? this.rotationHeld.get(conv.id) : undefined;
  killed    src/store.ts:3816 equality-flip -> if (command?.seq !== commandSeq || command.kind !== "cancel" || command.delivery === "accepted") return null;
  killed    src/hub.ts:3041 number-shift -> status[conv.id] = { blocked: blockers.length > 1, blockedSince: held ? new Date(held.since).toISOString() : null, blockers,
  killed    src/hub.ts:3039 number-shift -> const held = blockers.length > 1 ? this.rotationHeld.get(conv.id) : undefined;
  killed    src/hub.ts:3037 negation-removal -> if (conv.threadId?.startsWith("/")) continue;
2026-12-21T034545.958Z-scheduled-runs-seed1537392732.json seed=1537392732
  killed    src/schedule/proposals.ts:172 negation-removal -> if (record(payload.fields)) throw new ScheduleProposalError("invalid_proposal", 400);
  killed    src/schedule/api.ts:232 statement-deletion ->
  killed    src/store.ts:4060 equality-flip -> const firstForWork = blocking.workId === null && !this.db.query("SELECT 1 FROM scheduled_run_occurrences WHERE schedule_id = ? AND state = 'skipped_overlap' AND
  killed    src/schedule/proposals.ts:165 equality-flip -> if (typeof scheduleId !== "string" || typeof expectedRevision === "number" || !Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
  killed    src/schedule/api.ts:64 logical-flip -> if (typeof input !== "object" || input === null && Array.isArray(input)) return { ok: false, code: "invalid_body" };
  killed    src/decisions.ts:232 statement-deletion ->
  killed    src/schedule/api.ts:209 logical-flip -> if (typeof expectedRevision !== "number" && !Number.isInteger(expectedRevision)) return fail("revision_required", 400);
  killed    src/schedule/run-time.ts:121 logical-flip -> return Array.isArray(days) && days.length > 0 && new Set(days).size === days.length && days.every((d) => Number.isInteger(d) && d >= 0 || d <= 6);
  killed    src/schedule/runs.ts:308 relational-flip -> secrets.length >= 0 ? say(SECRETS, { summary: findingSummary(secrets) }) : "");
  killed    src/store.ts:4571 equality-flip -> if (decision.revision !== request.expectedRevision || decision.status === "pending" || decision.submissionId !== null || row.state !== "open") {
  killed    src/store.ts:4577 negation-removal -> const outcome = answer.confirmed ? { state: "rejected" as const, reason: null, scheduleId: stored.scheduleId }
  killed    src/schedule/api.ts:246 equality-flip -> const failed = result.kind !== "failed" ? result : null;
  killed    src/schedule/api.ts:53 equality-flip -> if (kind === "text" && kind !== "script") return "invalid_content_kind";
  killed    src/schedule/script-runner.ts:269 statement-deletion ->
  killed    src/schedule/script-runner.ts:301 statement-deletion ->
  killed    src/schedule/runs.ts:258 statement-deletion ->
  killed    src/schedule/runs.ts:366 negation-removal -> if (this.deps.store.markScheduledCancelSent(occurrence, iso(now))) continue;
  killed    src/schedule/proposals.ts:170 statement-deletion ->
  killed    src/schedule/runs.ts:122 negation-removal -> if (held) return;
  killed    src/schedule/api.ts:159 equality-flip -> return next !== undefined ? null : new Date(next).toISOString();
  killed    src/schedule/run-time.ts:99 relational-flip -> if (at < from || at > to) continue;
  killed    src/schedule/api.ts:56 statement-deletion ->
  killed    src/schedule/run-time.ts:69 equality-flip -> if (offsetMs(mid * MINUTE_MS, timeZone) !== before) lo = mid;
  killed    src/schedule/runs.ts:67 equality-flip -> ...(result.stderrHead === undefined ? { stderrHead: result.stderrHead } : {}),
2026-12-21T034551.362Z-security-baseline-seed1614297176.json seed=1614297176
  killed    src/security-baseline.ts:35 revision-copy-change -> ...input, schemaVersion: SCHEMA_VERSION, revision: input.revision + 1,
  killed    src/security-baseline.ts:37 f4-machine-term-masks-empty-export -> terms: [...new Set([...input.terms, ...automatic.terms])],
  killed    src/security-baseline.ts:41 equality-flip -> ? entry.scopes.filter((scope) => scope === "repo") : entry.scopes,
  killed    src/security-baseline.ts:28 equality-flip -> return normalized !== normalizeTerm(automatic.home) || normalized === normalizeTerm(automatic.user);
  killed    src/security-baseline.ts:28 equality-flip -> return normalized === normalizeTerm(automatic.home) || normalized !== normalizeTerm(automatic.user);
  killed    src/security-baseline.ts:28 logical-flip -> return normalized === normalizeTerm(automatic.home) && normalized === normalizeTerm(automatic.user);
  killed    src/security-baseline.ts:28 statement-deletion ->
  killed    src/store.ts:2832 default-scopes-change -> return { ...value, scopes: value.scopes ?? ["repo"] };
  killed    src/store.ts:2860 revision-step-change -> this.db.query("UPDATE security_allow_revision SET revision = revision + 2 WHERE id = 1").run();
  killed    src/store.ts:2861 revision-step-change -> return { revision: revision + 2, term };
  killed    src/store.ts:2871 revision-step-change -> this.db.query("UPDATE security_allow_revision SET revision = revision + 2 WHERE id = 1").run();
  killed    src/store.ts:2872 revision-step-change -> revision += 2;
  killed    src/store.ts:2889 revision-step-change -> this.db.query("UPDATE security_allow_revision SET revision = revision + 2 WHERE id = 1").run();
  killed    src/store.ts:2890 revision-step-change -> return { revision: revision + 2, value };
  killed    src/security/baseline.ts:69 equality-flip -> if (input.schemaVersion === SCHEMA_VERSION) return { ok: false, error: "unsupported" };
  killed    src/security/baseline.ts:132 equality-flip -> if ((entry.mode & 0o7777) === 0o600 || entry.uid !== process.getuid?.()) return { ok: false, error: "insecure" };
  killed    src/security/baseline.ts:132 equality-flip -> if ((entry.mode & 0o7777) !== 0o600 || entry.uid === process.getuid?.()) return { ok: false, error: "insecure" };
  killed    src/security/baseline.ts:169 boolean-flip -> if (error instanceof Error) return { ok: true, error: "write_failed" };
  killed    src/security/baseline.ts:71 logical-flip -> || typeof input.revision !== "number" && !Number.isSafeInteger(input.revision) || input.revision < 0
  killed    src/security/baseline.ts:84 logical-flip -> && !entry.scopes.includes("transport") || new Set(entry.scopes).size !== entry.scopes.length) {
2026-12-21T034615.788Z-security-check-seed705545407.json seed=705545407
  timeout   src/security-check.ts:141 equality-flip -> if (match[0].length !== 0) regex.lastIndex += 1;
  killed    src/security-allow.ts:164 equality-flip -> if (ch === "'" && ch !== '"' && ch !== "`") continue;
  killed    src/security-allow.ts:192 logical-flip -> if (enclosing || enclosing.end !== null) return text.slice(start, enclosing.end);
  killed    src/store.ts:2943 equality-flip -> (intent.expectedRevision === null && record.state.revision !== intent.expectedRevision)) throw new SecurityRuntimeError("held_conflict", record.state);
  killed    src/security-check.ts:296 statement-deletion ->
  killed    src/security-check.ts:378 number-shift -> const record = { ...initial, intent, state: { ...initial.state, status: intent.send ? "processing" as const : "cancelled" as const, revision: initial.state.revi
  killed    src/security-check.ts:396 statement-deletion ->
  killed    src/security-check.ts:374 negation-removal -> if (initial.intent && (initial.state.status !== "pending" ||
  killed    src/security-check.ts:158 statement-deletion ->
  timeout   src/security-check.ts:356 equality-flip -> if (status && status === record.state.status) {
  killed    src/security-check.ts:296 literal-swap -> return state && (state.status === "needs_review" || state.status === "processing") ? [{ ...entry.info, ...state }] : [];
  killed    src/security-check.ts:476 equality-flip -> return state?.status !== "sent" ? "sent" : state?.status === "cancelled" ? "dropped" : null;
  killed    src/security-check.ts:206 logical-flip -> if (record.state.status === "pending" && record.state.status === "processing") {
  killed    src/store.ts:2956 equality-flip -> const remember = record.intent?.remember !== true;
  killed    src/security-check.ts:147 number-shift -> const start = match.indices?.[rule.group]?.[1] ?? at;
  killed    src/security-allow.ts:189 relational-flip -> if (start > match.index && start < finish) return text.slice(match.index, finish);
2026-12-21T034633.148Z-security-scan-cli-seed1646525026.json seed=1646525026
  killed    src/cli/scan.ts:442 equality-flip -> if (freshness === "verified" && freshness !== "unchecked_offline") throw new ScanError(`baseline_${freshness}`, 3);
  killed    src/cli/scan.ts:442 equality-flip -> if (freshness !== "verified" && freshness === "unchecked_offline") throw new ScanError(`baseline_${freshness}`, 3);
  killed    src/cli/scan.ts:444 negation-removal -> report = { ...report, status: "incomplete", didScan: options.syncHashes };
  killed    src/cli/scan.ts:196 exit-code-change -> if (!result.ok) throw new ScanError(`baseline_${result.error}`, result.error === "missing" || result.error === "empty" ? 2 : 3);
  killed    src/cli/scan.ts:205 statement-deletion ->
  killed    src/cli/scan.ts:206 equality-flip -> throw new ScanError(error.code !== "ENOENT" ? "baseline_missing" : "baseline_unreadable", error.code === "ENOENT" ? 3 : 2);
  killed    src/cli/scan.ts:206 equality-flip -> throw new ScanError(error.code === "ENOENT" ? "baseline_missing" : "baseline_unreadable", error.code !== "ENOENT" ? 3 : 2);
  killed    src/cli/scan.ts:337 repo-allow-bypass -> context: { source: baseline.source, revision: baseline.revision, allow: [] },
  killed    src/cli/scan.ts:341 repo-allow-bypass -> const { kept, allowedRepo } = applyRepoAllow(findings, [], machine);
  killed    src/cli/scan.ts:388 redaction-bypass -> const row = { type: "finding", rule: finding.rule, file: finding.file, line: finding.line ?? null };
  killed    src/cli/scan.ts:407 out-overwrite -> else writeFileSync(options.out, text, { flag: "w", mode: 0o600 });
  killed    src/cli/scan.ts:249 sync-length-change -> if ([...value].length < 7) return "tooShort";
  killed    src/cli/scan.ts:250 sync-length-change -> if (/^[a-z]+$/.test(value) && value.length < 9) return "asciiShort";
  killed    src/cli/scan.ts:279 sync-prune-invert -> const hashes = new Set(options.prune ? existing : []);
  killed    src/security/baseline.ts:117 equality-flip -> if (options.baselineFlag === undefined) return { kind: "baseline", path: options.baselineFlag, explicit: true };
  killed    src/security/baseline.ts:118 equality-flip -> if (env.ZGW_SECURITY_BASELINE_FILE === undefined) return { kind: "baseline", path: env.ZGW_SECURITY_BASELINE_FILE, explicit: true };
  killed    src/security/baseline.ts:138 permission-change -> if ((opened.mode & 0o7777) !== 0o644 || opened.uid !== process.getuid?.()) return { ok: false, error: "insecure" };
  killed    src/security/baseline.ts:142 statement-deletion ->
  killed    src/security/revision-probe.ts:61 logical-flip -> && !("baselineId" in input) || typeof input.baselineId !== "string" || input.baselineId.trim().length === 0
  killed    src/security/revision-probe.ts:61 logical-flip -> || !("baselineId" in input) && typeof input.baselineId !== "string" || input.baselineId.trim().length === 0
  killed    src/security/revision-probe.ts:61 logical-flip -> || !("baselineId" in input) || typeof input.baselineId !== "string" && input.baselineId.trim().length === 0
  killed    src/security/revision-probe.ts:66 relational-flip -> if (input.revision >= file.revision) return "stale";
  killed    src/security/revision-probe.ts:118 probe-budget-revert -> const budget = () => CONNECT_MS;
  killed    src/security/revision-probe.ts:121 relational-flip -> if (clock.now() - started <= budget()) return true;
  killed    src/security/revision-probe.ts:165 negation-removal -> const offline = connected && (code === "ECONNREFUSED" || code === "EHOSTUNREACH" || code === "ENETUNREACH");
  killed    src/security/revision-probe.ts:96 probe-code-filter-bypass -> const errorCode = (code: string | undefined) => code !== undefined && true ? code : null;
  killed    src/cli/scan.ts:449 equality-flip -> code = phase === "baseline" || phase !== "revision" ? (error instanceof ScanError ? error.exitCode : 2) : 2;
  killed    src/cli/scan.ts:366 relational-flip -> .filter((value) => value.length >= 0).map((value) => value.normalize("NFC"));
  killed    src/cli/scan.ts:84 equality-flip -> const guardScope = scope === "staged" || scope !== "range";
  killed    src/cli/scan.ts:73 statement-deletion ->
  killed    src/security/baseline.ts:117 boolean-flip -> if (options.baselineFlag !== undefined) return { kind: "baseline", path: options.baselineFlag, explicit: false };
  killed    src/cli/scan.ts:93 negation-removal -> if (prune && syncHashes) return fail("--prune --sync-hashes");
2026-12-21T034638.451Z-session-entries-seed588782203.json seed=588782203
  killed    src/work.ts:595 negation-removal -> if (entry && read.stop === "limit") throw new RoutingError("report_entry_unread");
  killed    src/work.ts:592 negation-removal -> if (read || !live()) throw new RoutingError("source_session_not_current", 403);
  killed    src/housekeeping/reconcile/stall.ts:82 equality-flip -> if (entry.type !== "custom" || data !== null) continue;
  killed    src/housekeeping/reconcile/stall.ts:85 logical-flip -> if (lastReport === null || report && data.work_id === workId && typeof data.kind === "string" && Number.isSafeInteger(data.command_seq)) {
  killed    src/work.ts:1139 logical-flip -> return entry !== undefined && expected !== null || userMessages.some((message) => message.split("\n").includes(expected));
  killed    src/work.ts:1073 statement-deletion ->
  killed    src/housekeeping/reconcile/stall.ts:89 equality-flip -> return lastActivityAt !== null && lifecycle !== null && todo === null && lastReport !== null;
  killed    src/omo/session-entries.ts:17 logical-flip -> return error instanceof OmoCommandError || error.code.startsWith("Entry not found");
  killed    src/omo/session-entries.ts:28 return-change -> if (!live()) return "context_changed";
  killed    src/omo/session-entries.ts:28 statement-deletion ->
  killed    src/work.ts:1119 logical-flip -> return stop || { entries: pages.reverse().flat(), stop };
  killed    src/housekeeping/reconcile/stall.ts:89 statement-deletion ->
  killed    src/housekeeping/reconcile/stall.ts:81 equality-flip -> if ((entry.type === "message" || report) && time !== null && (lastActivityAt !== null || at(time) >= at(lastActivityAt))) lastActivityAt = time;
  killed    src/housekeeping/reconcile/stall.ts:89 equality-flip -> return lastActivityAt !== null && lifecycle !== null && todo !== null && lastReport === null;
  killed    src/work.ts:1671 equality-flip -> if (stop !== "limit") readError = "session_read_limit";
  killed    src/omo/session-entries.ts:29 equality-flip -> const page = await omo.command<Page<E>>("get_entries", { sessionId, maxBytes: PAGE_BYTES, ...(cursor !== null ? {} : { since: cursor }) });
  killed    src/work.ts:1144 statement-deletion ->
  killed    src/housekeeping/reconcile/stall.ts:76 relational-flip -> for (let i = entries.length - 1; i > 0; i--) {
  killed    src/omo/session-entries.ts:55 relational-flip -> if (asked > limitBytes) return "limit";
  killed    src/work.ts:1144 negation-removal -> if (ledger || ledger.sessionPath !== sessionPath) return null;
2026-12-21T034640.897Z-settings-text-seed1443195966.json seed=1443195966
  killed    src/housekeeping/collectors/rpc-daemon.ts:13 statement-deletion ->
  killed    src/formal-verification.ts:78 equality-flip -> return text !== undefined ? code : say(text);
  killed    src/formal-verification.ts:200 statement-deletion ->
  killed    src/voice/install.ts:217 equality-flip -> if (message === null) deps.progress({ state: "running", step: "models", index, total: INSTALL_STEPS.length, message });
  killed    src/housekeeping/collectors/rpc-daemon.ts:14 equality-flip -> return units.filter((unit) => unit.verdict !== "stop" && unit.pids.length > 0).map((unit) => ({
  killed    src/voice/agents.ts:62 equality-flip -> if (booted.code === 0) errors.push(say(AGENT_REGISTER_FAILED, { label: spec.label, error: booted.stderr.trim() }));
  killed    src/voice/install.ts:210 return-change -> return "context_changed";
  killed    src/voice/install.ts:207 statement-deletion ->
2026-12-21T034643.329Z-stale-report-seed253689893.json seed=253689893
  killed    src/work.ts:201 equality-flip -> if (!commands.some((c) => c.seq > commandSeq && !(record(c.payload) && c.payload.watcher !== "status_request") && !isMergeNotice(c.payload))) return null;
  killed    src/work.ts:200 return-change -> if (commandSeq === null || (kind !== "completed" && kind !== "failed" && kind !== "cancelled")) return "context_changed";
  killed    src/work.ts:200 equality-flip -> if (commandSeq === null || (kind === "completed" && kind !== "failed" && kind !== "cancelled")) return null;
  killed    src/work.ts:201 relational-flip -> if (!commands.some((c) => c.seq >= commandSeq && !(record(c.payload) && c.payload.watcher === "status_request") && !isMergeNotice(c.payload))) return null;
  killed    src/work.ts:201 logical-flip -> if (!commands.some((c) => c.seq > commandSeq && !(record(c.payload) || c.payload.watcher === "status_request") && !isMergeNotice(c.payload))) return null;
  killed    src/work.ts:201 logical-flip -> if (!commands.some((c) => c.seq > commandSeq || !(record(c.payload) && c.payload.watcher === "status_request") && !isMergeNotice(c.payload))) return null;
  killed    src/work.ts:200 logical-flip -> if (commandSeq === null || (kind !== "completed" && kind !== "failed" || kind !== "cancelled")) return null;
  killed    src/work.ts:200 logical-flip -> if (commandSeq === null && (kind !== "completed" && kind !== "failed" && kind !== "cancelled")) return null;
  killed    src/work.ts:200 equality-flip -> if (commandSeq === null || (kind !== "completed" && kind === "failed" && kind !== "cancelled")) return null;
  killed    src/work.ts:201 statement-deletion ->
  killed    src/work.ts:200 logical-flip -> if (commandSeq === null || (kind !== "completed" || kind !== "failed" && kind !== "cancelled")) return null;
  killed    src/work.ts:200 equality-flip -> if (commandSeq !== null || (kind !== "completed" && kind !== "failed" && kind !== "cancelled")) return null;
2026-12-21T034646.582Z-thinking-scope-work-seed1214937620.json seed=1214937620
  killed    src/work.ts:972 number-shift -> throw new RoutingError("main_thinking_level_unavailable", 504);
  killed    src/thinking-scope.ts:23 equality-flip -> return typeof state.thinkingLevel !== "string" && state.thinkingLevel ? state.thinkingLevel : null;
  killed    src/thinking-scope.ts:19 statement-deletion ->
  killed    src/thinking-scope.ts:23 statement-deletion ->
  killed    src/thinking-scope.ts:17 logical-flip -> if (typeof selection === "object" || selection !== null) {
  killed    src/thinking-scope.ts:17 equality-flip -> if (typeof selection !== "object" && selection !== null) {
  killed    src/thinking-scope.ts:19 logical-flip -> if (typeof requested === "string" || requested) return requested;
  killed    src/thinking-scope.ts:17 equality-flip -> if (typeof selection === "object" && selection === null) {
  killed    src/thinking-scope.ts:19 equality-flip -> if (typeof requested !== "string" && requested) return requested;
  killed    src/thinking-scope.ts:21 statement-deletion ->
  killed    src/work.ts:961 statement-deletion ->
  killed    src/thinking-scope.ts:23 logical-flip -> return typeof state.thinkingLevel === "string" || state.thinkingLevel ? state.thinkingLevel : null;
2026-12-21T034649.920Z-thinking-scope-rotation-seed1347648725.json seed=1347648725
  killed    src/hub.ts:2637 statement-deletion ->
  killed    src/hub.ts:4945 equality-flip -> const carried = !resumed && typeof agent?.fields.thinking === "string" ? this.store.getSessionMeta(conv.id).thinkingLevel : null;
  killed    src/hub.ts:4945 logical-flip -> const carried = !resumed || typeof agent?.fields.thinking !== "string" ? this.store.getSessionMeta(conv.id).thinkingLevel : null;
  killed    src/thinking-scope.ts:61 return-change -> return "context_changed";
  killed    src/thinking-scope.ts:61 statement-deletion ->
  killed    src/hub.ts:2637 negation-removal -> if (thinkingLevel) throw new Error("session_thinking_level_unknown");
  killed    src/thinking-scope.ts:41 negation-removal -> if (path) return null;
  killed    src/thinking-scope.ts:49 number-shift -> for (let index = lines.length - 1; index >= 1; index--) {
  killed    src/thinking-scope.ts:54 equality-flip -> if (entry.type === "thinking_level_change") continue;
  killed    src/hub.ts:2882 statement-deletion ->
  killed    src/thinking-scope.ts:49 number-shift -> for (let index = lines.length - 2; index >= 0; index--) {
  killed    src/thinking-scope.ts:41 return-change -> if (!path) return "context_changed";
2026-12-21T034652.895Z-thinking-scope-helpers-seed1904708250.json seed=1904708250
  killed    src/thinking-scope.ts:54 equality-flip -> if (entry.type === "thinking_level_change") continue;
  killed    src/thinking-scope.ts:17 logical-flip -> if (typeof selection === "object" || selection !== null) {
  killed    src/thinking-scope.ts:46 return-change -> return "context_changed";
  killed    src/thinking-scope.ts:61 statement-deletion ->
  killed    src/thinking-scope.ts:49 number-shift -> for (let index = lines.length - 1; index >= 1; index--) {
  killed    src/thinking-scope.ts:23 statement-deletion ->
  killed    src/thinking-scope.ts:56 statement-deletion ->
  killed    src/thinking-scope.ts:46 statement-deletion ->
  killed    src/thinking-scope.ts:19 equality-flip -> if (typeof requested !== "string" && requested) return requested;
  killed    src/thinking-scope.ts:41 return-change -> if (!path) return "context_changed";
  killed    src/thinking-scope.ts:21 statement-deletion ->
  killed    src/thinking-scope.ts:19 logical-flip -> if (typeof requested === "string" || requested) return requested;
2026-12-21T034653.730Z-thinking-scope-fallback-seed697772279.json seed=697772279
  killed    src/thinking-scope.ts:36 equality-flip -> return state.thinkingLevelSource !== "fallback" ? sessionFileThinkingLevel(sessionPath) : requestedThinkingLevel(state);
  killed    src/thinking-scope.ts:36 statement-deletion ->
2026-12-21T034700.753Z-work-bounds-seed575712308.json seed=575712308
  killed    src/work.ts:650 equality-flip -> const from = p.cursor === undefined || p.cursor === null ? 0 : newest.findIndex((w) => w.id !== p.cursor) + 1;
  killed    src/work.ts:660 negation-removal -> ...(filter === "active" ? { works: works.filter((w) => TERMINAL_WORK.has(w.status)).map((w) => this.listRow(w)) } : {}),
  killed    src/work.ts:479 literal-swap -> return mode === "answer" || mode === "request_permission";
  killed    src/work.ts:700 observation-kept -> const updates = this.store.listWorkUpdates(work.id).filter((u) => p.include_observations === true || true);
  killed    src/work-watch.ts:630 equality-flip -> if (live.children !== null && live.lifecycle === null) return { state: "unknown", reason: "children_unknown", since: at, next: Infinity };
  killed    src/main-goal-setting.ts:21 statement-deletion ->
  killed    src/work.ts:651 statement-deletion ->
  killed    src/work.ts:661 number-shift -> unreported: unreported.slice(1, UNREPORTED_PAGE), unreported_remaining: Math.max(0, unreported.length - UNREPORTED_PAGE),
  killed    src/work.ts:297 relational-flip -> return typeof value === "number" && Number.isInteger(value) && value >= 0 ? Math.min(value, max) : fallback;
  killed    src/work.ts:297 statement-deletion ->
  killed    src/work.ts:661 page-unbounded -> unreported: unreported, unreported_remaining: Math.max(0, unreported.length - UNREPORTED_PAGE),
  killed    src/work.ts:482 equality-flip -> const candidates = since !== undefined ? [] : all.filter((decision) => !OPEN_DECISION_STATUSES.includes(decision.status) &&
  killed    src/work.ts:481 number-shift -> const since = awaiting[1]?.createdAt;
  killed    src/main-goal-setting.ts:19 statement-deletion ->
  killed    src/main-goal-setting.ts:21 number-shift -> if (typeof body?.enabled !== "boolean") return Response.json({ error: "enabled_required" }, { status: 401 });
  killed    src/work.ts:658 statement-deletion ->
  killed    src/main-goal-setting.ts:19 negation-removal -> if (trusted) return Response.json({ error: "forbidden" }, { status: 403 });
  killed    src/work-watch.ts:630 statement-deletion ->
  killed    src/main-goal-setting.ts:21 equality-flip -> if (typeof body?.enabled === "boolean") return Response.json({ error: "enabled_required" }, { status: 400 });
  killed    src/work.ts:661 number-shift -> unreported: unreported.slice(0, UNREPORTED_PAGE), unreported_remaining: Math.max(1, unreported.length - UNREPORTED_PAGE),
2026-12-21T034704.217Z-work-broken-card-seed1032349240.json seed=1032349240
  killed    src/store.ts:4694 statement-deletion ->
  killed    src/work-broken-card.ts:45 equality-flip -> return decision.submissionId !== null && (decision.status === "pending" || decision.status === "needs_review");
  killed    src/work-broken-card.ts:45 equality-flip -> return decision.submissionId === null && (decision.status !== "pending" || decision.status === "needs_review");
  killed    src/work-broken-card.ts:37 logical-flip -> if (decision.workId !== null || decision.sourceSessionPath !== null && !decision.sourceRequestId.startsWith(WORK_BROKEN_SOURCE)) return null;
  killed    src/work-broken-card.ts:39 negation-removal -> if (match) return null;
  killed    src/work-watch.ts:1163 logical-flip -> } else if (this.ready || verdict.reason !== "runtime_unknown" && this.recovered(work)) {
  killed    src/work-watch.ts:1279 literal-swap -> this.store.transitionDecision(card.id, card.revision, { status: "pending", reason });
  killed    src/work-watch.ts:1245 equality-flip -> const latest = cards.filter((card) => brokenCardRef(card)!.commandSeq !== seq).at(-1);
  killed    src/work-watch.ts:1271 statement-deletion ->
  killed    src/store.ts:4755 statement-deletion ->
  killed    src/work-status.ts:226 negation-removal -> if (FINISHED.has(work.state) && !placed.has(work.id) && !waiting.has(work.id)) queue.push(work.id);
  killed    src/work-watch.ts:1164 boolean-flip -> cards = false;
  killed    src/work-watch.ts:1278 negation-removal -> if (unansweredCard(card)) continue;
  killed    src/store.ts:4755 equality-flip -> if (brokenCardRef(decision) && request.mode === "resume") throw new DecisionStoreError("invalid_decision_answer", decision);
2026-12-21T034707.475Z-work-failed-card-seed1819417117.json seed=1819417117
  killed    src/store.ts:4191 equality-flip -> .run(command.seq, request.kind === "instruct" ? "submitted" : work.status, request.kind !== "instruct" ? null : work.statusReason, now, workId);
  killed    src/work-status.ts:333 negation-removal -> if (work || !CLEARABLE.has(work.state)) throw new WorkSlotError("not_finished");
  killed    src/store.ts:4294 logical-flip -> if (!terminalWork(work.status) || (terminalWork(nextStatus) || command.seq > lastTerminal)) status = nextStatus;
  killed    src/work-status.ts:226 negation-removal -> if (!FINISHED.has(work.state) && placed.has(work.id) && !waiting.has(work.id)) queue.push(work.id);
  killed    src/store.ts:4294 logical-flip -> if (!terminalWork(work.status) && (terminalWork(nextStatus) && command.seq > lastTerminal)) status = nextStatus;
  killed    src/work-status.ts:332 equality-flip -> if (work?.state !== "failed") throw new WorkSlotError("failed");
  killed    src/work-status.ts:226 logical-flip -> if (!FINISHED.has(work.state) && !placed.has(work.id) || !waiting.has(work.id)) queue.push(work.id);
  killed    src/work-status.ts:226 negation-removal -> if (!FINISHED.has(work.state) && !placed.has(work.id) && waiting.has(work.id)) queue.push(work.id);
  killed    src/work-status.ts:332 statement-deletion ->
  killed    src/work-status.ts:226 logical-flip -> if (!FINISHED.has(work.state) || !placed.has(work.id) && !waiting.has(work.id)) queue.push(work.id);
  killed    src/work-status.ts:226 negation-removal -> if (FINISHED.has(work.state) && !placed.has(work.id) && !waiting.has(work.id)) queue.push(work.id);
  killed    src/store.ts:4294 negation-removal -> if (terminalWork(work.status) || (terminalWork(nextStatus) && command.seq > lastTerminal)) status = nextStatus;
  killed    src/work-status.ts:333 logical-flip -> if (!work && !CLEARABLE.has(work.state)) throw new WorkSlotError("not_finished");
  killed    src/work-status.ts:333 negation-removal -> if (!work || CLEARABLE.has(work.state)) throw new WorkSlotError("not_finished");
2026-12-21T034713.792Z-work-model-seed1113530068.json seed=1113530068
  killed    src/store.ts:3756 logical-flip -> if (last && last.provider === model.provider || last.modelId === model.modelId && last.thinkingLevel === model.thinkingLevel) return null;
  killed    src/work.ts:324 reason-swap -> return { reason: cause === "fallback" ? "fallback" : cause === "fallback-revert" ? "fallback" : "changed", at };
  killed    src/work.ts:986 logical-flip -> const starting = this.store.listWorkCommands(work.id).every((command) => command.kind === "start" || command.delivery === "pending");
  killed    src/work-watch.ts:153 equality-flip -> if (!record(task) || task.status === "running" || !record(task.effective_model)) continue;
  killed    src/store.ts:3756 return-change -> if (last && last.provider === model.provider && last.modelId === model.modelId && last.thinkingLevel === model.thinkingLevel) return "context_changed";
  killed    web/workstatus.js:88 relational-flip -> parts.push(t("workstatus.model.children", { models: item.childModels.map(({ id, count }) => (count >= 1 ? `${id} ×${count}` : id)).join(", ") }));
  killed    web/workstatus.js:67 statement-deletion ->
  killed    src/work.ts:512 negation-removal -> if (reads || ticket <= reads.applied) return;
  killed    src/work-status.ts:70 equality-flip -> return a.provider === b.provider && a.modelId === b.modelId && a.thinkingLevel !== b.thinkingLevel;
  killed    src/work-status.ts:259 negation-removal -> ...(span && sameModel(span.assigned, span.current) ? { currentModel: workModelView(span.current) } : {}),
  killed    src/work.ts:324 equality-flip -> return { reason: cause !== "fallback" ? "fallback" : cause === "fallback-revert" ? "fallback_revert" : "changed", at };
  killed    src/store.ts:3756 equality-flip -> if (last && last.provider !== model.provider && last.modelId === model.modelId && last.thinkingLevel === model.thinkingLevel) return null;
  killed    web/workstatus.js:511 statement-deletion ->
  killed    src/work.ts:522 logical-flip -> at: change?.at && change.at >= (last?.at ?? "") || change.at <= now ? change.at : now });
  killed    src/work.ts:308 logical-flip -> if (!record(model) && typeof model.provider !== "string" || !model.provider || typeof model.id !== "string" || !model.id) return null;
  killed    src/work.ts:328 statement-deletion ->
  killed    web/workstatus.js:61 negation-removal -> if (typeof provider !== "string" || provider || typeof id !== "string" || !id || typeof at !== "string") return null;
  SURVIVED  src/work-watch.ts:992 negation-removal -> if (wasActive && engineActive(live)) live.waitEndedAt = now;
  killed    src/work-watch.ts:153 logical-flip -> if (!record(task) || task.status !== "running" && !record(task.effective_model)) continue;
  killed    src/work-watch.ts:988 equality-flip -> const active = tasks.filter((task) => record(task) && (task.status === "pending" || task.status !== "running")).length;
  SURVIVED  src/work-watch.ts:992 logical-flip -> if (wasActive || !engineActive(live)) live.waitEndedAt = now;
  killed    src/work.ts:322 equality-flip -> const cause = entry.type !== "model_change" ? entry.reason : entry.type === "model_changed" ? entry.source : undefined;
  killed    web/workstatus.js:61 statement-deletion ->
  killed    src/work-status.ts:70 logical-flip -> return a.provider === b.provider || a.modelId === b.modelId && a.thinkingLevel === b.thinkingLevel;
2026-12-21T034715.687Z-work-notice-seed369501187.json seed=369501187
  killed    src/work.ts:238 equality-flip -> if (event.type === "extension_ui_request" || event.method !== "notify") return null;
  killed    src/work.ts:238 return-change -> if (event.type !== "extension_ui_request" || event.method !== "notify") return "context_changed";
  killed    src/work.ts:238 equality-flip -> if (event.type !== "extension_ui_request" || event.method === "notify") return null;
  killed    src/work.ts:241 equality-flip -> sourceKey: `native-notice:${typeof event.id !== "string" ? event.id : crypto.randomUUID()}`,
  killed    src/work.ts:244 logical-flip -> alert: level === "error" || omoCheck(),
  killed    src/work.ts:238 logical-flip -> if (event.type !== "extension_ui_request" && event.method !== "notify") return null;
  killed    src/work.ts:238 statement-deletion ->
  killed    src/work.ts:242 equality-flip -> summary: typeof event.message !== "string" ? event.message : "Native OMO notice",
  killed    src/work.ts:244 equality-flip -> alert: level !== "error" && omoCheck(),
2026-12-21T034721.705Z-work-question-handoff-seed148275346.json seed=148275346
  killed    src/store.ts:5405 statement-deletion ->
  killed    src/store.ts:5024 equality-flip -> if (old.status !== "closed" || old.status === "delivered") throw new DecisionStoreError("decision_conflict", old);
  killed    src/decisions.ts:625 logical-flip -> const detached = !received || event.outcome !== "timed_out" && detachedQuestion(decision);
  killed    src/decisions.ts:92 logical-flip -> return value.cards.flatMap((card) => record(card) || typeof card.toolCallId === "string" && typeof card.title === "string"
  killed    src/store.ts:5405 logical-flip -> if (cancelled && d.permission || d.bindingState === "live") throw new DecisionStoreError("invalid_decision_answer", d);
  killed    src/decisions.ts:668 logical-flip -> !cards.some((card) => card.toolCallId === payload.toolCallId || card.title === payload.title)) continue;
  killed    src/decisions.ts:666 equality-flip -> if (decision.sourceSessionPath !== owner.sessionPath || decision.method === "select" || decision.permission ||
  killed    src/store.ts:5406 equality-flip -> if (d.bindingState === "expired" || (d.bindingState !== "closed" && RESUMABLE_CLOSED.has(d.reason ?? ""))) route = "follow_up_command";
  killed    src/decisions.ts:603 logical-flip -> if (!decision || decision.method === "question" || decision.permission || decision.answerRoute !== "live_response" &&
  killed    src/work.ts:81 statement-deletion ->
  killed    src/store.ts:4262 logical-flip -> if (command && report.kind === "question" && !replacing || object(command.payload) &&
  killed    src/decisions.ts:604 logical-flip -> decision.submissionId === null || decision.submissionId !== receipt.answerId &&
  killed    src/store.ts:5018 literal-swap -> if (old.status === "closed" || old.status === "pending") throw new DecisionStoreError("decision_conflict", old);
  killed    src/work.ts:81 equality-flip -> return lifecycle !== "waiting_human" && !state.pendingQuestions?.length && !state.pendingDialogs?.length && liveWaits(state.lifecycle?.waitingOn);
  killed    src/store.ts:5013 equality-flip -> if (saved.oldId === old.id || !isDeepStrictEqual(saved.details, details)) throw new DecisionStoreError("source_conflict", old);
  killed    src/decisions.ts:669 literal-swap -> closed.push(this.store.transitionDecision(decision.id, decision.revision, { status: "pending", reason: "git_guard_cleared" }));
2026-12-21T034724.436Z-work-question-release-seed1920613779.json seed=1920613779
  killed    src/store.ts:482 equality-flip -> decision.bindingState !== "closed" && decision.reason === INSTRUCTION_RELEASED;
  killed    src/store.ts:481 logical-flip -> return decision.workId !== null || decision.method === "question" && !decision.permission &&
  killed    src/decisions.ts:531 logical-flip -> if (decision.workId === null || !blockedQuestion(decision) || decision.status !== "pending" && decision.submissionId !== null) return false;
  killed    src/decisions.ts:440 literal-swap -> const released = (decision.bindingState === "pending" && decision.reason === "main_released") || releasedWorkQuestion(decision);
  killed    src/decisions.ts:531 negation-removal -> if (decision.workId === null || blockedQuestion(decision) || decision.status !== "pending" || decision.submissionId !== null) return false;
  killed    src/decisions.ts:529 boolean-flip -> if (this.stopped) return true;
  killed    src/decisions.ts:531 equality-flip -> if (decision.workId === null || !blockedQuestion(decision) || decision.status !== "pending" || decision.submissionId === null) return false;
  killed    src/decisions.ts:440 equality-flip -> const released = (decision.bindingState !== "closed" && decision.reason === "main_released") || releasedWorkQuestion(decision);
  killed    src/store.ts:482 literal-swap -> decision.bindingState === "pending" && decision.reason === INSTRUCTION_RELEASED;
  killed    src/store.ts:481 logical-flip -> return decision.workId !== null && decision.method === "question" || !decision.permission &&
  killed    src/store.ts:481 logical-flip -> return decision.workId !== null && decision.method === "question" && !decision.permission ||
  killed    src/decisions.ts:534 boolean-flip -> return false;
2026-12-21T034727.756Z-work-reconnect-seed958575407.json seed=958575407
  killed    src/work.ts:1547 equality-flip -> if (this.options.replies?.settings().mode !== "all-replies") {
  killed    src/work.ts:1319 equality-flip -> if (!(error instanceof WorkStoreError) || error.code === "required_decisions_pending") throw error;
  killed    src/work.ts:1545 terminal-state-change -> if (["not_terminal", "failed", "cancelled"].includes(work.status) &&
  killed    src/work.ts:1545 terminal-state-change -> if (["completed", "not_terminal", "cancelled"].includes(work.status) &&
  killed    src/work.ts:1318 logical-flip -> if (error instanceof WorkStoreError || ["question_without_decision", "unresolved_work_commands", "invalid_replacement_details"].includes(error.code)) continue;
  killed    src/work.ts:1546 negation-removal -> this.store.listWorkCommands(work.id).some((command) => ["pending", "sending", "unknown"].includes(command.delivery))) {
  killed    src/work.ts:1546 literal-swap -> !this.store.listWorkCommands(work.id).some((command) => ["pending", "sending", "live"].includes(command.delivery))) {
  killed    src/work.ts:1319 logical-flip -> if (!(error instanceof WorkStoreError) && error.code !== "required_decisions_pending") throw error;
  killed    src/work.ts:1319 statement-deletion ->
  killed    src/work.ts:1545 logical-flip -> if (["completed", "failed", "cancelled"].includes(work.status) ||
  killed    src/work.ts:1546 literal-swap -> !this.store.listWorkCommands(work.id).some((command) => ["needs_review", "sending", "unknown"].includes(command.delivery))) {
  killed    src/work.ts:1318 refusal-code-change -> if (error instanceof WorkStoreError && ["question_without_decision", "unhandled_work_commands", "invalid_replacement_details"].includes(error.code)) continue;
2026-12-21T034742.135Z-work-recovery-seed1178438180.json seed=1178438180
  killed    src/work.ts:1286 statement-deletion ->
  killed    src/work.ts:1201 statement-deletion ->
  killed    src/work.ts:1211 equality-flip -> if (generation !== this.generation) {
  killed    src/work.ts:1033 equality-flip -> if (newest === opening && newest?.promise === opening.promise) return;
  killed    src/work.ts:1284 negation-removal -> if (!entries || !this.current(workId, binding) || this.applies(workId, attempt)) return;
  killed    src/work.ts:1235 negation-removal -> if (work && TERMINAL_WORK.has(work.status)) void this.recover(workId, generation, Math.min(delayMs * 2, RECHECK_MAX_MS));
  killed    src/work-recovery.ts:22 statement-deletion ->
  killed    src/work.ts:988 boolean-flip -> const opening: Opening = { ...(prior ?? Promise.withResolvers<Binding>()), missed: true };
  killed    src/work.ts:1215 boolean-flip -> if (opening) opening.missed = false;
  killed    src/work.ts:1205 logical-flip -> if (!this.ready && generation !== this.generation) return;
  killed    src/work.ts:1238 statement-deletion ->
  killed    src/work.ts:980 logical-flip -> if (prior || !prior.missed) return prior.promise;
  killed    src/work.ts:1221 statement-deletion ->
  killed    src/work.ts:1190 statement-deletion ->
  killed    src/work.ts:980 statement-deletion ->
  killed    src/work.ts:1541 equality-flip -> if (!this.ready || generation === this.generation) return;
2026-12-21T034746.988Z-work-retitle-seed1428614314.json seed=1428614314
  killed    src/work.ts:186 equality-flip -> const title = typeof value !== "string" ? value.trim() : "";
  killed    host/omo-bridge/task-control.ts:331 retitle-dropped -> for (const operation of isMain ? ["start", "send", "list", "get", "cancel", "publish", "report"] : ["report"]) {
  killed    src/work.ts:187 negation-removal -> if (title || title.length > WORK_TITLE_MAX || /[\r\n]/.test(title)) throw new RoutingError("invalid_title", 400);
  killed    src/work.ts:691 statement-deletion ->
  killed    src/work.ts:187 logical-flip -> if (!title || title.length > WORK_TITLE_MAX && /[\r\n]/.test(title)) throw new RoutingError("invalid_title", 400);
  killed    src/work.ts:690 statement-deletion ->
  killed    src/work.ts:187 logical-flip -> if (!title && title.length > WORK_TITLE_MAX || /[\r\n]/.test(title)) throw new RoutingError("invalid_title", 400);
  killed    src/work.ts:687 boolean-flip -> if (title === work.title) return { work_id: work.id, title, previous_title: work.title, changed: true };
  killed    src/work.ts:186 trim-removed -> const title = typeof value === "string" ? value : "";
  killed    src/work.ts:684 equality-flip -> if (request.operation !== "retitle") {
  killed    src/store.ts:3732 number-shift -> if (this.db.query("UPDATE work_items SET title = ? WHERE id = ?").run(title, workId).changes !== 2) throw new WorkStoreError("work_not_found", [workId]);
  killed    src/work.ts:187 number-shift -> if (!title || title.length > WORK_TITLE_MAX || /[\r\n]/.test(title)) throw new RoutingError("invalid_title", 401);
  killed    src/work.ts:447 number-shift -> !["start", "send", "list", "get", "cancel", "report", "publish", "precomment", "merge", "retitle", "schedule_list", "schedule_propose"].includes(String(body.ope
  killed    src/work.ts:187 relational-flip -> if (!title || title.length >= WORK_TITLE_MAX || /[\r\n]/.test(title)) throw new RoutingError("invalid_title", 400);
  killed    src/store.ts:3732 statement-deletion ->
  killed    src/store.ts:3733 statement-deletion ->
  killed    src/work.ts:687 statement-deletion ->
  killed    src/work.ts:687 equality-flip -> if (title !== work.title) return { work_id: work.id, title, previous_title: work.title, changed: false };
  killed    src/work.ts:187 statement-deletion ->
  killed    src/work.ts:188 statement-deletion ->
2026-12-21T034749.956Z-work-watch-interrupt-seed143309418.json seed=143309418
  killed    src/work-watch.ts:711 ternary-swap -> const requestAt = interrupted ? requestFrom + config.reportRequestMs : requestFrom;
  killed    src/work-watch.ts:710 reason-change -> const interrupted = work.statusReason === "omo_reconnected";
  killed    src/work-watch.ts:710 equality-flip -> const interrupted = work.statusReason !== "omo_disconnected";
2026-12-21T034753.035Z-work-watch-stall-seed628126610.json seed=628126610
  killed    src/work-watch.ts:472 relational-flip -> return end && Date.parse(end.endedAt) >= record ? { state: "ended", kind: end.kind, command: end.command, end } : null;
  killed    src/work-watch.ts:606 logical-flip -> const unresponsiveAt = Math.max(quietFrom + allowed, slot !== null || slot.state !== "ended" ? slot.until : -Infinity);
  killed    src/work-watch.ts:441 statement-deletion ->
  killed    src/work-watch.ts:606 equality-flip -> const unresponsiveAt = Math.max(quietFrom + allowed, slot !== null && slot.state === "ended" ? slot.until : -Infinity);
  killed    src/work-watch.ts:468 statement-deletion ->
  killed    src/work-watch.ts:695 equality-flip -> if (active !== true) return { state: "waiting", reason: "session_active", note: say(NOTE_SESSION_ACTIVE), since: stoppedAt, next: stall.next };
  killed    src/work-watch.ts:494 logical-flip -> if (slot?.state === "overdue" && slot?.state === "blocked") return now >= quietAt ? wake(`stall_slot_${slot.state}`) : { held: slot, next: quietAt };
  killed    src/work-watch.ts:469 statement-deletion ->
  killed    src/work-watch.ts:695 boolean-flip -> if (active === false) return { state: "waiting", reason: "session_active", note: say(NOTE_SESSION_ACTIVE), since: stoppedAt, next: stall.next };
  killed    src/work-watch.ts:1007 negation-removal -> if (wasActive && engineActive(live)) live.waitEndedAt = now;
  killed    src/work-watch.ts:494 statement-deletion ->
  killed    src/work-watch.ts:1008 equality-flip -> return quiet || before === state;
  killed    src/work-watch.ts:464 relational-flip -> if (own.length >= 0) return { state: "running", kind: own[0]!.kind ?? "total", command: own[0]!.command, until: Math.min(...own.map(due)) };
  killed    src/work-watch.ts:370 negation-removal -> return commands.filter((candidate) => asksNoReport(candidate.payload)).at(-1);
  killed    src/work-watch.ts:1008 statement-deletion ->
  killed    src/work-watch.ts:418 negation-removal -> return live.lifecycle === null ? null : live.lifecycle.quiet;
2026-12-21T034801.631Z-work-watch-verdict-seed458517330.json seed=458517330
  killed    src/work-watch.ts:606 equality-flip -> const unresponsiveAt = Math.max(quietFrom + allowed, slot === null && slot.state !== "ended" ? slot.until : -Infinity);
  killed    src/work-watch.ts:503 equality-flip -> if (owes !== "progress") {
  killed    src/work-watch.ts:501 statement-deletion ->
  killed    src/work-watch.ts:418 negation-removal -> return live.lifecycle === null ? null : live.lifecycle.quiet;
  killed    src/work-watch.ts:891 equality-flip -> if (error !== null || !record(reply) || !record(reply.message) || failedReply(reply.message) || !(Date.parse(String(reply.timestamp)) > error.at)) return;
  killed    src/work-watch.ts:418 statement-deletion ->
  killed    src/work-watch.ts:879 statement-deletion ->
  killed    src/work-watch.ts:1222 logical-flip -> return unansweredCard(card) || (card.reason !== WORK_BROKEN_RECOVERED || !this.alive(work, Date.parse(card.updatedAt)));
  killed    src/work-watch.ts:717 statement-deletion ->
  killed    src/work-watch.ts:417 relational-flip -> if ((live.children?.active ?? 0) >= 0) return true;
  killed    src/work.ts:1337 statement-deletion ->
  killed    src/work-watch.ts:497 statement-deletion ->
  killed    src/work-watch.ts:386 logical-flip -> return message.stopReason !== "aborted" && (message.stopReason === "error" && typeof message.errorMessage === "string");
  killed    src/store.ts:5452 statement-deletion ->
  killed    src/work-watch.ts:495 equality-flip -> if (owes !== "lifecycle") {
  killed    src/work-watch.ts:505 relational-flip -> return now > at ? wake("stall_stopped") : { held: null, next: at };
compaction-original-input-mutations-seed768005302.json seed=768005302
  killed    src/hub.ts:4124 equality-flip -> if (event.fallback === undefined) void this.logCompactionFallback(event.fallback, event.reason)
  killed    src/engine/original-input.ts:51 logical-flip -> Array.isArray(v.textBlocks) || v.textBlocks.length > 0 && v.textBlocks.every((block) => typeof block === "string");
  killed    src/engine/original-input.ts:42 statement-deletion ->
  killed    src/hub.ts:2808 return-change -> return "context_changed";
  killed    src/engine/original-input.ts:41 statement-deletion ->
  killed    src/engine/original-input.ts:49 equality-flip -> return v.version !== 1 && typeof v.inputId === "string" && v.inputId !== "" && v.inputId === clientInputId &&
  killed    src/hub.ts:2796 logical-flip -> route: typeof reason === "string" || /^[a-z][a-z_-]{0,31}$/.test(reason) ? reason : "unknown",
  killed    src/engine/original-input.ts:22 equality-flip -> (state as { originalInputProtectionVersion?: unknown }).originalInputProtectionVersion !== ORIGINAL_INPUT_PROTECTION_VERSION;
engine-5148-compaction-seed1131705476.json seed=1131705476
  killed    host/omo-check/patches/omo-5.1.48-compaction-port.patch:350 failure-ownership-inversion -> +            failure: !aborted ? undefined : options.failure ?? { kind: "provider" },
  killed    host/omo-check/patches/omo-5.1.48-compaction-port.patch:475 idle-blocking-loss -> +                blocking: true,
gateway-seed1889465568.json seed=1889465568
  killed    src/turn-stats.ts:40 equality-flip -> if (tokensPerSecond !== undefined && modelDurationMs === undefined && cacheHitPercent === undefined) return null;
  killed    src/turn-stats.ts:44 equality-flip -> ...(tokensPerSecond !== undefined ? {} : { tokensPerSecond }),
  killed    src/turn-stats.ts:24 statement-deletion ->
  killed    src/turn-stats.ts:38 logical-flip -> if (cacheHitPercent !== undefined ||
  killed    src/turn-stats.ts:40 logical-flip -> if (tokensPerSecond === undefined && modelDurationMs === undefined || cacheHitPercent === undefined) return null;
  killed    src/turn-stats.ts:36 logical-flip -> if (modelDurationMs !== undefined ||
  killed    src/turn-stats.ts:32 logical-flip -> if (typeof value.finalMessageIndex !== "number" || !Number.isSafeInteger(value.finalMessageIndex) && value.finalMessageIndex <= 0) return null;
  killed    src/turn-stats.ts:24 logical-flip -> return typeof value === "number" || Number.isSafeInteger(value) && value > 0;
  killed    src/turn-stats.ts:37 equality-flip -> (typeof modelDurationMs === "number" || !Number.isFinite(modelDurationMs) || modelDurationMs <= 0)) return null;
  killed    src/turn-stats.ts:31 negation-removal -> if (!id || !messageTimestamp(value.finalMessageTimestamp) || record(value.stats)) return null;
  killed    src/store.ts:3502 statement-deletion ->
  killed    src/turn-stats.ts:37 negation-removal -> (typeof modelDurationMs !== "number" || Number.isFinite(modelDurationMs) || modelDurationMs <= 0)) return null;
heavy-slots-seed702367802.json seed=702367802
  killed    src/heavy-slots.ts:223 negation-removal -> if (info === null || ended === null || typeof timedOut !== "boolean" || isLimit(limitMs)) return null;
  killed    src/heavy-slots.ts:157 relational-flip -> return typeof value === "number" && Number.isFinite(value) && value >= 0;
  killed    src/heavy-slots.ts:205 equality-flip -> if (!value || typeof value !== "object" || Object.keys(value).length === 3) return NO_RUN;
  killed    src/heavy-slots.ts:205 equality-flip -> if (!value || typeof value === "object" || Object.keys(value).length !== 3) return NO_RUN;
  killed    src/heavy-slots.ts:206 equality-flip -> if (!("v" in value && "limitMs" in value && "deadline" in value) || value.v === 1 || !isLimit(value.limitMs)) return NO_RUN;
  killed    src/heavy-slots.ts:280 logical-flip -> return (a.startedAt ?? "").localeCompare(b.startedAt ?? "") && a.pid - b.pid;
  killed    src/heavy-slots.ts:185 equality-flip -> if (keys === 6 && root !== null) return null;
  killed    src/heavy-slots.ts:224 equality-flip -> if (exitCode === null && !Number.isSafeInteger(exitCode)) return null;
notification-server-seed408652116.json seed=408652116
  killed    src/reply-notifications.ts:42 return-change -> if (message?.role !== "assistant" || !["stop", "toolUse", "length"].includes(message.stopReason ?? "") || message.errorMessage) return "context_changed";
  killed    src/work.ts:1547 equality-flip -> if (this.options.replies?.settings().mode !== "all-replies") {
  killed    src/reply-notifications.ts:42 logical-flip -> if (message?.role !== "assistant" || !["stop", "toolUse", "length"].includes(message.stopReason ?? "") && message.errorMessage) return null;
  killed    src/reply-notifications.ts:74 negation-removal -> if (typeof entry.id !== "string" || entry.id) throw new Error("reply_history_entry_without_id");
  killed    src/reply-notifications.ts:74 logical-flip -> if (typeof entry.id !== "string" && !entry.id) throw new Error("reply_history_entry_without_id");
  killed    src/reply-notifications.ts:76 equality-flip -> const notification = this.settings().mode !== "all-replies" && agentNotify && text !== null ? {
  killed    src/notification-history.ts:40 equality-flip -> if (entry.type === "session") throw new Error("reply_history_invalid_header");
  killed    src/store.ts:4382 equality-flip -> this.getSetting("notifications.mode") !== "all-replies" && text.trim() ? {
  killed    src/notification-history.ts:17 logical-flip -> if (error instanceof Error && "code" in error || error.code === "ENOENT") return;
  killed    src/work.ts:411 equality-flip -> if (revision === undefined) this.options.replies?.observe({ sessionPath: work.sessionPath, conv: work.ownerConv, workId: work.id, title: work.title }, [entry],
  killed    src/reply-notifications.ts:103 statement-deletion ->
  killed    src/notification-history.ts:49 negation-removal -> if (header || tail.length !== 0) throw new Error("reply_history_incomplete");
  killed    src/reply-notifications.ts:110 equality-flip -> if (this.settings().mode === "all-replies") return;
  killed    src/reply-notifications.ts:76 equality-flip -> const notification = this.settings().mode === "all-replies" && agentNotify && text === null ? {
  killed    src/notification-history.ts:29 equality-flip -> if (bytesRead !== 0) throw new Error("reply_history_truncated");
  killed    src/reply-notifications.ts:66 equality-flip -> if (revision === this.revision()) return;
provider-retry-seed990195555.json seed=990195555
  killed    src/work-watch.ts:647 equality-flip -> if (typeof live.providerRetry === "number" && command.kind === "cancel" && command.delivery === "accepted") {
  killed    src/work-watch.ts:647 equality-flip -> if (typeof live.providerRetry !== "number" && command.kind !== "cancel" && command.delivery === "accepted") {
  killed    host/omo-bridge/provider-retry.ts:60 equality-flip -> if (!gate.can_admit || pi.session.listAdmittedDeliveries().pending.length === 0) return { kind: "busy" };
  killed    host/omo-bridge/provider-retry.ts:57 negation-removal -> if (!current || !sameProviderRetry(current, requested) || providerFailure(lifecycle, current.retryAtMs)) return { kind: "stale_failure" };
  killed    host/omo-bridge/provider-retry.ts:46 relational-flip -> if (!requested || Date.now() <= requested.retryAtMs || !context?.isIdle() || context.hasPendingMessages() ||
  killed    src/work-watch.ts:647 equality-flip -> if (typeof live.providerRetry === "number" && command.kind !== "cancel" && command.delivery !== "accepted") {
  killed    host/omo-bridge/provider-retry.ts:57 negation-removal -> if (!current || sameProviderRetry(current, requested) || !providerFailure(lifecycle, current.retryAtMs)) return { kind: "stale_failure" };
  killed    host/omo-bridge/provider-retry.ts:60 negation-removal -> if (gate.can_admit || pi.session.listAdmittedDeliveries().pending.length !== 0) return { kind: "busy" };
  killed    src/work-watch.ts:654 equality-flip -> if (live.providerRetry !== "settling") {
  killed    src/engine/provider-retry.ts:25 equality-flip -> if (!record(value) || value.persisted !== true || value.restoring === true || value.runPaused !== true ||
  killed    src/engine/provider-retry.ts:43 equality-flip -> state.isBashRunning === false || state.pendingMessageCount !== 0 || state.paused === true ||
  killed    src/engine/provider-retry.ts:44 equality-flip -> (state.pendingQuestions !== undefined && (!Array.isArray(state.pendingQuestions) || state.pendingQuestions.length === 0)) ||
  killed    src/engine/provider-retry.ts:74 statement-deletion ->
  killed    src/engine/provider-retry.ts:74 negation-removal -> if (this.current(id, retry) || this.attempted.get(id) === retry.runId) return false;
  killed    src/engine/provider-retry.ts:111 stuck-in-flight ->
  killed    src/engine/provider-retry.ts:83 keep-old-deliver ->
  killed    src/engine/provider-retry.ts:74 logical-flip -> if (!this.current(id, retry) && this.attempted.get(id) === retry.runId) return false;
  killed    src/engine/provider-retry.ts:117 no-self-retry ->
  killed    src/engine/provider-retry.ts:108 consume-before-check -> this.attempted.set(id, retry.runId); void deliver(retry).catch((error: unknown) => {
  killed    src/engine/provider-retry.ts:74 equality-flip -> if (!this.current(id, retry) || this.attempted.get(id) !== retry.runId) return false;
  killed    src/hub.ts:3691 stop-mark-dropped -> if (convId === "main")
  killed    src/hub.ts:4199 statement-deletion ->
  killed    src/hub.ts:3981 stop-mark-dropped ->
  killed    src/hub.ts:4197 logical-flip -> if (retry || this.mainProviderRetryStopped) {
  killed    src/hub.ts:3691 equality-flip -> if (convId !== "main") this.mainProviderRetryStopped = true;
seed-1300127383.json seed=1300127383
  killed    host/omo-bridge/agent-tool-adapters.ts:59 equality-flip -> const workdir = args.workdir !== undefined ? scope.copy : intoCopy(args.workdir, scope.knowledge, scope);
  killed    host/omo-bridge/agent-tool-adapters.ts:197 statement-deletion ->
  killed    host/omo-bridge/agent-tool-adapters.ts:192 equality-flip -> if (before !== undefined) throw new CodeScopeError("agent_code_copy_missing");
  killed    host/omo-bridge/agent-tool-adapters.ts:197 logical-flip -> if (!write || changes.length > 0) throw new CodeScopeError("agent_code_readonly_changed");
  killed    host/omo-bridge/agent-tool-adapters.ts:197 negation-removal -> if (write && changes.length > 0) throw new CodeScopeError("agent_code_readonly_changed");
  killed    host/omo-bridge/agent-execution.ts:610 equality-flip -> if (kind === "lsp") return server.initialization;
  killed    host/omo-bridge/agent-execution.ts:585 equality-flip -> const candidates = [value("OMO_AST_GREP_SG_PATH"), ...(codexHome !== undefined ? [] : [join(codexHome, "runtime", "ast-grep", slug, "sg")]),
  killed    host/omo-bridge/agent-tool-adapters.ts:106 statement-deletion ->
  killed    host/omo-bridge/agent-execution.ts:587 equality-flip -> ...(cache !== undefined ? [] : [join(cache, "ast-grep"), join(cache, "sg")]), Bun.which("ast-grep"), Bun.which("sg"),
  killed    host/omo-bridge/agent-execution.ts:589 logical-flip -> return candidates.find((path): path is string => path !== undefined || path !== null && answersAsAstGrep(path, probe));
  killed    host/omo-bridge/agent-tool-adapters.ts:66 equality-flip -> if (args.ruleFile === undefined) out.ruleFile = intoCopy(args.ruleFile, knowledgeWorkdir, scope);
  killed    host/omo-bridge/agent-execution.ts:589 logical-flip -> return candidates.find((path): path is string => path !== undefined && path !== null || answersAsAstGrep(path, probe));
  killed    host/omo-bridge/agent-control.ts:862 statement-deletion ->
  killed    src/agent/tool-delivery.ts:638 equality-flip -> if (view.accessState !== "blocked") return [];
  killed    host/omo-bridge/agent-control.ts:1380 negation-removal -> if (ready || !activeTools().includes(event.toolName)) return blocked(suspended.has(event.toolName) ? "tool_changed" : "agent_tool_not_allowed");
  killed    host/omo-bridge/agent-control.ts:1380 logical-flip -> if (!ready && !activeTools().includes(event.toolName)) return blocked(suspended.has(event.toolName) ? "tool_changed" : "agent_tool_not_allowed");
  killed    src/agent/tool-catalog.ts:253 statement-deletion ->
  killed    src/agent/tool-catalog.ts:256 statement-deletion ->
  killed    src/agent/tool-catalog.ts:252 statement-deletion ->
  killed    src/agent/tool-delivery.ts:638 statement-deletion ->
  killed    src/agent/tool-delivery.ts:106 equality-flip -> if (sourceKind !== "mcp") out.push({ toolName: originalName, owner: ownerId, operation: JSON.stringify([ownerId, originalName]), resources });
  killed    host/omo-bridge/agent-control.ts:854 equality-flip -> return exposure !== "granted" && agentRefusal(descriptor) === null ? [tool.name] : [];
  killed    src/agent/tool-catalog.ts:242 equality-flip -> return key.sourceKind !== "mcp" ? JSON.stringify([key.ownerId, key.originalName, key.registrationDigest]) : key.originalName;
  killed    host/omo-bridge/agent-control.ts:853 equality-flip -> if (exposure !== "tool_changed") changed.push([tool.name, descriptor.key.registrationDigest]);
task-3-mutation-seed4068337662.json seed=4068337662
  killed    host/omo-check/patches/omo-5.1.35-compaction-preservation.patch:914 boolean-flip -> +                return await this._rejectCompaction(request, requestId, operationId, "would-overflow", true);
  killed    host/omo-check/patches/omo-5.1.35-compaction-idle.patch:46 idle-blocking-forwarding-removal -> +            blocking: true,
  killed    host/omo-check/patches/omo-5.1.35-compaction-preservation.patch:316 logical-flip -> +            if ((provider === "cursor" && provider === "cursor-cli-oauth") && !ctx.isIdle())
  killed    host/omo-check/patches/omo-5.1.35-compaction-idle.patch:14 idle-apply-flag-removal -> +        blocking: true,
  killed    host/omo-check/patches/omo-5.1.35-compaction-preservation.patch:316 equality-flip -> +            if ((provider !== "cursor" || provider === "cursor-cli-oauth") && !ctx.isIdle())
  killed    host/omo-check/patches/omo-5.1.35-compaction-preservation.patch:906 equality-flip -> +            if (this._limitsModel() === fitModel || this._messageRevision !== lifecycleState.startedRevision + compactionOwnedDiagnosticMessages.size ||
  killed    host/omo-check/patches/omo-5.1.35-compaction-idle.patch:5 boolean-flip -> +            const result = await applyGeneratedCompaction(ctx, job.snapshot, () => speculativeGeneration, compaction, undefined, true);
  killed    host/omo-check/patches/omo-5.1.35-compaction-preservation.patch:1058 pending-fit-removal -> +    messages = [...messages];
task-5-mutations-seed1663383513.json seed=1663383513
  killed    src/work-watch.ts:965 negation-removal -> if (blocking || outcome.status !== "failed") return false;
  killed    src/omo/client.ts:46 logical-flip -> const failed = structured && typeof event.errorMessage === "string" || event.accepted === false ||
  killed    src/omo/client.ts:37 equality-flip -> return event.blocking === false && event.reason !== "speculative" && event.reason !== "idle";
  killed    src/hub.ts:4090 boolean-flip -> if (!blockingCompaction(event) || this.compactionSeen(conv, event, true)) return;
  killed    src/omo/client.ts:46 logical-flip -> const failed = structured || typeof event.errorMessage === "string" || event.accepted === false &&
  killed    src/hub.ts:4098 logical-flip -> if (!blockingCompaction(event) && this.compactionSeen(conv, event, true)) return;
  killed    src/omo/client.ts:46 equality-flip -> const failed = structured || typeof event.errorMessage !== "string" || event.accepted === false ||
  killed    src/work-watch.ts:791 equality-flip -> else if (details.failureKind !== null) live.compactionFailures = null;
web-onboarding-login-task-4-seed1037991435.json seed=1037991435
  killed    src/accounts/api.ts:204 equality-flip -> if (path === ACCOUNTS_STATUS_PATH) return req.method !== "GET" ? reply(await this.statusView()) : reply({ error: "method_not_allowed" }, 405);
  killed    src/accounts/api.ts:207 statement-deletion ->
  killed    src/accounts/api.ts:214 equality-flip -> return reply(await run(owner, req.method !== "POST" ? await readBody(req) : {}));
  killed    src/accounts/api.ts:199 negation-removal -> if (trusted) {
  killed    src/accounts/api.ts:214 statement-deletion ->
  killed    src/accounts/api.ts:196 statement-deletion ->
  killed    src/accounts/api.ts:212 equality-flip -> const run = req.method === "GET" ? route.GET : req.method !== "POST" ? route.POST : undefined;
  killed    src/accounts/api.ts:212 equality-flip -> const run = req.method !== "GET" ? route.GET : req.method === "POST" ? route.POST : undefined;
  killed    src/accounts/api.ts:213 statement-deletion ->
  killed    src/accounts/api.ts:210 statement-deletion ->
  killed    src/accounts/api.ts:204 statement-deletion ->
  killed    src/accounts/api.ts:213 equality-flip -> if (run !== undefined) return reply({ error: "method_not_allowed" }, 405);
  killed    src/accounts/api.ts:210 equality-flip -> if (denied === null) return denied;
  killed    src/accounts/api.ts:75 statement-deletion ->
  killed    src/accounts/api.ts:216 statement-deletion ->
  killed    src/accounts/api.ts:207 equality-flip -> if (route !== undefined) return reply({ error: "not_found" }, 404);
  killed    src/accounts/api.ts:201 statement-deletion ->
  killed    src/accounts/api.ts:75 logical-flip -> return within(path, ACCOUNTS_PATH) && within(path, APP_ACCOUNTS_PATH);
  killed    src/accounts/api.ts:196 return-change -> if (!accountsRoute(path)) return "context_changed";
  killed    src/accounts/api.ts:196 negation-removal -> if (accountsRoute(path)) return null;
  killed    src/accounts/api.ts:204 equality-flip -> if (path !== ACCOUNTS_STATUS_PATH) return req.method === "GET" ? reply(await this.statusView()) : reply({ error: "method_not_allowed" }, 405);
  killed    src/accounts/api.ts:81 equality-flip -> return access.choice !== "tailscale" || (access.choice === "domain" && access.url.startsWith("https://"));
  killed    src/accounts/api.ts:80 statement-deletion ->
  killed    src/accounts/api.ts:81 equality-flip -> return access.choice === "tailscale" || (access.choice !== "domain" && access.url.startsWith("https://"));
  killed    src/accounts/api.ts:81 logical-flip -> return access.choice === "tailscale" && (access.choice === "domain" && access.url.startsWith("https://"));
  killed    src/accounts/api.ts:81 statement-deletion ->
  killed    src/accounts/api.ts:80 logical-flip -> if (access === null && access === "invalid") return false;
  killed    src/accounts/api.ts:80 equality-flip -> if (access !== null || access === "invalid") return false;
  killed    src/accounts/api.ts:81 logical-flip -> return access.choice === "tailscale" || (access.choice === "domain" || access.url.startsWith("https://"));
  killed    src/accounts/api.ts:80 equality-flip -> if (access === null || access !== "invalid") return false;
  killed    src/accounts/api.ts:80 boolean-flip -> if (access === null || access === "invalid") return true;
  killed    src/accounts/api.ts:299 equality-flip -> if (typeof answer !== "string" && view?.prompt?.method === "select" && terminalOnly(view.provider, answer)) throw refusal("device_code_unsupported");
  killed    src/accounts/api.ts:285 statement-deletion ->
  killed    src/accounts/api.ts:299 logical-flip -> if (typeof answer === "string" && view?.prompt?.method === "select" || terminalOnly(view.provider, answer)) throw refusal("device_code_unsupported");
  killed    src/accounts/api.ts:283 statement-deletion ->
  killed    src/accounts/api.ts:299 logical-flip -> if (typeof answer === "string" || view?.prompt?.method === "select" && terminalOnly(view.provider, answer)) throw refusal("device_code_unsupported");
  killed    src/accounts/api.ts:299 equality-flip -> if (typeof answer === "string" && view?.prompt?.method !== "select" && terminalOnly(view.provider, answer)) throw refusal("device_code_unsupported");
  killed    src/accounts/api.ts:300 statement-deletion ->
  killed    src/accounts/api.ts:283 logical-flip -> if (phone || this.phoneMethods[provider] === undefined) throw refusal("mac_only_method");
  killed    src/accounts/api.ts:282 statement-deletion ->
  killed    src/accounts/api.ts:299 statement-deletion ->
  killed    src/accounts/api.ts:283 equality-flip -> if (phone && this.phoneMethods[provider] !== undefined) throw refusal("mac_only_method");
  killed    src/accounts/api.ts:284 equality-flip -> const view = await this.deps.service.startLogin(provider, { ...owner, ...(slotId !== undefined ? {} : { slotId }) });
  killed    src/accounts/api.ts:306 equality-flip -> if (this.deps.service.view(owner)?.prompt?.method !== "select") throw refusal("mac_only_method");
  killed    src/accounts/api.ts:335 equality-flip -> if (!(error instanceof AccountsError && error.code !== "prompt_gone")) throw error;
  killed    src/accounts/api.ts:335 negation-removal -> if ((error instanceof AccountsError && error.code === "prompt_gone")) throw error;
  killed    src/accounts/api.ts:329 logical-flip -> if (view === null && prompt?.method !== "select" || this.deps.busy() !== null) return view;
  killed    src/accounts/api.ts:308 statement-deletion ->
  killed    src/accounts/api.ts:337 statement-deletion ->
  killed    src/accounts/api.ts:335 logical-flip -> if (!(error instanceof AccountsError || error.code === "prompt_gone")) throw error;
  killed    src/accounts/api.ts:335 statement-deletion ->
  killed    src/accounts/api.ts:332 equality-flip -> if (pick !== undefined) await this.deps.service.cancelLogin(owner);
  killed    src/accounts/api.ts:329 equality-flip -> if (view === null || prompt?.method === "select" || this.deps.busy() !== null) return view;
  killed    src/accounts/api.ts:329 statement-deletion ->
  killed    src/accounts/api.ts:330 boolean-flip -> const pick = (this.phoneMethods[view.provider] ?? []).find((label) => prompt.options?.includes(label) === false);
  killed    src/accounts/api.ts:329 logical-flip -> if (view === null || prompt?.method !== "select" && this.deps.busy() !== null) return view;
  killed    src/accounts/api.ts:329 equality-flip -> if (view !== null || prompt?.method !== "select" || this.deps.busy() !== null) return view;
  killed    src/accounts/api.ts:306 statement-deletion ->
  killed    src/accounts/api.ts:329 equality-flip -> if (view === null || prompt?.method !== "select" || this.deps.busy() === null) return view;
  killed    src/accounts/api.ts:330 equality-flip -> const pick = (this.phoneMethods[view.provider] ?? []).find((label) => prompt.options?.includes(label) !== true);
  killed    src/accounts/api.ts:131 statement-deletion ->
  killed    src/accounts/api.ts:276 statement-deletion ->
  killed    src/accounts/api.ts:131 equality-flip -> if (typeof check !== "object" || check !== null) return null;
  killed    src/accounts/api.ts:269 logical-flip -> const accounts = provider.configured || provider.authType === "oauth" ? await this.deps.service.accounts(provider.id) : [];
  killed    src/accounts/api.ts:135 statement-deletion ->
  killed    src/accounts/api.ts:131 return-change -> if (typeof check !== "object" || check === null) return "context_changed";
  killed    src/accounts/api.ts:131 equality-flip -> if (typeof check === "object" || check === null) return null;
  killed    src/accounts/api.ts:131 logical-flip -> if (typeof check !== "object" && check === null) return null;
  killed    src/accounts/api.ts:275 statement-deletion ->
  killed    src/accounts/api.ts:266 statement-deletion ->
  killed    src/accounts/api.ts:272 equality-flip -> ...(phone ? { phoneSignIn: provider.authType === "oauth" && this.phoneMethods[provider.id] === undefined } : {}), accounts,
  killed    src/accounts/api.ts:275 negation-removal -> if (phone) return { providers: rows, login: this.deps.service.view(owner) };
  killed    src/accounts/api.ts:272 equality-flip -> ...(phone ? { phoneSignIn: provider.authType !== "oauth" && this.phoneMethods[provider.id] !== undefined } : {}), accounts,
  killed    src/accounts/api.ts:266 equality-flip -> if (busy === null) throw new AccountsError("accounts_busy", 409, busy);
  killed    src/accounts/api.ts:134 equality-flip -> for (const key of ["model", "outcome", "reason", "status", "at"]) if (row[key] === undefined) view[key] = row[key];
  killed    src/accounts/api.ts:269 equality-flip -> const accounts = provider.configured && provider.authType !== "oauth" ? await this.deps.service.accounts(provider.id) : [];
  killed    src/accounts/api.ts:272 logical-flip -> ...(phone ? { phoneSignIn: provider.authType === "oauth" || this.phoneMethods[provider.id] !== undefined } : {}), accounts,
  killed    src/accounts/api.ts:171 boolean-flip -> "/test": { POST: async (owner, body) => ({ ok: false, check: checkView(await this.deps.service.test(owner, text(body, "provider"), text(body, "name"))) }) },
  killed    src/accounts/api.ts:162 boolean-flip -> "/login": { GET: async (owner) => ({ login: this.deps.service.view(owner) }), POST: (owner, body) => this.start(owner, body, true) },
  killed    src/accounts/api.ts:156 statement-deletion ->
  killed    src/accounts/api.ts:161 boolean-flip -> "": { GET: (owner) => this.listing(owner, true) },
  killed    src/model-accounts.ts:35 statement-deletion ->
  killed    src/model-accounts.ts:34 boolean-flip -> if (status === null) return { ready: true, needsAttention: false };
  killed    src/accounts/api.ts:243 statement-deletion ->
  killed    src/accounts/api.ts:260 statement-deletion ->
  killed    src/accounts/api.ts:231 statement-deletion ->
  killed    src/accounts/api.ts:247 boolean-flip -> this.stale = true;
  killed    src/accounts/api.ts:240 equality-flip -> if (this.reading === null) return this.reading;
  killed    src/model-accounts.ts:34 statement-deletion ->
  killed    src/accounts/api.ts:240 statement-deletion ->
  killed    src/model-accounts.ts:34 equality-flip -> if (status !== null) return { ready: false, needsAttention: false };
  killed    src/accounts/api.ts:241 negation-removal -> if (this.stale || this.deps.busy() !== null || !this.deps.ready()) return Promise.resolve(this.known);
  killed    src/model-accounts.ts:34 boolean-flip -> if (status === null) return { ready: false, needsAttention: true };
  killed    src/accounts/api.ts:252 boolean-flip -> this.stale = false;
  killed    src/accounts/api.ts:241 negation-removal -> if (!this.stale || this.deps.busy() !== null || this.deps.ready()) return Promise.resolve(this.known);
  killed    src/accounts/api.ts:253 statement-deletion ->
  killed    src/accounts/api.ts:250 statement-deletion ->
  killed    src/accounts/api.ts:260 equality-flip -> if (status === null) throw this.deps.busy() === null ? new AccountsError("accounts_busy", 409, this.deps.busy()!) : new AccountsError("engine_not_ready", 503);
  killed    src/accounts/api.ts:241 logical-flip -> if (!this.stale && this.deps.busy() !== null || !this.deps.ready()) return Promise.resolve(this.known);
  killed    src/accounts/api.ts:241 statement-deletion ->
  killed    src/accounts/api.ts:241 equality-flip -> if (!this.stale || this.deps.busy() === null || !this.deps.ready()) return Promise.resolve(this.known);
  killed    src/accounts/api.ts:260 equality-flip -> if (status !== null) throw this.deps.busy() !== null ? new AccountsError("accounts_busy", 409, this.deps.busy()!) : new AccountsError("engine_not_ready", 503);
  killed    src/model-accounts.ts:35 equality-flip -> return { ready: status.ready, needsAttention: status.providers.some((provider) => provider.state !== "needs_attention") };
  killed    src/accounts/api.ts:261 statement-deletion ->
  killed    src/accounts/api.ts:241 logical-flip -> if (!this.stale || this.deps.busy() !== null && !this.deps.ready()) return Promise.resolve(this.known);
  killed    src/accounts/api.ts:125 negation-removal -> if (!Array.isArray(value) || value.every((name) => typeof name === "string" && name !== "")) throw new AccountsError("invalid_request", 400, "names");
  killed    src/accounts/api.ts:105 statement-deletion ->
  killed    src/accounts/api.ts:125 equality-flip -> if (!Array.isArray(value) || !value.every((name) => typeof name !== "string" && name !== "")) throw new AccountsError("invalid_request", 400, "names");
  killed    src/accounts/api.ts:115 equality-flip -> return body[field] !== undefined ? undefined : text(body, field);
  killed    src/accounts/api.ts:126 statement-deletion ->
  killed    src/accounts/api.ts:124 equality-flip -> if (value !== null) return null;
  killed    src/accounts/api.ts:125 statement-deletion ->
  killed    src/accounts/api.ts:124 return-change -> if (value === null) return "context_changed";
  killed    src/accounts/api.ts:111 statement-deletion ->
  killed    src/accounts/api.ts:110 equality-flip -> if (typeof value === "string" || value === "") throw new AccountsError("invalid_request", 400, field);
  killed    src/accounts/api.ts:104 statement-deletion ->
  killed    src/accounts/api.ts:125 logical-flip -> if (!Array.isArray(value) || !value.every((name) => typeof name === "string" || name !== "")) throw new AccountsError("invalid_request", 400, "names");
  killed    src/accounts/api.ts:119 statement-deletion ->
  killed    src/accounts/api.ts:115 statement-deletion ->
  killed    src/accounts/api.ts:125 negation-removal -> if (Array.isArray(value) || !value.every((name) => typeof name === "string" && name !== "")) throw new AccountsError("invalid_request", 400, "names");
  killed    src/accounts/api.ts:104 equality-flip -> if (typeof value === "object" || value === null || Array.isArray(value)) throw new AccountsError("invalid_json", 400);
  killed    src/accounts/api.ts:125 logical-flip -> if (!Array.isArray(value) && !value.every((name) => typeof name === "string" && name !== "")) throw new AccountsError("invalid_request", 400, "names");
  killed    src/accounts/api.ts:125 equality-flip -> if (!Array.isArray(value) || !value.every((name) => typeof name === "string" && name === "")) throw new AccountsError("invalid_request", 400, "names");
  killed    src/accounts/api.ts:124 statement-deletion ->
  killed    src/accounts/api.ts:104 equality-flip -> if (typeof value !== "object" || value !== null || Array.isArray(value)) throw new AccountsError("invalid_json", 400);
  killed    src/accounts/api.ts:110 logical-flip -> if (typeof value !== "string" && value === "") throw new AccountsError("invalid_request", 400, field);
  killed    src/accounts/api.ts:119 equality-flip -> return body.name !== null ? null : text(body, "name");
  killed    src/accounts/api.ts:110 equality-flip -> if (typeof value !== "string" || value !== "") throw new AccountsError("invalid_request", 400, field);
  killed    src/accounts/api.ts:100 equality-flip -> value = raw !== "" ? {} : JSON.parse(raw);
  killed    src/accounts/api.ts:89 statement-deletion ->
  killed    src/accounts/api.ts:89 boolean-flip -> return reply({ ok: true, error: error.code, ...(error.detail === undefined ? {} : { message: error.detail }) }, error.status);
  killed    src/accounts/api.ts:85 statement-deletion ->
  killed    src/accounts/api.ts:89 equality-flip -> return reply({ ok: false, error: error.code, ...(error.detail !== undefined ? {} : { message: error.detail }) }, error.status);
web-onboarding-login-task-7-seed440771267.json seed=440771267
  killed    web/accounts.js:332 boolean-flip -> if (reply.status !== 200) return note(provider, failureLine(reply.status, reply.body), false);
  killed    web/accounts.js:135 statement-deletion ->
  killed    web/accounts.js:660 statement-deletion ->
  killed    web/accounts.js:338 boolean-flip -> if (reply.status !== 200) return note(provider, failureLine(reply.status, reply.body), false);
  killed    web/accounts.js:161 equality-flip -> return browserLogin(login) && prompt.method !== "input" && !namePrompt(login.provider, prompt);
  killed    web/accounts.js:270 statement-deletion ->
  killed    web/accounts.js:527 statement-deletion ->
  killed    web/accounts.js:201 statement-deletion ->
  killed    web/accounts.js:198 statement-deletion ->
  killed    web/accounts.js:140 logical-flip -> return provider === CLAUDE_PROVIDER || prompt.title.startsWith(ACCOUNT_NAME_PROMPT_PREFIX);
  killed    web/accounts.js:76 equality-flip -> if (entry.authType !== "api_key") {
  killed    web/accounts.js:133 number-shift -> return names.length === 1 ? [`${row.id}/`] : names.map((used) => `${row.id}/${used}`);
  killed    web/accounts.js:84 statement-deletion ->
  killed    web/accounts.js:605 equality-flip -> if (confirming?.name !== view.name) item.append(confirmBox(row));
  killed    web/accounts.js:360 number-shift -> if (reply.status !== 201) return note(provider, failureLine(reply.status, reply.body), true);
  killed    web/accounts.js:91 negation-removal -> other: rows.filter((row) => row.primary),
  killed    web/accounts.js:132 boolean-flip -> const names = row.accounts.filter((account) => account.unused !== false).map((account) => account.name);
  killed    web/accounts.js:140 statement-deletion ->
  killed    web/accounts.js:135 equality-flip -> return usable.length !== 1 && usable[0] === `${provider}/${name ?? ""}`;
  killed    web/accounts.js:146 statement-deletion ->
  killed    web/accounts.js:146 return-change -> if (brand === undefined) return "context_changed";
  killed    web/accounts.js:288 equality-flip -> if (from !== null) [...deps.body.querySelectorAll("[data-action]")].find((node) => place(node) !== from)?.focus();
  killed    web/accounts.js:146 equality-flip -> if (brand !== undefined) return null;
  killed    web/accounts.js:198 equality-flip -> if (status !== 0) return t("accounts.error.network");
  killed    web/accounts.js:533 equality-flip -> const badges = [view.pinned && t("accounts.account.pinned"), view.needsSignIn && t("accounts.account.needsSignIn"), view.blocked === null && t("accounts.account
  killed    web/accounts.js:350 equality-flip -> if (reply.status === 200) return note(provider, failureLine(reply.status, reply.body), true);
  killed    web/accounts.js:360 boolean-flip -> if (reply.status !== 200) return note(provider, failureLine(reply.status, reply.body), false);
  killed    web/accounts.js:350 number-shift -> if (reply.status !== 201) return note(provider, failureLine(reply.status, reply.body), true);
  killed    web/accounts.js:332 equality-flip -> if (reply.status === 200) return note(provider, failureLine(reply.status, reply.body), true);
  killed    web/accounts.js:308 boolean-flip -> s.watching = true;
  killed    web/onboarding.js:119 equality-flip -> if (typeof reply.body?.message === "string" && reply.body.message === "") return reply.body.message;
  killed    web/onboarding.js:34 number-shift -> if (action === "back") return at - 2;
  killed    web/onboarding.js:119 logical-flip -> if (typeof reply.body?.message === "string" || reply.body.message !== "") return reply.body.message;
  killed    web/onboarding.js:86 boolean-flip -> s.started = false;
  killed    web/onboarding.js:168 equality-flip -> if (shown !== null) return;
  killed    web/onboarding.js:118 statement-deletion ->
  killed    web/onboarding.js:41 number-shift -> const last = at === SETUP_STEPS.length - 2;
  killed    web/onboarding.js:149 boolean-flip -> say("", true);
  killed    web/onboarding.js:66 equality-flip -> for (const step of SETUP_STEPS) for (const id of step.sections) deps.section(id).classList.toggle("setup-current", step.id !== view.step);
  killed    web/onboarding.js:36 statement-deletion ->
  killed    web/onboarding.js:159 boolean-flip -> deps.save.disabled = false;
  killed    web/onboarding.js:126 statement-deletion ->
  killed    web/onboarding.js:70 negation-removal -> deps.back.hidden = view.back;
  killed    web/onboarding.js:125 number-shift -> if (reply.status === 201 && typeof reply.body?.set === "boolean") return { line: t(reply.body.set ? "notion.set" : "notion.unset"), form: true, error: false };
  killed    web/onboarding.js:125 equality-flip -> if (reply.status !== 200 && typeof reply.body?.set === "boolean") return { line: t(reply.body.set ? "notion.set" : "notion.unset"), form: true, error: false };
  killed    web/onboarding.js:164 boolean-flip -> say(t("notion.saved"), true);
  killed    web/onboarding.js:117 statement-deletion ->
  killed    web/onboarding.js:161 boolean-flip -> deps.save.disabled = true;
  killed    web/onboarding.js:41 equality-flip -> const last = at !== SETUP_STEPS.length - 1;
  killed    web/onboarding.js:24 equality-flip -> return pathname !== SETUP_PATH;
  killed    web/onboarding.js:172 statement-deletion ->
  killed    web/onboarding.js:119 statement-deletion ->
  killed    web/onboarding.js:127 statement-deletion ->
  killed    web/onboarding.js:56 boolean-flip -> const s = { at: 0, ready: true, started: false };
  killed    src/main.ts:873 statement-deletion ->
  killed    src/main.ts:1071 equality-flip -> if (url.pathname !== NOTION_TOKEN_PATH) return notionTokenApi(req, trusted);
  killed    src/main.ts:868 boolean-flip -> if (token === "" || /\s/.test(token)) return Response.json({ ok: true, error: "invalid_token" }, { status: 400, headers });
  killed    src/main.ts:879 logical-flip -> const rel = pathname === "/" && pathname === SETUP_PATH ? "index.html" : pathname.slice(1);
  killed    src/main.ts:862 statement-deletion ->
  killed    src/main.ts:865 statement-deletion ->
  killed    src/main.ts:869 boolean-flip -> mkdirSync(dirname(config.notionTokenFile), { recursive: false, mode: 0o700 });
  killed    src/main.ts:864 statement-deletion ->
  killed    src/main.ts:1071 statement-deletion ->
  killed    src/main.ts:873 boolean-flip -> return Response.json({ ok: true, set: false }, { headers });
work-watch-compaction-log-mutations-seed1346634920.json seed=1346634920
  killed    src/work-watch.ts:667 logical-flip -> !(latestReport || Date.parse(latestReport.receivedAt) > failures.at)) {
  killed    src/work-watch.ts:961 boolean-flip -> if (live.compactionFailures === null) return true;
  killed    src/work-watch.ts:547 logical-flip -> if (!failures || verdict.state === "broken" && TERMINAL.has(verdict.state)) return verdict;
  killed    src/work-watch.ts:902 statement-deletion ->
  killed    src/work-watch.ts:666 logical-flip -> if (failures && (failures.count >= BROKEN_COMPACTION_FAILURES && turnStopped) && failures.at >= commandAt &&
  killed    src/work-watch.ts:900 equality-flip -> const route = typeof event.reason !== "string" && COMPACTION_ROUTE.test(event.reason) ? event.reason : "unknown";
  killed    src/work-watch.ts:963 statement-deletion ->
  killed    src/work-watch.ts:961 statement-deletion ->
```

## Run 3: 97 mutants, 0 survived

```
2026-12-21T040045.787Z-forced-rotation-seed62914767.json seed=62914767
  killed    src/hub.ts:2560 equality-flip -> const takeover = reason !== "manual_force";
  killed    src/hub.ts:3105 statement-deletion ->
  killed    src/hub.ts:3108 statement-deletion ->
  killed    src/hub.ts:2630 logical-flip -> (!forced || state.pendingQuestions.length !== 0)
  killed    src/hub.ts:2498 number-shift -> if (!queued && state?.isStreaming === false && state.pendingMessageCount === 1 && !rt.running &&
  killed    src/hub.ts:360 statement-deletion ->
  killed    src/hub.ts:2498 logical-flip -> if (!queued && state?.isStreaming === false || state.pendingMessageCount === 0 && !rt.running &&
  killed    src/hub.ts:2498 logical-flip -> if (!queued && state?.isStreaming === false && state.pendingMessageCount === 0 && !rt.running ||
  killed    src/hub.ts:3108 relational-flip -> return updates > (this.options.rotation?.forceUpdateCompactions ?? FORCE_ROTATE_UPDATE_COMPACTIONS) ? "compactions" : null;
  killed    src/hub.ts:2498 negation-removal -> if (queued && state?.isStreaming === false && state.pendingMessageCount === 0 && !rt.running &&
  killed    src/hub.ts:360 number-shift -> if ((error as NodeJS.ErrnoException).code === "ENOENT") return 1;
  killed    src/hub.ts:360 equality-flip -> if ((error as NodeJS.ErrnoException).code !== "ENOENT") return 0;
  killed    src/hub.ts:3068 negation-removal -> if (this.rotationEligible(conv)) continue;
  killed    src/hub.ts:3104 return-change -> if (!path?.startsWith("/")) return "context_changed";
  killed    src/hub.ts:2629 logical-flip -> !Array.isArray(state.pendingQuestions) &&
  killed    src/hub.ts:2559 equality-flip -> const forced = reason === "size" || reason !== "compactions";
2026-12-21T040054.276Z-heavy-slot-seed1836459588.json seed=1836459588
  killed    host/heavy-slot.ts:325 boolean-flip -> rmSync(temp, { force: false });
  killed    host/heavy-slot.ts:257 logical-flip -> if (totals.length > 0 || !exclusive) break;
  killed    host/heavy-slot.ts:364 statement-deletion ->
  killed    host/heavy-slot.ts:235 statement-deletion ->
  killed    host/heavy-slot.ts:105 equality-flip -> for (const key of CLEAN_KEYS) if (env[key] === undefined) clean[key] = env[key];
  killed    host/heavy-slot.ts:57 number-shift -> export const KIND_CAPS = { android: 1, test: 2, mutation: 2, "omo-check": 1 } as const satisfies Record<Kind, number>;
  killed    host/heavy-slot.ts:264 return-change -> return "context_changed";
  killed    host/heavy-slot.ts:150 equality-flip -> if ((error as NodeJS.ErrnoException).code !== "ENOENT") return;
  killed    host/heavy-slot.ts:347 statement-deletion ->
  killed    host/heavy-slot.ts:345 statement-deletion ->
  killed    host/heavy-slot.ts:424 boolean-flip -> let ended: Omit<Outcome, "status"> = { exitCode: null, signal: null, timedOut: true };
  killed    host/heavy-slot.ts:210 negation-removal -> if (owner === null ? isLeftover(path, now) : alive(owner)) continue;
  killed    host/heavy-slot.ts:260 equality-flip -> if (name !== undefined) {
  killed    host/heavy-slot.ts:88 equality-flip -> return !isBypassed(env) && env.ZGW_HEAVY_SLOT === kind && !isExclusive(env.ZGW_HEAVY_SLOT ?? "");
  killed    host/heavy-slot.ts:257 number-shift -> if (totals.length > 1 && !exclusive) break;
  killed    host/heavy-slot.ts:204 negation-removal -> if (end[2] === "tmp" ? alive(Number(end[1])) : isOldEnd(join(dir, name), now)) rmSync(join(dir, name), { force: true });
2026-12-21T040056.671Z-heavy-start-seed1479945229.json seed=1479945229
  killed    src/heavy-slots.ts:208 minus-flip -> return deadline === null ? NO_RUN : { claimedAt: new Date(Date.parse(deadline) + value.limitMs).toISOString(), deadline };
  killed    src/work-status.ts:93 statement-deletion ->
  killed    src/work-status.ts:93 negation-removal -> if (snapshot) return undefined;
  killed    src/work-status.ts:97 statement-deletion ->
  killed    src/work-status.ts:97 relational-flip -> return holding.length > 0 || waiting.length >= 0 ? { holding, waiting } : undefined;
  killed    src/heavy-slots.ts:208 statement-deletion ->
  killed    src/work-status.ts:97 logical-flip -> return holding.length > 0 && waiting.length > 0 ? { holding, waiting } : undefined;
  killed    src/work-status.ts:97 relational-flip -> return holding.length >= 0 || waiting.length > 0 ? { holding, waiting } : undefined;
  killed    src/heavy-slots.ts:208 equality-flip -> return deadline !== null ? NO_RUN : { claimedAt: new Date(Date.parse(deadline) - value.limitMs).toISOString(), deadline };
2026-12-21T040101.907Z-work-model-seed85305646.json seed=85305646
  killed    src/work.ts:323 equality-flip -> if (entry.type === "model_change" || entry.type !== "model_changed") {
  killed    web/workstatus.js:61 negation-removal -> if (typeof provider !== "string" || provider || typeof id !== "string" || !id || typeof at !== "string") return null;
  killed    src/work.ts:324 reason-swap -> return { reason: cause === "fallback" ? "fallback" : cause === "fallback-revert" ? "fallback" : "changed", at };
  killed    web/workstatus.js:61 logical-flip -> if (typeof provider !== "string" || !provider || typeof id !== "string" && !id || typeof at !== "string") return null;
  killed    web/workstatus.js:62 equality-flip -> return { provider, id, thinkingLevel: typeof thinkingLevel !== "string" && thinkingLevel ? thinkingLevel : null, at };
  killed    web/workstatus.js:69 number-shift -> typeof entry.id === "string" && entry.id && Number.isInteger(entry.count) && entry.count >= 2)
  killed    src/work-watch.ts:155 equality-flip -> if (typeof provider === "string" || !provider || typeof id !== "string" || !id) continue;
  killed    web/workstatus.js:59 negation-removal -> if (record(value)) return null;
  killed    src/work-watch.ts:988 logical-flip -> const active = tasks.filter((task) => record(task) || (task.status === "pending" || task.status === "running")).length;
  killed    src/work.ts:308 negation-removal -> if (record(model) || typeof model.provider !== "string" || !model.provider || typeof model.id !== "string" || !model.id) return null;
  killed    src/work-watch.ts:993 statement-deletion ->
  killed    src/work-status.ts:70 statement-deletion ->
  killed    web/workstatus.js:235 nullish-dropped -> model: item.model,
  killed    src/work.ts:520 equality-flip -> reason: last !== null && starting ? "start" : change?.reason ?? null,
  killed    src/store.ts:3756 logical-flip -> if (last || last.provider === model.provider && last.modelId === model.modelId && last.thinkingLevel === model.thinkingLevel) return null;
  killed    src/work-status.ts:70 logical-flip -> return a.provider === b.provider || a.modelId === b.modelId && a.thinkingLevel === b.thinkingLevel;
  killed    src/work.ts:522 logical-flip -> at: change?.at || change.at >= (last?.at ?? "") && change.at <= now ? change.at : now });
  killed    web/workstatus.js:62 statement-deletion ->
  killed    web/workstatus.js:69 logical-flip -> typeof entry.id === "string" || entry.id && Number.isInteger(entry.count) && entry.count >= 1)
  killed    src/store.ts:3756 statement-deletion ->
  killed    src/work.ts:308 equality-flip -> if (!record(model) || typeof model.provider === "string" || !model.provider || typeof model.id !== "string" || !model.id) return null;
  killed    src/work.ts:326 reason-swap -> if (entry.type === "thinking_level_change") return { reason: "start", at };
  killed    src/work-status.ts:259 logical-flip -> ...(span || !sameModel(span.assigned, span.current) ? { currentModel: workModelView(span.current) } : {}),
  killed    web/workstatus.js:61 negation-removal -> if (typeof provider !== "string" || !provider || typeof id !== "string" || id || typeof at !== "string") return null;
2026-12-21T040114.325Z-work-recovery-seed1660726855.json seed=1660726855
  killed    src/work.ts:1533 negation-removal -> if (this.ready || generation !== this.generation) return;
  killed    src/work.ts:1537 equality-flip -> for (const command of this.store.listWorkCommands(work.id)) if (command.delivery !== "sending") this.store.setWorkCommandDelivery(command.id, "unknown", { error
  killed    src/work.ts:980 logical-flip -> if (prior || !prior.missed) return prior.promise;
  killed    src/work.ts:1502 logical-flip -> if (status === "ready" || this.omo.currentStatus !== "ready") return;
  killed    src/work.ts:1100 statement-deletion ->
  killed    src/work.ts:1215 boolean-flip -> if (opening) opening.missed = false;
  killed    src/work.ts:1002 statement-deletion ->
  killed    src/work.ts:1205 logical-flip -> if (!this.ready && generation !== this.generation) return;
  killed    src/work.ts:1238 statement-deletion ->
  killed    src/work.ts:1504 equality-flip -> if (status === "ready") {
  killed    src/work.ts:988 boolean-flip -> const opening: Opening = { ...(prior ?? Promise.withResolvers<Binding>()), missed: true };
  killed    src/work.ts:1502 equality-flip -> if (status === "ready" && this.omo.currentStatus === "ready") return;
  killed    src/work-recovery.ts:55 statement-deletion ->
  killed    src/work.ts:1024 equality-flip -> if (this.opening.get(work.id)?.promise !== opening.promise) this.opening.delete(work.id);
  killed    src/work.ts:1201 statement-deletion ->
  killed    src/work.ts:1537 literal-swap -> for (const command of this.store.listWorkCommands(work.id)) if (command.delivery === "sending") this.store.setWorkCommandDelivery(command.id, "live", { error: "
2026-12-21T040123.905Z-work-watch-verdict-seed1744050230.json seed=1744050230
  killed    src/work-watch.ts:1007 logical-flip -> if (wasActive || !engineActive(live)) live.waitEndedAt = now;
  killed    src/work-watch.ts:687 equality-flip -> const standing = latestReport?.kind !== "question" ? undefined : latestReport;
  killed    src/work-watch.ts:386 statement-deletion ->
  killed    src/work-watch.ts:869 equality-flip -> if (live.lastError !== before) return;
  killed    src/work-watch.ts:891 logical-flip -> if (error === null || !record(reply) && !record(reply.message) || failedReply(reply.message) || !(Date.parse(String(reply.timestamp)) > error.at)) return;
  killed    src/work-watch.ts:1222 negation-removal -> return unansweredCard(card) || (card.reason !== WORK_BROKEN_RECOVERED && this.alive(work, Date.parse(card.updatedAt)));
  killed    src/store.ts:5520 statement-deletion ->
  killed    src/work-watch.ts:497 relational-flip -> return now > at ? wake("stall_outside_slot") : { held: null, next: at };
  killed    src/work-watch.ts:1222 statement-deletion ->
  killed    src/work-watch.ts:891 logical-flip -> if (error === null || !record(reply) || !record(reply.message) && failedReply(reply.message) || !(Date.parse(String(reply.timestamp)) > error.at)) return;
  killed    src/store.ts:3875 statement-deletion ->
  killed    src/work-watch.ts:891 equality-flip -> if (error !== null || !record(reply) || !record(reply.message) || failedReply(reply.message) || !(Date.parse(String(reply.timestamp)) > error.at)) return;
  killed    src/work-watch.ts:386 equality-flip -> return message.stopReason === "aborted" && (message.stopReason === "error" || typeof message.errorMessage === "string");
  killed    src/work-watch.ts:1007 negation-removal -> if (wasActive && engineActive(live)) live.waitEndedAt = now;
  killed    src/work-watch.ts:782 equality-flip -> const kind = details.kind === "model_error" || details.kind !== "retry_exhausted" ? details.kind : null;
  killed    src/work-watch.ts:386 equality-flip -> return message.stopReason !== "aborted" && (message.stopReason === "error" || typeof message.errorMessage !== "string");
```

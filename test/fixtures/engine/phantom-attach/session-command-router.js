import { VERSION } from "../../config.js";
import { subscriptionLimits } from "../../core/subscription-limits/limit-store.js";
import { detachConnection } from "./connection-detach.js";
import { interruptRequiredQuestionsForHostShutdown } from "../../core/extensions/builtin/ask-user/resume.js";
import { buildRpcSessionState } from "./connection-handler.js";
import { answerEffectFromTranscript } from "./effect-commands.js";
import { multiSessionHostCapabilities } from "./host-capabilities.js";
import { clearHandoverParkedSession, recordHandoverParkedSession, } from "./host-handover-parked.js";
import { parkedEntryFromProfile, parkedOpenCommand } from "./host-handover-parked-open.js";
import { answerWarm } from "./host-warm.js";
import { hostInstanceId, protocolIdentity } from "./protocol-identity.js";
import { sessionAutoTitleError, sessionBrowserEngineError, sessionContextError, sessionKindError, sessionPromptSurfaceError, sessionRetryFallbackError, } from "./rpc-input-validation.js";
import { RPC_ERROR_INVALID_LAUNCH_PROFILE, RPC_ERROR_INVALID_SESSION_CONTEXT, RPC_ERROR_INVALID_SESSION_KIND, RPC_ERROR_MISSING_SESSION_ID, RPC_ERROR_OPEN_FAILED, RPC_ERROR_OWNER_CHANGED, RPC_ERROR_SESSION_CLOSING, RPC_ERROR_UNKNOWN_SESSION, } from "./rpc-types.js";
import { runWithSessionAttribution } from "./session-attribution.js";
import { createRpcSessionBinding } from "./session-binding.js";
import { readDrainVerdicts } from "./session-drain.js";
import { dispatchSessionBinding, sessionHeldCheck } from "./session-held.js";
import { RpcSessionRegistryError } from "./session-registry.js";
import { releaseSession } from "./session-release.js";
import { selectSweepEvictions } from "./session-sweep.js";
import { unloadSession } from "./session-unload.js";
import { liveToolMediaScope, toolMediaPersister } from "./tool-media-store.js";
// zgw bug 69: set once the host received its stop signal (SIGTERM/SIGHUP); a close after that is the host stopping,
// not the user or the agent.
let hostStopping = false;
export function markHostStopping() {
    hostStopping = true;
}
/** How often a draining host re-checks whether the work it is waiting for has settled. */
const DRAIN_SWEEP_MS = 50;
function error(id, command, code, data) {
    // `errorData` carries what a client has to ACT on (who holds a path, when to retry); the
    // stable code stays the string every existing client already switches on.
    return {
        id,
        type: "response",
        command,
        success: false,
        error: code,
        ...(data && { errorCode: code, errorData: data }),
    };
}
/** Routes control messages and enforces a routing handle for every session command. */
export class SessionCommandRouter {
    constructor(registry, writer, defaults, createBinding = createRpcSessionBinding, connectionOptions = {}, idle) {
        this.bindings = new Map();
        /** Session handles opened by each connection, with one count per attachment. */
        this.sessionsByConnection = new Map();
        /** Opens currently awaiting runtime/binding setup, keyed by connection. */
        this.opensByConnection = new Map();
        /** Connections whose socket has already been detached. */
        this.releasedConnections = new Set();
        this.pendingCapabilities = new Map();
        this.finalizations = new Map();
        this.draining = false;
        this.handoffParks = 0;
        this.drainExitRequested = false;
        this.handoffClosed = new Set();
        this.activeRequests = new Map();
        /** Called after any request for that session settles; a release waits here for the others to finish. */
        this.requestSettledListeners = new Map();
        /** Halves the idle window while the host reports memory pressure; never refuses work. */
        this.memoryPressure = false;
        // Every connection hears an account's new limit windows, whichever session's request reported them.
        this.stopLimitBroadcast = subscriptionLimits.subscribe((limits) => writer.broadcastHostRecord({ type: "subscription_limits", ...limits }));
        this.registry = registry;
        this.writer = writer;
        this.defaults = defaults;
        this.createBinding = createBinding;
        this.connectionOptions = connectionOptions;
        this.idleNow = idle?.now ?? Date.now;
        this.idleEvictionMs = idle?.idleEvictionMs ?? Number.POSITIVE_INFINITY;
        this.emptyExitMs = idle?.emptyExitMs ?? Number.POSITIVE_INFINITY;
        this.onEmptyExit = idle?.onEmptyExit;
        this.onHandoffParked = idle?.onHandoffParked;
        this.handoverParkedDir = idle?.handoverParkedDir;
        this.canExitWhenEmpty = idle?.canExitWhenEmpty;
        if (Number.isFinite(this.idleEvictionMs) || Number.isFinite(this.emptyExitMs)) {
            // Unref'd: occupancy hygiene must never be the reason the event loop stays open.
            const tickMs = Math.max(20, Math.min(5_000, Math.min(this.idleEvictionMs, this.emptyExitMs) / 4));
            this.sweepTimer = setInterval(() => this.sweepIdleSessions(), tickMs);
            this.sweepTimer.unref?.();
        }
    }
    /** Live sessions the host holds, including ones opening or closing. */
    get sessionCount() {
        return this.registry.size;
    }
    /**
     * Installs the host's live memory view (senpi#1960): the main-thread heap and the kernel
     * registry's current listing. The view is read per listing, never cached, so a kernel that
     * crashed between samples is absent from the next row rather than repeated with a stale number.
     */
    setHostMemoryView(view) {
        this.hostMemoryView = view;
    }
    /** The row's heap split: zeros until the view is installed, and for a session holding no kernel. */
    sessionMemory(sessionId) {
        const view = this.hostMemoryView;
        if (view === undefined)
            return { main_heap_bytes: 0, kernel_heap_bytes: 0, kernel_count: 0 };
        const kernels = view.kernels().filter((kernel) => kernel.sessionId === sessionId);
        let kernelHeapBytes = 0;
        for (const kernel of kernels)
            kernelHeapBytes += kernel.liveBytes;
        return {
            main_heap_bytes: view.mainHeapBytes(),
            kernel_heap_bytes: kernelHeapBytes,
            kernel_count: kernels.length,
        };
    }
    /**
     * Park attached and detached sessions once turns and requests settle. Durable wake sources
     * resume on reopen, unlike active work. Repeated requests (including grace expiry) rescan
     * without announcing again or aborting a turn.
     */
    beginDrain() {
        this.draining = true;
        this.stopSweep();
        // Armed BEFORE the first pass, so a pass that fails is retried instead of ending the drain
        // (senpi#2285). Unref'd: a draining host must never be the reason the event loop stays open.
        if (this.drainTimer === undefined && !this.drainExitRequested) {
            this.drainTimer = setInterval(() => this.sweepDrain(), DRAIN_SWEEP_MS);
            this.drainTimer.unref?.();
        }
        this.sweepDrain();
    }
    /** One drain pass: park what has settled, and exit once the host holds nothing. */
    sweepDrain() {
        // An accepted open can still be constructing a runtime or binding.
        if (this.activeRequests.has(undefined))
            return;
        // A pass that failed as a whole is retried by the drain timer armed before it (senpi#2285).
        const verdicts = readDrainVerdicts(this.registry, (sessionId) => this.activeRequests.has(sessionId));
        if (!verdicts)
            return;
        for (const sessionId of verdicts.gone)
            this.parkForHandoff(sessionId, "session_dir_removed");
        for (const sessionId of verdicts.park)
            this.parkForHandoff(sessionId, "handoff_parked");
        if (this.registry.size > 0 || this.handoffParks > 0 || this.finalizations.size > 0)
            return;
        if (this.drainTimer !== undefined) {
            clearInterval(this.drainTimer);
            this.drainTimer = undefined;
        }
        this.stopSweep();
        if (this.drainExitRequested)
            return;
        this.drainExitRequested = true;
        this.onEmptyExit?.();
    }
    parkForHandoff(sessionId, reason) {
        this.handoffClosed.add(sessionId);
        this.handoffParks++;
        void this.evictIdleSession(sessionId, reason)
            .catch((cause) => {
            process.stderr.write(`senpi rpc handoff park ${sessionId} failed: ${String(cause)}\n`);
        })
            .finally(() => {
            this.handoffParks--;
            this.sweepDrain();
        });
    }
    /**
     * Raised by the host's memory sampler. Under pressure idle sessions are parked at
     * HALF the configured window, which returns their memory to the process sooner.
     * Deliberately the only lever: the host never refuses or kills a session for memory.
     */
    setMemoryPressure(pressure) {
        this.memoryPressure = pressure;
    }
    /**
     * Every routed command runs inside its session's attribution scope, so a stall the
     * loop-lag watchdog observes right after this dispatch can name the session that
     * caused it - and anything the command starts inherits the attribution.
     */
    handle(command) {
        const sessionId = "sessionId" in command ? command.sessionId : undefined;
        // A parked handle is answered by its terminal record and connection close, never unknown_session.
        if (this.draining && sessionId !== undefined && this.handoffClosed.has(sessionId))
            return Promise.resolve(undefined);
        if (this.draining && command.type === "open_session")
            return Promise.resolve(error(command.id, command.type, "host_draining"));
        // A warm holds no session and no path, so it stays out of the accounting a drain waits on (senpi#2314).
        if (command.type === "warm")
            return answerWarm(command, {
                draining: this.draining,
                warm: this.registry.warm,
                cwd: this.defaults.cwd,
                hostContext: this.defaults.hostContext,
            });
        this.activeRequests.set(sessionId, (this.activeRequests.get(sessionId) ?? 0) + 1);
        return runWithSessionAttribution({ sessionId }, () => this.dispatch(command)).finally(() => {
            const remaining = (this.activeRequests.get(sessionId) ?? 1) - 1;
            if (remaining > 0)
                this.activeRequests.set(sessionId, remaining);
            else
                this.activeRequests.delete(sessionId);
            if (sessionId !== undefined)
                for (const listener of this.requestSettledListeners.get(sessionId) ?? [])
                    listener();
            if (this.draining)
                this.sweepDrain();
        });
    }
    async dispatch(command) {
        if (command.type === "get_protocol_info") {
            const capabilities = multiSessionHostCapabilities({
                warm: this.registry.warm !== undefined,
                negotiated: this.connectionOptions?.capabilities ?? [],
            });
            return {
                id: command.id,
                type: "response",
                command: "get_protocol_info",
                success: true,
                data: {
                    protocolVersion: 1,
                    serverVersion: VERSION,
                    capabilities,
                    mode: "multi",
                    ...protocolIdentity(),
                    memory_pressure: this.memoryPressure,
                },
            };
        }
        if (command.type === "get_subscription_limits") {
            return {
                id: command.id,
                type: "response",
                command: "get_subscription_limits",
                success: true,
                data: { accounts: subscriptionLimits.snapshot() },
            };
        }
        if (command.type === "list_sessions") {
            // Worker sessions are machine-driven work: a client sees them only by asking, and
            // the opaque context blob travels only on that listing, never to every connection.
            const rows = this.registry.list();
            const withMemory = rows.map((row) => ({ ...row, memory: this.sessionMemory(row.sessionId) }));
            const sessions = command.include_workers === true
                ? withMemory
                : withMemory.filter((row) => row.kind !== "worker").map(({ context: _context, ...row }) => row);
            return {
                id: command.id,
                type: "response",
                command: "list_sessions",
                success: true,
                data: { sessions },
            };
        }
        if (command.type === "detach_connection")
            return detachConnection(command, this.writer.currentConnection(), (id) => this.releaseConnection(id));
        if (command.type === "open_session")
            return this.openWithBarrier(command);
        if (command.type === "close_session")
            return this.close(command);
        if (command.type === "release_session")
            return releaseSession({
                draining: () => this.draining,
                hostInstance: this.defaults.hostContext?.host_instance,
                lookup: (sessionId) => this.registry.getForCommand(sessionId, "release_session"),
                code: (cause) => this.code(cause),
                // The release is itself one of the session's in-flight requests.
                otherRequests: (sessionId) => Math.max(0, (this.activeRequests.get(sessionId) ?? 1) - 1),
                otherRequestsSettled: (sessionId) => this.otherRequestsSettled(sessionId),
                pendingPrompts: (sessionId) => this.bindings.get(sessionId)?.pendingPrompts?.() ?? [],
                tearDown: (sessionId, sessionPath) => this.tearDownReleased(sessionId, sessionPath),
            }, command);
        if (command.type === "unload_session") {
            const caller = this.writer.currentConnection();
            return unloadSession({
                draining: () => this.draining,
                by: { connectionId: caller ?? "host" },
                lookup: (sessionId) => this.registry.getForCommand(sessionId, "unload_session"),
                code: (cause) => this.code(cause),
                // The unload is itself one of the session's in-flight requests.
                otherRequests: (sessionId) => Math.max(0, (this.activeRequests.get(sessionId) ?? 1) - 1),
                otherRequestsSettled: (sessionId) => this.otherRequestsSettled(sessionId),
                pendingPrompts: (sessionId) => this.bindings.get(sessionId)?.pendingPrompts?.() ?? [],
                otherAttachments: (sessionId) => {
                    const attachments = Math.max(0, this.registry.peek(sessionId)?.attachments ?? 0);
                    const own = caller !== undefined && this.sessionsByConnection.get(caller)?.has(sessionId) === true;
                    return own ? Math.max(0, attachments - 1) : attachments;
                },
                openChildSessions: (durableSessionId) => this.registry
                    .list()
                    .filter((row) => row.durableSessionId !== durableSessionId &&
                    (row.context?.parent_session_id === durableSessionId ||
                        row.context?.root_session_id === durableSessionId)).length,
                tearDown: (sessionId, sessionPath) => this.tearDownUnloaded(sessionId, sessionPath),
            }, command);
        }
        if (command.type === "set_client_info" && !command.sessionId) {
            const connection = this.writer.currentConnection();
            if (connection !== undefined) {
                this.pendingCapabilities.set(connection, command.capabilities ?? []);
                this.writer.setConnectionCapabilities(connection, command.capabilities ?? []);
            }
            return { id: command.id, type: "response", command: "set_client_info", success: true };
        }
        // A receipt of a session this host has not loaded is read from its transcript, never by loading it.
        if (command.type === "get_effect_status" && !command.sessionId && command.sessionPath !== undefined)
            return answerEffectFromTranscript(command.id, command.sessionPath, command.effectId);
        if (!command.sessionId)
            return error(command.id, command.type, RPC_ERROR_MISSING_SESSION_ID);
        const sessionId = command.sessionId;
        try {
            const entry = this.registry.getForCommand(sessionId, command.type);
            await dispatchSessionBinding(command, entry, this.bindings.get(sessionId), () => this.acknowledgePrompt(command.id, sessionId), (observedStarts) => this.registry.holderPids?.(observedStarts) ?? Promise.resolve([]));
            return undefined;
        }
        catch (cause) {
            return error(command.id, command.type, this.code(cause), this.detail(cause));
        }
    }
    async dispose() {
        this.stopLimitBroadcast();
        this.drainExitRequested = true;
        this.stopSweep();
        if (this.drainTimer !== undefined)
            clearInterval(this.drainTimer);
        await Promise.all([...this.bindings.entries()].map(async ([sessionId, binding]) => {
            const claim = this.tryClaimClose(sessionId, { drainAttachments: true });
            if (!claim)
                return;
            if (claim.finalizer) {
                await this.finalizeClose(sessionId, binding, () => this.writer.closeSession(sessionId, { type: "response", command: "close_session", success: true, data: {} }, "host_shutdown"));
            }
            else
                await this.finalizations.get(sessionId)?.promise;
            this.writer.forgetSession(sessionId);
        }));
        this.bindings.clear();
    }
    /**
     * One occupancy sweep. Evicts what `selectSweepEvictions` decides: open sessions idle
     * longer than idleEvictionMs, and unattached sessions whose transcript directory is
     * gone. While the host reports memory pressure the window is HALVED, so an
     * idle session's memory returns to the process sooner. Fires onEmptyExit once the
     * registry has STAYED empty for emptyExitMs with the exit permitted; any live session
     * or connected client resets that window. Runs on an unref'd interval and is safe to
     * call directly.
     */
    sweepIdleSessions() {
        const now = this.idleNow();
        const idleEvictionMs = this.memoryPressure ? this.idleEvictionMs / 2 : this.idleEvictionMs;
        const verdicts = selectSweepEvictions(this.registry, now, idleEvictionMs, (sessionId) => this.activeRequests.has(sessionId) || (this.bindings.get(sessionId)?.pendingPrompts?.().length ?? 0) > 0);
        for (const sessionId of verdicts.orphaned)
            void this.evictIdleSession(sessionId, "session_dir_removed");
        for (const sessionId of verdicts.idle)
            void this.evictIdleSession(sessionId);
        if (Number.isFinite(this.emptyExitMs)) {
            if (this.registry.size === 0 && (this.canExitWhenEmpty?.() ?? true)) {
                if (this.emptySince === undefined)
                    this.emptySince = now;
                else if (now - this.emptySince >= this.emptyExitMs) {
                    this.stopSweep();
                    this.onEmptyExit?.();
                }
            }
            else {
                this.emptySince = undefined;
            }
        }
    }
    /**
     * Idle-session eviction: the same refcounted close sequence as an explicit
     * close_session, draining every attachment because eviction ends the shared
     * session, not one client's claim. Races with concurrent lifecycle paths are
     * tolerated the same way releaseOwnedSession tolerates them.
     *
     * Evicting a RETAINED session is a PARK, not a close: that session was opened to
     * outlive its clients, so the terminal record names the file it reopens by
     * (`session_parked`) instead of reporting a close nobody requested. The teardown
     * itself is identical - retention never outlives the idle window.
     */
    async evictIdleSession(sessionId, reason) {
        // Read before the claim: the entry is gone once the teardown completes, and a park
        // record without the session's path would not be actionable (so a retained session
        // with no file to reopen by ends as an ordinary close).
        const retained = this.registry.peek(sessionId);
        const parkedPath = retained?.retainOnDisconnect === true || reason === "handoff_parked" ? retained?.sessionPath : undefined;
        // A drain releases every session's connections the same way, parked or gone (senpi#2285).
        const handoff = reason === "handoff_parked" || (reason === "session_dir_removed" && this.draining);
        const owners = handoff
            ? [...this.sessionsByConnection].filter(([, owned]) => owned.has(sessionId)).map(([connection]) => connection)
            : [];
        // A failed claim means an explicit close raced us and owns the entry now; nothing is recorded,
        // or a closed session would come back on the next host start (MEDIUM-1, senpi#3282 review).
        const claim = this.tryClaimClose(sessionId, { drainAttachments: true });
        if (!claim)
            return;
        // A retain_on_disconnect session survives EVERY generation: park it to disk AND into the
        // handover record, whether the park came from the handoff drain or the idle sweep, so the
        // successor reopens it. Recorded only after the claim wins, and only when the teardown parks
        // (parkedPath set) - never for an explicit close. The write is awaited before the drain
        // proceeds, or the generation can hand over and exit before it lands and the park is lost.
        if (this.handoverParkedDir !== undefined &&
            parkedPath !== undefined &&
            retained?.retainOnDisconnect === true &&
            retained.sessionPath !== undefined) {
            await recordHandoverParkedSession(this.handoverParkedDir, parkedEntryFromProfile({
                sessionPath: retained.sessionPath,
                ...(retained.durableSessionId !== undefined ? { durableSessionId: retained.durableSessionId } : {}),
            }, retained.profile, Object.keys(this.defaults.hostContext ?? {}))).catch((cause) => {
                process.stderr.write(`senpi rpc handover park record ${sessionId} failed: ${String(cause)}\n`);
            });
        }
        const binding = this.bindings.get(sessionId);
        binding?.cancelPendingExtensionUiRequests?.();
        if (!handoff)
            this.forgetSessionOwnership(sessionId);
        if (claim.finalizer) {
            await this.finalizeClose(sessionId, binding, () => 
            // A drain names ITS reason on the close record. An idle sweep of a RETAINED
            // session parks instead: the file reopens by path. Anything else is a close.
            parkedPath !== undefined && reason === undefined
                ? this.writer.parkSession(sessionId, parkedPath, "idle")
                : this.writer.closeSession(sessionId, { type: "response", command: "close_session", success: true, data: {} }, reason ?? "idle_evicted", reason === "handoff_parked" ? parkedPath : undefined));
        }
        else {
            await this.finalizations.get(sessionId)?.promise;
        }
        if (handoff) {
            this.forgetSessionOwnership(sessionId);
            await this.onHandoffParked?.(owners.filter((connection) => !this.sessionsByConnection.has(connection)));
        }
        // The runtime is disposed and routing handles are unique per process
        // epoch, so nothing can emit under this id again: drop the writer's
        // per-session bookkeeping instead of retaining it for the host's life.
        this.writer.forgetSession(sessionId);
    }
    /** Resolves once the only request in flight for `sessionId` is the caller's own. */
    otherRequestsSettled(sessionId) {
        return new Promise((resolve) => {
            const listeners = this.requestSettledListeners.get(sessionId) ?? new Set();
            const check = () => {
                if ((this.activeRequests.get(sessionId) ?? 0) > 1)
                    return;
                listeners.delete(check);
                if (listeners.size === 0)
                    this.requestSettledListeners.delete(sessionId);
                resolve();
            };
            listeners.add(check);
            this.requestSettledListeners.set(sessionId, listeners);
            check();
        });
    }
    /**
     * The park teardown of `evictIdleSession`, claimed synchronously and sealed as released: every
     * attachment is drained, the runtime disposed and the path reservation freed before this resolves.
     */
    async tearDownReleased(sessionId, sessionPath) {
        const claim = this.tryClaimClose(sessionId, { drainAttachments: true });
        if (!claim)
            return false;
        const binding = this.bindings.get(sessionId);
        binding?.cancelPendingExtensionUiRequests?.();
        this.forgetSessionOwnership(sessionId);
        if (claim.finalizer)
            await this.finalizeClose(sessionId, binding, () => this.writer.releaseSession(sessionId, sessionPath));
        else
            await this.finalizations.get(sessionId)?.promise;
        this.writer.forgetSession(sessionId);
        return true;
    }
    /** The idle park on request: every attachment drained, sealed `session_parked { reason: "unloaded" }`. */
    async tearDownUnloaded(sessionId, sessionPath) {
        const claim = this.tryClaimClose(sessionId, { drainAttachments: true });
        if (!claim)
            return false;
        const binding = this.bindings.get(sessionId);
        binding?.cancelPendingExtensionUiRequests?.();
        this.forgetSessionOwnership(sessionId);
        if (claim.finalizer)
            await this.finalizeClose(sessionId, binding, () => this.writer.parkSession(sessionId, sessionPath, "unloaded"));
        else
            await this.finalizations.get(sessionId)?.promise;
        this.writer.forgetSession(sessionId);
        return true;
    }
    /** Drops per-connection records for a handle the host closed on its own. */
    forgetSessionOwnership(sessionId) {
        for (const [connection, owned] of this.sessionsByConnection) {
            owned.delete(sessionId);
            if (owned.size === 0)
                this.sessionsByConnection.delete(connection);
        }
    }
    stopSweep() {
        if (this.sweepTimer === undefined)
            return;
        clearInterval(this.sweepTimer);
        this.sweepTimer = undefined;
    }
    acknowledgePrompt(id, sessionId) {
        const connection = this.writer.currentConnection();
        if (id === undefined || connection === undefined)
            return;
        const inFlight = Math.max(0, (this.activeRequests.get(sessionId) ?? 1) - 1);
        this.writer.sendOpenQueued(connection, {
            type: "queued",
            for_request: id,
            position: inFlight + 1,
            in_flight: inFlight,
        });
    }
    openWithBarrier(command) {
        const owner = this.writer.currentConnection();
        if (owner === undefined)
            return this.open(command);
        let resolveBarrier;
        const barrier = new Promise((resolve) => {
            resolveBarrier = resolve;
        });
        const opens = this.opensByConnection.get(owner) ?? new Set();
        // Every open already accepted anywhere on this host, not just on this connection: the
        // in-process runtime serves them on ONE loop, so the wait this caller faces is the total.
        let inFlight = 0;
        for (const pending of this.opensByConnection.values())
            inFlight += pending.size;
        opens.add(barrier);
        this.opensByConnection.set(owner, opens);
        // Before the open reaches the loop: a client that later hits its deadline can then say
        // where it was queued instead of reporting a bare timeout (senpi#1844).
        if (command.id !== undefined)
            this.writer.sendOpenQueued(owner, {
                type: "queued",
                for_request: command.id,
                position: inFlight + 1,
                in_flight: inFlight,
            });
        const opened = this.open(command, owner);
        // A manual reopen-by-path supersedes the handover auto-reopen for that session: clear its
        // record entry, or a later generation would reopen a second copy (MEDIUM-1, senpi#3282 review).
        // Cleared only after the open SUCCEEDS (MEDIUM-A): if the open fails - a session_path_in_use
        // during a handover, or a bad profile - the entry must stay so a later generation can still
        // reopen the session. open() resolves `undefined` on success (the response is written through
        // the writer) and an RpcResponse only on failure, so success is `response === undefined`.
        if (command.sessionPath !== undefined && this.handoverParkedDir !== undefined) {
            const dir = this.handoverParkedDir;
            const sessionPath = command.sessionPath;
            void opened.then((response) => {
                if (response === undefined)
                    void clearHandoverParkedSession(dir, sessionPath).catch(() => { });
            }, () => {
                // A rejection means the open failed before producing a response; the entry stays.
            });
        }
        return opened.finally(() => {
            resolveBarrier();
            opens.delete(barrier);
            if (opens.size === 0)
                this.opensByConnection.delete(owner);
        });
    }
    /**
     * zgw (bug 151): whether the session's clients advertised a capability, read when it is needed. A binding keeps the
     * capabilities of the connection that opened it, and a handoff reopen has none. Attached live connections decide;
     * with none attached, any live connection that advertised it does, since a question frame is replayed on attach.
     */
    sessionAdvertises(sessionId, capability) {
        let attached = false;
        for (const [connection, sessions] of this.sessionsByConnection) {
            if (!sessions.has(sessionId) || this.releasedConnections.has(connection))
                continue;
            attached = true;
            if (this.pendingCapabilities.get(connection)?.includes(capability))
                return true;
        }
        if (attached)
            return false;
        for (const [connection, capabilities] of this.pendingCapabilities)
            if (!this.releasedConnections.has(connection) && this.writer.hasRegisteredConnectionCapabilities(connection) && capabilities.includes(capability))
                return true;
        return false;
    }
    /**
     * The successor's reopen of a handoff-parked session: the same open as an `open_session`, with no
     * requesting connection and nothing to reply to (senpi#3368). Resolves `undefined` on success and
     * the failure response otherwise, exactly as an open does.
     */
    reopenParked(entry) {
        return this.open(parkedOpenCommand(entry), undefined, { reply: false, defaults: false });
    }
    async open(command, owner, options) {
        // A parked session's reopen replays what its park recorded; a field it left empty stays empty
        // rather than taking THIS host's default (senpi#3376 review).
        const defaults = options?.defaults === false ? undefined : this.defaults;
        const instanceId = this.defaults.hostContext?.host_instance ?? hostInstanceId();
        if (command.expectedHostInstance !== undefined) {
            if (typeof command.expectedHostInstance !== "string" || command.expectedHostInstance.trim() === "")
                return error(command.id, "open_session", `${RPC_ERROR_INVALID_LAUNCH_PROFILE}: expectedHostInstance must be a non-empty string`, {
                    reason: "invalid_expected_host_instance",
                    action: "supply_host_instance",
                });
            if (command.expectedHostInstance !== instanceId)
                return error(command.id, "open_session", RPC_ERROR_OWNER_CHANGED, {
                    reason: "host_instance_mismatch",
                    action: "rediscover_holder",
                    expectedHostInstance: command.expectedHostInstance,
                    hostInstance: instanceId,
                });
        }
        // The opaque per-session inputs are parsed HERE, at the wire boundary, so the
        // registry, the runtime and the extensions downstream receive values already
        // proven to satisfy every documented cap.
        const kindError = sessionKindError(command.kind);
        if (kindError)
            return error(command.id, "open_session", `${RPC_ERROR_INVALID_SESSION_KIND}: ${kindError}`);
        const contextError = sessionContextError(command.context);
        if (contextError)
            return error(command.id, "open_session", `${RPC_ERROR_INVALID_SESSION_CONTEXT}: ${contextError}`);
        const autoTitleError = sessionAutoTitleError(command.auto_title);
        if (autoTitleError)
            return error(command.id, "open_session", `${RPC_ERROR_INVALID_LAUNCH_PROFILE}: ${autoTitleError}`);
        const promptSurfaceError = sessionPromptSurfaceError(command.promptSurface);
        if (promptSurfaceError)
            return error(command.id, "open_session", `${RPC_ERROR_INVALID_LAUNCH_PROFILE}: ${promptSurfaceError}`);
        const browserEngineError = sessionBrowserEngineError(command.browserEngine);
        if (browserEngineError)
            return error(command.id, "open_session", `${RPC_ERROR_INVALID_LAUNCH_PROFILE}: ${browserEngineError}`);
        if (!command.provider !== !command.modelId)
            return error(command.id, "open_session", `${RPC_ERROR_INVALID_LAUNCH_PROFILE}: provider and modelId must be given together`);
        const retryFallbackError = sessionRetryFallbackError(command.retryFallback);
        if (retryFallbackError)
            return error(command.id, "open_session", `${RPC_ERROR_INVALID_LAUNCH_PROFILE}: ${retryFallbackError}`);
        let opened;
        const assertSessionNotHeld = sessionHeldCheck((observedStarts) => this.registry.holderPids?.(observedStarts) ?? Promise.resolve([]));
        try {
            await assertSessionNotHeld(command.sessionPath);
            opened = await this.registry.openSession({
                cwd: command.cwd ?? this.defaults.cwd,
                sessionPath: command.sessionPath,
                holderEndpoint: {
                    host_instance: instanceId,
                    ...(this.defaults.hostContext?.host_socket === undefined
                        ? {}
                        : { host_socket: this.defaults.hostContext.host_socket }),
                },
                permissionPreset: command.permissionPreset ?? defaults?.permissionPreset,
                creationModel: command.provider && command.modelId
                    ? { provider: command.provider, modelId: command.modelId }
                    : defaults?.creationModel,
                initialThinkingLevel: command.thinkingLevel ?? defaults?.initialThinkingLevel,
                sessionKind: command.kind,
                sessionContext: this.defaults.hostContext
                    ? { ...command.context, ...this.defaults.hostContext }
                    : command.context,
                ...(command.durableSessionId !== undefined ? { durableSessionId: command.durableSessionId } : {}),
                ...(typeof command.auto_title === "boolean" ? { autoTitle: command.auto_title } : {}),
                ...(command.promptSurface !== undefined ? { promptSurface: command.promptSurface } : {}),
                ...(command.browserEngine !== undefined ? { browserEngine: command.browserEngine } : {}),
                ...(command.retryFallback !== undefined ? { retryFallback: command.retryFallback } : {}),
            }, 
            // Host lifecycle policy, deliberately outside the immutable launch profile.
            {
                retainOnDisconnect: command.retain_on_disconnect === true,
                attachOnly: command.expectedHostInstance !== undefined,
            });
            const openedSession = opened;
            const entry = this.registry.getForCommand(openedSession.sessionId, "open_session");
            const state = entry.worker?.snapshot?.state;
            // The runtime has now published its own lease. Recheck before attaching or replying,
            // so an opener racing the initial lookup is rolled back rather than admitted.
            await assertSessionNotHeld(entry.runtime?.session.sessionFile ?? state?.sessionFile ?? entry.sessionPath, entry.runtime?.session.sessionId ?? state?.sessionId ?? entry.durableSessionId);
            this.writer.setSessionKind(openedSession.sessionId, entry.kind);
            this.writer.setSessionMedia(openedSession.sessionId, toolMediaPersister(() => liveToolMediaScope(entry)));
            if (owner !== undefined) {
                if (!this.writer.hasRegisteredConnectionCapabilities(owner))
                    this.writer.setConnectionCapabilities(owner, this.pendingCapabilities.get(owner) ?? this.connectionOptions?.capabilities ?? []);
                this.writer.attachConnectionToSession(owner, openedSession.sessionId);
            }
            // A client that dies without close_session (terminal closed, SIGKILL, dropped
            // SSH) still holds this handle's attachment and its path reservation. Remember
            // which connection owns it so releaseConnection() can close exactly that.
            if (owner !== undefined) {
                const owned = this.sessionsByConnection.get(owner) ?? new Map();
                owned.set(openedSession.sessionId, (owned.get(openedSession.sessionId) ?? 0) + 1);
                this.sessionsByConnection.set(owner, owned);
            }
            if (!this.bindings.has(openedSession.sessionId)) {
                this.bindings.set(openedSession.sessionId, await this.createBinding(openedSession.sessionId, entry, this.writer, () => void this.close({ type: "close_session", sessionId: openedSession.sessionId }), {
                    ...this.connectionOptions,
                    capabilities: owner !== undefined
                        ? (this.pendingCapabilities.get(owner) ?? this.connectionOptions?.capabilities ?? [])
                        : this.connectionOptions?.capabilities,
                    clientInfo: {
                        setCapabilities: (connectionId, capabilities) => {
                            if (connectionId !== undefined) {
                                this.writer.setConnectionCapabilities(connectionId, capabilities);
                                this.pendingCapabilities.set(connectionId, [...capabilities]);
                            }
                        },
                        connectionId: () => this.writer.currentConnection(),
                        sessionHasCapability: (capability) => this.sessionAdvertises(openedSession.sessionId, capability),
                    },
                }));
                if (entry.worker)
                    entry.worker.bindingReady = true;
                // Wake the drain sweep the moment a session settles, so a handoff parks it
                // without waiting for the next timer tick. Both hooks are OPTIONAL: an
                // embedder's runtime and the suite's fakes implement the session surface
                // they need and nothing more, and an open must never fail because a
                // settle notification is unavailable - the periodic sweep still parks it.
                const settled = () => {
                    if (this.draining)
                        queueMicrotask(() => this.sweepDrain());
                };
                if (typeof entry.worker?.subscribeSettled === "function")
                    entry.worker.subscribeSettled(settled);
                else if (typeof entry.runtime?.session.subscribe === "function")
                    entry.runtime.session.subscribe((event) => {
                        if (event.type === "agent_settled" || event.type === "agent_idle")
                            settled();
                    });
                if (entry.worker)
                    void entry.worker.exited.then(async () => {
                        await this.finalizations.get(openedSession.sessionId)?.promise;
                        this.bindings.delete(openedSession.sessionId);
                        this.forgetSessionOwnership(openedSession.sessionId);
                        this.writer.forgetSession(openedSession.sessionId);
                    });
            }
            if (!this.draining && owner !== undefined && this.releasedConnections.has(owner)) {
                this.releaseOwnerAttachment(owner, openedSession.sessionId);
                await this.releaseOwnedSession(openedSession.sessionId);
            }
            const replyState = entry.worker?.snapshot?.state ?? (entry.runtime ? buildRpcSessionState(entry.runtime.session) : undefined);
            if (!replyState)
                throw new Error("Session state was not created");
            if (options?.reply !== false)
                this.writer.enqueue(opened.sessionId, {
                    id: command.id,
                    type: "response",
                    command: "open_session",
                    success: true,
                    data: {
                        sessionId: opened.sessionId,
                        state: replyState,
                        ...(opened.attached ? { attached: true } : {}),
                    },
                });
            return undefined;
        }
        catch (cause) {
            if (opened) {
                try {
                    if (opened.attached)
                        await this.releaseOwnedSession(opened.sessionId);
                    else
                        await this.registry.close(opened.sessionId);
                }
                catch {
                    /* The open rollback has already removed the entry. */
                }
            }
            return error(command.id, "open_session", this.code(cause), this.detail(cause));
        }
    }
    /**
     * Releases every session a dropped connection still owned. Each handle goes through
     * the same refcounted close as an explicit close_session, so a session another
     * connection is still attached to keeps running and only the last owner tears it down.
     * Resolves to the sessions whose attachment is still counted: the ones that release when
     * their running turn settles, or every owned one while the host drains.
     */
    async releaseConnection(connectionId) {
        this.releasedConnections.add(connectionId);
        this.writer.clearConnectionCapabilities(connectionId);
        for (const sessionId of this.sessionsByConnection.get(connectionId)?.keys() ?? [])
            this.writer.detachConnectionFromSession(connectionId, sessionId);
        const opens = this.opensByConnection.get(connectionId);
        const owned = this.sessionsByConnection.get(connectionId);
        this.sessionsByConnection.delete(connectionId);
        if (this.draining) {
            // Drain owns teardown now, even when a client reacts to the announcement early.
            // Its attachment-draining claim releases these counts once work settles.
            if (opens)
                await Promise.all([...opens]);
            this.releasedConnections.delete(connectionId);
            return [...(owned?.keys() ?? [])];
        }
        if (owned === undefined) {
            if (opens)
                await Promise.all([...opens]);
            this.releasedConnections.delete(connectionId);
            return [];
        }
        const deferred = new Set();
        await Promise.all([...owned].map(async ([sessionId, count]) => {
            for (let attachment = 0; attachment < count; attachment++) {
                // Headless completion contract: a turn survives its client's death and
                // runs to settlement (the host lifecycle keeps the process alive on
                // active turns even with zero connections). Releasing mid-turn aborts
                // the run and seals the session before agent_settled reaches the
                // lifecycle observer, leaking the busy counter so the host never
                // idle-exits. Defer - never skip - the release until the turn settles,
                // so the dropped owner's reservation still frees afterwards.
                //
                // A retained session is never closed by a drop, so it has nothing to defer:
                // release the attachment now - the client is already gone and must not keep
                // counting - and let the turn run to settlement on its own.
                //
                // Only the release that would end the session can abort its turn. While another
                // attachment remains, this one goes now, so the session stops counting the client
                // the moment it leaves (senpi#3238).
                const live = this.registry.peek(sessionId);
                const endsSession = live?.retainOnDisconnect !== true && (live?.attachments ?? 0) <= 1;
                const session = live?.state === "open" ? live.runtime?.session : undefined;
                if (endsSession && live?.state === "open" && live.worker?.snapshot?.streaming) {
                    deferred.add(sessionId);
                    const unsubscribe = live.worker.subscribeSettled(() => {
                        unsubscribe();
                        void this.releaseOwnedSession(sessionId).catch((cause) => {
                            process.stderr.write(`senpi rpc deferred worker release ${sessionId} failed: ${String(cause)}\n`);
                        });
                    });
                    continue;
                }
                if (endsSession && session?.isStreaming) {
                    deferred.add(sessionId);
                    let released = false;
                    const unsubscribe = session.subscribe((event) => {
                        if (event.type !== "agent_settled" && event.type !== "agent_idle")
                            return;
                        if (released)
                            return;
                        released = true;
                        unsubscribe();
                        void this.releaseOwnedSession(sessionId).catch((cause) => {
                            process.stderr.write(`senpi rpc deferred release for session ${sessionId} failed: ${String(cause)}\n`);
                        });
                    });
                    continue;
                }
                await this.releaseOwnedSession(sessionId);
            }
        }));
        if (opens)
            await Promise.all([...opens]);
        this.releasedConnections.delete(connectionId);
        return [...deferred];
    }
    /**
     * One owned handle's refcounted close: the same sequence as an explicit
     * close_session, tolerant of races with other lifecycle paths (an entry
     * already closed or claimed elsewhere is simply skipped), except that it claims
     * a DETACH: a retained entry keeps running at zero attachments instead of
     * closing, so this path releases the client's claim without ending the session.
     * Disposal, pending
     * extension-UI cancellation and binding removal happen only when this was the
     * LAST attachment (the entry transitioned to "closing"): surviving
     * attachments keep the shared binding and their event stream.
     */
    async releaseOwnedSession(sessionId) {
        const live = this.registry.peek(sessionId);
        const parks = live?.state === "open" && live.retainOnDisconnect === true && live.attachments === 1;
        // A failed claim means the entry is already closed or owned by another path.
        // A retained entry answers the detach by staying open: no finalizer, nothing to join.
        const claim = this.tryClaimClose(sessionId, { drainAttachments: false, detach: true });
        if (!claim)
            return;
        if (!claim.finalizer) {
            if (parks && live.runtime) {
                live.lifecycleMutex = live.lifecycleMutex.then(() => live.runtime?.emitAttachmentEvent("session_parked"));
                await live.lifecycleMutex;
            }
            await this.finalizations.get(sessionId)?.promise;
            return;
        }
        const binding = this.bindings.get(sessionId);
        // Pending UI requests are session-owned, not connection-owned: a question
        // asked through one connection stays answerable by every other attachment.
        // Cancel them only here, where the refcount has already decided the session
        // is being torn down, never on any owner drop.
        binding?.cancelPendingExtensionUiRequests?.();
        await this.finalizeClose(sessionId, binding);
    }
    /**
     * Releases one attachment (or every attachment when draining) and reports
     * whether this caller became the finalizer. The join token is installed inside
     * the registry callback, before any await, so a close that lands between the
     * claim and finalizeClose() always finds a token to wait on instead of
     * answering ahead of the terminal records.
     */
    claimClose(sessionId, options) {
        let finalizer = true;
        const onRole = (isFinalizer) => {
            finalizer = isFinalizer;
            if (isFinalizer && !this.finalizations.has(sessionId))
                this.finalizations.set(sessionId, this.createFinalization());
        };
        let entry = this.registry.beginClose(sessionId, onRole, { detach: options.detach });
        while (options.drainAttachments && entry.state === "open")
            entry = this.registry.beginClose(sessionId, onRole);
        return { finalizer: finalizer && entry.state === "closing" };
    }
    /** claimClose() for lifecycle paths that treat a lost race as "nothing to do". */
    tryClaimClose(sessionId, options) {
        try {
            return this.claimClose(sessionId, options);
        }
        catch {
            return undefined;
        }
    }
    async close(command) {
        const response = {
            id: command.id,
            type: "response",
            command: "close_session",
            success: true,
            data: {},
        };
        // A close releases the CALLER's attachment, and routing handles are public on a
        // shared host (`list_sessions` publishes every one of them), so ownership - not
        // knowledge of the handle - authorizes it: a connection that never attached holds
        // no attachment, and answering it would release another client's claim and could
        // tear down a session it never opened. A host with no per-connection identity
        // (stdio) has no ownership to check and keeps answering every close as before.
        const owner = this.writer.currentConnection();
        if (owner !== undefined && this.sessionsByConnection.get(owner)?.has(command.sessionId) !== true)
            return error(command.id, "close_session", RPC_ERROR_UNKNOWN_SESSION);
        const reply = this.writer.reserveCloseResponse(command.sessionId, response);
        if (!reply)
            return undefined;
        // Admission and claiming are synchronous, before any teardown await. A
        // saturated requester neither releases an attachment nor joins a promise.
        let claim;
        try {
            claim = this.claimClose(command.sessionId, { drainAttachments: false });
        }
        catch (cause) {
            reply.release();
            return error(command.id, "close_session", this.code(cause));
        }
        try {
            if (owner !== undefined)
                this.releaseOwnerAttachment(owner, command.sessionId);
            if (claim.finalizer) {
                // An explicit close ends the session for good: drop any handover-parked record entry, or
                // the session would come back on the next host start (MEDIUM-1, senpi#3282 review).
                const entry = this.registry.peek(command.sessionId);
                if (this.handoverParkedDir !== undefined && entry?.sessionPath !== undefined)
                    await clearHandoverParkedSession(this.handoverParkedDir, entry.sessionPath).catch(() => { });
                await this.finalizeClose(command.sessionId, this.bindings.get(command.sessionId), () => reply.complete(true, "client_close"));
            }
            else {
                await this.finalizations.get(command.sessionId)?.promise;
                reply.complete(false);
            }
            return undefined;
        }
        finally {
            reply.release();
        }
    }
    /** Detaches the closing connection from the session's record fanout. */
    releaseOwnerAttachment(owner, sessionId) {
        this.writer.detachConnectionFromSession(owner, sessionId);
        const owned = this.sessionsByConnection.get(owner);
        const count = owned?.get(sessionId);
        if (!owned || count === undefined)
            return;
        if (count === 1)
            owned.delete(sessionId);
        else
            owned.set(sessionId, count - 1);
        if (owned.size === 0)
            this.sessionsByConnection.delete(owner);
    }
    /**
     * Runs the finalizer side of a close for a handle whose beginClose() made this
     * caller the owner: dispose the binding, complete the registry teardown, emit
     * the terminal records, then release joiners. Every step is guarded so the join
     * token always resolves and a failing binding yields one logged line, never a
     * second response or an escaped rejection.
     */
    async finalizeClose(sessionId, binding, terminal) {
        // zgw bug 69: before the binding drops its UI requests, keep live required questions resumable.
        const runtime = hostStopping ? this.registry.peek(sessionId)?.runtime : undefined;
        if (runtime)
            interruptRequiredQuestionsForHostShutdown(runtime.session.sessionManager);
        const finalization = this.finalizations.get(sessionId) ?? this.createFinalization();
        this.finalizations.set(sessionId, finalization);
        try {
            try {
                await binding?.dispose();
            }
            catch (cause) {
                process.stderr.write(`senpi rpc binding dispose for session ${sessionId} failed: ${String(cause)}\n`);
            }
            this.bindings.delete(sessionId);
            try {
                await this.registry.closeMarked(sessionId);
            }
            catch (cause) {
                process.stderr.write(`senpi rpc close for session ${sessionId} failed: ${String(cause)}\n`);
            }
            // closeMarked may return at the grace deadline while ownership remains;
            // terminal records must still observe the exit callback's registry removal.
            await this.registry.peek(sessionId)?.closeCompletion;
            terminal?.();
        }
        finally {
            finalization.resolve();
            this.finalizations.delete(sessionId);
        }
    }
    createFinalization() {
        let resolveFinalization;
        const promise = new Promise((resolve) => {
            resolveFinalization = resolve;
        });
        return { promise, resolve: () => resolveFinalization?.() };
    }
    /** The machine-readable half of a refusal, when the registry attached one. */
    detail(cause) {
        return cause instanceof RpcSessionRegistryError ? cause.detail : undefined;
    }
    code(cause) {
        if (cause instanceof RpcSessionRegistryError) {
            return cause.code === RPC_ERROR_OPEN_FAILED ? cause.message : cause.code;
        }
        if (cause instanceof Error && [RPC_ERROR_UNKNOWN_SESSION, RPC_ERROR_SESSION_CLOSING].includes(cause.message)) {
            return cause.message;
        }
        if (!(cause instanceof Error) || !cause.message)
            return RPC_ERROR_UNKNOWN_SESSION;
        // A worker relays its own registry's refusal as text that already names the code.
        return cause.message.startsWith(`${RPC_ERROR_OPEN_FAILED}: `)
            ? cause.message
            : `${RPC_ERROR_OPEN_FAILED}: ${cause.message}`;
    }
}
//# sourceMappingURL=session-command-router.js.map
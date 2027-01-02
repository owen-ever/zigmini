import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { AGENTS_LOCKED, agentFeatureLocked, agentRouteLocked, agentsLockedResponse } from "./agent/lock.ts";
import { GatewayHostGuard } from "./gateway-hosts.ts";
import { httpAnswers } from "./http-answers.ts";
import { ACCESS_PATH, appPortToOpen, DomainCheck, encryptedPortProblem, handleAccessApi, readAccess, systemTailscale, systemTailscaleAsync } from "./cli/access.ts";
import { AttachmentApi, snapshotCapabilities } from "./attachments/api.ts";
import type { NativeDocumentBuild } from "./attachments/document-reader.ts";
import { ManagedBindings } from "./attachments/managed-binding.ts";
import type { DeviceRecord } from "./store.ts";
import { AttachmentService } from "./attachments/service.ts";
import { AttachmentStoreError } from "./attachments/types.ts";
import { SendModeError } from "./message-references.ts";
import { useOwnGit } from "./engine/own-git.ts";
import { tmpdir } from "node:os";
import { join, normalize } from "node:path";
import type { Server, ServerWebSocket, WebSocketHandler } from "bun";
import { type AppIdentity, appIdentity } from "./app-tls.ts";
import { createSttProvider } from "./adapters/voice/stt.ts";
import { createTtsProvider, speakableText, splitForTts } from "./adapters/voice/tts.ts";
import { handleHeld, handleSecurityAllowedValues, handleSecurityBaseline, handleSecurityCheckSetting, MessageGuard, SECURITY_BASELINE_PATH, SECURITY_CHECK_PATH, SECURITY_HELD_PATH, SECURITY_ALLOWED_PATH, SecurityCheckError, defaultChecker, ruleKind } from "./security-check.ts";
import { defaultFormalDeps, FormalVerification, handleFormalVerification } from "./formal-verification.ts";
import { handleRepoSecurityCheckSetting, REPO_SECURITY_CHECK_PATH } from "./repo-security-setting.ts";
import { handleMainGoalSetting, MAIN_GOAL_PATH } from "./main-goal-setting.ts";
import { handleHeavySlotsSetting, HEAVY_SLOTS_PATH } from "./heavy-switch.ts";
import { handleUiLanguage, readUiLanguage, UI_LANGUAGE_EVENT, UI_LANGUAGE_PATH } from "./ui-language.ts";
import { say, serverLanguage, setServerLanguage } from "./server-text.ts";
import { macOnly } from "./owner-guard.ts";
import { ownFramesOnly } from "./page-origin.ts";
import { SecurityBaseline } from "./security-baseline.ts";
import { handleVoiceInstall, handleVoiceSetting, routeVoiceApi, VOICE_INSTALL_PATH, VOICE_SETTING_PATH, voiceGate, voiceUpdated } from "./voice-api.ts";
import { readVoiceSetting, VoiceSetting } from "./voice-setting.ts";
import { applyVoiceAgents } from "./voice/agents.ts";
import { readUvLock, systemInstallDeps, VoiceInstaller, voiceInstalled, voiceInstallProgress, voiceLayout } from "./voice/install.ts";
import { DialogGate } from "./approvals.ts";
import { DecisionService } from "./decisions.ts";
import { OmoCheckScheduler } from "./omo-check.ts";
import { OmoCheckNotifications } from "./omo-check-notifications.ts";
import { identifyRequestDevice, type PublicDevice, publicDevice } from "./devices.ts";
import { EnrollRequests, type OpenRequest } from "./enroll-approval.ts";
import { AgentToolClients, access as agentToolAccess, agentToolHttp, agentToolRoute, permissionOutcome as agentToolPermissionOutcome, type AgentToolRequestContext, type PolicyUpdatedData } from "./agent/tool-permissions.ts";
import { CollaborationStoreError } from "./agent/collaboration-types.ts";
import { createAgentToolDeliverer, enginePolicy } from "./agent/tool-delivery.ts";
import { deviceRevision } from "./attachments/service.ts";
import {
	accessUrl,
	appPortGate,
	createEnrollToken,
	ENROLL_EXCHANGE_PATH,
	ENROLL_PING_PATH,
	ENROLL_REQUEST_PATH,
	ENROLL_TOKENS_PATH,
	enrollRequestState,
	exchangeEnrollToken,
	EXCHANGE_LIMIT,
	EXCHANGE_WINDOW_MS,
	GATEWAY_INFO_PATH,
	gatewayId,
	type PhoneAccess,
	RateLimiter,
	SYSTEM_NETWORK,
} from "./enroll.ts";
import { CHAT_TOPIC, showsThinking, THINKING_TOPIC, topicOf } from "./client-topics.ts";
import { APK_DIR, APK_PAGE_PATH, APK_PATH, APP_DOWNLOAD_LINK_PATH, APP_VERSION_PATH, ApkSource, appVersion, createDownloadLink, DownloadLinks, githubRepository, GithubRelease, serveApk, serveApkPage } from "./app-download.ts";
import { choseHomeWifi, encryptedUrl, enrollsEncrypted, PhoneListeners, type PhonePort, phonePorts, portNumbers, type SavedAccess } from "./phone-ports.ts";
import { loadConfig } from "./config.ts";
import { memoUpdatedData, parseMemoPatch } from "./memo-images.ts";
import { BOOKMARK_PATH, BOOKMARK_UPDATED, bookmarkSnapshot, saveBookmark } from "./bookmark.ts";
import { fixAgentName, readProfile, saveProfile } from "./profile.ts";
import { FONTS_EVENT, FONTS_PATH, FontStore, handleFonts } from "./fonts.ts";
import { handleProfileIcon, PROFILE_ICON_PATH, ProfileIcon, profileUpdated } from "./profile-icon.ts";
import { AgentToolBindings, AgentToolInternalApi, compactionFailureLog, Hub, rotateRefusal, sanitizeProviderError, type ScopedQuestionFrame } from "./hub.ts";
import { parseSummaryModels, SpeechSummarizer } from "./speech-summary.ts";
import { MEDIA_MAX_BYTES, saveUpload, serveMedia } from "./media.ts";
import { COMPACTION_FAILURE_KINDS, OmoClient } from "./omo/client.ts";
import { bridgeLiveness, bridgeStatus, GenerationRouter, startupGenerations } from "./omo/generations.ts";
import { type MainState, MainMover } from "./omo/main-move.ts";
import { activeRecord, readRegistry, slotUrl } from "./runtime/slots.ts";
import { NATIVE_LIFECYCLE_PREFIX } from "./omo/lifecycle.ts";
import { RECOVERY_RECEIPT_PREFIX } from "./omo/recovery-receipt.ts";
import { PhoneReminders } from "./schedule/reminders.ts";
import { SCHEDULED_RUNS_PATH, ScheduledRunsApi } from "./schedule/api.ts";
import { ScheduleProposals } from "./schedule/proposals.ts";
import { ScheduledRunLoop, type ScheduledRunEvent } from "./schedule/runs.ts";
import { runScheduleContent, stopAllScheduleScripts } from "./schedule/script-runner.ts";
import { ACCOUNTS_UPDATED, type ClientMessage, type Envelope, FORCE_AGENT_REFUSED, FORCE_AGENT_UNSUPPORTED, PROTOCOL_VERSION, type Source, type TextReceipt } from "./protocol.ts";
import { waitingCards } from "./card-notices.ts";
import { QuestionNotifications } from "./question-notifications.ts";
import { NotificationSettingsApi, ReplyNotifications } from "./reply-notifications.ts";
import { DecisionStoreError, Store } from "./store.ts";
import { TranscriptLog } from "./transcript.ts";
import { WorkRouter } from "./work.ts";
import { WorkChatApi } from "./work-chat-api.ts";
import { hiddenWorkFile, workChatLocked, workTodoLocked } from "./work-chat-lock.ts";
import { WorkTodoApi } from "./work-todo.ts";
import { WorkSlotError, WorkStatusFeed } from "./work-status.ts";
import { heavyOwned, heavySlotsDir, HeavySlotWatch, readSessionHeader } from "./heavy-slots.ts";
import { HeavyCapacityPublisher, openWorks } from "./heavy-capacity-publisher.ts";
import { HeavyOrder } from "./heavy-order.ts";
import { SessionActivityReader } from "./engine/session-activity.ts";
import { WorkChecks } from "./work-check.ts";
import { ENGINE_MEMORY_FILE, engineBytes, type EngineReads, recordEngineMemory, SAMPLE_MS } from "./engine-memory.ts";
import { DISK_WRITES_FILE, DiskWriteRecord, HostResources, RESOURCES_PATH } from "./host-resources.ts";
import { sampleHost } from "./runtime/resource-sample.ts";
import { processReader } from "./runtime/tree-use.ts";
import { watchConfigFromEnv, WorkWatcher } from "./work-watch.ts";
import { DEFAULT_CACHE_WARM, workRuns } from "./cache-warm.ts";
import { recoverWorks } from "./work-recovery.ts";
import { MaintenanceController, maintenanceAuth } from "./maintenance.ts";
import { createVersionReport, LatestOmoLookup } from "./version.ts";
import { NewerWayAccounts } from "./accounts/successor.ts";
import { createUsageReport, type EngineLook, readAuth, UsageReader } from "./usage.ts";
import { handleUsage, USAGE_PATH } from "./usage-api.ts";
import { handleWorkDetail } from "./work-detail.ts";
import { agentDir, healthProviders, providerCount } from "./model-accounts.ts";
import { INSTALL_RULES_FILE } from "./agent-rules.ts";
import { installKind } from "./runtime/install-kind.ts";
import { type RuntimeSlot, runtimeHome, runtimePaths, runtimeSlot, slotSuffix } from "./runtime/paths.ts";
import { lookAtFirewall, systemFirewallDeps, watchPhonePorts } from "./cli/windows-firewall.ts";
import { insideFolder, isWindows, unsupportedFeature } from "./runtime/platform.ts";
import { addNewFolders } from "./runtime/search-path.ts";
import { answersLeft, shutdownAnswer } from "./runtime/shutdown-request.ts";
import { accountsBusy, AccountsService } from "./accounts/service.ts";
import { AccountsApi } from "./accounts/api.ts";
import { bunInstallDir, globalEngineVersion, healthOmo, pendingNotice, readGuardState, readStoreSchema, SCHEMA_TOO_NEW } from "./engine/schema-guard.ts";
import { loadNotice, readConsent, readPending, startRefusal } from "./consent/consent.ts";
import { engine } from "./engine/index.ts";
import { acceptedLicenses, manifestOf } from "./engine/install.ts";
import { removeLeftovers } from "./engine/install-folder.ts";
import { message } from "./cli/messages.ts";
import { ensureWatchAgent, launchGatewayRestart, launchUpdater, systemContext, systemDeps, updaterJob } from "./cli/launchd.ts";
import { takeWatchNotice } from "./cli/service-watch.ts";
import { acceptUpdateConsent, CONSENT_ONLY_ON_MAC_MESSAGE, requestUpdate, type UpdateApiDeps } from "./update/request.ts";
import { clientState, phaseLabel, readState, UPDATE_CONSENT_PATH, UPDATE_RESULT, UPDATE_PATH, UPDATE_STATE_PATH, updateDir, updateRunning, updateUnfinished, UpdateWatcher } from "./update/state.ts";
import { UpdateCleanup } from "./update/cleanup.ts";
import { CLEANUP_ITEMS } from "./update/cleanup-items.ts";
import { resolveTarget, tarEntry } from "./update/target.ts";
import { registryUrl, UPDATE_CHECK_PATH, UPDATE_STATUS_PATH, UpdateChecker, versionAvailableEnvelope } from "./update/check.ts";
import { MANUAL_PATH, serveManual } from "./manual.ts";
import { type GcRoots, SilentDaemons, systemGcDeps } from "./gc.ts";
import { auditPath, createAudit } from "./housekeeping/audit.ts";
import { createHousekeeping } from "./housekeeping/engine.ts";
import { handleHousekeeping, serialize } from "./housekeeping/api.ts";
import { AUTO_CLEAN_COLLECTOR, createAutoClean } from "./housekeeping/auto-clean.ts";
import { registry as housekeepingRegistry } from "./housekeeping/registry.ts";
import { systemOrphanDeps } from "./housekeeping/collectors/orphan-test-process.ts";
import { systemWorkWorktreeDeps, systemWorktreeDeps } from "./housekeeping/collectors/worktree.ts";
import { systemDockerRun } from "./housekeeping/collectors/docker-image.ts";
import { mergeAgentDefinition, parseAgentDefinition, AgentDefinitionError } from "./agent/definition.ts";
import { AgentApi } from "./agent/api.ts";
import { AgentCollaboration } from "./agent/collaboration.ts";
import { AgentFileStore } from "./agent/files.ts";
import { agentList } from "./agent/list.ts";

// Exit 0 so launchd (KeepAlive SuccessfulExit=false) does not restart a gateway that has no consent.
setServerLanguage(() => readUiLanguage(runtimeHome()));
const consentRefusal = startRefusal(runtimeHome(), installKind(), () => loadNotice());
if (consentRefusal !== null) {
	console.error(`${new Date().toISOString()} ${consentRefusal}`);
	process.exit(0);
}

const config = loadConfig();
const runtime = runtimePaths();
useOwnGit(runtime.home);
// For the scripts of schedules, which get this PATH (src/schedule/script-runner.ts). The start does not wait for the user's shell.
void addNewFolders();
const schemaRun = runtimePaths().run;
const gcHome = runtimePaths();
const gcRoots: GcRoots = { kind: installKind(), home: gcHome.home, backups: join(config.dataDir, "backups"), omo: gcHome.omo,
	update: join(gcHome.home, "update"), tmp: process.env.TMPDIR || tmpdir(), agents: gcHome.agents };
const systemGc = systemGcDeps(join(import.meta.dir, ".."), { ...process.env, ZIGMINI_HOME: gcHome.home }, undefined, () => workCwds(true));
const silentDaemons = new SilentDaemons(() => performance.now(), 3 * config.daemonLookMs);
const gcDeps = { ...systemGc, rpcUnits: async () => silentDaemons.look(await systemGc.rpcUnits()) };
const store = new Store(config.dataDir);
// Housekeeping (improvement 66, bug 282): one engine for every trigger, run one scan or clean at a time. Work cwds and
// reconcile items are read in this process (never the database from another process).
function workCwds(unfinishedOnly: boolean): string[] {
	const cwds = new Set<string>();
	for (const conv of store.listConversations()) {
		for (const cwd of unfinishedOnly ? store.openWorks(conv.id).map((work) => work.cwd) : store.workCwds(conv.id)) cwds.add(cwd);
	}
	return [...cwds];
}
const housekeepingAudit = createAudit(auditPath(gcHome.home));
const housekeepingCollectors = housekeepingRegistry({
	gc: { roots: gcRoots, deps: gcDeps },
	orphan: systemOrphanDeps({ home: gcHome.home, kind: gcRoots.kind }),
	// Worktrees are an npm-install collector: a checkout (Docker) gateway sees no host worktrees.
	worktree: systemWorktreeDeps({ workRepos: () => gcRoots.kind === "npm" ? workCwds(false) : [], unfinishedWorkCwds: () => workCwds(true) }),
	// Improvement 470: the worktrees of branches works announced with zgw_merge, removed once those works finished.
	workWorktree: systemWorkWorktreeDeps({ branches: () => gcRoots.kind === "npm" ? work.workBranches() : [], finished: (workId) => work.finished(workId),
		forget: (workId, repo, branch) => work.forgetWorkBranch(workId, repo, branch), unfinishedWorkCwds: () => workCwds(true) }),
	docker: { installKind: gcRoots.kind, run: systemDockerRun, now: Date.now },
	reconcile: { items: () => work.reconcileItems() },
	attachments: { list: () => attachmentService.housekeeping.list(), cleanup: id => attachmentService.housekeeping.cleanup(id) },
	collaboration: { list: () => agentCollaboration.cleanupRows(), cleanup: async (key, identity) => agentCollaboration.trashCleanup(key, identity) },
});
const housekeeping = serialize(createHousekeeping({ collectors: housekeepingCollectors, audit: housekeepingAudit, now: Date.now }));
const housekeepingApi = { housekeeping, kind: gcRoots.kind, audit: housekeepingAudit, collectors: housekeepingCollectors.map((c) => c.name) };
function housekeepingScan(trigger: "start" | "update_end" | "work_event" | "daemon_look"): void {
	void housekeeping.scan(trigger).catch((error) => console.error(`housekeeping ${trigger}:`, error));
}
const updateHelper = () => updaterJob(systemDeps(), systemContext(), gcRoots.kind);
// Improvement 683: the scheduled clean of Cleanup's leftover update files (off unless the operator turns it on in Cleanup).
const autoClean = createAutoClean({
	file: runtime.autoCleanFile, now: Date.now,
	updateRunning: () => updateUnfinished(runtime.home, updateHelper, Date.now()),
	clean: () => housekeeping.clean({ collectors: [AUTO_CLEAN_COLLECTOR] }, "auto"),
	log: (line) => console.log(line),
});
const GATEWAY_ID = gatewayId(store);
fixAgentName(store);
const PACKAGE = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string; repository: { url: string } };
const GATEWAY_VERSION = PACKAGE.version;
const securityBaseline = new SecurityBaseline(store, { secrets: runtime.secrets, gatewayVersion: GATEWAY_VERSION });
// Improvement 250: formal verification switches; installs run in the gateway process and report through this event.
const formalVerification = new FormalVerification(runtime.formalVerificationFile, runtime.formalToolsDir, defaultFormalDeps(), (state) => publish({
	v: PROTOCOL_VERSION, id: crypto.randomUUID(), ts: new Date().toISOString(), conv: "*", type: "formal-verification.updated", data: state,
}));
const exchangeLimiter = new RateLimiter(EXCHANGE_LIMIT, EXCHANGE_WINDOW_MS);
const enrollRequests = new EnrollRequests({ now: Date.now, schedule: (run, ms) => { setTimeout(run, ms); }, changed: publishDevices });
const apkSource = new ApkSource(APK_DIR);
const downloadLinks = new DownloadLinks(Date.now);
const githubRelease = new GithubRelease(githubRepository(PACKAGE.repository.url));
const profileIcon = new ProfileIcon(config.dataDir);
const fonts = new FontStore(join(config.dataDir, "fonts"));
const fullProfile = () => ({ ...readProfile(store), agentIcon: profileIcon.version() });
const transcript = new TranscriptLog(config.transcriptDir, config.timeZone);
const backfilled = transcript.backfill(store);
if (backfilled > 0) console.log(`transcript: wrote ${backfilled} earlier lines to ${config.transcriptDir}`);
const dialogs = new DialogGate(config.approvalTimeoutMs);
const sttToken = config.sttTokenFile ? readFileSync(config.sttTokenFile, "utf8").trim() : null;
const stt = createSttProvider(config.sttProvider, config.sttBaseUrl, sttToken);
const tts = createTtsProvider(config.ttsProvider, {
	baseUrl: config.ttsBaseUrl,
	token: config.ttsTokenFile ? readFileSync(config.ttsTokenFile, "utf8").trim() : null,
	model: config.ttsModel,
	language: config.ttsLanguage,
	voice: config.ttsVoice,
});
// Todo 26: an npm install installs voice on demand into <home>/voice and runs it as two launchd agents; a checkout or
// Docker run keeps the host voice scripts and the setting-only rule.
const npmInstall = installKind() === "npm";
const voiceFiles = voiceLayout(runtimePaths().voice);
const voiceSetting = new VoiceSetting(config.voiceSettingFile, unsupportedFeature("voice") !== null ? () => false : npmInstall ? () => voiceInstalled(voiceFiles) : null);
async function syncVoiceAgents(enabled: boolean): Promise<readonly string[]> {
	if (!npmInstall) return [];
	const errors = await applyVoiceAgents(systemDeps(), systemContext(), voiceFiles, enabled);
	for (const line of errors) console.error(`voice agents: ${line}`);
	return errors;
}
const packageRoot = join(import.meta.dir, "..");
const voiceInstaller = npmInstall && unsupportedFeature("voice") === null
	? new VoiceInstaller({ packageRoot, layout: voiceFiles, lock: readUvLock(packageRoot) }, systemInstallDeps(join(runtimePaths().logs, "voice-install.log"), {
		progress: (progress) => publish(voiceInstallProgress(progress)),
		voiceOn: () => readVoiceSetting(config.voiceSettingFile),
		applyAgents: syncVoiceAgents,
	}))
	: null;
const updateChecker = new UpdateChecker({
	current: GATEWAY_VERSION, kind: installKind(), url: registryUrl(), publish: (data) => publish(versionAvailableEnvelope(data)),
});
const pinnedEngine = manifestOf(engine.pinnedVersion());
const updateApi: UpdateApiDeps = {
	kind: installKind(),
	home: runtime.home,
	backups: runtime.backups,
	current: { version: GATEWAY_VERSION, engineOmo: engine.pinnedVersion(), engineVersion: pinnedEngine?.version, engineRevision: pinnedEngine?.revision },
	resolve: (version) => resolveTarget(version, { env: process.env, fetch, readEntry: tarEntry, dir: updateDir(runtime.home) }),
	busy: () => hub.busy(),
	questions: () => store.waitingDecisionTitles(),
	draining: () => omo.slots().some((view) => !view.active && view.status === "ready"),
	helper: updateHelper,
	consent: () => readConsent(runtime.home),
	pending: () => readPending(runtime.home),
	licenses: () => acceptedLicenses(runtime.home),
	store: () => readStoreSchema(agentDir()),
	globalEngine: () => globalEngineVersion(bunInstallDir(process.env)),
	snapshot: (path) => store.snapshotTo(path),
	launch: async () => {
		await accounts.quiesce("update");
		return launchUpdater(systemDeps(), systemContext());
	},
	now: () => new Date(),
};

let publish: (envelope: Envelope) => void = () => {};
const replyNotifications = new ReplyNotifications<ServerWebSocket<Conn>>(store, (ws, notification) => {
	if (ws.data.deviceId && store.getDevice(ws.data.deviceId)?.status === "approved") ws.send(envelope("reply.notification", notification, notification.conv));
});
let securityDecisionRefresh = () => {};
const securityEvent = (type: string, data: unknown) => publish({
	v: PROTOCOL_VERSION, id: crypto.randomUUID(), ts: new Date().toISOString(), conv: "*", type, data,
});
const securityAllowedUpdated = (revision: number) => {
	securityBaseline.export();
	securityEvent("security-check.allowed-values.updated", { revision });
};
const documentBindings = new ManagedBindings(store);
const documentSockets = new Map<string, Set<ServerWebSocket<Conn>>>();
const documentGeneration = crypto.randomUUID();
// ZGW_DOCUMENT_READER_DIR is for isolated tests only, like ZGW_OMO_BIN; production uses the packaged helper.
const documentAssets = process.env.ZGW_DOCUMENT_READER_DIR ?? join(import.meta.dir, "..", "assets", "document-reader");
function documentHelper(): (NativeDocumentBuild & { readonly selectorSha256: string }) | null {
	const manifestFile = join(documentAssets, "manifest.json");
	if (process.platform !== "darwin" || !existsSync(manifestFile)) return null;
	const { executables } = JSON.parse(readFileSync(manifestFile, "utf8")) as { executables?: Record<string, { sourceSha256: string; buildSha256: string } | undefined> };
	const reader = executables?.["document-reader"], selector = executables?.["host-selector"];
	if (!reader || !selector) return null;
	const privateHome = join(runtimeHome(), "attachments", ".helper");
	mkdirSync(privateHome, { recursive: true, mode: 0o700 });
	return { executable: join(documentAssets, "document-reader"), sourceSha256: reader.sourceSha256, buildSha256: reader.buildSha256, privateHome, selectorSha256: selector.buildSha256 };
}
const documentHelperBuild = documentHelper();
// host-selector binds libSystem on import, so it is loaded only where the signed helper exists.
const documentSelector = documentHelperBuild ? (await import("./attachments/selector-port.ts")).verifiedSelectorPort({
	executable: join(documentAssets, "host-selector"), expectedSha256: documentHelperBuild.selectorSha256, runtimeHome: runtimeHome(), generation: documentGeneration,
	current: scope => attachmentService.currentPicker(scope),
}) : null;
const messageGuard = new MessageGuard(defaultChecker(), runtimePaths().securityCheckFile, (held) => publish({
	v: PROTOCOL_VERSION, id: crypto.randomUUID(), ts: new Date().toISOString(), conv: held.conv, type: "security-check.held", data: held,
}), { store, state: (state) => {
	securityEvent("security-check.state", state);
	if (state.status === "sent" || state.status === "cancelled") securityEvent("security-check.resolved", { id: state.id, outcome: state.status === "sent" ? "sent" : "dropped" });
}, allowedUpdated: securityAllowedUpdated,
	decisionUpdated: () => securityDecisionRefresh() });
const attachmentService = new AttachmentService({
	store, runtimeHome: runtimeHome(), selector: documentSelector, helper: documentHelperBuild, bindings: documentBindings, generation: documentGeneration,
	agentExists: id => agentFiles.list().some(agent => agent.id === id), guard: messageGuard,
	emit: (principal, event) => { for (const ws of documentSockets.get(principal) ?? []) ws.send(JSON.stringify(event)); },
	notice: (conv, code) => hub.emitNotice(conv, code),
	documentRoute: conv => hub.documentRoute(conv),
});
attachmentService.recover().catch((error) => console.error("attachment recovery:", error));
// 294: agent session secrets for /internal/agent-tools/*; the Hub rotates them on every agent session open.
const agentToolBindings = new AgentToolBindings();
// Improvement 592: the registered-agent lock of this process (src/agent/lock.ts says how to reopen).
const agentsLocked = agentFeatureLocked();
const newerWay = new NewerWayAccounts({ get: (key) => store.getSetting(key), set: (key, value) => store.setSetting(key, value) });
const usageReader = new UsageReader({
	dir: agentDir(), inContainer: existsSync("/.dockerenv"), staysNewer: (clientId) => newerWay.has(clientId),
	engineLook: (provider) => omo.command<EngineLook>("get_subscription_limits", { look: provider }),
});
const hub = new Hub(
	store,
	dialogs,
	stt,
	{
		replies: replyNotifications,
		cwd: config.omoCwd,
		sessionDir: config.omoSessionDir,
		permissionPreset: config.omoPermissionPreset,
		sttLanguage: config.sttLanguage,
		transcript,
		media: { dir: config.mediaDir, hostDir: config.mediaHostDir ?? undefined },
		rotation: { maxAgeMs: config.sessionMaxAgeMs, idleMs: config.sessionIdleMs,
			...(config.sessionTakeoverWaitMs === undefined ? {} : { takeoverWaitMs: config.sessionTakeoverWaitMs }) },
		versionReport: createVersionReport({
			omoStatus: () => omo.currentStatus,
			protocolInfo: () => omo.protocolInfo,
			latest: new LatestOmoLookup(),
			build: process.env.ZGW_BUILD_SHA,
		}),
		usageReport: createUsageReport(usageReader),
		cacheWarm: { ...DEFAULT_CACHE_WARM, running: (convId) => store.openWorks(convId).some((item) => workRuns(watcher.verdict(item))) },
		guard: messageGuard,
		cleanup: { waiting: () => updateCleanup.waiting(), turnEnded: (answered) => updateCleanup.turnEnded(answered) },
		moving: sessionMoves,
		documents: attachmentService,
		agentTools: { bindings: agentToolBindings, ready: (convId) => { void agentToolDeliverer.deliverReady(convId).then(logAgentToolDelivery, logAgentToolFailure); } },
		agentsLocked,
		// A git security card's "allow and proceed": the card never offers it for a home path or an account name; checked again here.
		gitGuardAllow: (values, actionId) => {
			const kept = values.filter(({ value }) => !securityBaseline.isAutomaticValue(value)).map(({ value, rule }) => ({ value, ...ruleKind(rule) }));
			// The card's answer does not name the client that sent it; the allow list shows it as the web inbox.
			const result = store.addSecurityRepoValues(kept, { client: "web", deviceId: null }, `git-guard:${actionId}`);
			if (result.changed > 0) securityAllowedUpdated(result.revision);
		},
	},
	(e) => publish(e),
);
// Work 3733c3bb: after an update main tidies the memories and rules a new feature made outdated, once per item.
const updateCleanup = new UpdateCleanup({
	items: CLEANUP_ITEMS, store, ruleFiles: [join(runtimeHome(), INSTALL_RULES_FILE), join(agentDir(), "AGENTS.md")],
	updateUnfinished: () => updateUnfinished(runtime.home, updateHelper, Date.now()),
	look: () => hub.cleanupLook(), send: (id, content, sending) => hub.sendCleanup(id, content, sending),
	now: () => new Date(), log: (line) => console.log(line),
});
updateCleanup.start();
const agentFiles = new AgentFileStore();
const agentApi = new AgentApi(agentFiles, store, hub);
let workCompactionChecker: ReturnType<typeof defaultChecker> | undefined;
/** Work 5417268e: talking to a work in its own conversation; null while src/work-chat-lock.ts keeps it closed, and until the gateway's parts are made. */
let workChat: WorkChatApi | null = null;
let workTodo: WorkTodoApi | null = null;
const watcher = new WorkWatcher(store, {
	requestStatus: (workId, requestKey, instructions) => {
		work.requestStatus(workId, requestKey, instructions);
	},
	alerted: (alerted) => {
		workStatus.schedule();
		void hub.notifyWorkUpdates(alerted.ownerConv);
	},
	cardsChanged: () => decisions.refresh(),
	changed: () => {
		workStatus.schedule();
		hub.refreshCacheWarm();
		// Every open work's verdict changes when the engine is back, so a check that came due without it is delivered then.
		workChecks.run();
	},
	// Bug 383: work compactions log like main's. The hub's listed-model set is read through its private field: no accessor yet.
	compactionLog: (line, fields) => console.error(line, JSON.stringify(fields)),
	describeCompactionFailure: (kind, failure) => {
		workCompactionChecker ??= defaultChecker();
		const checker = workCompactionChecker;
		return compactionFailureLog(COMPACTION_FAILURE_KINDS.find((known) => known === kind) ?? "provider", failure, hub.knownModelSet,
			(text) => sanitizeProviderError(text, checker));
	},
	// Work 567c0b80: the stall rules judge a quiet work from its heavy slot runs.
	heavySlots: () => heavySlots.snapshot(),
	mergeWait: (workId, since) => work.mergeWait(workId, since),
	// Bug 931: another work finished the rest of a work, or a work stood still for too long without a reason.
	completeHandedOver: (item, summary) => work.completeHandedOver(item, summary),
	stopOver: (workId) => work.stopOver(workId),
	// Work 0f5a41be: main's goal rests while the gateway will wake main by itself.
	mainWaits: (convId, works) => hub.setMainWaits(convId, works),
	booked: (workId) => workChecks.pending(workId),
}, watchConfigFromEnv());
const heavySlots = new HeavySlotWatch(heavySlotsDir(process.env), () => {
	workStatus.schedule();
	watcher.schedule();
	capacityPublisher.publishOrder();
	work.notifyHeavyInputs(heavySlots.snapshot().holders);
});
// Improvement 953: the one clock that measures this computer, for the app and for the heavy slots.
const resources = new HostResources({
	host: () => sampleHost(runtime.home), engineBytes: () => engineBytes(engineReads), now: Date.now, log: (line) => console.error(line), platform: process.platform,
});
const diskWrites = new DiskWriteRecord({
	file: join(runtime.logs, DISK_WRITES_FILE), writtenBytes: () => resources.writtenBytes(), now: Date.now, log: (line) => console.error(line),
});
// Improvement 514: this gateway publishes the shared heavy-slot total and the work order of waiting commands.
const capacityPublisher = new HeavyCapacityPublisher({
	dir: heavySlotsDir(process.env), sample: () => resources.sample(), every: (tick) => resources.onSample(tick), snapshot: () => heavySlots.snapshot(),
	works: () => openWorks(store), priorities: () => heavyOrder.priorities(), now: Date.now, log: (line) => console.error(line),
	published: () => workStatus.schedule(),
	platform: process.platform, pid: process.pid,
});
// Improvement 514 todo 22: the operator's order of waiting heavy commands, set by main's zgw_heavy_order.
const heavyOrder = new HeavyOrder({
	store, dir: heavySlotsDir(process.env), snapshot: () => heavySlots.snapshot(), publish: () => capacityPublisher.publishOrder(),
	now: Date.now, log: (line) => console.error(line),
});
// Work 0f5a41be: the looks at works that main booked with zgw_work_check, and the watcher's facts for zgw_work_list.
const workActivity = new SessionActivityReader();
const workChecks = new WorkChecks({
	store, timeZone: config.timeZone, now: Date.now, log: (line) => console.error(line),
	verdict: (item) => watcher.verdict(item), children: (workId) => watcher.children(workId),
	heavy: (item) => heavyOwned(heavySlots.snapshot(), item.sessionPath, (path) => readSessionHeader(path).id),
	lastRecordAt: (item) => workActivity.lastActivityAt(item.sessionPath),
	wake: (item) => {
		workStatus.schedule();
		watcher.schedule();
		void hub.notifyWorkUpdates(item.ownerConv);
	},
	changed: () => watcher.schedule(),
});
workChecks.run();
const workStatus = new WorkStatusFeed(store, hub, watcher, (data) => {
	publish({ v: PROTOCOL_VERSION, id: `w${data.rev}-${Date.now().toString(36)}`, ts: new Date().toISOString(), conv: "*", type: "work.status", data });
	workChat?.changed();
	workTodo?.changed();
}, () => heavySlots.snapshot(), { dir: heavySlotsDir(process.env), now: Date.now });
let syncQuestionNotifications: () => void = () => {};

const omoToken = readFileSync(config.omoTokenFile, "utf8").trim();
// Owner cancel/download use the 294 caller helper (web cookie + page nonce, or an approved device). Called per request,
// after agentToolClients below is initialised.
const agentCollaboration = new AgentCollaboration({
	hub, store, files: agentFiles, documentReader: documentHelperBuild, agentsLocked,
	// 294 is the authority provider (plan N1/N6): access views and permission outcomes are read inside 292's Store transaction.
	authority: { mode: "authority", provider: {
		mode: "authority", access: agentToolAccess, permissionOutcome: agentToolPermissionOutcome,
		assertAccess: (tx, source, target) => {
			for (const agentId of [source.agentId, target.agentId]) {
				if (agentId !== null && agentToolAccess(tx, agentId).accessState !== "open") throw new CollaborationStoreError("agent_access_blocked", 403);
			}
			return undefined;
		},
	} },
	owner: (req, trusted) => agentToolClients.principal(req, requestContexts.get(req) ?? { trusted, device: null }),
	// Todo 22: the 293 exporter behind the attachment stage; the owner's transfer answer is the authority before any bytes leave it.
	attachments: attachmentService,
}, omoToken);
const attachmentApi = new AttachmentApi({ store, service: attachmentService, omoToken, webOrigins: [`http://127.0.0.1:${config.port}`, `http://localhost:${config.port}`] });
// Stable for this gateway database, never implicitly shared with RPC observers. Each runtime slot has its own.
function requesterId(slot: RuntimeSlot): string {
	const key = slot === "a" ? "omo.requesterConnectionId" : `omo.requesterConnectionId.${slot}`;
	const id = store.getSetting(key) ?? crypto.randomUUID();
	store.setSetting(key, id);
	return id;
}
// Improvement 77: with run/runtime-slots.json the gateway connects to every listed generation; without it (or with a
// ZGW_OMO_URL that names another OMO, as in Docker and the tests) it has one generation, as before (bug 134).
const startup = startupGenerations(process.env.ZGW_OMO_URL, `ws://127.0.0.1:${runtime.ports.bridge}`, () => readRegistry(runtime.slotsFile));
let connectionGeneration = 0;
const reportWorkRecovery = (error: unknown) => console.error("work recovery:", error);
const omo = new GenerationRouter(startup.endpoints, startup.active, {
	connect: (endpoint, handlers) => new OmoClient(endpoint.url, omoToken, handlers, requesterId(endpoint.slot)),
	liveness: (endpoint) => bridgeLiveness(endpoint.url, omoToken),
	log: (line) => console.log(line),
}, {
	onReleased: () => releaseRecovery(),
	onLifecycle: (record) => console.log(NATIVE_LIFECYCLE_PREFIX + JSON.stringify(record)),
	onRecoveryReceipt: (record) => console.log(RECOVERY_RECEIPT_PREFIX + JSON.stringify(record)),
	onEvent: (e) => {
		if (e.type === "auth_accounts_changed") accountsChanged();
		if (accounts.onEvent(e)) return;
		if (work.onEvent(e)) return;
		summarizer.onEvent(e, hub.ownsSession(e.sessionId));
		void Promise.resolve(hub.onEvent(e)).catch((error) => console.error("native event:", error)).then(() => mainMover.event(e));
	},
	onStatus: (s, d) => {
		if (s === "ready") noteEngineMemory();
		accounts.onStatus(s);
		accountsChanged();
		const generation = ++connectionGeneration;
		if (s !== "ready") summarizer.reset();
		const mainReady = hub.onOmoStatus(s, d);
		if (s !== "ready") {
			watcher.pause();
			void work.onStatus(s);
		} else void hub.admitWorkRecovery(async () => {
			const started = await recoverWorks({ main: mainReady, watcher, works: work, report: reportWorkRecovery,
				current: () => generation === connectionGeneration && omo.currentStatus === "ready" });
			if (!started) return new Response(null, { status: 503 });
			const activityRecovery = await mainReady;
			if (generation === connectionGeneration && omo.currentStatus === "ready") hub.finishActivityRecovery(activityRecovery);
			if (generation === connectionGeneration && omo.currentStatus === "ready") syncQuestionNotifications();
			// Transport replay is separate from input admission: no pending UI can
			// precede the acknowledged main/work owner reconciliation boundary.
			if (generation === connectionGeneration && omo.currentStatus === "ready" && !hub.maintenanceOwner()) await omo.resumeUi();
			return new Response();
		}).catch(reportWorkRecovery);
	},
});
// Bug 949: what the engine processes use, written down when an engine is ready and every SAMPLE_MS after that.
const engineReads: EngineReads = { engines: () => omo.engines(), bridge: (url) => bridgeStatus(url, omoToken), reader: processReader };
const noteEngineMemory = () => void recordEngineMemory({
	...engineReads,
	file: join(runtime.logs, ENGINE_MEMORY_FILE), works: () => openWorks(store).filter((item) => workRuns(watcher.verdict(item))).length,
	now: Date.now, log: (line) => console.error(line),
});
// Web onboarding todo 2: model accounts and sign-in on a dedicated engine session (src/accounts/service.ts).
let accountsChecker: ReturnType<typeof defaultChecker> | undefined;
const accountsHeld = () => accountsBusy({ maintenance: () => hub.maintenanceOwner() !== null, updating: () => updateRunning(readState(runtime.home), Date.now()),
	draining: () => updateApi.draining?.() === true, helper: updateHelper });
const accounts = new AccountsService({
	rpc: omo,
	dir: join(runtime.run, `accounts${slotSuffix(runtime.slot)}`),
	settings: { get: (key) => store.getSetting(key), set: (key, value) => store.setSetting(key, value), delete: (key) => store.deleteSetting(key) },
	busy: accountsHeld,
	onChange: () => accountsChanged(),
	// Todo 16: the engine announces no key set (connection-handler.js login_api_key), so an account change this gateway made reads the
	// status again; it follows a user operation, so it may open the accounts session (follow-up 20).
	onAccountsChanged: () => void accounts.status().catch((error: unknown) => console.error("accounts status read after a change failed:", error)),
	// Follow-up 20: every read feeds the re-login notice and /api/health, which never open the accounts session themselves.
	onStatus: (status) => {
		accountsApi.note(status);
		hub.showAccountsStatus(status);
	},
	log: (line) => console.log(line),
	sanitize: (text) => sanitizeProviderError(text, accountsChecker ??= defaultChecker()),
	schedule: (ms, run) => {
		const timer = setTimeout(run, ms);
		return () => clearTimeout(timer);
	},
	savedModel: () => store.getSetting("omo.model"),
	readAuth: () => readAuth(agentDir()), newerWay,
});
// Web onboarding todo 16: the re-login notice (todo 8) reads this service; attached before the engine link starts below. Its reads at
// engine ready, on auth_accounts_changed and after a sign-in turn error are background reads: only on an open session (follow-up 20).
hub.attachAccounts({ status: () => accounts.statusIfOpen() });
// Web onboarding todo 4: the accounts routes for the Mac web, approved phones and the status everyone may read (src/accounts/api.ts).
const accountsApi = new AccountsApi({
	service: accounts,
	macOnly: (req) => macOnly(req, true, agentToolClients),
	appGate: (headers, encrypted) => appPortGate(store, headers, encrypted),
	access: () => readAccess(runtimeHome()),
	busy: accountsHeld,
	ready: () => omo.currentStatus === "ready",
	log: (line) => console.log(line),
	// Loaded on use: only the terminal help of a sign-in needs the setup code.
	loginCommand: async () => (await import("./cli/setup.ts")).loginCommand(agentDir(), runtimeHome(), process.execPath, process.env),
});
function accountsChanged(): void {
	accountsApi.invalidate();
	if (usageReader.invalidate()) publish({ v: PROTOCOL_VERSION, id: crypto.randomUUID(), ts: new Date().toISOString(), conv: "*", type: ACCOUNTS_UPDATED, data: {} });
}
const mainMover = new MainMover({
	onActive: (sessionId) => omo.ownerOf(sessionId) === omo.activeSlot,
	supported: () => omo.stepHandoff,
	handOff: (sessionId) => omo.handOff(sessionId),
	open: () => hub.openMain(),
	state: (sessionId) => omo.command<MainState>("get_state", { sessionId }),
	worksBack: () => work.attached,
});
/** An update takes this session to the next engine: a generation still holds it that is not the active one. */
function sessionMoves(sessionId: string): boolean {
	return ![undefined, omo.activeSlot].includes(omo.ownerOf(sessionId));
}
// Sessions released by the draining generation reopen on the active one: main through recover(), and a work when a decision
// still waits on it (its parked question is asked again there) or when it was going on (bug 704: its watches start again and
// its kept notices arrive). Releases during one recovery run coalesce.
let releaseRunning: Promise<void> | null = null;
let releaseAgain = false;
function releaseRecovery(): void {
	if (releaseRunning !== null) {
		releaseAgain = true;
		return;
	}
	releaseRunning = (async () => {
		do {
			releaseAgain = false;
			await hub.recover().catch((error) => console.error("runtime release recovery:", error));
			const waiting = new Set(store.openDecisions().filter((decision) => decision.workId !== null).map((decision) => decision.workId!));
			await work.reopenReleased(waiting);
		} while (releaseAgain);
	})().finally(() => { releaseRunning = null; });
}
const watcherHooks = watcher.routerHooks();
const work = new WorkRouter(store, omo, {
	replies: replyNotifications,
	moving: sessionMoves,
	// Improvement 477 todo 8: main's schedule tools read the settings API's own list and only propose changes.
	schedules: new ScheduleProposals({
		store, timeZone: config.timeZone, defaultCwd: config.omoCwd, clock: Date.now,
		listSchedules: async () => {
			const url = new URL(SCHEDULED_RUNS_PATH, "http://127.0.0.1");
			const listed = await scheduledRunsApi.handle(new Request(url), url, true);
			return listed?.json();
		},
	}),
	heavyOrder,
	checks: workChecks,
	async onHandedOver() {
		watcher.evaluate();
		await hub.mainWaitsHeard();
	},
	sessionDir: config.omoSessionDir,
	permissionPreset: config.omoPermissionPreset,
	onPublished(event) {
		hub.publishStored(event);
		replyNotifications.deliver();
		// A published work report raises that work's `reported` in the work status.
		workStatus.schedule();
	},
	onUpdate(work) {
		hub.publishActivity(work.ownerConv);
		watcher.schedule();
		workStatus.schedule();
		void hub.notifyWorkUpdates(work.ownerConv);
		workChat?.changed(work.id);
	},
	pictures: (names) => hub.pictures(names),
	onModelChanged() {
		workStatus.schedule();
	},
	onRetitled() {
		workStatus.schedule();
	},
	onDecisionsChanged() {
		decisions.refresh();
	},
	mainLedger: (conv, sessionId) => hub.mainLedger(conv, sessionId),
	onSettled(owner, seq) {
		decisions.settled(owner.scope, seq);
	},
	// Bug 636: every watcher hook comes from the watcher itself, so the state read after a Stop receipt (onLifecycle) reaches it.
	...watcherHooks,
	// Work 0d5f1d7d: a work whose tools the engine refuses for a broken settings file is told in its owner's chat.
	onWorkEvent(workId, event) {
		watcherHooks.onWorkEvent(workId, event);
		workChat?.onEvent(workId, event);
		workTodo?.onEvent(workId, event);
		if (event.type !== "tool_execution_end") return;
		const item = store.getWork(workId);
		if (item) hub.workToolResult(item, event);
	},
	audit: housekeepingAudit,
	onReconciled: () => housekeepingScan("work_event"),
	onWorkEnded: () => housekeepingScan("work_event"),
	onBound(owner, pendingQuestions) {
		if (hub.bindScopedUiOwner(owner)) {
			hub.syncScopedQuestions(owner, pendingQuestions as unknown as readonly ScopedQuestionFrame[]);
		}
	},
	onPendingUi(owner, pendingQuestions, pendingDialogs) {
		watcher.humanRequests(owner.scope.slice("work:".length), hub.uncardedRequests(owner, [...(pendingQuestions ?? []), ...(pendingDialogs ?? [])]));
	},
	onInterrupted: (owner) => hub.cancelScopedDialogs(owner),
	onUnbound(owner, reason) {
		hub.releaseScopedUiOwner(owner, reason === "parked");
	},
	onInstructionQueued: (owner) => hub.releaseScopedQuestions(owner),
	onDialogAnswers: (owner, receipts) => decisions.dialogAnswersReceived(owner, receipts),
	onGitGuardCleared: (owner, value) => hub.guardCardsCleared(owner, value),
	onUiEvent(owner, event) {
		if (hub.handleScopedNativeEvidence(owner, event)) return;
		if (event.type === "question_resolved") hub.handleScopedQuestionResolution(owner, event);
		else hub.handleScopedUiRequest(owner, event);
	},
});
const notificationSettingsApi = new NotificationSettingsApi(replyNotifications, async () => {
	await hub.notificationBaseline();
	await work.notificationBaseline();
}, (data) => publish({
	v: PROTOCOL_VERSION, id: crypto.randomUUID(), ts: new Date().toISOString(), conv: "*", type: "notifications.updated", data,
}));
hub.attachOmo(omo);
const omoCheck = new OmoCheckScheduler(store, {
	cwd: process.env.ZGW_OMO_CHECK_CWD ?? "",
	sessionDir: config.omoSessionDir,
	token: omoToken,
	dispatch: (id) => { void work.dispatch(id).catch((error) => console.error("omo check dispatch:", error)); },
});
const decisions = new DecisionService(store, {
	liveBinding: (decision) => hub.decisionLiveBinding(decision),
	sendLive: (decision) => hub.sendDecisionLive(decision),
	dispatchWork: (workId) => work.dispatch(workId),
	dispatchMain: (input) => hub.dispatchDecisionMain(input),
	dispatchCollaboration: (conv) => hub.dispatchCollaboration(conv),
	reconcile: (decision) => decision.workId !== null && store.getWork(decision.workId)?.sessionPath === decision.sourceSessionPath
		? work.reconcile(decision.workId) : hub.reconcileDecisionMain(decision.ownerConv),
}, (data) => {
	publish({
		v: PROTOCOL_VERSION, id: crypto.randomUUID(), ts: new Date().toISOString(),
		conv: data.decision.ownerConv, type: "decision.updated", data,
	});
	// Bug 649: a work that waited for this decision is judged again; a stopped work may send no event of its own.
	watcher.schedule();
}, { onHistory: (event) => hub.publishStored(event), guard: messageGuard });
securityDecisionRefresh = () => decisions.refresh();
if (!workChatLocked()) {
	workChat = new WorkChatApi({ store, work, watcher, board: workStatus, guard: messageGuard, checker: defaultChecker(), home: homedir(), mediaDir: config.mediaDir, admit: (operation) => hub.admitWorkRequest(operation), envelope });
}
if (!workTodoLocked()) workTodo = new WorkTodoApi({ work: (id) => store.getWork(id), checker: defaultChecker(), home: homedir(), envelope });
// 294 C3 caller helper: owner principal for tool permission answers and edits (web cookie/nonce or approved device).
const agentToolClients = new AgentToolClients({
	webOrigins: [`http://127.0.0.1:${config.port}`, `http://localhost:${config.port}`], generation: crypto.randomUUID(),
	currentDevice: (id) => store.getDevice(id), deviceRevision,
});
const requestContexts = new WeakMap<Request, AgentToolRequestContext>();
decisions.useToolPrincipal((req) => agentToolClients.principal(req, requestContexts.get(req) ?? { trusted: false, device: null }));
decisions.useScheduleChanged(() => publishScheduledRuns({ type: "scheduled-runs.updated", conv: "*" }));
async function agentToolOwnerHttp(req: Request, trusted: boolean, encrypted: boolean): Promise<Response> {
	let device: DeviceRecord | null = null;
	if (!trusted) {
		const gate = appPortGate(store, req.headers, encrypted);
		if ("error" in gate) return Response.json({ error: gate.error }, { status: gate.status });
		device = gate.device;
	}
	return agentToolHttp(req, { trusted, device }, { ledger: store.toolPermissions, clients: agentToolClients, changed: () => decisions.refresh(),
		migration: (agentId) => hub.ensureToolMigration(agentId),
		editGrant: (agentId, grantId, input, principal) => store.editAgentToolGrant(agentId, grantId, input, principal), policyChanged: publishToolPolicy,
		application: (agentId) => hub.agentToolApplication(agentId) });
}
// C10 agent.tool_permissions.updated: after a 200 grant edit, revoke or revoke-all, and after the inbox card of a widening edit is answered.
// The agent's live sessions apply the new policy at once (an added tool runs, a revoked one is held again).
function publishToolPolicy(data: PolicyUpdatedData): void {
	publish({ v: PROTOCOL_VERSION, id: crypto.randomUUID(), ts: new Date().toISOString(), conv: "*", type: "agent.tool_permissions.updated", data });
	void hub.refreshAgentToolPolicy(data.agentId);
}
hub.attachDecisions(decisions);
// 294 C3 internal routes (/internal/agent-tools/*): bearer + shared managed-call proof + the agent session binding.
const agentToolInternal = new AgentToolInternalApi({
	store, resolver: agentToolBindings.resolver, omoToken, changed: () => decisions.refresh(), policy: enginePolicy,
});
// 294 item 5: an owner allow delivers the stored call once and continues the original work once (no automatic retry).
// C5: an unprovable outcome becomes one needs_review card.
const agentToolDeliverer = createAgentToolDeliverer({ ledger: store.toolPermissions, engine: (convId) => hub.agentToolEngine(convId), generation: Math.floor(Date.now() / 1000),
	review: (invocationId, reason) => {
		store.reviewAgentToolOutcome(invocationId, reason);
		decisions.refresh();
	} });
function logAgentToolDelivery(outcome: unknown): void { console.log(`agent tool delivery: ${JSON.stringify(outcome)}`); }
function logAgentToolFailure(error: unknown): void { console.error(`agent tool delivery failed: ${error instanceof Error ? error.message : String(error)}`); }
decisions.useToolGranted((invocationId) => { void agentToolDeliverer.deliver(invocationId).then(logAgentToolDelivery, logAgentToolFailure); });
const summarizer = new SpeechSummarizer(omo, {
	sessionDir: config.omoSessionDir,
	cwd: config.omoCwd,
	models: parseSummaryModels(config.ttsSummaryModels),
});
const maintenance = new MaintenanceController(hub, () => omo.slots().find((view) => view.active)?.url ?? config.omoUrl, omoToken, async () => {
	const activityRecovery = hub.beginActivityRecovery();
	await hub.admitWorkRequest(async () => {
		if (await recoverWorks({ main: hub.recover(), watcher, works: work, report: reportWorkRecovery, current: () => omo.currentStatus === "ready" })) {
			hub.finishActivityRecovery(activityRecovery);
			syncQuestionNotifications();
			await omo.resumeUi();
		}
		return new Response();
	});
	// Todo 15: a hold released without an engine restart (omo-check accept) brings no engine ready; run a deferred model pick now.
	void accounts.resume();
});

const WEB_SOURCE: Source = { channel: "web", adapter: "web-1" };

function envelope(type: string, data: unknown, conv = "*"): string {
	return JSON.stringify({ v: PROTOCOL_VERSION, id: `s${Date.now().toString(36)}`, ts: new Date().toISOString(), conv, type, data });
}

/** `notifyOnly`: the app's background connection (`/ws?role=notify`); it gets phone notifications and no chat traffic. */
type Conn = { trusted: boolean; deviceId: string | null; notifyOnly: boolean; webClient: boolean; attachmentPrincipal: string | null };
const TRUSTED_TOPIC = "trusted";
const deviceSockets = new Map<string, Set<ServerWebSocket<Conn>>>();
const omoCheckNotifications = new OmoCheckNotifications(store, (event) => publish(event));
/** After a start the stored cards ring no phone before the engine was ready once: some of them may have ended meanwhile. */
let cardsCurrent = false;
const questionNotifications = new QuestionNotifications<ServerWebSocket<Conn>>((ws, notification) => {
	ws.send(envelope("question.notification", notification, notification.conv));
}, {
	waiting: () => {
		cardsCurrent ||= omo.currentStatus === "ready";
		return cardsCurrent ? waitingCards({ store, night: omoCheckNotifications,
			held: (id) => messageGuard.list().find((message) => message.id === id)?.findings ?? [] }) : [];
	},
	open: (id) => ["pending", "submitted", "needs_review"].includes(store.getDecision(id)?.status ?? ""),
});
syncQuestionNotifications = () => questionNotifications.refresh();

/** Phone notices go only to paired app devices; one the phone misses is re-sent on its next hello. */
const reminders = new PhoneReminders(
	store,
	(r) => {
		const text = envelope("reminder", r);
		for (const sockets of deviceSockets.values()) for (const ws of sockets) ws.send(text);
	},
	config.timeZone,
);

// Improvement 477: scheduled runs. The loop gets only the work admission gate, never the hub, so it never feeds or holds main.
function publishScheduledRuns(event: ScheduledRunEvent): void {
	publish({ v: PROTOCOL_VERSION, id: crypto.randomUUID(), ts: new Date().toISOString(), conv: event.conv, type: event.type, data: {} });
}
const scheduledRuns = new ScheduledRunLoop({
	store, timeZone: config.timeZone, sessionDir: config.omoSessionDir, slot: runtimeSlot(), clock: Date.now,
	runContent: (input) => runScheduleContent(input),
	admit: (operation) => hub.admitWorkRequest(operation),
	dispatch: (workId) => { void work.dispatch(workId).catch((error) => console.error("scheduled runs: dispatch:", error)); },
	notify: (title, note, now, key) => { reminders.notify(title, note, now, key); },
	publish: publishScheduledRuns,
});
// Todo 7: changes need the same owner check as tool permission answers; a bare local process on the web port is refused.
const scheduledRunsApi = new ScheduledRunsApi({
	store, loop: scheduledRuns, runContent: (input) => runScheduleContent(input), publish: publishScheduledRuns,
	owner: (req, trusted) => agentToolClients.principal(req, requestContexts.get(req) ?? { trusted, device: null }),
	timeZone: config.timeZone, defaultCwd: config.omoCwd, clock: Date.now,
});

function seqParam(v: unknown): number | undefined {
	return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : undefined;
}

async function handleClient(ws: ServerWebSocket<Conn>, raw: string): Promise<void> {
	if (ws.data.deviceId && store.getDevice(ws.data.deviceId)?.status !== "approved") {
		ws.close(4401, "device revoked");
		return;
	}
	let msg: ClientMessage;
	try {
		msg = JSON.parse(raw);
	} catch {
		ws.send(envelope("error", { message: "invalid_json" }));
		return;
	}
	if (
		ws.data.notifyOnly &&
		msg.type !== "hello" &&
		msg.type !== "reminder.ack" &&
		msg.type !== "reply.notification.ack" &&
		msg.type !== "question.notification.ack"
	) return;
	if (
		hub.maintenanceOwner() &&
		["input.text", "input.action", "input.interrupt", "conversation.rotate", "conversation.create"].includes(msg.type)
	) {
		ws.send(envelope("error", { message: "maintenance_held", ...(msg.type === "input.text" && msg.data?.submissionId ? { submissionId: msg.data.submissionId } : {}) },
			"conv" in msg ? msg.conv : "*"));
		return;
	}
	if (workChat?.message(ws, msg) || workTodo?.message(ws, msg)) return;
	switch (msg.type) {
		case "hello": {
			if (
				!ws.data.webClient &&
				ws.data.trusted &&
				!ws.data.notifyOnly &&
				msg.data?.client === "web-dev"
			) {
				ws.data.webClient = true;
				// The page follows with its actual visibility. Treat the hello as visible so a pending
				// question cannot race into a phone notification between those adjacent frames.
				questionNotifications.setWebPresence(ws, true);
			}
			if (!showsThinking(msg.data?.client)) ws.unsubscribe(THINKING_TOPIC);
			const state = hub.snapshot();
			const snapshot = { ...state, approvals: omoCheckNotifications.filterApprovals(state.approvals) };
			if (ws.data.notifyOnly) {
				if (ws.data.deviceId) questionNotifications.connectDevice(ws, ws.data.deviceId);
				if (ws.data.deviceId) replyNotifications.connectDevice(ws, ws.data.deviceId);
				for (const r of reminders.pending(Date.now())) ws.send(envelope("reminder", r));
				return;
			}
			ws.send(envelope("state.snapshot", { ...snapshot, ...bookmarkSnapshot(store), workStatus: workStatus.refresh(), ...(workChat ? { workChat: true } : {}), ...(workTodo ? { workTodo: true } : {}), ...snapshotCapabilities(msg.data, documentSelector !== null) }));
			if (ws.data.trusted) {
				ws.send(envelope("device.list", deviceList()));
			}
			if (ws.data.deviceId) for (const r of reminders.pending(Date.now())) ws.send(envelope("reminder", r));
			return;
		}
		case "client.presence":
			if (ws.data.webClient && typeof msg.data?.visible === "boolean") {
				questionNotifications.setWebPresence(ws, msg.data.visible);
			}
			return;
		case "reminder.ack":
			if (typeof msg.data?.id === "string") reminders.ack(msg.data.id, Date.now());
			return;
		case "reply.notification.ack":
			if (ws.data.notifyOnly && ws.data.deviceId && typeof msg.data?.id === "string" &&
				store.getDevice(ws.data.deviceId)?.status === "approved") replyNotifications.ack(ws, msg.data.id);
			return;
		case "question.notification.ack": {
			const id = ws.data.deviceId;
			if (
				ws.data.notifyOnly &&
				id &&
				typeof msg.data?.id === "string" &&
				store.getDevice(id)?.status === "approved"
			) {
				questionNotifications.ack(ws, msg.data.id);
			}
			return;
		}
		case "history.get": {
			const history = hub.history(msg.conv, { before: seqParam(msg.before), after: seqParam(msg.after), limit: seqParam(msg.limit) });
			ws.send(envelope("history", { conv: msg.conv, ...history, events: history.events.filter((event) => omoCheckNotifications.visible(event)) }, msg.conv));
			return;
		}
		case "conversation.create":
			hub.createConversation(msg.data.title);
			return;
		case "input.text": {
			let received = false;
			const onReceipt = msg.data?.submissionId === undefined ? undefined : (receipt: TextReceipt) => {
				received = true;
				ws.send(envelope("input.receipt", { submissionId: msg.data.submissionId, ...receipt }, msg.conv));
			};
			try {
				const text = typeof msg.data.text === "string" ? msg.data.text : "";
				const images = Array.isArray(msg.data.images) ? msg.data.images.filter((n): n is string => typeof n === "string") : [];
				const documents = Array.isArray(msg.data.attachments) ? msg.data.attachments.filter((id): id is string => typeof id === "string") : [];
				await hub.admitNative(() => documents.length
					? hub.sendDocuments({ convId: msg.conv, text, src: WEB_SOURCE, trust: "owner", images, referenceIds: msg.data.references,
						attachments: documents, submissionId: msg.data.submissionId, principal: ws.data.attachmentPrincipal, reply: frame => ws.send(JSON.stringify(frame)), mode: msg.data.mode })
					: hub.sendText(msg.conv, text, WEB_SOURCE, "owner", images, msg.data.references, false, msg.data.submissionId, ws.data.attachmentPrincipal, msg.data.mode, onReceipt));
			} catch (error) {
				// Work 013ff0d3: a refused send mode is never sent as a plain message; the code tells the client why.
				if (error instanceof SendModeError) {
					ws.send(envelope("error", { message: error.code, code: error.code, submissionId: msg.data.submissionId }, msg.conv));
					return;
				}
				if (error instanceof AttachmentStoreError) {
					ws.send(envelope("error", { message: error.code, submissionId: msg.data.submissionId }, msg.conv));
					return;
				}
				// Bug 717: a numbered text that was not stored is refused under its number, so its client stops waiting for the receipt.
				if (onReceipt === undefined || received) throw error;
				ws.send(envelope("error", { message: error instanceof Error ? error.message : String(error), submissionId: msg.data.submissionId }, msg.conv));
			}
			return;
		}
		case "input.action":
			try {
				if (!hub.answerAction(msg.data, msg.conv)) {
					ws.send(envelope("error", { message: "approval_not_pending", actionId: msg.data.actionId }, msg.conv));
				}
			} catch (error) {
				if (error instanceof SecurityCheckError) {
					return;
				}
				if (!(error instanceof DecisionStoreError)) throw error;
				ws.send(envelope("error", {
					message: error.code, actionId: msg.data.actionId,
					decision: error.decision ? decisions.info(error.decision) : null,
				}, msg.conv));
			}
			return;
		case "input.interrupt":
			await hub.admitNative(() => hub.interrupt(msg.conv)).catch((e) =>
				ws.send(envelope("error", { message: String(e) }, msg.conv)),
			);
			return;
		case "conversation.force.preview": {
			const preview = await hub.forcedRotationPreview(msg.conv).catch((e) => {
				ws.send(envelope("error", { message: String(e) }, msg.conv));
				return null;
			});
			if (preview) ws.send(envelope("conversation.force.preview", preview, msg.conv));
			return;
		}
		case "conversation.rotate": {
			if ("open" in msg && msg.open !== true) {
				ws.send(envelope("error", { message: "invalid_open" }, msg.conv));
				return;
			}
			// Work 6f7ef2d9: the forced new session is scheduled, never refused for a running turn; its progress is session.force.
			if ("force" in msg) {
				if (msg.force !== true || "open" in msg) {
					ws.send(envelope("error", { message: "invalid_force", code: "invalid_force" }, msg.conv));
					return;
				}
				try {
					hub.requestForcedRotation(msg.conv);
				} catch (e) {
					const agent = e instanceof Error && e.message === FORCE_AGENT_UNSUPPORTED;
					ws.send(envelope("error", agent ? { message: say(FORCE_AGENT_REFUSED), code: FORCE_AGENT_UNSUPPORTED } : { message: String(e) }, msg.conv));
				}
				return;
			}
			const rotated = await hub.rotateSession(msg.conv, "manual").then(() => true, (e) => {
				// A held rotation carries a stable code whatever the language: "turn_running" (the web's "지금 적용", agent-ux todo 21) or
				// "rotation_held" (work 6f7ef2d9 command 2); the New session button opens its card on either.
				ws.send(envelope("error", rotateRefusal(e), msg.conv));
				return false;
			});
			// The rotation already stands; a failed open leaves the next input to open the session as before.
			if (rotated && msg.open === true) {
				await hub.openAgentSession(msg.conv).catch((e) => {
					console.error(`agent open after rotation failed (${msg.conv}): ${String(e)}`);
					ws.send(envelope("error", { message: "agent_open_failed" }, msg.conv));
				});
			}
			return;
		}
	}
}

/** Web onboarding todo 7: where `zigmini setup` and its bootstrap page lead; the web app starts its setup steps at this path. */
const SETUP_PATH = "/setup";
async function serveStatic(pathname: string): Promise<Response> {
	const rel = pathname === "/" || pathname === SETUP_PATH ? "index.html" : pathname.slice(1);
	const full = normalize(join(config.webDir, rel));
	if (!full.startsWith(normalize(config.webDir)) || hiddenWorkFile(pathname)) return new Response("not found", { status: 404 });
	const file = Bun.file(full);
	// A web font never changes: its folder names the version (web/vendor/pretendard-<version>), and a new version gets a new folder.
	const cache = rel.endsWith(".woff2") ? "public, max-age=31536000, immutable" : "no-cache";
	return (await file.exists()) ? new Response(file, { headers: { "cache-control": cache } }) : new Response("not found", { status: 404 });
}

const homeWifi = () => choseHomeWifi(readAccess(runtime.home));
const encryptedEnrollment = () => enrollsEncrypted(readAccess(runtime.home));

/** The registered devices and the phones that wait to be allowed. */
function deviceList(): (PublicDevice | OpenRequest)[] {
	const chosen = homeWifi();
	return [...enrollRequests.list(), ...store.listDevices().map((device) => publicDevice(device, chosen))];
}

/** A phone that waits to be allowed asks on the encrypted port, so a change of the method must not close it meanwhile. */
const encryptedPhone = () => enrollRequests.list().length > 0 || store.listDevices().some((device) => device.encrypted && device.status === "approved");
const portsWanted = (access: SavedAccess, appPort: number) => phonePorts({ appPort, access, platform: process.platform, encryptedPhone: encryptedPhone() });
const phonePortNumber = (port: PhonePort) => port === "plain" ? config.lanPort : config.lanTlsPort;
/** While the app port is off, the encrypted port is the one the gateway will have after the restart, so config.env as it is now decides. */
const tlsPort = (appPort: number) => config.lanPort > 0 ? config.lanTlsPort : runtimePaths({ ...systemContext().env, ZGW_LAN_PORT: String(appPort) }).ports.appTls;
/** The numbers of the ports phones use with a method, for the rule of the Windows firewall. */
const phoneNumbers = (access: SavedAccess, appPort: number) => portNumbers(portsWanted(access, appPort), appPort, tlsPort(appPort));

/** Bug 986: this gateway was asked to end (Windows). A look at the firewall that is still running then opens no port and connects no engine. */
let leaving = false;

/**
 * Opens and closes the phone ports as wanted; the text of why the encrypted one is closed although it is wanted, or null. On Windows
 * `allowed`, from a look at the firewall just now, names the ports that may open; without a look none does.
 */
function openPhonePorts(allowed?: readonly number[]): string | null {
	if (leaving) return null;
	if (allowed === undefined) phones.sync();
	else phones.sync((port) => allowed.includes(phonePortNumber(port)));
	return phones.problem === null ? null : encryptedPortProblem(phones.problem, config.lanTlsPort, serverLanguage());
}

/** The address of the QR codes. Home Wi-Fi has no way without the encrypted port: a closed one is a problem, never a plain address. */
async function phoneAccess(): Promise<PhoneAccess> {
	const plain = accessUrl(runtime.home, config.lanPort);
	/** Improvement 700: a phone cannot reach a port that waits for the Windows firewall, so there is no QR code for it. */
	const held = (port: PhonePort) => phones.held.includes(port) ? message(serverLanguage(), "firewallNeeded", { port: phonePortNumber(port) }) : null;
	if (!encryptedEnrollment()) return { url: plain, pin: null, problem: held("plain") };
	if (plain === null || config.lanPort <= 0) return { url: null, pin: null, problem: null };
	const problem = await openAllowedPorts() ?? held("encrypted");
	return { url: encryptedUrl(plain, config.lanTlsPort), pin: phonePin, problem };
}

function publishDevices(): void {
	phones.sync();
	trustedServer.publish(TRUSTED_TOPIC, envelope("device.list", deviceList()));
}

async function deviceAdmin(req: Request, url: URL): Promise<Response> {
	if (url.pathname === "/api/devices" && req.method === "GET") return Response.json(deviceList());
	const m = /^\/api\/devices\/([0-9a-f]{16})(?:\/(approve|deny))?$/.exec(url.pathname);
	if (!m) return Response.json({ error: "not_found" }, { status: 404 });
	const id = m[1] as string;
	if (req.method !== (m[2] === undefined ? "DELETE" : "POST")) return Response.json({ error: "method_not_allowed" }, { status: 405 });
	if (m[2] !== undefined) {
		// A new phone is allowed at the computer itself, not from a page another device shows.
		const denied = await macOnly(req, true, agentToolClients);
		if (denied) return denied;
		return enrollRequests.answer(id, m[2] === "approve") ? Response.json({ ok: true }) : Response.json({ error: "request_ended" }, { status: 409 });
	}
	return removeDevice(id) ? Response.json({ ok: true }) : Response.json({ error: "unknown_device" }, { status: 404 });
}

function removeDevice(id: string): boolean {
	if (!store.deleteDevice(id)) return false;
	closeDevice(id);
	publishDevices();
	return true;
}

/** The first request with a new credential proves that the phone has it; only then does its earlier registration go. */
function finishReplacement(device: DeviceRecord | null): void {
	if (device === null || device.replaces === null) return;
	for (const id of store.finishReplacement(device)) closeDevice(id);
	publishDevices();
}

function closeDevice(id: string): void {
	for (const ws of deviceSockets.get(id) ?? []) ws.close(4401, "device revoked");
}

/** `encrypted`: the request came through the encrypted app port. */
async function handle(req: Request, srv: Server<Conn>, trusted: boolean, encrypted = false): Promise<Response | undefined> {
	const url = new URL(req.url);
	if (encrypted) finishReplacement(identifyRequestDevice(store, req.headers));
	if (agentToolRoute(url.pathname)) return agentToolOwnerHttp(req, trusted, encrypted);
	if (agentsLocked && agentRouteLocked(url.pathname)) return agentsLockedResponse();
	const accountsResponse = await accountsApi.handle(req, url, trusted, encrypted);
	if (accountsResponse !== null) return accountsResponse;
	if (url.pathname === "/api/agents" || url.pathname.startsWith("/api/agents/")) {
		return agentApi.handle(req, trusted);
	}
	if (url.pathname.startsWith("/api/agent-collaboration/")) return agentCollaboration.handleOwner(req, trusted);
	if (url.pathname === "/internal/maintenance") {
		// Todo 1 fact 1d: an open accounts session or a retained login dialog blocks bridge maintenance; end both before the hold.
		if (!maintenanceAuth(req, trusted, omoToken) && (await req.clone().json().catch(() => null) as { operation?: unknown } | null)?.operation === "acquire") {
			await accounts.quiesce("maintenance");
		}
		return maintenance.handle(req, trusted);
	}
	if (url.pathname === "/internal/agent-collaboration" || url.pathname.startsWith("/internal/agent-collaboration/")) {
		return agentCollaboration.handle(req, trusted);
	}
	if (url.pathname === "/internal/runtime") return runtimeApi(req, trusted);
	if (url.pathname === "/internal/work") return hub.admitWorkRequest(() => work.handleHttp(req, trusted, omoToken));
	if (AgentToolInternalApi.route(url.pathname)) return agentToolInternal.handle(req, trusted);
	if (url.pathname === "/internal/agent-list") {
		const denied = maintenanceAuth(req, trusted, omoToken);
		if (denied) return denied;
		if (req.method !== "GET") return Response.json({ error: "method_not_allowed" }, { status: 405 });
		return Response.json(agentList(agentFiles.list(), store.listConversations(false)));
	}
	if (url.pathname === "/internal/agent-history") {
		const denied = maintenanceAuth(req, trusted, omoToken);
		if (denied) return denied;
		if (req.method !== "GET") return Response.json({ error: "method_not_allowed" }, { status: 405 });
		const agent = url.searchParams.get("agent") ?? "";
		const query = url.searchParams.get("query") ?? "";
		if (!/^[a-zA-Z0-9_-]+$/.test(agent)) return Response.json({ error: "invalid_agent_id" }, { status: 400 });
		if (query === "" || query.length > 200) return Response.json({ error: "invalid_query" }, { status: 400 });
		const requested = Number(url.searchParams.get("limit") ?? "20");
		const limit = Number.isInteger(requested) ? Math.min(Math.max(requested, 1), 50) : 20;
		return Response.json({ hits: await store.searchAgentHistory(agent, query, limit) });
	}
	if (url.pathname.startsWith("/internal/agent/")) {
		const denied = maintenanceAuth(req, trusted, omoToken);
		if (denied) return denied;
		if (req.method !== "GET") return Response.json({ error: "method_not_allowed" }, { status: 405 });
		const id = url.pathname.slice("/internal/agent/".length);
		if (!/^[a-zA-Z0-9_-]+$/.test(id)) return Response.json({ error: "invalid_agent_id" }, { status: 400 });
		try {
			const root = realpathSync(join(runtimeHome(), "agents"));
			const file = realpathSync(join(root, id, "agent.md"));
			if (!insideFolder(join(root, id), file)) return Response.json({ error: "agent_path_outside_root" }, { status: 400 });
			const agent = parseAgentDefinition(readFileSync(file, "utf8"));
			const defaultsPath = join(root, "defaults.md");
			if (existsSync(defaultsPath) && realpathSync(defaultsPath) !== defaultsPath) return Response.json({ error: "agent_defaults_symlink" }, { status: 400 });
			const defaults = existsSync(defaultsPath) ? parseAgentDefinition(readFileSync(defaultsPath, "utf8"), "defaults") : undefined;
			return Response.json(mergeAgentDefinition(agent, defaults));
		} catch (error) {
			if (error instanceof AgentDefinitionError) return Response.json({ error: "invalid_agent_definition", field: error.field }, { status: 400 });
			if (error instanceof Error && "code" in error && error.code === "ENOENT") return Response.json({ error: "agent_not_found" }, { status: 404 });
			throw error;
		}
	}
	if (url.pathname === "/internal/omo-check") return hub.admitWorkRequest(() => omoCheck.handle(req, trusted));
	if (url.pathname === "/internal/attachment-read") return attachmentApi.internalRead(req, trusted);
	if (url.pathname === "/internal/attachment-document") return attachmentApi.internalDocument(req, trusted);
	let deviceId: string | null = null;
	let device: DeviceRecord | null = null;
	if (trusted) {
		if (url.pathname === "/api/device/status") return Response.json({ state: "trusted" });
		if (url.pathname === ENROLL_TOKENS_PATH) {
			return createEnrollToken(req, {
				store, now: Date.now, gatewayId: GATEWAY_ID, agentName: () => readProfile(store).agentName,
				access: phoneAccess,
			});
		}
		if (url.pathname.startsWith("/api/devices")) return deviceAdmin(req, url);
		if (url.pathname === ACCESS_PATH) {
			const denied = req.method === "POST" ? await macOnly(req, trusted, agentToolClients) : null;
			if (denied) return denied;
			// PowerShell tells what the Windows firewall does; on a busy PC that can outlast Bun's 10 s idle limit.
			if (isWindows()) srv.timeout(req, 60);
			return handleAccessApi(req, {
				home: runtimeHome(), webPort: config.port, appPort: config.lanPort, defaultAppPort: appPortToOpen(systemContext().paths.ports), network: SYSTEM_NETWORK, tailscale: systemTailscale,
				ping: (target) => domainCheck.ping((u, init) => fetch(u, init), target),
				tlsPort,
				openPorts: openPhonePorts,
				// Web onboarding todo 12: the app port was turned on in config.env; only this gateway restarts (a one-shot launchd job).
				restart: () => launchGatewayRestart(systemDeps(), systemContext()),
				...(isWindows() ? { firewall: { deps: firewall, ports: phoneNumbers, held: () => phones.held.length > 0, appPortOpen: () => phones.isOpen("plain") } } : {}),
			});
		}
		// Housekeeping (and the /api/gc adapters): web-port only; cleaning acts only on what the user picked.
		const housekeepingResponse = await handleHousekeeping(req, housekeepingApi);
		if (housekeepingResponse !== null) return housekeepingResponse;
		const autoCleanResponse = await autoClean.handle(req);
		if (autoCleanResponse !== null) return autoCleanResponse;
		if (url.pathname === APP_DOWNLOAD_LINK_PATH) {
			return createDownloadLink(req, { source: apkSource, links: downloadLinks, baseUrl: () => accessUrl(runtimeHome(), config.lanPort), requireUrl: true,
				release: encryptedEnrollment() ? githubRelease : null });
		}
		if (url.pathname === "/api/notify" && req.method === "POST") {
			const body = (await req.json().catch(() => null)) as { title?: unknown; note?: unknown } | null;
			if (typeof body?.title !== "string" || !body.title.trim()) return Response.json({ error: "title_required" }, { status: 400 });
			return Response.json(reminders.notify(body.title.trim(), typeof body.note === "string" ? body.note : "", Date.now()));
		}
	} else {
		// The app port serves only the Android app: no web UI and no browsers. Only these five paths need no device credential;
		// the APK download and the page that leads a phone to it (a link token instead) are the ones a browser may fetch.
		if (url.pathname === APK_PATH) return serveApk(req, url, { source: apkSource, links: downloadLinks });
		if (url.pathname === APK_PAGE_PATH) return serveApkPage(req, url, { source: apkSource, links: downloadLinks });
		if (url.pathname === ENROLL_PING_PATH && req.method === "GET") return Response.json({ ok: true });
		if (url.pathname === ENROLL_EXCHANGE_PATH) {
			return exchangeEnrollToken(req, srv.requestIP(req)?.address ?? "unknown", { store, limiter: exchangeLimiter, now: Date.now, gatewayId: GATEWAY_ID, encrypted,
				onEnrolled: publishDevices, approval: encrypted ? enrollRequests : null });
		}
		if (encrypted && url.pathname === ENROLL_REQUEST_PATH) {
			return enrollRequestState(req, { store, approval: enrollRequests, now: Date.now, gatewayId: GATEWAY_ID, onEnrolled: publishDevices, removeDevice });
		}
		const gate = appPortGate(store, req.headers, encrypted);
		if ("error" in gate) return Response.json({ error: gate.error }, { status: gate.status });
		if (url.pathname.startsWith("/api/devices")) return Response.json({ error: "forbidden" }, { status: 403 });
		// Apps from before QR enrollment poll this until they see `approved`.
		if (url.pathname === "/api/device/status") return Response.json({ state: "approved" });
		if (url.pathname === GATEWAY_INFO_PATH && req.method === "GET") {
			return Response.json({ gatewayId: GATEWAY_ID, agentName: readProfile(store).agentName, agentIcon: profileIcon.version(), version: GATEWAY_VERSION });
		}
		if (url.pathname === APP_DOWNLOAD_LINK_PATH) {
			return createDownloadLink(req, { source: apkSource, links: downloadLinks, baseUrl: () => accessUrl(runtimeHome(), config.lanPort), requireUrl: false,
				release: encrypted ? githubRelease : null });
		}
		if (url.pathname !== "/ws" && !url.pathname.startsWith("/api/")) return new Response("not found", { status: 404 });
		deviceId = gate.device.id;
		device = gate.device;
	}
	if (url.pathname === "/ws") {
		const notifyOnly = url.searchParams.get("role") === "notify";
		const selector: { principal: string | null; setCookie?: string } = notifyOnly ? { principal: null }
			: device ? { principal: attachmentApi.devicePrincipal(device) } : attachmentApi.webSocketPrincipal(req.headers);
		return srv.upgrade(req, { data: { trusted, deviceId, notifyOnly, webClient: false, attachmentPrincipal: selector.principal },
			...(selector.setCookie ? { headers: { "set-cookie": selector.setCookie } } : {}) }) ? undefined : new Response("upgrade failed", { status: 400 });
	}
	const documentResponse = await attachmentApi.handle(req, url, { trusted, device });
	if (documentResponse) return documentResponse;
	// Voice off answers 503 before native admission and before any body is read.
	if (url.pathname === "/api/settings/notifications") return notificationSettingsApi.handle(req);
	const scheduledRunsResponse = await scheduledRunsApi.handle(req, url, trusted);
	if (scheduledRunsResponse) return scheduledRunsResponse;
	const voiceDisabled = voiceGate(req, url, voiceSetting);
	if (voiceDisabled) return voiceDisabled;
	if (url.pathname === VOICE_INSTALL_PATH) {
		const response = handleVoiceInstall(req, trusted, voiceInstaller);
		if (response) return response;
	}
	if (url.pathname === VOICE_SETTING_PATH) {
		const response = await handleVoiceSetting(req, trusted, voiceSetting, (e) => {
			publish(e);
			void syncVoiceAgents(e.data.enabled);
		});
		if (response) return response;
	}
	if (url.pathname === SECURITY_HELD_PATH || url.pathname.startsWith(`${SECURITY_HELD_PATH}/`)) {
		const response = await handleHeld(req, url, messageGuard, () => {}, { client: trusted ? "web" : "android", deviceId });
		if (response) return response;
	}
	if (url.pathname === SECURITY_BASELINE_PATH || url.pathname.startsWith(`${SECURITY_BASELINE_PATH}/`) ||
		(req.method === "PATCH" && url.pathname.startsWith(`${SECURITY_ALLOWED_PATH}/`))) {
		const response = await handleSecurityBaseline(req, url, trusted, store, securityBaseline,
			(revision) => securityEvent("security-check.allowed-values.updated", { revision }));
		if (response) return response;
	}
	if (url.pathname === SECURITY_ALLOWED_PATH || url.pathname.startsWith(`${SECURITY_ALLOWED_PATH}/`)) {
		const response = await handleSecurityAllowedValues(req, url, store, securityAllowedUpdated);
		if (response) return response;
	}
	if (url.pathname === REPO_SECURITY_CHECK_PATH) {
		const response = await handleRepoSecurityCheckSetting(req, trusted, runtime.repoSecurityCheckFile, (enabled) => publish({
			v: PROTOCOL_VERSION, id: crypto.randomUUID(), ts: new Date().toISOString(), conv: "*", type: "repo-security-check.updated", data: { enabled },
		}));
		if (response) return response;
	}
	if (url.pathname === MAIN_GOAL_PATH) {
		const response = await handleMainGoalSetting(req, trusted, runtime.mainGoalFile, (enabled) => {
			publish({ v: PROTOCOL_VERSION, id: crypto.randomUUID(), ts: new Date().toISOString(), conv: "*", type: "main-goal.updated", data: { enabled } });
			// Open main sessions read the switch again now, so an open goal rests or goes on at once.
			hub.resendMainWaits();
		});
		if (response) return response;
	}
	if (url.pathname === HEAVY_SLOTS_PATH) {
		const response = await handleHeavySlotsSetting(req, trusted, heavySlotsDir(process.env), (enabled) => {
			publish({
				v: PROTOCOL_VERSION, id: crypto.randomUUID(), ts: new Date().toISOString(), conv: "*", type: "heavy-slots.updated", data: { enabled },
			});
			void capacityPublisher.refresh();
		});
		if (response) return response;
	}
	{
		const response = await handleFormalVerification(req, url, trusted, formalVerification);
		if (response) return response;
	}
	if (url.pathname === UI_LANGUAGE_PATH) {
		const response = await handleUiLanguage(req, runtimeHome(), (language) => publish({
			v: PROTOCOL_VERSION, id: crypto.randomUUID(), ts: new Date().toISOString(), conv: "*", type: UI_LANGUAGE_EVENT, data: { language },
		}));
		if (response) return response;
	}
	if (url.pathname === SECURITY_CHECK_PATH) {
		const response = await handleSecurityCheckSetting(req, trusted, messageGuard, (enabled) => publish({
			v: PROTOCOL_VERSION, id: crypto.randomUUID(), ts: new Date().toISOString(), conv: "*", type: "security-check.updated", data: { enabled },
		}));
		if (response) return response;
	}
	if (url.pathname === PROFILE_ICON_PATH) {
		const response = await handleProfileIcon(req, url, trusted, { icon: profileIcon, profile: () => readProfile(store), publish: (e) => publish(e) });
		if (response) return response;
	}
	if (url.pathname === FONTS_PATH || url.pathname.startsWith(`${FONTS_PATH}/`)) {
		const response = await handleFonts(req, url, trusted, { fonts, publish: (state) => publish({
			v: PROTOCOL_VERSION, id: crypto.randomUUID(), ts: new Date().toISOString(), conv: "*", type: FONTS_EVENT, data: state,
		}) });
		if (response) return response;
	}
	if (url.pathname === MANUAL_PATH) return serveManual(req, url);
	// Plan Todo 23: the update button. The app port may ask too, but never for an update that needs a new consent.
	if (url.pathname === UPDATE_PATH && req.method === "POST") {
		const body = await req.json().catch(() => null) as { origin?: unknown; confirmSchema?: unknown } | null;
		// Plan web-onboarding-login todo 3: confirming the schema change is a consent, taken only on the Mac (src/owner-guard.ts).
		const denied = body?.confirmSchema === true ? await macOnly(req, trusted, agentToolClients) : null;
		if (denied) return denied;
		const answer = await requestUpdate(body, trusted ? (body?.origin === "cli" ? "cli" : "web") : "app", updateApi);
		if (answer.status === 500) void accounts.resume();
		return Response.json(answer.body, { status: answer.status });
	}
	if (url.pathname === UPDATE_CONSENT_PATH && req.method === "POST") {
		if (!trusted) return Response.json({ ok: false, code: "forbidden", message: say(CONSENT_ONLY_ON_MAC_MESSAGE) }, { status: 403 });
		const denied = await macOnly(req, trusted, agentToolClients);
		if (denied) return denied;
		const answer = await acceptUpdateConsent(await req.json().catch(() => null), updateApi);
		return Response.json(answer.body, { status: answer.status });
	}
	if (url.pathname === UPDATE_STATE_PATH && req.method === "GET") {
		const state = clientState(runtime.home, Date.now());
		return Response.json(state === null ? null : { ...state, label: phaseLabel(state.phase) });
	}
	requestContexts.set(req, { trusted, device });
	// Reserve before parsing bodies: decisions, voice and auxiliary workers can
	// otherwise cross native admission after a maintenance check.
	const nativeRoute = url.pathname.startsWith("/api/decisions") || url.pathname === "/api/voice" ||
		url.pathname === "/api/tts/summary" || url.pathname === "/api/model" || url.pathname === "/api/model/thinking" ||
		url.pathname === "/api/commands" || url.pathname === USAGE_PATH;
	return nativeRoute ? hub.admitWorkRequest(() => routeApi(req, url)) : routeApi(req, url);
}

function runtimeView(): Record<string, unknown> {
	return { active: omo.activeSlot, slots: omo.slots().map(({ url: _url, ...view }) => view) };
}

/** Improvement 77: the update handoff asks the gateway to re-read run/runtime-slots.json (add, promote, remove generations). */
async function runtimeApi(req: Request, trusted: boolean): Promise<Response> {
	const denied = maintenanceAuth(req, trusted, omoToken);
	if (denied) return denied;
	if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
	const body = await req.json().catch(() => null) as { action?: unknown } | null;
	const ending = shutdownAnswer(body, () => void answersLeft(() => trustedServer.pendingRequests + phones.pendingRequests).then(() => shutdown(0)));
	if (ending !== null) {
		if (ending.ok) leaving = true;
		return ending;
	}
	if (body?.action === "reload") {
		let registry;
		try {
			registry = readRegistry(runtime.slotsFile);
		} catch (error) {
			return Response.json({ error: error instanceof Error ? error.message : String(error), ...runtimeView() }, { status: 409 });
		}
		if (registry === null) return Response.json({ error: "runtime_slots_missing", ...runtimeView() }, { status: 409 });
		for (const record of registry.slots) omo.addSlot({ slot: record.slot, url: slotUrl(record) });
		try {
			await accounts.quiesce("handoff");
			await omo.promote(activeRecord(registry).slot);
		} catch (error) {
			void accounts.resume();
			return Response.json({ error: error instanceof Error ? error.message : String(error), ...runtimeView() }, { status: 409 });
		}
		for (const view of omo.slots()) if (!registry.slots.some((record) => record.slot === view.slot)) omo.removeSlot(view.slot);
		// Todo 15: a promote to an already ready generation reports no new engine ready; resume() waits while the old one still drains.
		void accounts.resume();
	} else if (body?.action === "move-main") return Response.json({ main: mainMover.poll(), ...runtimeView() });
	else if (body?.action === "notice") {
		const message = (body as { message?: unknown }).message;
		if (typeof message !== "string" || message.trim() === "") return Response.json({ error: "message_required" }, { status: 400 });
		hub.runtimeNotice(message.trim());
	} else if (body?.action !== "status") return Response.json({ error: "unknown_action" }, { status: 400 });
	return Response.json(runtimeView());
}

async function routeApi(req: Request, url: URL): Promise<Response> {
	if (url.pathname === "/api/decisions" || url.pathname.startsWith("/api/decisions/")) {
		return decisions.handleHttp(req);
	}
	if (url.pathname === "/api/health") {
		const schema = readGuardState(schemaRun);
		const omoHealth = healthOmo(omo.currentStatus, schema);
		return Response.json({
			ok: true,
			omo: omoHealth,
			security: securityBaseline.status(),
			...(omoHealth === SCHEMA_TOO_NEW ? { schemaGuard: schema?.message } : {}),
			stt: stt.name,
			tts: tts.name,
			busy: hub.busy(),
			maintenanceHeld: hub.maintenanceOwner() !== null,
			// Bug 72: what holds each conversation's automatic session rotation now.
			rotation: hub.rotationStatus(),
			runtime: runtimeView(),
			voice: voiceSetting.enabled() ? "on" : "off",
			...healthProviders(installKind(), agentDir()),
			accounts: accountsApi.health(),
		});
	}
	if (url.pathname === UPDATE_STATUS_PATH && req.method === "GET") return Response.json(updateChecker.status());
	// The 설정 "지금 확인" button: one lookup now (joined with one already running), then the same body as GET status.
	if (url.pathname === UPDATE_CHECK_PATH && req.method === "POST") {
		await updateChecker.check();
		return Response.json(updateChecker.status());
	}
	if (url.pathname === APP_VERSION_PATH) return appVersion(req, apkSource);
	if (url.pathname === "/api/doctor" && req.method === "GET") {
		const { approved, turns } = store.doctorCounts();
		return Response.json({ devices: { approved, encrypted: encryptedPhone() }, conversations: { turns }, providers: providerCount(agentDir()) });
	}
	if (url.pathname === USAGE_PATH) return handleUsage(req, usageReader);
	if (url.pathname === RESOURCES_PATH && req.method === "GET") return Response.json(await resources.view());
	const workDetail = handleWorkDetail(req, url, { store, lastActivityAt: (path) => workActivity.lastActivityAt(path) });
	if (workDetail !== null) return workDetail;
	if (url.pathname === "/api/work-status" && req.method === "GET") return Response.json(workStatus.refresh());
	const workChatAnswer = await workChat?.handle(req, url);
	if (workChatAnswer) return workChatAnswer;
	if (url.pathname === "/api/work-status/dismiss" && req.method === "POST") {
		const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
		if (typeof body?.id !== "string" || !body.id) return Response.json({ error: "id_required" }, { status: 400 });
		try {
			return Response.json(workStatus.dismiss(body.id));
		} catch (error) {
			if (!(error instanceof WorkSlotError)) throw error;
			return Response.json({ error: error.code }, { status: error.code === "not_in_slot" ? 404 : 409 });
		}
	}
	if (url.pathname === "/api/commands" && req.method === "GET") {
		const conv = url.searchParams.get("conv") ?? "main";
		try {
			return Response.json(await hub.commands(conv));
		} catch (error) {
			return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 503 });
		}
	}
	if (url.pathname === "/api/model" && req.method === "GET") {
		const conv = url.searchParams.get("conv");
		if (conv !== null && conv !== "main" && !requestContexts.get(req)?.trusted) return Response.json({ error: "unknown_conversation" }, { status: 404 });
		try {
			const info = await hub.models(conv ?? "main");
			return Response.json(conv === "main" ? { ...info, conv, source: "global", dedicated: null, sessionActive: hub.hasSession("main") } : info);
		} catch (error) {
			if (conv !== null) {
				const code = error instanceof Error ? error.message : "";
				const missing = code === "unknown_conversation";
				// I4: a read that raced a rotation says so, so the web can read once more instead of showing a failure.
				return Response.json({ error: missing ? code : code === "stale_model_state" ? code : "model_state_unavailable" }, { status: missing ? 404 : 503 });
			}
			return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 503 });
		}
	}
	if (url.pathname === "/api/model/thinking" && req.method === "PUT") {
		const conv = url.searchParams.get("conv");
		if (conv !== null && conv !== "main") return Response.json({ error: "model_change_scope_unsupported" }, { status: 400 });
		const body: unknown = await req.json().catch(() => null);
		if (!body || typeof body !== "object" || !("level" in body) || typeof body.level !== "string") {
			return Response.json({ error: "unknown_thinking_level" }, { status: 400 });
		}
		try {
			return Response.json(await hub.setThinkingLevel(body.level));
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			return Response.json({ error: message }, { status: message === "unknown_thinking_level" ? 400 : 503 });
		}
	}
	if (url.pathname === "/api/model" && req.method === "PUT") {
		const conv = url.searchParams.get("conv");
		// Command21 q2: a non-main conversation's change reaches only that conversation (private, like the scoped read).
		const scope = conv !== null && conv !== "main" ? conv : null;
		if (scope !== null && !requestContexts.get(req)?.trusted) return Response.json({ error: "unknown_conversation" }, { status: 404 });
		const body = (await req.json().catch(() => null)) as { provider?: unknown; modelId?: unknown } | null;
		if (typeof body?.provider !== "string" || typeof body.modelId !== "string") return Response.json({ error: "provider_and_model_required" }, { status: 400 });
		try {
			return Response.json(scope === null ? await hub.setModel(body.provider, body.modelId)
				: await hub.setConversationModel(scope, body.provider, body.modelId));
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			const status = message === "unknown_conversation" ? 404 : message === "model_designated" ? 409
				: message.startsWith("unknown_model") || message === "model_change_scope_unsupported" || message === "agent_model_lane_unsupported" ? 400 : 503;
			return Response.json({ error: message }, { status });
		}
	}
	if (url.pathname === "/api/model" && req.method === "DELETE") {
		// Command27 (N5): "follow global" for one agent conversation; main and the no-query contract have no DELETE.
		const conv = url.searchParams.get("conv");
		if (conv === null || conv === "main") return Response.json({ error: "model_change_scope_unsupported" }, { status: 400 });
		if (!requestContexts.get(req)?.trusted) return Response.json({ error: "unknown_conversation" }, { status: 404 });
		try {
			return Response.json(await hub.clearConversationModel(conv));
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			const status = message === "unknown_conversation" ? 404 : message === "model_designated" ? 409
				: message === "model_change_scope_unsupported" || message === "agent_model_lane_unsupported" ? 400 : 503;
			return Response.json({ error: message }, { status });
		}
	}
	if (url.pathname === "/api/memo" && req.method === "GET") {
		return Response.json(store.getMemo());
	}
	if (url.pathname === "/api/memo" && req.method === "PUT") {
		const body: unknown = await req.json().catch(() => null);
		const parsed = parseMemoPatch(body, config.mediaDir);
		if (!parsed.ok) return Response.json({ error: parsed.error }, { status: parsed.status });
		const saved = store.setMemo(parsed.patch);
		publish({
			v: PROTOCOL_VERSION,
			id: `s${Date.now().toString(36)}`,
			ts: saved.updatedAt,
			conv: "*",
			type: "memo.updated",
			data: memoUpdatedData(saved, parsed.clientId),
		});
		return Response.json(saved);
	}
	if (url.pathname === BOOKMARK_PATH && req.method === "PUT") {
		const saved = saveBookmark(store, await req.json().catch(() => null));
		if ("error" in saved) return Response.json({ error: saved.error }, { status: saved.status });
		publish({ v: PROTOCOL_VERSION, id: `s${Date.now().toString(36)}`, ts: new Date().toISOString(), conv: "*", type: BOOKMARK_UPDATED, data: saved });
		return Response.json(saved);
	}
	if (url.pathname === "/api/profile" && req.method === "GET") {
		return Response.json(fullProfile());
	}
	if (url.pathname === "/api/profile" && req.method === "PUT") {
		const saved = saveProfile(store, await req.json().catch(() => null));
		if ("error" in saved) return Response.json({ error: saved.error }, { status: 400 });
		const data = fullProfile();
		publish(profileUpdated(data));
		return Response.json(data);
	}
	const voiceResponse = await routeVoiceApi(req, url, {
		stt, tts, summarizer, sttLanguage: config.sttLanguage, setting: voiceSetting,
		sendVoice: (conv, audio, name) => hub.sendVoice(conv, audio, name, { ...WEB_SOURCE, device: "browser-mic" }),
	});
	if (voiceResponse) return voiceResponse;
	if (url.pathname === "/api/tts/chunks" && req.method === "POST") {
		const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
		const text = typeof body?.text === "string" ? speakableText(body.text) : "";
		return Response.json({ chunks: splitForTts(text, 200, 40) });
	}
	if (url.pathname === "/api/upload" && req.method === "POST") {
		if (Number(req.headers.get("content-length") ?? 0) > MEDIA_MAX_BYTES + 64 * 1024) return Response.json({ error: "too_large" }, { status: 413 });
		const form = await req.formData().catch(() => null);
		const image = form?.get("image");
		if (!(image instanceof Blob)) return Response.json({ error: "missing_file" }, { status: 400 });
		const saved = saveUpload(config.mediaDir, new Uint8Array(await image.arrayBuffer()));
		if ("error" in saved) return Response.json(saved, { status: saved.error === "too_large" ? 413 : 400 });
		return Response.json({ name: saved.name });
	}
	const media = /^\/api\/media\/([^/]+)$/.exec(url.pathname);
	if (media && req.method === "GET") return serveMedia(config.mediaDir, media[1] as string);
	return serveStatic(url.pathname);
}

const websocket: WebSocketHandler<Conn> = {
	open(ws) {
		if (!ws.data.notifyOnly) {
			ws.subscribe(CHAT_TOPIC);
			ws.subscribe(THINKING_TOPIC);
		}
		if (ws.data.trusted && !ws.data.notifyOnly) ws.subscribe(TRUSTED_TOPIC);
		if (ws.data.attachmentPrincipal) {
			const sockets = documentSockets.get(ws.data.attachmentPrincipal) ?? new Set();
			sockets.add(ws);
			documentSockets.set(ws.data.attachmentPrincipal, sockets);
		}
		const id = ws.data.deviceId;
		if (id) {
			store.touchDevice(id);
			const set = deviceSockets.get(id) ?? new Set();
			set.add(ws);
			deviceSockets.set(id, set);
		}
	},
	message(ws, message) {
		void handleClient(ws, String(message)).catch((error) =>
			ws.send(envelope("error", { message: error instanceof Error ? error.message : String(error) })),
		);
	},
	close(ws) {
		if (ws.data.attachmentPrincipal) {
			const sockets = documentSockets.get(ws.data.attachmentPrincipal);
			sockets?.delete(ws);
			if (sockets?.size === 0) documentSockets.delete(ws.data.attachmentPrincipal);
		}
		if (ws.data.deviceId) deviceSockets.get(ws.data.deviceId)?.delete(ws);
		workChat?.leave(ws);
		workTodo?.leave(ws);
		questionNotifications.disconnectDevice(ws);
		replyNotifications.disconnectDevice(ws);
		questionNotifications.disconnectWeb(ws);
	},
};

// Improvement 953: the first read begins before a port opens, because an answer can only wait for a read that has begun. After the web port
// opens, the look at the Windows firewall can hold up the rest of this file for seconds.
void resources.start().then(() => diskWrites.note());

// Agent isolation todo 20 (V20-1): both listeners and their web sockets answer only under a name this Mac already answers to
// (src/gateway-hosts.ts); a name that merely resolves here (DNS rebinding, a loopback alias) gets forbidden_host. A request that a page of
// another site sent gets forbidden_origin, on every path and on the web sockets. Narrower rules of single paths come on top of this.
const hostGuard = new GatewayHostGuard({ listenerHosts: [config.host, config.lanHost], home: runtime.home });
// The Tailscale name (Tailscale Serve in front of the web port, docs/operator.md) is read before listening and every minute after.
await hostGuard.refreshTailscale(systemTailscaleAsync);
setInterval(() => void hostGuard.refreshTailscale(systemTailscaleAsync), 60_000).unref();
const firewall = systemFirewallDeps(runtime.run);
/** Bug 1000: the domain that the web page chooses is tried before it is saved, so the phones' ports answer this one question under a name they don't know. */
const ownQuestion = (req: Request) => domainCheck.takes(req);
/** Both listeners: the check of the entry, then the path. No other site may show an answer inside its own page. */
const entry = (trusted: boolean, encrypted = false) => httpAnswers<Conn>(async (req, srv) => {
	const answer = hostGuard.refusal(req, trusted ? undefined : ownQuestion) ?? await handle(req, srv, trusted, encrypted);
	return answer && ownFramesOnly(answer);
});
const trustedServer = Bun.serve<Conn>({ port: config.port, hostname: config.host, ...entry(true), websocket });
const servePhones = (port: number, identity: AppIdentity | null) => Bun.serve<Conn>({ port, hostname: config.lanHost,
	...(identity === null ? {} : { tls: { key: identity.key, cert: identity.cert } }),
	...entry(false, identity !== null), websocket });
/** The fingerprint of the certificate the encrypted port shows. */
let phonePin: string | null = null;
const domainCheck = new DomainCheck((answer) => phones.isOpen("plain") ? null : Bun.serve({ port: config.lanPort, hostname: config.lanHost, fetch: answer }));
const phones = new PhoneListeners({
	wanted: () => portsWanted(readAccess(runtime.home), config.lanPort),
	mayOpen: () => !isWindows(),
	openPlain: () => {
		domainCheck.end();
		return servePhones(config.lanPort, null);
	},
	openEncrypted: () => {
		const identity = appIdentity(runtime.secrets);
		const server = servePhones(config.lanTlsPort, identity);
		phonePin = identity.pin;
		console.log(`phone ports: encrypted port ${config.lanTlsPort} is open`);
		return server;
	},
});
/** The same, with a look at the Windows firewall when a port is held closed. */
async function openAllowedPorts(): Promise<string | null> {
	const problem = openPhonePorts();
	if (phones.held.length === 0) return problem;
	return openPhonePorts((await lookAtFirewall(phoneNumbers(readAccess(runtime.home), config.lanPort), firewall)).allowed);
}

publish = (e) => {
	const sensitiveHeld = e.type === "security-check.held";
	if (!sensitiveHeld && !omoCheckNotifications.allow(e)) return;
	// Every change of an inbox card is a decision.updated. A card held for the morning comes out as its action.request.
	if (e.type === "decision.updated" || e.type === "action.request") questionNotifications.refresh();
	const text = JSON.stringify(e);
	const topic = topicOf(e.type);
	trustedServer.publish(topic, text);
	phones.publish(topic, text);
	// A decision change can change a work's 입력 대기 state (its open decisions, or its status after a delivered answer).
	if (e.type === "activity.updated" || e.type === "conversation.created" || e.type === "decision.updated") workStatus.schedule();
	if (e.type === "decision.updated") {
		const edited = store.toolPermissions.answeredEditPolicy((e.data as { decision: { id: string } }).decision.id);
		if (edited) publishToolPolicy(edited);
	}
};

voiceSetting.start((enabled) => {
	publish(voiceUpdated(enabled));
	void syncVoiceAgents(enabled);
});
void syncVoiceAgents(voiceSetting.enabled());
updateChecker.start();
const updateWatcher = new UpdateWatcher({ read: () => clientState(runtime.home, Date.now()), publish: (e) => {
	publish(e);
	// The update result is announced by the gateway the update left running: housekeeping's update_end trigger.
	if (e.type === UPDATE_RESULT) {
		housekeepingScan("update_end");
		// Todo 15: an update that ended without restarting this gateway (rolled back, NOT_RESTARTED) brings no engine ready.
		void accounts.resume();
	}
}, now: Date.now, startedAt: Date.now() });
const updateTick = setInterval(() => updateWatcher.tick(), 1000);
const sessionSweep = setInterval(() => void hub.sweepSessions(), config.sessionSweepMs);
const daemonLook = setInterval(() => housekeepingScan("daemon_look"), config.daemonLookMs);
// The two records in the logs folder: the engine's memory (bug 949) and what was written to the drives (bug 962).
const records = setInterval(() => {
	noteEngineMemory();
	diskWrites.note();
}, SAMPLE_MS);
heavySlots.start();
capacityPublisher.start();
// Bug 73: one web/app notice per bridge refusal the schema guard recorded.
let schemaNoticeAt: string | null = null;
function tickSchemaNotice(): void {
	const notice = pendingNotice(readGuardState(schemaRun), omo.currentStatus, schemaNoticeAt);
	if (notice === null) return;
	schemaNoticeAt = notice.key;
	console.error(`schema guard: ${notice.note}`);
	reminders.notify(notice.title, notice.note, Date.now());
}
function tickServiceWatch(): void {
	const notice = takeWatchNotice(systemDeps(), runtime.run, omo.currentStatus === "ready");
	if (notice === null) return;
	console.error(`service watch: ${notice.note}`);
	reminders.notify(notice.title, notice.note, Date.now());
}
function tickMinute(): void {
	// An encrypted port another program held at the start is tried again: enrolled phones have no other way in.
	phones.sync();
	tickSchemaNotice();
	tickServiceWatch();
	omoCheckNotifications.tick();
	for (const conv of omoCheckNotifications.dueReportOwners()) void hub.notifyWorkUpdates(conv);
	void scheduledRuns.tick(Date.now());
	void accounts.resume();
	// Improvement 683: checked at start and every minute; it runs only when its period has passed.
	void autoClean.tick().catch((error) => console.error("auto-clean:", error));
}
const minuteTick = setInterval(tickMinute, config.reminderTickMs);

let shuttingDown = false;
function shutdown(code: number): void {
	if (shuttingDown) return;
	shuttingDown = true;
	clearInterval(sessionSweep);
	clearInterval(daemonLook);
	clearInterval(records);
	clearInterval(minuteTick);
	// Improvement 477: scheduled script groups end and their temp folders go before the exit (bounded, never rejects).
	void stopAllScheduleScripts().finally(() => finishShutdown(code));
}
function finishShutdown(code: number): void {
	voiceSetting.stop();
	updateChecker.stop();
	clearInterval(updateTick);
	decisions.stop();
	messageGuard.stop();
	heavySlots.stop();
	capacityPublisher.stop();
	resources.stop();
	watcher.stop();
	workChecks.stop();
	hub.stopProviderRetries();
	work.stop();
	omo.stop();
	trustedServer.stop();
	phones.stop();
	replyNotifications.stopCleaning();
	store.close();
	process.exit(code);
}
// 128 + the signal number, never 0: launchd (KeepAlive SuccessfulExit=false) then starts a gateway again that some program
// killed. `zigmini stop` and the updater take the launchd registration away first, so what they stop stays stopped.
process.on("SIGINT", () => shutdown(130));
process.on("SIGTERM", () => shutdown(143));

// Bug 986: the look at the Windows firewall comes last, because it can take seconds and the web port already answers. The engine is connected
// after it: an update and `zigmini start` take `omo: "ready"` in /api/health for the end of the start, so the app ports open before that.
const phonePortProblem = await openAllowedPorts();
if (!leaving) {
	if (phonePortProblem !== null) console.error(`phone ports: ${phonePortProblem}`);
	omo.start();
	tickMinute();
	void ensureWatchAgent(systemDeps(), systemContext()).then((error) => { if (error !== null) console.error(`service watch: ${error}`); });
	console.log(
		`zigmini-gateway listening on http://${config.host}:${config.port}${config.lanPort > 0 ? ` and phones on ${config.lanHost} (${phones.open().join(", ")})` : ""} (omo ${config.omoUrl})`,
	);
	if (phones.held.length > 0) console.log(`phone ports: ${phones.held.map(phonePortNumber).join(", ")} stays closed until an administrator allows it in the Windows firewall`);
	if (isWindows()) void watchPhonePorts(() => phones.held.length > 0, openAllowedPorts, firewall);
	housekeepingScan("start");
	replyNotifications.clean();
	void removeLeftovers(runtime.omo).catch((error) => console.error("engine install leftovers:", error));
}

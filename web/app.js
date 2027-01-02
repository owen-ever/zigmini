import { ClapDetector } from "./clap.js";
import { hostFileRequest, mountHostFiles, mountRefusalNotice, replaceAttachmentQuery, sentDocumentBlock, validDocument, visibleOwnerText } from "./attachments.js";
import { renderDiagramMarkdown } from "./diagram.js";
import { firewallView, mountPublicNetwork, mountUnusedPorts, untilAnswered } from "./access-firewall.js";
import { setupMemo } from "./memo.js";
import { setupAutoCopy } from "./autocopy.js";
import { setupWorkIdCopy } from "./workid.js";
import { copyWorkId, legacyCopy } from "./workid.js";
import { addCopyButtons, copyableMarkdown } from "./blockcopy.js";
import { typedMarkdown } from "./typed.js";
import { parseOptionCommand } from "./commands.js";
import {
	askedWork, applyDecision, applyPage, applyUpdate, badgeCount, beginDetailGeneration, beginDetailLoad, beginPageReset, beginSubmit, buildRequest,
	canDismiss, composeResponse, confirmLatest, createInbox,
	actionMatchesDecision, decisionById, decisionForAction, decisionForCard, dropSocketSubmissions, endSocketActionSubmit, endSocketSubmit, endSubmit, failDetailLoad,
	finishDetailLoad, forgetDecision, INBOX_PAGE, interpretAnswerResponse,
	isReviewRequired, isSubmitting, isUnresolved, noteConflict, originalActionId, originalChoices, presentation, pruneDetails, questionInputLock, questionParts, reference,
	sortedDecisions, speechTextForTurn, dismissMode, DISMISS_TEXT,
	STATUS_LABELS, submitKey, bindingLabel, waitReason, sourceContext,
	AGENT_TOOL_CLIENT_HEADER, AGENT_TOOL_CLIENT_PATH, clientExpired, composeToolGrantResponse, featureHeaders, interpretClientIssue,
	isToolGrant, operationLabel, ownerAnswerRequired, ownerHeaders, scopeText, toolErrorText, toolGrantOutcomeText, toolGrantView, toolName,
	composeToolMigrationResponse, isToolCard, isToolMigration, searchToolCatalog, toolCardTitle, toolMigrationOutcomeText, toolMigrationView,
	artifactReviewOutcome, artifactReviewRequest, artifactReviewView, isArtifactReview,
} from "./decisions.js";
import { chatTurnEndLine, describeEvent } from "./devlog.js";
import { activityFor, applyActivityEvent, applyActivitySnapshot, beginGeneration, createActivity, endGeneration, isBusy, isUnknown } from "./activity.js";
import { commandInsertText, filterCommands, slashComposition, SOURCE_LABELS, slashQuery, WEB_COMMANDS } from "./slash.js";
import {
	applyWorkStatusEvent, applyWorkStatusSnapshot, beginGeneration as beginStatusGeneration, createWorkStatus,
	drawnFigures, endGeneration as endStatusGeneration, foldLabel, readFolded, renderWorkStatus, setHubEffects, setHubPicture, signalUserMessage, stateWord, workStatusView, writeFolded,
} from "./workstatus.js";
import {
	AGENT_NAME_WIDTH, agentNameFits, editNickname, iconAgentRows, nameAgentRows, nicknameInitial, readAgentName, readNickname, renderAgentAvatar,
	writeAgentName, writeNickname,
} from "./profile.js";
import { agentIconUrl, editAgentIcon, readAgentIcon, writeAgentIcon } from "./agent-icon.js";
import { hasTextSelection, panelShortcut } from "./shortcuts.js";
import { createPages, PHONE } from "./pages.js";
import workChatStrings from "./i18n/workchat.js";
import workTodoStrings from "./i18n/worktodo.js";
import { mountWorkChat } from "./workchat.js";
import { mountWorkTodo } from "./worktodo.js";
import { createFollow } from "./follow.js";
import { mountMenu } from "./menu.js";
import { createStrip, createTodo } from "./insight.js";
import { mountLogo } from "./logo.js";
import { boardNews, followLogoState } from "./logo-state.js";
import { drawDays, groupReplies, lineAbove, placeRows, rowsOf } from "./rows.js";
import { createUsagePanel } from "./usage.js";
import { createWorkPage } from "./workpage.js";
import { applyLook, readLook, readSteps, STEPS_KEYS, writeSpec, writeSteps, writeTheme } from "./look.js";
import { arrive, keep, slideMark } from "./motion.js";
import { decisionCommand, lastSentLabel, lastSentTooltip, nextLastSent } from "./lastsent.js";
import { drawOutput } from "./tidy.js";
import { installTooltips, placeTip } from "./tooltip.js";
import { placeRow, unseenEvents } from "./chatorder.js";
import { createOutbox } from "./outbox.js";
import { createTurnStats } from "./turn-stats.js";
import { cardsOfDecision } from "./cardbind.js";
import { createRecall, recallKey, resetRecall } from "./recall.js";
import { bendsBackdrop, enterMode, knownMode, mountSendModes, offersMode, riseFrom, takesMode, withMode } from "./sendmode.js";
import {
	addReference, clearReferences, createReferences, inputData, markReferenceable, planSend, referenceSeqs, referenceSource, removeReference,
	renderReferenceTray, ROLE_LABELS, rowSource, sentReferenceBlock, sentReferences,
} from "./reference.js";
import { createBookmark } from "./bookmark.js";
import { encodeWav, isCancelWord, isTripleHey, matchWake } from "./wake.js";
import {
	CLAP_KEY, fetchVoiceSetting, installStatusWith, mountVoiceBlock, needsVoice, optionStatusLine, refusalText, restorePlan, supportedCommands, TTS_KEY, unsupportedReply,
	visibleCommands, VOICE_DISABLED_LINE, VOICE_INSTALL_PATH, VOICE_OFF_CLASS, VOICE_SETTING_PATH, voiceEnabledFrom, voiceInstallView, voiceSettingRequest,
	voiceUnsupportedFrom,
} from "./voice.js";
import { createEnrollment, NO_DEVICES_LINE, openRequest, reenrollNotice, REVOKE_ARMED_LABEL, REVOKE_LABEL } from "./enroll.js";
import { canUpdate, checkFailedLine, createUpdateNews, noticeLine, parseNotice, progressLine, questionGate, resultLine, UPDATE_CHECK_PATH, UPDATE_CONSENT_PATH, UPDATE_PATH, UPDATE_STATE_PATH, UPDATE_STATUS_PATH, updateStep, updateView } from "./update.js";
import { mountAccounts } from "./accounts.js";
import { mountSetup } from "./onboarding.js";
import { mountScheduledRuns } from "./schedules.js";
import { createAppDownload } from "./app-download.js";
import { mountInstallSteps } from "./install-steps.js";
import { setupNotificationSettings } from "./notifications.js";
import {
	AUDIT_LINES, auditView, AUTO_CLEAN_PATH, autoCleanDays, autoCleanErrorLine, autoCleanRequest, autoCleanView, cleanRequest, cleanResultLine, formatBytes, gcLoader, gcView,
	HOUSEKEEPING_AUDIT_PATH, HOUSEKEEPING_CLEAN_PATH, selectAllState, selectAllTarget,
} from "./gc.js";
import {
	advanceUpload, applyAgentApplied, freshListAnswer, reconcileAgents, applyAgentUpdate, APPLY_WAIT_MS, applyLine, applyNowShown, applyNowTarget, applyWatch, capabilities, clearField, cloneRequest, composeSource, createDraftSaver, createPreviewRequester, DEFAULTS_PATH, DRAFT_REOPEN_WAIT_MS, DELETE_HINT, deletableFile, deleteEnabled, deleteRequest, discardDraftRequest, downloadable, downloadPath, draftLoadRequest,
	draftFileList, draftRequest, draftRows, DRAFTS_PATH, editorRows, editorState, editorUpdateAction, fileDeleteRequest, fileRestoreRequest, fileTrashLabel, fileTrashPath, fileTrashRows, modifiedLabel, nextUpload, queuedUploadRows, retryUpload, turnEndRefreshes, UPLOAD_MAX_BYTES, uploadRows, uploadsAfterCreate, uploadStateLine,
	EMPTY_AGENTS_LINE, EMPTY_TRASH_LINE, errorLine, fileAreas, fileRows, filesPath, headerView, lastDailyLine, mainConversations, modelSelection, modelSelectValue, newDraftId, PREVIEW_DELAY_MS, previewRequest, previewState, shownConversation, AGENTS_PATH,
	restoreOutcome, restoreRequest, roleGuideItems, rotateRequest, saveErrorLine, saveOutcome, saveRequest, setBody, setField, setUnknownRaw, sidebarItems, skillOptions, sourceUploadPath, speakerView, STALE_TITLE, staleNotice, TRASH_PATH, trashRows, turnStartedLine,
	unchangedSource, uploadedLine, validateEditor, widgetValue,
	accessSummary, agentWarningText, applicationLine, applyRevoke, classifyEdit, collectToolPage, editLine, editRequest, interpretPermissionResponse, parseScopeText, policyEventStale, revokeAllAvailable,
	revokeAllRequest, revokeLine, revokeRequest, scopeDraft, skillsRuntime, newAgentToolAccess, toolAccess, toolGrantMark, grantStateLabel, toolCatalogRequest, toolGrantRequest, toolGrantRows, toolPermissionErrorLine, toolPermissionsRequest,
} from "./agents.js";
import { applyCollaborationEvent, applyRequestReceipt, artifactPath, cancelOutcome, cancelRequest, cardView, downloadOutcome, emptyCards, fileDeleteText, fileOriginLabel, isCollaborationFallback, listingOutcome, listingRequest, mergeRequestListing, targetOptions } from "./collaboration.js";
import { manualFailureText, manualLinkAnchor, manualLinkLang, manualUrl, otherLang } from "./manual.js";
import { canRestoreHeld, completeDetail, createAllowedValues, createSecurityBaseline, createSecurityInbox, repoAllowed, repoScopeBlock } from "./security-inbox.js";
import { lockedErrorLine, lockedFailure, lockedPanel, lockedRow, selectableWhileLocked } from "./agent-lock.js";
import { forceCard, forceStatus, rotationHeld } from "./force-session.js";
import { mountFontSettings, pageFonts } from "./fonts.js";
import { getLanguage, isUiLanguage, onLanguageChange, registerStrings, sentenceOf, setLanguage, setWindows, t, UI_LANGUAGES } from "./i18n.js";
import mainStrings from "./i18n/main.js";
import { autoStartWanted, installTour } from "./tour.js";
import { watchGuide } from "./setup-guide.js";
import guideStrings from "./i18n/setup-guide.js";
import { followPointer } from "./zig.js";

installTooltips(document, window);
registerStrings(mainStrings);

const $ = (id) => document.getElementById(id);

// ---- The UI language (English or Korean), one gateway-wide setting: GET/PUT /api/settings/language, ui-language.updated ----
const UI_LANGUAGE_PATH = "/api/settings/language";
const languageSelect = $("ui-language");

/** The BCP 47 locale of the UI language, for dates and times. */
function uiLocale(lang = getLanguage()) {
	return lang === "ko" ? "ko-KR" : "en-US";
}

/** The select lists every language under its own name and shows the current one. */
function renderLanguageSelect() {
	languageSelect.replaceChildren(...UI_LANGUAGES.map((lang) => new Option(t(`language.name.${lang}`), lang)));
	languageSelect.value = getLanguage();
}

/** A GET or PUT answer or the ui-language.updated event: a known language other than the current one switches the page. */
function applyUiLanguage(body) {
	if (isUiLanguage(body?.language) && body.language !== getLanguage()) setLanguage(body.language);
	renderLanguageSelect();
}

/** The page waits for this before its first render (first = true), so every label is drawn once in the right language. */
async function readUiLanguage(first = false) {
	let language = getLanguage();
	let redraw = first;
	try {
		const res = await fetch(UI_LANGUAGE_PATH, { cache: "no-store", signal: AbortSignal.timeout(5000) });
		const body = res.ok ? await res.json() : null;
		if (isUiLanguage(body?.language)) {
			language = body.language;
			redraw = setWindows(body.windows === true) || redraw;
		}
	} catch (error) {
		console.warn("language load:", error);
	}
	if (redraw || language !== getLanguage()) setLanguage(language);
	renderLanguageSelect();
}

async function saveUiLanguage(language) {
	languageSelect.disabled = true;
	try {
		const res = await fetch(UI_LANGUAGE_PATH, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language }) });
		const body = await res.json().catch(() => ({}));
		if (!res.ok) throw new Error(body.error ?? String(res.status));
		applyUiLanguage(body);
	} catch (err) {
		renderLanguageSelect();
		systemLine(t("settings.language.saveFailed", { error: err instanceof Error ? err.message : err }), true);
	} finally {
		languageSelect.disabled = false;
	}
}

languageSelect.onchange = () => void saveUiLanguage(languageSelect.value);
await readUiLanguage(true);

// ---- The font, one gateway-wide setting like the language: /api/settings/fonts, fonts.updated. web/fonts.js keeps the state and
// draws the section. boot.js started the same fonts, so the font in use is on the page before this line runs. ----
const fonts = pageFonts();
mountFontSettings(fonts, {
	document, choice: $("font-choice"), sample: $("font-sample"), use: $("font-use"), upload: $("font-upload"), remove: $("font-delete"), file: $("font-file"),
	confirm: $("font-confirm"), confirmText: $("font-confirm-text"), confirmYes: $("font-delete-confirm"), keep: $("font-delete-keep"),
	status: $("font-status"), note: $("font-note"),
});

/** A role=switch button: aria-checked carries the state, .on the look; a busy or unknown setting disables it. */
function renderSwitch(button, on, busy = false) {
	button.setAttribute("aria-checked", String(on));
	button.classList.toggle("on", on);
	button.disabled = busy;
}

/** The switches that have shown a value the gateway told. */
const toldSwitches = new WeakSet();

/**
 * For a switch that was just drawn with a value the gateway told. The first such value stands at once: until then the switch
 * showed a placeholder, which is no place to slide from (web/DESIGN.md 6). Every later value slides, also one that another
 * device set.
 */
function landFirst(button) {
	if (toldSwitches.has(button)) return;
	toldSwitches.add(button);
	arrive(button);
}

/** The info icon of a settings row built by app.js (the per-tool formal rows); its tip is the full description. */
function infoTipButton(text) {
	const button = make("button", "info-tip", "i");
	button.type = "button";
	button.setAttribute("data-tip-keep", "");
	button.setAttribute("data-tip", text);
	button.setAttribute("aria-label", t("common.details"));
	return button;
}

const state = {
	conversations: [],
	current: "main",
	pendingByConv: new Map(),
	liveItems: new Map(),
	running: new Set(),
	sessionTransitions: new Set(),
	// The newest live session.force frame of each conversation whose forced change is scheduled or waiting (work 6f7ef2d9).
	sessionForces: new Map(),
	// Whether this gateway takes `mode` on input.text (snapshot capabilities.sendModes); an older one would drop it silently.
	sendModes: false,
	ws: null,
};
// The agents the gateway lists (GET /api/agents, agent.updated); the sidebar group, header, profile and bubble speaker read it.
// `writes` stamps every write to the list (writeAgents); a list answer lands only at the stamp it was sent at (T21W-B2).
// `locked` is the gateway's agent lock as the last list request answered it (improvement 592, setAgentsLocked).
const agentState = { list: [], loaded: false, writes: 0, locked: false };
// Listeners of "지금 적용" requests that wait for their rotation and the new session's agent.applied (agent-ux todo 21).
const applyWaits = new Set();
// Work activity the gateway reports per conversation (snapshot + activity.updated). It drives the engine line and the agent
// group; state.running stays the sole input of #interrupt, and history pages never write here.
const activity = createActivity();
// The wake word's listener. The composer's line shows its state, so it is there from the first paint.
const wake = { vad: null, armedUntil: 0, queue: Promise.resolve(), status: "off" };
const turnStats = createTurnStats();
const HISTORY_PAGE = 100;
// The most the gateway sends at once: the way back to a bookmark can be long.
const HISTORY_SEEK_PAGE = 500;
// Loaded window of the current conversation's stored events (by seq), for resuming after a reconnect and paging back.
let hist = { conv: null, oldest: null, newest: 0, hasMore: false, loading: false, seen: new Set() };
const historyRequests = [];
const resolvedSeen = new Map();
// While older history is rendered, output goes to this detached container instead of the message list.
let sink = null;
let sinkSkip = null;
// Bug 82: the seq of the event renderEvent is drawing (null when it has none), and whether out() places a streaming row.
let renderSeq = null;
let liveOut = false;
// The time of that event. A line that only this page writes has none, and stands under the day of the row above it.
let renderAt = null;

function out(node) {
	if (renderAt !== null) node.dataset.at ??= renderAt;
	placeRow(sink ?? els.messages, node, renderSeq ?? (liveOut ? null : hist.newest));
	if (!sink) arrangeRows();
}

/** The days and the replies of the transcript (web/rows.js). */
function arrangeRows() {
	let dated = [...els.messages.querySelectorAll(":scope > [data-at], :scope > .outbox > [data-at]")];
	// With the steps hidden a day can have nothing to see. Its line waits for the first row that shows, and so for no thinking that is hidden too.
	if (els.messages.classList.contains("no-steps")) {
		const hidden = els.app.classList.contains("dev-hidden") ? ".progress, .thinking-only" : ".progress";
		dated = dated.filter((row) => !row.matches(hidden));
	}
	drawDays(els.messages, dated, new Date(), uiLocale(), t);
	groupReplies(els.messages.children, answeredMark, { panel: !els.app.classList.contains("dev-hidden"), steps: !els.messages.classList.contains("no-steps") });
}

function answeredMark() {
	const mark = make("span", "msg-state", t("chat.answered"));
	mark.dataset.i18n = "chat.answered";
	return mark;
}

function renderInterrupt() {
	$("interrupt").hidden = !state.running.has(state.current);
}

// The profile nickname names the user's messages, the profile and the 작업 상태 user card; double-click the profile to edit.
// The gateway keeps it (/api/profile, `profile.updated`); localStorage is only this browser's cache for the first paint.
let nickname = readNickname(localStorage);
// The agent's (gateway main) name sits beside it with the same editing; the main session reads it from the gateway.
let agentName = readAgentName(localStorage);
// The agent's icon (improvement 60): the gateway's icon version, null for the default Zig icon.
let agentIcon = readAgentIcon(localStorage);

/** The agent's chat bubble avatar image (improvement 87): the gateway icon, else the default Zig icon the sidebar shows. */
function bubbleIconUrl() {
	return agentIconUrl(agentIcon);
}

/** Who speaks in the open conversation (bug 284): the agent's name and text icon, or main's name and icon picture. */
function speaker() {
	return speakerView(currentConversation(), agentState.list, { name: agentName, iconUrl: bubbleIconUrl() });
}

/** A bot row of the open conversation, named and pictured after its speaker. */
function botRow(extra) {
	const view = speaker();
	return messageRow({ who: view.name, icon: view.icon, bot: true, ...extra });
}

/** The reference labels: the speaker's references carry the speaker's current name. */
function roleLabels() {
	return { ...ROLE_LABELS, assistant: speaker().name };
}

function receiveProfile(data) {
	if (data && "agentIcon" in data && (data.agentIcon ?? null) !== agentIcon) {
		agentIcon = writeAgentIcon(localStorage, data.agentIcon);
		applyAgentIcon();
	}
	if (typeof data?.agentName === "string") {
		agentName = writeAgentName(localStorage, data.agentName);
		applyAgentName();
	}
	if (typeof data?.nickname !== "string") return;
	nickname = writeNickname(localStorage, data.nickname);
	applyNickname();
}

async function saveProfile(patch, failure) {
	try {
		const res = await fetch("/api/profile", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) });
		if (!res.ok) throw new Error(`http_${res.status}`);
		receiveProfile(await res.json());
	} catch (error) {
		console.warn("profile save:", error);
		systemLine(failure, true);
	}
}

function applyNickname() {
	const initial = nicknameInitial(nickname);
	const nameEl = document.querySelector("#owner-profile .me-name");
	if (!nameEl.querySelector("input")) nameEl.textContent = nickname;
	document.querySelector("#owner-profile .me-avatar").textContent = initial;
	for (const row of document.querySelectorAll(".msg.mine")) {
		const name = row.querySelector(".msg-name");
		if (name) name.textContent = nickname;
		const avatar = row.querySelector(".me-avatar");
		if (avatar) avatar.textContent = initial;
	}
	statusParts.userName = nickname;
	renderWorkStatusAll();
}

function applyAgentIcon() {
	const url = agentIconUrl(agentIcon);
	$("head-avatar").src = url;
	// The rows drawn belong to the open conversation: main's follow main's icon, an agent's keep its own text icon (bug 284).
	if (!speaker().agent) iconAgentRows(document.querySelectorAll(".msg:not(.mine)"), bubbleIconUrl());
	renderAgentProfile();
	setHubPicture(url !== agentIconUrl(null));
	hubEffects?.setIcon(url);
}

/** PUT or DELETE /api/profile/icon; a failure rejects with the message the icon editor shows. */
async function changeAgentIcon(method, body) {
	const res = await fetch("/api/profile/icon", { method, body, headers: body ? { "content-type": body.type } : {} }).catch(() => null);
	const data = await res?.json().catch(() => null);
	if (!res?.ok) {
		const reason = { icon_too_large: "profile.icon.tooLarge", icon_type: "profile.icon.type", icon_empty: "profile.icon.empty" }[data?.error];
		throw new Error(t(reason ?? "profile.icon.saveFailed"));
	}
	receiveProfile(data);
}

function applyAgentName() {
	// Main's bubbles and reference labels already drawn follow the name, like the user's rows in applyNickname; an
	// agent conversation's rows keep the agent's own name (bug 284).
	if (!speaker().agent) {
		nameAgentRows(document.querySelectorAll(".msg:not(.mine)"), agentName);
		for (const label of document.querySelectorAll('[data-role="assistant"]')) label.textContent = agentName;
	}
	renderAgentProfile();
	$("head-name").textContent = agentName;
	renderComposerMode();
	statusParts.agentName = agentName;
	renderWorkStatusAll();
}

/**
 * The sidebar profile (bug 284): main's name, icon picture and "Default agent" in main; the agent's name, text icon
 * and "Agent" in an agent conversation, where a double-click opens that agent's settings instead of editing main.
 */
function renderAgentProfile() {
	const view = speaker();
	const profile = document.querySelector("#agent-profile");
	const nameEl = profile.querySelector(".agent-name");
	if (!nameEl.querySelector("input")) nameEl.textContent = view.name;
	nameEl.title = view.name;
	const avatar = profile.querySelector(".agent-avatar");
	renderAgentAvatar(avatar, view.iconUrl, view.icon);
	avatar.querySelector("img")?.classList.toggle("custom-icon", Boolean(agentIcon));
	const sub = profile.querySelector(".me-sub");
	sub.dataset.i18n = view.agent ? "profile.agentConversation" : "profile.agent";
	sub.textContent = t(sub.dataset.i18n);
	profile.dataset.i18nAttr = `title:${view.agent ? "profile.editAgent.tip" : "profile.editAgentName.tip"}`;
	avatar.dataset.i18nAttr = `title:${view.agent ? "profile.editAgent.tip" : "profile.editAgentIcon.tip"}`;
	for (const el of [profile, avatar]) el.title = t(el.dataset.i18nAttr.slice("title:".length));
}

document.querySelector("#owner-profile").addEventListener("dblclick", () => {
	editNickname(document.querySelector("#owner-profile .me-name"), nickname, (value) => {
		nickname = writeNickname(localStorage, value);
		queueMicrotask(applyNickname);
		void saveProfile({ nickname }, t("profile.nickname.saveFailed"));
		return nickname;
	});
});

document.querySelector("#agent-profile .agent-avatar").addEventListener("dblclick", (event) => {
	event.stopPropagation();
	const view = speaker();
	if (view.agent) {
		openAgents("editor", view.agentId);
		return;
	}
	editAgentIcon(document.querySelector(".sidebar-foot"), agentIconUrl(agentIcon), {
		onSave: (png) => changeAgentIcon("PUT", png),
		onReset: () => changeAgentIcon("DELETE"),
	});
});

document.querySelector("#agent-profile").addEventListener("dblclick", () => {
	const view = speaker();
	if (view.agent) {
		openAgents("editor", view.agentId);
		return;
	}
	editNickname(document.querySelector("#agent-profile .agent-name"), agentName, (value) => {
		agentName = writeAgentName(localStorage, value);
		queueMicrotask(applyAgentName);
		void saveProfile({ agentName }, t("profile.agentName.saveFailed"));
		return agentName;
	}, {
		label: t("profile.agentName"),
		fits: agentNameFits,
		onReject: () => systemLine(t("profile.agentName.tooLong", { hangul: AGENT_NAME_WIDTH / 2, ascii: AGENT_NAME_WIDTH }), true),
	});
});

// The gateway's work status, one drawing: in the side column, and larger on the Work screen (web/pages.js moves it).
const workStatus = createWorkStatus();
const dismissing = new Set();
const statusParts = {
	graph: $("work-status-graph"), caption: $("work-status-caption"),
	more: $("work-status-more"), list: $("work-status-list"), tip: $("work-status-tip"), region: $("work-status"),
	onDismiss: dismissWorkSlot, onOpen: openWorkDetail, userName: nickname, agentName,
};

/** Clears a finished work's slot and says whether that worked. The gateway keeps the slots, so the web and the app show the same board. */
async function dismissWorkSlot(id) {
	if (dismissing.has(id)) return;
	dismissing.add(id);
	try {
		const res = await fetch("/api/work-status/dismiss", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
		const body = await res.json().catch(() => null);
		if (!res.ok) throw new Error(body?.error ?? `http_${res.status}`);
		if (applyWorkStatusEvent(workStatus, workStatus.generation, body)) renderWorkStatusAll();
		return true;
	} catch (error) {
		console.warn("work slot dismiss:", error);
		statusParts.caption.textContent = t("status.dismissFailed");
		return false;
	} finally {
		dismissing.delete(id);
	}
}
/** The side column's parts and the Work screen's detail; null until everything they read exists (they are made before connect()). */
let side = null;
/** When the connection was lost, for "last received" on the Work screen; null before the first loss. */
let lostAt = null;
let statusSignatures = new Map();
/** The particle hub (workstatus-gl.js), loaded below; null while loading or without WebGL. */
let hubEffects = null;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
// The hide/show choice is kept in this browser. The Work screen always shows the whole region.
let statusFolded = readFolded(localStorage);

/** The drawing moves only while it is shown: a region folded to its head draws no shots, packets or ring. */
function statusMotion() {
	return !reducedMotion.matches && !statusParts.region.classList.contains("ws-folded");
}

function boardView() {
	return workStatusView(workStatus, new Map(state.conversations.map((c) => [c.id, c.title])), Date.now());
}

// Zig in the logo and on the drawing looks at the pointer while it listens, speaks or asks.
followPointer();
/** Tells the logo what happens (web/logo-state.js). */
const tellLogo = followLogoState(mountLogo(document.querySelector(".brand"), { win: window }));
/** Zig's turn as the gateway tells it, also when the page opens in the middle of one or was away when it ended. */
const tellLogoTurn = () => tellLogo({ turn: activityFor(activity, "main")?.main === true });

function renderWorkStatusAll() {
	const view = boardView();
	tellLogo(boardNews(view.slots));
	statusSignatures = renderWorkStatus(statusParts, view, statusSignatures, statusMotion());
	renderSide(view);
}

/** Applies the fold to the region and its button, and stops the drawing's timeline (SMIL) while folded. */
function syncStatusFold() {
	const folded = statusFolded && els.app.dataset.page !== "work";
	statusParts.region.classList.toggle("ws-folded", folded);
	const button = $("work-status-fold");
	button.setAttribute("aria-expanded", String(!statusFolded));
	button.setAttribute("aria-label", foldLabel(statusFolded));
	button.title = foldLabel(statusFolded);
	const drawing = statusParts.graph.querySelector(":scope > svg.ws-svg");
	hubEffects?.setActive(!folded);
	drawnFigures()?.setShown(!folded);
	if (folded) {
		statusParts.tip.hidden = true;
		drawing?.pauseAnimations();
	} else {
		drawing?.unpauseAnimations();
	}
}

$("work-status-fold").addEventListener("click", () => {
	statusFolded = !statusFolded;
	writeFolded(localStorage, statusFolded);
	statusParts.region.classList.add("ws-animate");
	syncStatusFold();
	renderWorkStatusAll();
});

/** The Work screen: the same drawing, larger, with the detail of a work beside it. */
function openWork() {
	hideWorkChat();
	$("work-page").hidden = $("work-detail").hidden = false;
	pages.show("work");
	$("work-page-title").focus();
}

function closeWork() {
	hideWorkChat();
	$("work-page").hidden = $("work-detail").hidden = true;
	side.work.select(null);
	pages.left("work");
}

/** A press on a card that is not finished: its detail, on the Work screen. */
function openWorkDetail(id) {
	if (pages.at !== "work") openWork();
	side.work.select(id);
}

$("toggle-status").onclick = openWork;
$("work-page").addEventListener("keydown", (ev) => {
	if (ev.key !== "Escape") return;
	closeWork();
	$("toggle-status").focus();
});
// Relative times ("3분 전") and the time a limit has left age on screen; the diagram itself only changes on gateway frames.
setInterval(() => {
	renderWorkStatusAll();
	if (document.hidden) return;
	side.usage.redraw();
	refreshUsage();
}, 30_000);

// The particle hub loads after the first drawing; without WebGL (or if its GPU context is lost) the SVG hub stays.
import("./workstatus-gl.js")
	.then(({ createHubEffects }) => createHubEffects(statusParts.graph, { reducedMotion, figures: drawnFigures(), iconUrl: agentIconUrl(agentIcon), onLost: () => { hubEffects = null; setHubEffects(null); renderWorkStatusAll(); } }))
	.then((effects) => {
		if (!effects) return;
		hubEffects = effects;
		effects.setIcon(agentIconUrl(agentIcon));
		setHubEffects(effects);
		syncStatusFold();
		renderWorkStatusAll();
	})
	.catch((error) => console.warn("work status particles:", error));
applyNickname();
applyAgentName();
applyAgentIcon();
fetch("/api/health")
	.then((res) => (res.ok ? res.json() : null))
	.then((health) => {
		$("schema-notice").hidden = health?.omo !== "schema_too_new";
		$("schema-notice").textContent = health?.schemaGuard ?? "";
	})
	.catch((error) => console.warn("health load:", error));
fetch("/api/profile")
	.then((res) => (res.ok ? res.json() : null))
	.then(receiveProfile)
	.catch((error) => console.warn("profile load:", error));

/**
 * The open conversation's session change in the header (forced change: work 6f7ef2d9). The status line names a running session
 * change, else a forced change that is scheduled or waiting. Only a running change locks the composer and the session button.
 */
function renderSessionTransition() {
	const active = state.sessionTransitions.has(state.current);
	const forced = active ? null : forceStatus(state.sessionForces.get(state.current), timeLabel);
	const status = $("session-transition");
	status.textContent = forced ?? t("head.sessionTransition");
	status.hidden = !active && forced === null;
	// The forced-change texts are much longer than the session-change label: the stylesheet lets them wrap.
	status.classList.toggle("forced", forced !== null);
	els.composer.classList.toggle("transitioning", active);
	els.composer.setAttribute("aria-busy", String(active));
	for (const id of ["input", "send", "attach-open", "mic", "rotate-session"]) {
		$(id).disabled = active;
	}
	documents.render();
}

const els = {
	app: document.querySelector(".app"),
	convList: $("conv-list"),
	messages: $("messages"),
	title: $("conv-title"),
	thread: $("conv-thread"),
	input: $("input"),
	composer: $("composer"),
	mic: $("mic"),
	omo: $("omo-status"),
	conn: $("conn-status"),
	connLost: $("conn-lost"),
	devLog: $("dev-log"),
};
const pages = createPages({
	app: els.app, win: window, storage: localStorage,
	close: { inbox: () => closeInbox(), work: () => closeWork(), settings: () => closeSettings() },
	marks: {
		chat: () => (state.current === "main" ? els.convList.querySelector("button") : null),
		inbox: () => $("toggle-inbox"), work: () => $("toggle-status"), settings: () => $("toggle-settings"),
	},
	menu: document.querySelector(".side-nav"),
	home: { body: $("insight-body"), status: statusParts.region, usage: $("usage"), todo: $("todo") },
	work: { body: document.querySelector(".work-page-body"), slot: $("work-slot") },
	events: () => !els.app.classList.contains("dev-hidden"),
	// Another place for the drawing: a remembered fold applies there without motion, also before the first snapshot draws it.
	moved: (at) => {
		tellLogo({ page: at });
		if (at !== "chat") sendModes.close();
		statusParts.region.classList.remove("ws-animate");
		syncStatusFold();
		renderWorkStatusAll();
	},
});
const showCopied = setupAutoCopy();
setupWorkIdCopy(statusParts.graph);

function timeLabel(ts) {
	const d = ts ? new Date(ts) : new Date();
	return d.toLocaleTimeString(uiLocale(), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

/** "Due 14:05" or "No deadline" for a card's meta line. */
function deadlineLabel(deadlineAt) {
	return deadlineAt ? t("approval.deadline", { time: timeLabel(deadlineAt) }) : t("approval.noDeadline");
}

const DEV_MAX_ROWS = 400;
let devLast = null;

function devLog(dir, obj) {
	const log = els.devLog;
	const pinned = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
	const ev = describeEvent(dir, obj);
	if (ev.mergeKey && devLast?.key === ev.mergeKey) {
		devLast.raw.push(obj);
		devLast.acc += obj.data?.delta ?? "";
		devLast.count.textContent = `×${devLast.raw.length}`;
		devLast.text.textContent = devLast.acc.replace(/\s+/g, " ").slice(-90);
	} else {
		const row = document.createElement("details");
		row.className = `ev ev-${ev.cat}`;
		const head = document.createElement("summary");
		const cell = (cls, text) => {
			const s = document.createElement("span");
			s.className = cls;
			s.textContent = text;
			head.append(s);
			return s;
		};
		cell("ev-time", new Date(obj.ts ?? Date.now()).toLocaleTimeString("en-GB", { hour12: false }));
		cell("ev-dir", dir === "in" ? "↓" : "↑");
		cell("ev-type", ev.type);
		const text = cell("ev-text", ev.text);
		const count = cell("ev-count", "");
		const raw = [obj];
		row.append(head);
		row.addEventListener("toggle", () => {
			if (!row.open || row.querySelector("pre")) return;
			const pre = document.createElement("pre");
			pre.className = "ev-json";
			const merged = { merged: raw.length, text: raw.map((e) => e.data?.delta ?? "").join(""), first: raw[0], last: raw.at(-1) };
			pre.textContent = JSON.stringify(raw.length > 1 ? merged : obj, null, 2);
			row.append(pre);
		});
		log.appendChild(row);
		devLast = ev.mergeKey ? { key: ev.mergeKey, raw, acc: obj.data?.delta ?? "", count, text } : null;
		while (log.childElementCount > DEV_MAX_ROWS) log.firstElementChild.remove();
	}
	if (pinned) log.scrollTop = log.scrollHeight;
}

/** Bug 717: a chat text goes through the outbox, which keeps it until the gateway confirms it; a document submission has its own id. */
function send(obj) {
	if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return false;
	if (obj.type === "input.text" && !obj.data.submissionId) return outbox.add(obj.conv, obj.data);
	return transmit(obj);
}

function transmit(obj) {
	if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return false;
	devLog("out", obj);
	state.ws.send(JSON.stringify(obj));
	return true;
}

const SCROLL_EDGE_PX = 4;
const PINNED_SLACK_PX = 40;
const scroll = createFollow(els.messages, PINNED_SLACK_PX);
const nav = { prev: $("nav-prev"), next: $("nav-next") };

function distanceFromBottom() {
	const m = els.messages;
	return m.scrollHeight - m.scrollTop - m.clientHeight;
}

function updateScrollNav() {
	if (scroll.pinned) scroll.unread = false;
	nav.prev.disabled = els.messages.scrollTop <= SCROLL_EDGE_PX;
	nav.next.disabled = distanceFromBottom() <= SCROLL_EDGE_PX;
	nav.next.classList.toggle("unread", scroll.unread);
	nav.next.title = t(scroll.unread ? "chat.nav.unread" : "chat.nav.next");
}

function scrollToBottom(force = false) {
	if (force) scroll.pinned = true;
	if (scroll.pinned) scroll.toEnd();
	else scroll.unread = true;
	updateScrollNav();
}

function myRows() {
	return [...els.messages.querySelectorAll(".msg.mine")];
}

els.messages.addEventListener("scroll", () => {
	updateScrollNav();
	if (els.messages.scrollTop < 400) loadOlder();
});
const listView = { width: els.messages.clientWidth, height: els.messages.clientHeight };
new ResizeObserver(() => {
	const { clientWidth: width, clientHeight: height } = els.messages;
	// The room for the button to the bookmark comes and goes inside the list. That moves nothing the user reads; the next message goes to the end.
	if (scroll.pinned && (width !== listView.width || height !== listView.height)) scroll.toEnd();
	Object.assign(listView, { width, height });
	updateScrollNav();
}).observe(els.messages);

// Bug 717: the texts the gateway has not confirmed yet (web/outbox.js), drawn after every stored message of their conversation.
const OUTBOX_TAGS = { sending: "outbox.sending", failed: "outbox.failed", unknown: "outbox.unknown" };
const outboxView = { box: make("div", "outbox"), rows: new Map() };
const outbox = createOutbox({
	transmit,
	drop: () => state.ws.close(),
	undrawn: (conv, seq) => conv === state.current && !hist.seen.has(seq),
	changed: () => renderOutbox(),
	storage: localStorage,
	id: () => crypto.randomUUID(),
	now: () => Date.now(),
	setTimer: (fn, ms) => setTimeout(fn, ms),
	clearTimer: (timer) => clearTimeout(timer),
});

function outboxAction(key, run) {
	const button = make("button", "text-btn", t(key));
	button.type = "button";
	button.dataset.i18n = key;
	// The button goes away with its row, so the focus returns to the text field.
	button.onclick = () => { run(); els.input.focus(); };
	return button;
}

function outboxRow({ id, data, at, state: delivery }) {
	let body;
	// Built outside the message list: a row that fails half drawn there would call the list's observer, and this, without end.
	sink = make("div");
	try {
		body = messageRow({ who: nickname, bot: false, ts: new Date(at).toISOString(), tag: OUTBOX_TAGS[delivery] });
	} finally {
		sink = null;
	}
	const mode = knownMode(data.mode);
	if (mode) body.querySelector(".msg-head").append(sendModes.tag(mode));
	if (data.references) body.append(make("div", "msg-refs", lastSentLabel({ text: "", images: 0, references: data.references.length })));
	if (data.images) body.append(imageStrip(data.images));
	ownText(body, data.text);
	if (delivery !== "sending") {
		const actions = make("div", "outbox-actions");
		actions.append(outboxAction("outbox.retry", () => outbox.retry(id)), outboxAction("outbox.remove", () => outbox.remove(id)));
		body.append(actions);
	}
	body.parentElement.className += delivery === "sending" ? " sending" : " undelivered";
	return body.parentElement;
}

/** Draws only what changed, so a waiting row keeps its focus and a screen reader hears a row once per state. */
function renderOutbox() {
	const { box, rows } = outboxView;
	const entries = outbox.entries(state.current);
	let changed = false;
	for (const [id, row] of rows) {
		if (entries.some((entry) => entry.id === id && entry.state === row.state)) continue;
		row.el.remove();
		rows.delete(id);
		changed = true;
	}
	for (const entry of entries) {
		if (rows.has(entry.id)) continue;
		rows.set(entry.id, { state: entry.state, el: outboxRow(entry) });
		changed = true;
	}
	placeRows(box, entries.map((entry) => rows.get(entry.id).el));
	if (els.messages.lastElementChild !== box) {
		// An answer that is being written came in below the box.
		els.messages.append(box);
		changed = true;
	}
	if (changed) arrangeRows();
	if (entries.length > 0 && scroll.pinned) scroll.toEnd();
}
// A new row, a cleared list and a conversation switch all change the list: the box follows as its last child, with the open
// conversation's texts.
new MutationObserver(renderOutbox).observe(els.messages, { childList: true });
els.messages.append(outboxView.box);
/** Where ▲ and ▼ stop: the user sees the date above a message that begins a day. */
function rowTop(row) {
	return (lineAbove(row) ?? row).offsetTop - 8;
}
nav.prev.onclick = () => {
	const top = els.messages.scrollTop;
	const target = myRows()
		.filter((r) => rowTop(r) < top - SCROLL_EDGE_PX)
		.at(-1);
	scroll.moveTo(target ? rowTop(target) : 0);
};
nav.next.onclick = () => {
	const top = els.messages.scrollTop;
	const target = myRows().find((r) => rowTop(r) > top + SCROLL_EDGE_PX);
	scroll.moveTo(target ? rowTop(target) : els.messages.scrollHeight);
};
nav.next.ondblclick = () => scroll.moveTo(els.messages.scrollHeight);

/** `icon`: a custom agent's text icon for its bot rows (bug 284); main's rows take the icon picture. */
function messageRow({ who, bot, ts, tag, icon = null }) {
	const row = document.createElement("div");
	row.className = bot ? "msg" : "msg mine";
	if (ts) row.dataset.at = ts;
	const avatar = document.createElement("div");
	avatar.className = `avatar ${bot ? "bot-avatar" : "me-avatar"}`;
	if (bot) renderAgentAvatar(avatar, bubbleIconUrl(), icon);
	else avatar.textContent = nicknameInitial(nickname);
	const body = document.createElement("div");
	body.className = "msg-body";
	const head = document.createElement("div");
	head.className = "msg-head";
	const name = document.createElement("span");
	name.className = `msg-name${bot ? " bot" : ""}`;
	name.textContent = who;
	const time = document.createElement("span");
	time.className = "msg-time";
	time.textContent = timeLabel(ts);
	head.append(name, time);
	if (tag) {
		// tag is a string key: data-i18n lets applyI18n (web/i18n.js) redraw it on a language change (bug 260).
		const tagEl = document.createElement("span");
		tagEl.className = "msg-tag";
		tagEl.dataset.i18n = tag;
		tagEl.textContent = t(tag);
		head.append(tagEl);
	}
	body.append(head);
	row.append(avatar, body);
	out(row);
	return body;
}

// The gateway stored this user message (it echoes only accepted input), so the newest one shows "읽음" at once,
// without waiting for the model. One marker moves forward; older history pages never take it back.
const readReceipt = { el: null, seq: -1 };
function markRead(body, seq) {
	// A cleared transcript (conversation switch, reload) detaches the marker; start over for the new list.
	if (readReceipt.el && !readReceipt.el.isConnected) readReceipt.seq = -1;
	if (typeof seq !== "number" || seq <= readReceipt.seq) return;
	// data-i18n: a language change redraws the attached marker; textContent: a marker re-attached after a cleared list
	// may have missed that change (bug 260).
	readReceipt.el ??= Object.assign(document.createElement("span"), { className: "msg-read" });
	readReceipt.el.dataset.i18n = "chat.read";
	readReceipt.el.textContent = t("chat.read");
	readReceipt.seq = seq;
	body.querySelector(".msg-head")?.append(readReceipt.el);
}

function systemLine(text, error = false) {
	const div = document.createElement("div");
	div.className = `system${error ? " error" : ""}`;
	div.textContent = text;
	out(div);
}

/** Web onboarding todo 7: an error line that a new sign-in fixes carries the button to Settings > Model accounts. */
function signInLine(text) {
	const div = make("div", "system error", text);
	const button = make("button", "text-btn", t("accounts.chat.relogin"));
	button.type = "button";
	button.onclick = () => openAccounts();
	div.append(" ", button);
	out(div);
}

function renderMarkdown(el, text, markdown = marked) {
	el.dataset.raw = text;
	renderDiagramMarkdown(el, text, markdown, DOMPurify);
	for (const a of el.querySelectorAll("a")) {
		a.target = "_blank";
		a.rel = "noopener noreferrer";
	}
}

/**
 * A chat message: Markdown with a copy button on each code block and quote. The question cards and the manual use
 * renderMarkdown alone: an option of a card is a button itself and cannot hold another one.
 */
function renderMessage(el, text, rules = marked) {
	const { markdown, texts } = copyableMarkdown(rules);
	renderMarkdown(el, text, markdown);
	addCopyButtons(el, texts, copyBlock);
}

async function copyBlock(text) {
	showCopied(await copyText(text));
}

/** The memo's button says itself that it copied, so only a failure takes the notice. */
async function copyMemo(text) {
	const copied = await copyText(text);
	if (!copied) showCopied(false);
	return copied;
}

/** Question-card text (the question, the detail, an option's description) drawn like a chat message: Markdown through DOMPurify. */
function cardMarkdown(tag, className, text) {
	const el = document.createElement(tag);
	el.className = `${className} msg-text`;
	renderMarkdown(el, text);
	return el;
}

/** A card's detail: Markdown prose, except a permission request's tool input (a command), which stays literal text. */
function detailBlock(permission, text) {
	return permission ? make("div", "approval-detail", text) : cardMarkdown("div", "approval-detail", text);
}

/** A question's head on a card: the [header] chip and the hints stay plain text around the question drawn as Markdown. */
function questionHead(parts) {
	const head = make("div", "approval-qtitle");
	if (parts.header) head.append(make("span", "approval-qheader", `[${parts.header}]`));
	head.append(cardMarkdown("div", "approval-qtext", parts.text));
	if (parts.hints) head.append(make("span", "approval-qhint", parts.hints.trim()));
	return head;
}

function textBlock(parent, text, streaming = false, rules = marked) {
	const div = document.createElement("div");
	div.className = `msg-text${streaming ? " streaming" : ""}`;
	renderMessage(div, text, rules);
	parent.appendChild(div);
	return div;
}

/** My own text, stored or still on its way: Markdown that keeps every character I typed (web/typed.js). */
function ownText(parent, text) {
	return textBlock(parent, text, false, typedMarkdown(marked));
}

function ensureLiveItem(itemId, ts, fromThinking = false) {
	let entry = state.liveItems.get(itemId);
	if (!entry) {
		liveOut = true;
		let body;
		try {
			body = botRow({ ts });
		} finally {
			liveOut = false;
		}
		if (fromThinking) {
			body.parentElement.classList.add("thinking-only");
			arrangeRows();
		}
		entry = { body, text: textBlock(body, "", true), thinking: null, progress: new Map() };
		state.liveItems.set(itemId, entry);
	}
	return entry;
}

function markHasText(item) {
	const row = item.body.parentElement;
	if (!row.classList.contains("thinking-only")) return;
	row.classList.remove("thinking-only");
	arrangeRows();
}

function thinkingBlock(item) {
	if (!item.thinking) {
		const box = document.createElement("details");
		box.className = "thinking";
		box.open = true;
		const label = document.createElement("summary");
		label.dataset.i18n = "chat.thinking";
		label.textContent = t("chat.thinking");
		const pre = document.createElement("div");
		pre.className = "thinking-text";
		box.append(label, pre);
		item.body.insertBefore(box, item.text);
		item.thinking = pre;
	}
	return item.thinking;
}

const progressEls = new Map();

function renderProgress(e) {
	const d = e.data;
	const label = PROGRESS_KINDS.includes(d.kind) ? t(`progress.${d.kind}`) : d.kind;
	if (sinkSkip?.has(d.itemId)) return;
	let el = progressEls.get(d.itemId);
	if (!el) {
		el = document.createElement("div");
		el.className = "progress";
		progressEls.set(d.itemId, el);
		out(el);
	}
	const icon = make("i", "i");
	icon.style.setProperty("--i", `var(--i-${PROGRESS_ICONS[d.kind] ?? "wrench"})`);
	icon.setAttribute("aria-hidden", "true");
	const status = PROGRESS_STATES.includes(d.status) ? t(`progress.state.${d.status}`) : d.status;
	el.dataset.state = d.status;
	el.replaceChildren(icon, make("b", "", `${label} · ${status}`), make("span", "", d.summary ?? ""));
	if (d.output) el.append(drawOutput(make("div", "progress-output"), String(d.output).slice(0, 800)));
}

const PROGRESS_KINDS = ["bash", "eval", "write", "edit", "read", "ask_user_question", "zgw_work_report"];
const PROGRESS_ICONS = { bash: "square-terminal", eval: "square-terminal", write: "file-pen", edit: "file-pen", read: "file-check", ask_user_question: "inbox", zgw_work_report: "messages-square" };
const PROGRESS_STATES = ["inProgress", "completed", "failed"];
const OPTION_KEYS = {
	"Allow once": "approval.allowOnce",
	"Allow always": "approval.allowAlways",
	Deny: "approval.deny",
	"Deny with feedback": "approval.denyFeedback",
};
const OPTION_STYLE = { "Allow once": "ok", "Allow always": "neutral", Deny: "danger", "Deny with feedback": "danger" };

/** The permission options come from the engine in English; a known one reads in the UI language, any other as it is. */
function optionLabel(value) {
	return OPTION_KEYS[value] ? t(OPTION_KEYS[value]) : value;
}

/**
 * Legacy card bodies (rendered before their decision was known) share the canonical slot, revision and HTTP route;
 * only a genuinely unbound id-less card still answers over the socket.
 */
function answer(req, data) {
	const explicitId = typeof req.decisionId === "string" ? req.decisionId : null;
	const decision = decisionForCard(inbox.state, req);
	const knownAlias = explicitId === null && inbox.state.decisionIdsByAction.has(req.actionId);
	const card = cardFor(req.actionId);
	if (!inbox.online) {
		systemLine(t("decision.offline.answer"), true);
		return;
	}
	if (!decision && (explicitId || knownAlias)) {
		if (card) setCardState(card, {
			disabled: true,
			note: t(explicitId ? "common.checking" : "decision.checkInboxLatest"),
		});
		if (explicitId) void loadDecisionDetail(explicitId, card);
		return;
	}
	if (decision) {
		const mode = presentation(decision).mode;
		const current = card !== null && card.dataset.decisionRevision === String(decision.revision) && actionMatchesDecision(req, decision);
		if (!current || (mode !== "answer" && mode !== "resume") || (data.cancel === true && mode !== "answer")) {
			// The legacy body is out of date: show the canonical question and its current controls in place.
			if (card) renderCardBody(card, decision);
			else if (inbox.state.items.has(decision.id)) renderInboxItem(decision);
			return;
		}
		let response;
		if (data.cancel === true) response = { cancelled: true };
		else {
			const composed = composeResponse(decision, decision.method === "question"
				? { answers: data.answers ?? {}, comment: data.comment ?? "" }
				: decision.method === "confirm"
					? { confirmed: data.confirmed }
					: { value: data.value ?? "" });
			if (!composed.ok) {
				if (card) setCardState(card, {
					disabled: false,
					note: t(composed.reason === "incomplete" ? "decision.incomplete" : "decision.unsupported"),
				});
				return;
			}
			response = composed.response;
		}
		return submitDecision(decision.id, mode, response);
	}
	if (!beginSubmit(inbox.state, submitKey(null, req.actionId, inbox.state), "ws")) return;
	setCardBusy(req.actionId, true);
	send({
		type: "input.action",
		conv: req.conv,
		data: { actionId: req.actionId, ...data },
	});
}

const cardRequests = new WeakMap();

function cardFor(actionId) {
	return els.messages.querySelector(`.approval[data-action-id="${CSS.escape(actionId)}"]`);
}

function cardForDecision(id) {
	return els.messages.querySelector(`.approval[data-decision-id="${CSS.escape(id)}"]`);
}

/** Every mounted card of a decision; a rebound question keeps its decision id on a new card (bug 154). */
function cardsOf(decision) {
	return cardsOfDecision(els.messages.querySelectorAll(".approval"), decision.id, originalActionId(decision));
}

/** Legacy or still-loading card bodies: controls on or off plus one status line, optionally with a retry control. */
function setCardState(card, { disabled, note, retry }) {
	if (!card.classList.contains("resolved")) {
		for (const el of card.querySelectorAll("button, textarea, input")) el.disabled = disabled || el.dataset.questionInputLock === "true";
	}
	let state = card.querySelector(".approval-state");
	if (!note) {
		state?.remove();
		return;
	}
	if (!state) {
		state = make("div", "approval-meta approval-state");
		state.setAttribute("role", "status");
		card.appendChild(state);
	}
	state.replaceChildren(note);
	if (retry) {
		const button = make("button", "text-btn", t("common.retry"));
		button.type = "button";
		button.onclick = retry;
		state.append(" ", button);
	}
}

/** The socket answer of a legacy card; a canonical card renders its shared in-flight state instead. */
function setCardBusy(actionId, busy) {
	const card = cardFor(actionId);
	if (card && card.dataset.decisionRevision === undefined) setCardState(card, { disabled: busy, note: busy ? t("common.sending") : null });
}

/** Re-renders the mounted card of a decision from canonical state; an id-less card follows only its own unique alias. */
function syncCard(decision, except = null) {
	for (const card of cardsOf(decision)) {
		if (card === except) continue;
		const request = cardRequests.get(card);
		if (!request) continue;
		if (typeof request.decisionId !== "string" && decisionForAction(inbox.state, request.actionId)?.id !== decision.id) continue;
		renderCardBody(card, decision);
	}
}

/** One line of state under a canonical card: in transit, locked for review, offline, finished, or why it still waits. */
function cardStatus(decision, p, busy, review) {
	if (busy) return t("common.sending");
	if (review) return t("decision.reviewFirst");
	if (!isUnresolved(decision)) {
		if (decision.status === "delivered") return t("decision.delivered");
		if (decision.reason === "user_cancelled") return t("decision.userCancelled");
		if (decision.reason === "user_dismissed") return t("decision.userDismissed");
		if (decision.reason === "git_guard_expired") return t("decision.gitGuardExpired");
		if (decision.reason === "git_guard_ended") return t("decision.gitGuardEnded");
		if (decision.reason === "git_guard_unsent") return t("decision.gitGuardUnsent");
		if (decision.reason === "git_guard_replaced") return t("decision.gitGuardReplaced");
		if (decision.reason === "no_longer_needed") return t("decision.noLongerNeeded");
		return t(decision.supersededBy ? "decision.superseded" : "decision.closed");
	}
	if (!inbox.online) return t("decision.offline.answer");
	return p.kind === "live" ? null : waitReason(decision);
}

/**
 * The decision-backed card shows the inbox item's fields over the same draft, lock, reference, notes and controls,
 * inside its message frame; the canonical state decides what it offers, never the historical action.resolved.
 */
function renderCardBody(card, decision) {
	const p = presentation(decision);
	const payload = decision.payload && typeof decision.payload === "object" ? decision.payload : {};
	const request = cardRequests.get(card);
	const form = formFor(decision);
	const busy = isSubmitting(inbox.state, decision);
	const review = isReviewRequired(inbox.state, decision.id);
	const locked = busy || !inbox.online || review;
	card.dataset.decisionId = decision.id;
	card.dataset.decisionRevision = String(decision.revision);
	card.classList.toggle("resolved", p.terminal || !isUnresolved(decision));
	card.setAttribute("aria-busy", String(busy));
	const tool = isToolCard(decision);
	const name = (tool || payload.title ? null : request?.title) || decisionTitle(decision);
	const head = make("div", "approval-title", isUnresolved(decision) && p.form ? t("approval.waiting", { title: name }) : name);
	if (isUnresolved(decision)) {
		const link = make("button", "link-btn", t("approval.inInbox"));
		link.type = "button";
		link.onclick = () => openInboxAt(decision.id);
		head.append(link);
	}
	const nodes = [head];
	if (!tool && payload.detail) nodes.push(detailBlock(decision.permission, payload.detail));
	// A question cancelled by deleting it from the inbox stores { cancelled: true }, which is not an answer the user gave.
	if (decision.answer && !tool && decision.reason !== "user_cancelled") nodes.push(make("div", "inbox-note", t("decision.myAnswer", { answer: describeAnswer(decision.answer) })));
	if (tool) nodes.push(...renderToolGrantFields(decision, p, locked));
	else if (p.form) nodes.push(...renderAnswerFields(decision, form, locked, () => syncDecisionSurfaces(decisionById(inbox.state, decision.id) ?? decision, card)));
	else {
		const saved = renderSavedChoices(decision);
		if (saved) nodes.push(saved);
	}
	const lost = renderReference(decision);
	if (lost) nodes.push(lost);
	const kind = tool ? toolCardTitle(decision) : decision.permission ? t("approval.permission") : decision.method === "question" ? t("approval.question") : decision.method;
	const binding = p.kind === "live" || tool ? "" : ` · ${bindingLabel(decision)}`;
	nodes.push(make("div", "approval-meta", `${deadlineLabel(decision.deadlineAt)} · ${kind}${binding}`));
	const status = cardStatus(decision, p, busy, review);
	if (status) {
		const state = make("div", "approval-meta approval-state", status);
		state.setAttribute("role", "status");
		nodes.push(state);
	}
	const note = inbox.notes.get(decision.id);
	if (note) {
		const el = make("div", `inbox-note${note.error ? " error" : ""}`, note.text);
		el.setAttribute("role", "status");
		nodes.push(el);
	}
	const actions = renderDecisionActions(decision, p, { locked, busy, review, surface: "card" });
	if (actions.childElementCount) nodes.push(actions);
	card.replaceChildren(...nodes);
}

/** `ts`: the envelope time, used when a stored card (a report-born replacement) carries no createdAt/deadlineAt. */
function renderApproval(req, resolved, ts) {
	const card = document.createElement("div");
	card.className = "approval";
	card.dataset.actionId = req.actionId;
	const explicitId = typeof req.decisionId === "string" ? req.decisionId : null;
	if (explicitId) card.dataset.decisionId = explicitId;
	cardRequests.set(card, req);
	const body = botRow({ ts: req.createdAt ? new Date(req.createdAt).toISOString() : ts, tag: req.permission ? "approval.permissionRequest" : "approval.question" });
	body.appendChild(card);
	body.parentElement.dataset.asks = "";
	// An answer that is being written stands below the card and breaks off from it at once.
	if (!sink) arrangeRows();
	const decision = decisionForCard(inbox.state, req);
	if (decision) {
		renderCardBody(card, decision);
		return;
	}
	renderLegacyBody(card, req);
	if (explicitId) {
		setCardState(card, { disabled: true, note: t("common.checking") });
		void loadDecisionDetail(explicitId, card);
	} else if (resolved) markResolved(card, resolved);
}

/** The request's own question and controls, for a card whose decision is not (yet) known. */
function renderLegacyBody(card, req) {
	const title = document.createElement("div");
	title.className = "approval-title";
	title.textContent = req.title || t("approval.confirmRequest");
	card.append(title);
	if (req.detail) card.append(detailBlock(req.permission, req.detail));
	const meta = document.createElement("div");
	meta.className = "approval-meta";
	meta.textContent = `${deadlineLabel(req.deadlineAt)} · ${req.permission ? t("approval.permission") : req.method === "question" ? t("approval.question") : req.method}`;
	const actions = document.createElement("div");
	actions.className = "approval-actions";
	const button = (label, cls, onClick) => {
		const b = document.createElement("button");
		b.className = `btn ${cls}`;
		b.textContent = label;
		b.onclick = onClick;
		return b;
	};
	if (req.method === "question") {
		const picked = new Map();
		const texts = new Map();
		for (const q of req.questions) {
			const block = document.createElement("div");
			block.className = "approval-question";
			const head = questionHead({ header: q.header ?? "", text: q.question, hints: q.multiSelect ? t("approval.multiSelect") : "" });
			const opts = document.createElement("div");
			opts.className = "approval-options";
			const chosen = new Set();
			picked.set(q.id, chosen);
			const other = document.createElement("textarea");
			other.className = "approval-input";
			other.rows = 1;
			other.placeholder = t("approval.otherPlaceholder");
			const hint = makeQuestionLockHint();
			const controls = { opts, other, hint };
			const refreshLock = () => syncQuestionLock(controls, questionInputLock(q, { selected: [...chosen], text: other.value }));
			for (const o of q.options) {
				const b = button(o.label, "neutral", () => {
					if (chosen.has(o.label)) chosen.delete(o.label);
					else {
						if (!q.multiSelect) chosen.clear();
						chosen.add(o.label);
					}
					for (const el of opts.children) el.classList.toggle("picked", chosen.has(el.dataset.label));
					refreshLock();
				});
				b.dataset.label = o.label;
				if (o.description) b.append(cardMarkdown("small", "approval-option-desc", o.description));
				opts.append(b);
			}
			other.oninput = refreshLock;
			refreshLock();
			texts.set(q.id, other);
			block.append(head, opts, other, hint);
			card.append(block);
		}
		const comment = document.createElement("textarea");
		comment.className = "approval-input";
		comment.rows = 2;
		comment.placeholder = t("approval.commentPlaceholder");
		card.append(comment);
		actions.append(
			button(t("common.send"), "ok", () => {
				const answers = {};
				for (const q of req.questions) {
					const selected = [...picked.get(q.id)];
					const text = texts.get(q.id).value.trim();
					if (selected.length || text) answers[q.id] = text ? { selected, text } : { selected };
				}
				if (!Object.keys(answers).length && !comment.value.trim()) return;
				answer(req, { answers, comment: comment.value.trim() });
			}),
			button(t("common.cancel"), "neutral", () => answer(req, { cancel: true })),
		);
	} else if (req.method === "select") {
		for (const opt of req.options) {
			actions.append(button(optionLabel(opt), req.permission ? (OPTION_STYLE[opt] ?? "neutral") : "neutral", () => answer(req, { value: opt })));
		}
		actions.append(button(t("common.cancel"), "neutral", () => answer(req, { cancel: true })));
	} else if (req.method === "confirm") {
		actions.append(button(t("common.yes"), "ok", () => answer(req, { confirmed: true })), button(t("common.no"), "danger", () => answer(req, { confirmed: false })));
	} else {
		const box = document.createElement("textarea");
		box.className = "approval-input";
		box.rows = req.method === "editor" ? 6 : 2;
		box.value = "";
		card.append(box);
		actions.append(button(t("common.send"), "ok", () => answer(req, { value: box.value })), button(t("common.cancel"), "neutral", () => answer(req, { cancel: true })));
	}
	card.append(meta, actions);
}

function markResolved(card, res) {
	card.classList.add("resolved");
	card.querySelector(".approval-state")?.remove();
	for (const el of card.querySelectorAll("button, textarea, input")) el.disabled = true;
	const a = res.answer ?? {};
	let label = t("approval.cancelled");
	if (a.kind === "value") label = t("approval.chosen", { value: optionLabel(a.value) });
	else if (a.kind === "question" && res.by === "user") {
		const parts = Object.values(a.answers ?? {}).map((x) => [...(x.selected ?? []), x.text].filter(Boolean).join(", "));
		if (a.comment) parts.push(a.comment);
		label = t("approval.answered", { value: parts.join(" / ") || t("common.none") });
	}
	else if (a.kind === "confirm") label = t(a.confirmed ? "common.yes" : "common.no");
	const by = { timeout: t("approval.byTimeout"), cancelled: t("approval.byCancelled") }[res.by] ?? "";
	const note = document.createElement("div");
	note.className = "approval-meta";
	note.textContent = `${label}${by}${a.reason ? ` · ${a.reason}` : ""}`;
	card.appendChild(note);
}

// ---- 에이전트 협업 카드 (agent-collaboration-292 task 11, C-10). web/collaboration.js decides; this block draws one card per request
// in the open conversation's transcript (at the event that first named it), keeps it current from later events and the
// owner listing, and sends the owner actions (cancel, recheck, download) whose refusals are shown as they are. A card's state
// moves only through the request revision fence of web/collaboration.js (live events, listing rows, cancel receipts alike);
// `listing` is the network order of listing loads (raised per load and per reset), not a request revision.
const collab = { conv: null, cards: emptyCards(), lines: new Map(), listing: 0 };

function resetCollaboration(conv) {
	collab.conv = conv;
	collab.cards = emptyCards();
	collab.lines = new Map();
	collab.listing += 1;
}

function collaborationCardEl(requestId) {
	const selector = `.collaboration-card[data-request-id="${CSS.escape(requestId)}"]`;
	return sink?.querySelector(selector) ?? els.messages.querySelector(selector);
}

// While agents are locked the page has no agent list (improvement 592): a card names an agent it cannot find by the neutral name, not as a deleted agent.
function collaborationContext() {
	return { agents: agentState.list, agentId: currentConversation()?.agentId ?? null, mainName: agentName, unnamedAgent: agentState.locked ? t("agents.locked.name") : null };
}

function renderCollaborationEvent(e, fromHistory) {
	const outcome = applyCollaborationEvent(collab.cards, e);
	collab.cards = outcome.cards;
	if (outcome.notice) {
		systemLine(outcome.notice, e.type === "agent.collaboration.blocked");
		return;
	}
	if (!outcome.requestId || !outcome.change) return;
	const card = collab.cards.get(outcome.requestId);
	if (!card || card.seq === null) return;
	const existing = collaborationCardEl(outcome.requestId);
	if (existing) fillCollaborationCard(existing, card);
	else if (outcome.change === "created") out(buildCollaborationCard(card));
	if (!fromHistory && !existing && card.state === null && collab.conv === state.current) void loadCollaborationListing(collab.conv);
}

function buildCollaborationCard(card) {
	const el = make("div", "collaboration-card");
	el.dataset.requestId = card.requestId;
	el.setAttribute("role", "group");
	fillCollaborationCard(el, card);
	return el;
}

function collaborationFileList(requestId, files, withSize) {
	const list = make("ul", "collab-files");
	for (const file of files) {
		const li = make("li", "collab-file");
		li.dataset.artifactId = file.artifactId;
		li.dataset.name = file.name;
		if (file.sha256) li.dataset.sha256 = file.sha256;
		const name = make("span", "collab-file-name", file.name);
		name.title = file.artifactId;
		li.append(name);
		if (withSize && file.size) li.append(make("span", "collab-file-size", file.size));
		const download = peButton(t("collab.download"), null, null, "text-btn");
		download.dataset.action = "collaboration-download";
		download.setAttribute("aria-label", t("collab.download.label", { name: file.name }));
		li.append(download);
		list.append(li);
	}
	return list;
}

function fillCollaborationCard(el, card) {
	const view = cardView(card, collaborationContext());
	el.dataset.state = view.state ?? "unconfirmed";
	el.classList.toggle("outgoing", view.outgoing);
	el.setAttribute("aria-label", `${view.title} · ${view.stateLabel}`);
	const head = make("div", "collab-head");
	head.append(make("span", "collab-title", view.title));
	if (view.kindLabel) head.append(make("span", "collab-kind", view.kindLabel));
	const stateEl = make("span", `collab-state ${view.tone}`, view.stateLabel);
	stateEl.dataset.state = view.state ?? "unconfirmed";
	head.append(stateEl);
	if (view.ts) head.append(make("span", "collab-time", timeLabel(view.ts)));
	const parties = make("div", "collab-parties");
	const from = make("span", "collab-party", `${t("collab.from")} `);
	from.append(make("b", "", view.from));
	const to = make("span", "collab-party", `${t("collab.to")} `);
	to.append(make("b", "", view.to));
	parties.append(from, make("span", "collab-arrow", "→"), to);
	const children = [head, parties];
	if (view.text) children.push(make("div", "collab-text", view.text));
	if (view.inputs.length) {
		const section = make("div", "collab-section");
		section.append(make("div", "collab-section-label", t("collab.inputs")), collaborationFileList(card.requestId, view.inputs, false));
		children.push(section);
	}
	if (view.result) {
		const section = make("div", "collab-section collab-result");
		section.append(make("div", "collab-section-label", t("collab.result")));
		section.append(view.result.text ? make("div", "collab-text", view.result.text) : make("div", "collab-note", t("collab.result.none")));
		if (view.result.files.length) section.append(make("div", "collab-section-label", t("collab.files")), collaborationFileList(card.requestId, view.result.files, true));
		children.push(section);
	}
	if (view.replied) children.push(make("div", "collab-note", t("collab.replied")));
	for (const note of view.notes) children.push(make("div", `collab-note${note.error ? " error" : ""}`, note.text));
	const line = make("div", "collab-line");
	line.setAttribute("role", "status");
	const last = collab.lines.get(card.requestId);
	if (last) {
		line.textContent = last.text;
		line.classList.toggle("error", last.error);
	}
	children.push(line);
	const actions = make("div", "collab-actions");
	if (view.cancellable) {
		const cancel = peButton(t("collab.cancel"), null, null, "text-btn danger");
		cancel.dataset.action = "collaboration-cancel";
		cancel.setAttribute("aria-label", t("collab.cancel.label", { id: card.requestId.slice(0, 8) }));
		cancel.disabled = cancelRequest(card) === null;
		actions.append(cancel);
	}
	const recheck = peButton(t("collab.recheck"), null, null, "text-btn");
	recheck.dataset.action = "collaboration-recheck";
	actions.append(recheck);
	children.push(actions);
	el.replaceChildren(...children);
}

function refreshCollaborationCards() {
	for (const [requestId, card] of collab.cards) {
		const el = collaborationCardEl(requestId);
		if (el) fillCollaborationCard(el, card);
	}
}

function setCollaborationLine(requestId, text, error) {
	collab.lines.set(requestId, { text, error });
	const el = collaborationCardEl(requestId);
	const card = collab.cards.get(requestId);
	if (el && card) fillCollaborationCard(el, card);
}

// Owner actions (cancel, download) carry the 294 caller helper proof: the HttpOnly client cookie plus a page nonce
// issued by POST /api/agent-tool-client. A stale nonce is renewed once.
let collaborationNonce = null;
async function collaborationOwnerHeaders(fresh) {
	if (fresh || !collaborationNonce) {
		collaborationNonce = null;
		try {
			const issued = await fetch("/api/agent-tool-client", { method: "POST", headers: { "x-zigmini-agent-tool-client": "1" } });
			const body = await issued.json().catch(() => null);
			if (issued.ok && typeof body?.pageNonce === "string") collaborationNonce = body.pageNonce;
		} catch {}
	}
	return collaborationNonce ? { "x-zigmini-agent-tool-client": "1", "x-zigmini-page-nonce": collaborationNonce } : { "x-zigmini-agent-tool-client": "1" };
}

async function collaborationFetch(request, retried = false) {
	const owner = request.method === "POST";
	let res;
	try {
		const headers = owner ? { ...(request.headers ?? {}), ...(await collaborationOwnerHeaders(retried)) } : request.headers;
		res = await fetch(request.path, { method: request.method, headers, body: request.body });
	} catch {
		return { status: 0, body: null, res: null };
	}
	const body = await res.clone().json().catch(() => null);
	if (owner && !retried && res.status === 403 && (body?.error === "page_nonce_invalid" || body?.error === "agent_tool_client_required")) return collaborationFetch(request, true);
	return { status: res.status, body, res };
}

async function loadCollaborationListing(conv, requestId = null) {
	if (!conv) return;
	const stamp = ++collab.listing;
	const { status, body } = await collaborationFetch(listingRequest(conv));
	if (collab.conv !== conv || collab.listing !== stamp) return;
	const outcome = listingOutcome(status, body);
	if (outcome.ok) {
		const merged = mergeRequestListing(collab.cards, body);
		collab.cards = merged.cards;
		for (const id of merged.changed) {
			const el = collaborationCardEl(id);
			const card = collab.cards.get(id);
			if (el && card) fillCollaborationCard(el, card);
		}
	} else console.warn("collaboration listing:", status, body);
	if (requestId) setCollaborationLine(requestId, outcome.line, !outcome.ok);
}

async function cancelCollaboration(requestId, button) {
	const request = cancelRequest(collab.cards.get(requestId));
	if (!request) return;
	button.disabled = true;
	const conv = collab.conv;
	const { status, body } = await collaborationFetch(request);
	if (collab.conv !== conv) return;
	const outcome = cancelOutcome(status, body, requestId);
	if (outcome.ok) collab.cards = applyRequestReceipt(collab.cards, requestId, body).cards;
	setCollaborationLine(requestId, outcome.line, !outcome.ok);
}

function saveBlob(blob, name) {
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	document.body.append(link);
	link.click();
	link.remove();
	URL.revokeObjectURL(url);
}

async function sha256Hex(bytes) {
	if (!globalThis.crypto?.subtle) return null;
	const hash = await crypto.subtle.digest("SHA-256", bytes);
	return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function downloadCollaborationFile(requestId, item, button) {
	const artifactId = item?.dataset.artifactId;
	if (!artifactId) return;
	const name = item.dataset.name || artifactId;
	button.disabled = true;
	const conv = collab.conv;
	const { status, body, res } = await collaborationFetch({ method: "POST", path: artifactPath(artifactId) });
	let digests = { expected: item.dataset.sha256 ?? null, header: null, computed: null };
	let blob = null;
	if (status === 200 && res) {
		blob = await res.blob();
		digests = { ...digests, header: res.headers.get("x-zgw-artifact-sha256"), computed: await sha256Hex(new Uint8Array(await blob.arrayBuffer())) };
	}
	const outcome = downloadOutcome(name, status, body, digests);
	if (outcome.ok && blob) saveBlob(blob, name);
	if (collab.conv === conv) setCollaborationLine(requestId, outcome.line, !outcome.ok);
}

els.messages.addEventListener("click", (ev) => {
	const button = ev.target instanceof Element ? ev.target.closest("[data-action^='collaboration-']") : null;
	if (!(button instanceof HTMLButtonElement) || button.disabled) return;
	const requestId = button.closest(".collaboration-card")?.dataset.requestId;
	if (!requestId) return;
	switch (button.dataset.action) {
		case "collaboration-cancel": void cancelCollaboration(requestId, button); break;
		case "collaboration-recheck": void loadCollaborationListing(collab.conv, requestId); break;
		case "collaboration-download": void downloadCollaborationFile(requestId, button.closest("[data-artifact-id]"), button); break;
	}
});

function renderEvent(e, fromHistory = false) {
	renderSeq = typeof e.seq === "number" ? e.seq : null;
	renderAt = e.ts ?? null;
	switch (e.type) {
		case "message.user": {
			if (decisionCommand(e)) break;
			const tag = e.data.trust === "owner-voice" ? "chat.tag.voice" : undefined;
			const mode = knownMode(e.data.mode);
			const body = messageRow({ who: nickname, bot: false, ts: e.ts, tag });
			if (mode) body.querySelector(".msg-head").append(sendModes.tag(mode));
			const quoted = sentReferences(e.data);
			if (quoted.length) body.appendChild(sentReferenceBlock(quoted, roleLabels()));
			if (Array.isArray(e.data.images) && e.data.images.length) body.appendChild(imageStrip(e.data.images));
			if (Array.isArray(e.data.attachments)) body.appendChild(sentDocumentBlock(e.data.attachments));
			ownText(body, visibleOwnerText(e.data));
			const documents = (Array.isArray(e.data.attachments) ? e.data.attachments : []).filter(validDocument);
			if (documents.length) documentSources.set(`${e.conv}:${e.seq}`, documents);
			const source = referenceSource(e) ?? (documents.length ? {
				seq: e.seq, role: "user", text: documents.map(d => d.name).join(", "), images: [],
			} : null);
			if (source) {
				markReferenceable(body.parentElement, source);
				bookmark.offer(body.parentElement, e.seq);
			}
			setLastSent(nextLastSent(lastSent.rec, e));
			rememberSent(e);
			markRead(body, e.seq);
			if (mode && !fromHistory) riseFrom(body.parentElement, els.input.getBoundingClientRect().top);
			break;
		}
		case "message.precomment": {
			// Main's one-line notice before longer work: its own lighter, smaller message, never merged into the answer.
			const body = botRow({ ts: e.ts, tag: "chat.tag.notice" });
			body.parentElement.classList.add("precomment");
			textBlock(body, e.data.text ?? "");
			bookmark.offer(body.parentElement, e.seq);
			break;
		}
		case "message.delta": {
			const item = ensureLiveItem(e.data.itemId, e.ts);
			markHasText(item);
			renderMessage(item.text, (item.text.dataset.raw ?? "") + e.data.delta);
			break;
		}
		case "thinking.delta": {
			const item = ensureLiveItem(e.data.itemId, e.ts, true);
			thinkingBlock(item).textContent += e.data.delta;
			break;
		}
		case "thinking.final": {
			const item = ensureLiveItem(e.data.itemId, e.ts, true);
			thinkingBlock(item).textContent = e.data.text;
			break;
		}
		case "message.final": {
			const item = state.liveItems.get(e.data.itemId);
			let body;
			if (item) {
				markHasText(item);
				renderMessage(item.text, e.data.text);
				item.text.classList.remove("streaming");
				state.liveItems.delete(e.data.itemId);
				body = item.body;
				const row = body.parentElement;
				if (row.parentNode) placeRow(row.parentNode, row, renderSeq ?? hist.newest);
			} else {
				body = botRow({ ts: e.ts });
				textBlock(body, e.data.text);
			}
			const source = referenceSource(e);
			if (source) {
				markReferenceable(body.parentElement, source);
				bookmark.offer(body.parentElement, e.seq);
			}
			body.parentElement.dataset.answered = "";
			if (!sink) arrangeRows();
			turnStats.accept(e, body);
			break;
		}
		case "message.stats":
			turnStats.accept(e);
			break;
		case "progress.update":
			renderProgress(e);
			break;
		case "action.request":
			renderApproval({ conv: e.conv, ...e.data }, resolvedSeen.get(e.data.actionId) ?? null, e.ts);
			break;
		case "action.resolved": {
			resolvedSeen.set(e.data.actionId, e.data);
			const card = cardFor(e.data.actionId);
			// A canonical card already shows its decision's outcome; the stored resolution is historical context only.
			if (card && !card.classList.contains("resolved") && card.dataset.decisionRevision === undefined) markResolved(card, e.data);
			break;
		}
		case "turn.started":
			if (!fromHistory) systemLine(turnStartedLine(speaker()));
			break;
		case "turn.completed": {
			if (!sink) {
				for (const item of state.liveItems.values()) {
					item.text.classList.remove("streaming");
					// An answer that never got its message.final stops floating last and keeps this place.
					const row = item.body.parentElement;
					if (row.dataset.live !== undefined && row.parentNode) placeRow(row.parentNode, row, renderSeq ?? hist.newest);
				}
				state.liveItems.clear();
			}
			// One main answer ended (turn.completed); a work finishing is reported separately. A normal end shows only in the
			// event log.
			const endLine = chatTurnEndLine(e.data);
			if (endLine) systemLine(endLine);
			break;
		}
		case "conversation.thread":
			els.thread.textContent = `thread ${e.data.threadId}`;
			break;
		case "message.collaboration":
		case "agent.collaboration.status":
		case "agent.collaboration.blocked":
		case "agent.collaboration.waiting_owner":
		case "agent.collaboration.delivery_unknown":
			renderCollaborationEvent(e, fromHistory);
			break;
		case "error":
			// The hub marks an error that a new sign-in fixes with the action "login" (src/hub.ts turnError and a failed compaction).
			if (e.data?.action === "login") signInLine(t("chat.error", { message: e.data.message }));
			else systemLine(e.data?.kind === "agent-definition" ? t("agent.definitionError") : lockedErrorLine(e.data, t) ?? t("chat.error", { message: e.data.message }), true);
			break;
		case "notice":
			// The C-4 collaboration fallback repeats a message this page already draws as its card.
			if (isCollaborationFallback(e)) break;
			systemLine(t("chat.notice", { message: agentWarningText(e.data) ?? e.data.message }), e.data.level === "error");
			break;
	}
	renderSeq = null;
	renderAt = null;
	// A step that is hidden is nothing new to read, so it calls nobody down.
	if (!sink && !(e.type === "progress.update" && els.messages.classList.contains("no-steps"))) scrollToBottom();
}

/**
 * The rows of the chats in the menu, by conversation. A row is made once and only changed after that: one that is built anew
 * would lose the mark that is on its way to it (web/motion.js).
 */
const convRows = new Map();
function renderConversations() {
	const rows = [];
	renderAgentGroup();
	for (const c of mainConversations(state.conversations)) {
		let row = convRows.get(c.id);
		if (!row) {
			const button = make("button", "nav-item");
			button.type = "button";
			const icon = make("i", "i");
			icon.style.setProperty("--i", "var(--i-messages-square)");
			icon.setAttribute("aria-hidden", "true");
			row = { li: make("li"), name: make("span", "nav-text") };
			button.append(icon, row.name, make("span", "dot"));
			button.onclick = () => {
				pages.show("chat");
				if (c.id !== state.current) selectConversation(c.id);
			};
			row.li.append(button);
			convRows.set(c.id, row);
		}
		row.li.classList.toggle("pending", Boolean(state.pendingByConv.get(c.id)));
		row.name.textContent = c.id === "main" ? t("nav.chat") : c.title;
		rows.push(row.li);
	}
	keep(els.convList, rows);
	pages.mark();
}

const lastSent = { el: $("last-sent"), rec: null };
function setLastSent(rec) {
	lastSent.rec = rec;
	const label = lastSentLabel(rec);
	lastSent.el.dataset.label = t("chat.lastSent.prefix");
	lastSent.el.hidden = !label;
	lastSent.el.textContent = label;
	lastSent.el.title = lastSentTooltip(rec);
	lastSent.el.classList.remove("open");
	lastSent.el.setAttribute("aria-expanded", "false");
}
// The first history page may hold no own message; scan older pages without rendering them until one appears.
function seekLastSent(conv, before) {
	if (!send({ type: "history.get", conv, before, limit: HISTORY_PAGE })) return;
	historyRequests.push({ kind: "lastsent", conv });
}
function onLastSentPage(request, page) {
	if (request.conv !== state.current || lastSent.rec) return;
	const newest = page.events.findLast((e) => e.type === "message.user" && !decisionCommand(e));
	if (newest) setLastSent(nextLastSent(null, newest));
	else if (page.hasMore && page.events.length) seekLastSent(request.conv, page.events[0].seq);
}
function toggleLastSent() {
	const open = lastSent.el.classList.toggle("open");
	lastSent.el.textContent = open ? lastSentTooltip(lastSent.rec) : lastSentLabel(lastSent.rec);
	lastSent.el.setAttribute("aria-expanded", String(open));
}
lastSent.el.addEventListener("click", toggleLastSent);
lastSent.el.addEventListener("keydown", (ev) => {
	if (ev.key !== "Enter" && ev.key !== " ") return;
	ev.preventDefault();
	toggleLastSent();
});

const recall = { rec: createRecall(), sent: [] };
function rememberSent(e) {
	const text = String(e.data.text ?? "");
	if (!text.trim()) return;
	const seq = typeof e.seq === "number" ? e.seq : Number.POSITIVE_INFINITY;
	let at = recall.sent.length;
	while (at > 0 && recall.sent[at - 1].seq > seq) at--;
	recall.sent.splice(at, 0, { seq, text });
	if (at === recall.sent.length - 1) resetRecall(recall.rec);
}

function clearMessages(conv) {
	els.messages.innerHTML = "";
	resetCollaboration(conv);
	turnStats.reset(conv);
	setLastSent(null);
	recall.sent.length = 0;
	resetRecall(recall.rec);
	scroll.pinned = true;
	state.liveItems.clear();
	progressEls.clear();
	resolvedSeen.clear();
	hist = { conv, oldest: null, newest: 0, hasMore: false, loading: false, seen: new Set() };
	renderSecuritySurfaces();
}

/** `resume`: after a reconnect, keep what is on screen and fetch only the events missed meanwhile. */
function selectConversation(requested, resume = false) {
	if (agentState.locked && !selectableWhileLocked(state.conversations.find((c) => c.id === requested))) return selectConversation("main", resume);
	// Improvement 262: a hidden conversation (old "+" conversation, a decision or link that names one) opens main.
	const id = shownConversation(state.conversations, requested);
	const changing = id !== state.current;
	const canResume = resume && id === state.current && hist.conv === id && hist.newest > 0;
	if (id !== state.current) {
		saveDocumentDraftView();
		clearPendingReportSpeech(state.current);
		clearReferences(refs.state);
		renderReferences();
		resetSlashCommands();
	}
	state.current = id;
	bookmark.show();
	void loadModels();
	if (changing) restoreDocumentDraftView();
	documents.close();
	documents.render();
	const conv = state.conversations.find((c) => c.id === id);
	els.title.textContent = conv ? conv.title : id;
	els.thread.textContent = conv?.threadId ? `thread ${conv.threadId}` : "";
	renderAgentHeader();
	renderConversations();
	renderAgentProfile();
	renderComposerMode();
	renderInterrupt();
	renderOmo();
	renderSessionTransition();
	if (canResume) {
		sendHistory({ conv: id, after: hist.newest });
		return;
	}
	clearMessages(id);
	sendHistory({ conv: id, limit: HISTORY_PAGE });
}

function sendHistory(data) {
	if (!send({ type: "history.get", ...data })) return false;
	historyRequests.push({ kind: "chat", conv: data.conv });
	return true;
}

function trackSeq(e) {
	if (!e.seq) return;
	hist.seen.add(e.seq);
	hist.newest = Math.max(hist.newest, e.seq);
	if (hist.oldest === null || e.seq < hist.oldest) hist.oldest = e.seq;
}

function applyHistory(events) {
	for (const e of events) if (e.type === "action.resolved") resolvedSeen.set(e.data.actionId, e.data);
	for (const e of events) {
		trackSeq(e);
		if (e.type === "turn.started") state.running.add(state.current);
		if (e.type === "turn.completed") state.running.delete(state.current);
		if (e.type === "message.final") {
			setLastText(e.conv, e.seq, e.data.text);
			rememberFinal(e.conv, e.seq, e.data.text);
		}
		if (e.type !== "action.resolved") renderEvent(e, true);
	}
	for (const item of state.liveItems.values()) item.text.classList.remove("streaming");
	renderInterrupt();
	scrollToBottom(true);
}

/** `ts`: when the gateway sent the page. */
function applyHistoryPage(page, ts) {
	// Bug 880: the part of the answer being written that is on screen. The end of an earlier turn in this page lets go of every live row.
	const part = page.live && state.liveItems.get(page.live.itemId);
	if (page.mode === "before") {
		prependOlder(page);
	} else if (page.mode === "after") {
		// Bug 82: a live frame may have raised hist.newest before this page came; keep every event not yet on screen.
		const missed = unseenEvents(page.events, hist.seen);
		for (const e of missed) {
			trackSeq(e);
			if (e.type === "turn.started") state.running.add(state.current);
			if (e.type === "turn.completed") state.running.delete(state.current);
			if (e.type === "message.final") {
				setLastText(e.conv, e.seq, e.data.text);
				rememberFinal(e.conv, e.seq, e.data.text);
			}
			renderEvent(e, true);
		}
		renderInterrupt();
	} else {
		if (page.reset) clearMessages(state.current);
		hist.hasMore = page.hasMore;
		// Bug 717: a waiting text goes out before this page is asked for, so its live frame may already be on screen.
		applyHistory(unseenEvents(page.events, hist.seen));
		fillViewport();
	}
	if (page.live) {
		// All that was sent of that answer. It takes the place of the part, and the next delta goes on behind it.
		const { itemId, text } = page.live;
		if (part) {
			state.liveItems.set(itemId, part);
			part.text.dataset.raw = "";
			part.text.classList.add("streaming");
			placeRow(els.messages, part.body.parentElement, null);
			arrangeRows();
		}
		renderEvent({ type: "message.delta", ts, data: { itemId, delta: text } });
	}
	if (page.mode !== "before" && collab.cards.size > 0) void loadCollaborationListing(state.current);
	if (page.mode !== "before" && !lastSent.rec && hist.hasMore && hist.oldest !== null) seekLastSent(state.current, hist.oldest);
	const referencedIds = new Set();
	for (const card of els.messages.querySelectorAll(".approval")) {
		const request = cardRequests.get(card);
		if (typeof request?.decisionId === "string") referencedIds.add(request.decisionId);
		if (card.dataset.decisionId !== undefined) referencedIds.add(card.dataset.decisionId);
	}
	pruneDetails(inbox.state, referencedIds);
	locate();
}

function loadOlder(limit = HISTORY_PAGE) {
	if (!hist.hasMore || hist.loading || hist.oldest === null) return;
	hist.loading = sendHistory({ conv: state.current, before: hist.oldest, limit });
}

/** Keeps paging back while the loaded history is too short to scroll. */
function fillViewport() {
	if (els.messages.scrollHeight <= els.messages.clientHeight + 40) loadOlder();
}

function prependOlder(page) {
	hist.loading = false;
	hist.hasMore = page.hasMore;
	if (page.events.length === 0) return;
	for (const e of page.events) if (e.type === "action.resolved") resolvedSeen.set(e.data.actionId, e.data);
	for (const e of page.events) if (typeof e.seq === "number") hist.seen.add(e.seq);
	const box = document.createElement("div");
	const liveBefore = new Set(state.liveItems.keys());
	sink = box;
	sinkSkip = new Set(progressEls.keys());
	try {
		for (const e of page.events) if (e.type !== "action.resolved") renderEvent(e, true);
	} finally {
		sink = null;
		sinkSkip = null;
	}
	for (const [key, item] of state.liveItems) {
		if (liveBefore.has(key)) continue;
		item.text.classList.remove("streaming");
		state.liveItems.delete(key);
	}
	const m = els.messages;
	const height = m.scrollHeight;
	const top = m.scrollTop;
	m.prepend(...box.childNodes);
	arrangeRows();
	scroll.place(top + (m.scrollHeight - height));
	scroll.shift(m.scrollHeight - height);
	hist.oldest = Math.min(hist.oldest ?? Infinity, page.events[0].seq);
	updateScrollNav();
	// A page of steps that are hidden moves nothing, so no scroll would ask for the next one.
	if (m.scrollHeight === height) loadOlder();
	else fillViewport();
}

function recountPending(approvals) {
	state.pendingByConv.clear();
	for (const a of approvals) state.pendingByConv.set(a.conv, (state.pendingByConv.get(a.conv) ?? 0) + 1);
}

function onServerEvent(e, generation, statusGeneration) {
	if (e.type === "message.user") finishDocumentSubmission(e, true);
	if (e.type !== "security-check.held") devLog("in", e);
	// "지금 적용" requests waiting for their rotation see every event first (agent-ux todo 21).
	for (const wait of applyWaits) wait(e);
	if (reconcileAgents(e, agentState.list)) void loadAgents();
	if (e.seq && e.conv === state.current && hist.conv === e.conv && hist.seen.has(e.seq)) return;
	if (e.conv === state.current && ["agent.applied", "session.rotated", "turn.completed"].includes(e.type)) void loadModels();
	switch (e.type) {
		case "input.receipt":
			return;
		case "state.snapshot":
			state.sendModes = e.data.capabilities?.sendModes === 1;
			documents.snapshot(e.data);
			state.conversations = e.data.conversations;
			recountPending(e.data.approvals);
			state.sessionTransitions = new Set(e.data.sessionTransitions ?? []);
			applyActivitySnapshot(activity, generation, e.data);
			tellLogoTurn();
			applyWorkStatusSnapshot(workStatus, statusGeneration, e.data);
			renderWorkStatusAll();
			setOmo(e.data.omo);
			void syncInbox({ reset: true });
			void loadAgents();
			bookmark.receive(e.data.bookmark ?? e.data.bookmarkNotice ?? null);
			selectConversation(state.current, true);
			return;
		case "bookmark.updated":
			bookmark.receive(e.data.seq ?? e.data.notice ?? null);
			return;
		case "attachment.updated":
			documents.event(e);
			return;
		case "decision.updated":
			onDecisionUpdated(e.data);
			return;
		case "error":
			if (e.data?.submissionId) finishDocumentSubmission(e, false);
			if (typeof e.data?.actionId === "string") onActionError(e.data);
			receiveRotationHeld(e);
			break;
		case "history":
			{
				const request = historyRequests.shift();
				if (request?.kind === "lastsent") {
					onLastSentPage(request, e.data);
					return;
				}
				if (request?.kind === "report") {
					resolveReportSpeech(request, e.data);
					return;
				}
				if (e.data.conv === state.current) applyHistoryPage(e.data, e.ts);
			}
			return;
		case "omo.status":
			setOmo(e.data.status);
			return;
		case "activity.updated":
			if (applyActivityEvent(activity, generation, e.conv, e.data)) {
				if (e.conv === "main") tellLogoTurn();
				if (e.conv === state.current) renderOmo();
				renderAgentGroup();
			}
			return;
		case "work.status":
			if (applyWorkStatusEvent(workStatus, statusGeneration, e.data)) renderWorkStatusAll();
			return;
		case "session.transition":
			if (e.data.active) state.sessionTransitions.add(e.conv);
			else state.sessionTransitions.delete(e.conv);
			renderSessionTransition();
			return;
		case "session.force":
			// Live only, never stored (work 6f7ef2d9): the status line follows the newest frame, and done or failed clears it.
			if (forceStatus(e.data, timeLabel) === null) state.sessionForces.delete(e.conv);
			else state.sessionForces.set(e.conv, e.data);
			renderSessionTransition();
			return;
		case "conversation.force.preview":
			receiveForcePreview(e);
			return;
		case "conversation.created":
			// An agent's POST answer may have listed its conversation already (receiveAgentUpdate); keep one row.
			if (state.conversations.some((c) => c.id === e.data.id)) state.conversations = state.conversations.map((c) => (c.id === e.data.id ? e.data : c));
			else state.conversations.push(e.data);
			if (shownConversation(state.conversations, e.data.id) === e.data.id) selectConversation(e.data.id);
			return;
		case "agent.updated":
			receiveAgentUpdate(e.data);
			if (state.current !== "main") void loadModels();
			return;
		case "agent.applied":
			receiveAgentApplied(e.conv, e.data);
			break;
		case "agent.tool_permissions.updated":
			receiveToolPermissionsEvent(e.data);
			return;
		case "action.request":
			state.pendingByConv.set(e.conv, (state.pendingByConv.get(e.conv) ?? 0) + 1);
			renderConversations();
			break;
		case "action.resolved":
			if (state.pendingByConv.get(e.conv)) state.pendingByConv.set(e.conv, state.pendingByConv.get(e.conv) - 1);
			renderConversations();
			break;
		case "memo.updated":
			memoController.receive(e.data);
			return;
		case "profile.updated":
			receiveProfile(e.data);
			return;
		case "version.available":
			renderVersionNotice(parseNotice(e.data));
			loadUpdateStatus();
			return;
		case "update.progress":
			updateNews.tell(progressLine(e.data));
			return;
		case "update.result":
			updateNews.tell(resultLine(e.data));
			loadUpdateStatus();
			return;
		case "security-check.updated":
			applySecurityBody(e.data);
			return;
		case "repo-security-check.updated":
			repoSecurity.apply(e.data);
			return;
		case "main-goal.updated":
			mainGoal.apply(e.data);
			return;
		case "heavy-slots.updated":
			heavySlots.apply(e.data);
			return;
		case "accounts.updated":
			refreshUsage(true);
			if (settings.open) void accountsPanel.reload();
			return;
		case "scheduled-runs.updated":
			if (settings.open) void scheduledRuns.reload();
			return;
		case "formal-verification.updated":
			applyFormal(e.data);
			return;
		case "notifications.updated":
			notificationSettings.updated(e.data);
			return;
		case "security-check.held":
			showHeldCard(e.data);
			return;
		case "security-check.state":
			securityInbox.merge(e.data);
			return;
		case "security-check.allowed-values.updated":
			allowedValues.updated(e.data.revision);
			securityBaseline.updated(e.data.revision);
			return;
		case "security-check.resolved":
			void securityInbox.detail(e.data.id);
			return;
		case "voice.updated":
			voice.reads += 1;
			void applyVoiceSetting(voiceEnabledFrom(e.data));
			return;
		case "voice.install.progress":
			voice.install = installStatusWith(voice.install, e.data);
			renderVoiceInstall();
			if (e.data?.state === "failed") systemLine(t("voice.installFailed", { message: e.data.message }), true);
			else if (e.data?.state === "done") systemLine(t("voice.installDone"));
			return;
		case "model.changed":
			if (state.current === "main") {
				modelLoad += 1;
				renderModels(e.data);
			} else void loadModels();
			return;
		case "ui-language.updated":
			applyUiLanguage(e.data);
			return;
		case "fonts.updated":
			fonts.updated(e.data);
			return;
		case "device.list":
			enrollment.setDevices(e.data);
			return;
		case "conversation.thread": {
			const conv = state.conversations.find((c) => c.id === e.conv);
			if (conv) conv.threadId = e.data.threadId;
			break;
		}
		case "message.user":
			// The user just spoke to main (Store.acceptMainUser): show it entering Zig on the status drawing.
			if (e.conv === "main" && !decisionCommand(e)) {
				tellLogo({ heard: true });
				signalUserMessage(statusParts, statusMotion());
			}
			break;
		case "message.delta":
			if (e.conv === "main") tellLogo({ doing: "talk" });
			break;
		case "progress.update":
			if (e.conv === "main" && e.data.status === "inProgress") tellLogo({ doing: "work" });
			break;
		case "message.final":
			setLastText(e.conv, e.seq, e.data.text);
			rememberFinal(e.conv, e.seq, e.data.text);
			break;
		case "turn.started":
			state.running.add(e.conv);
			renderInterrupt();
			renderAgentGroup();
			break;
		case "turn.completed": {
			state.running.delete(e.conv);
			renderInterrupt();
			renderAgentGroup();
			// An open editor of this conversation's agent reads its files again: the outputs the answer wrote (agent-ux todo 17).
			if (turnEndRefreshes(agentView.editor, e.conv)) void refreshKnowledgeAfterTurn(agentView.editor.id);
			// A report-only turn names its published message (report_event_seq); user turns keep the last answer.
			const speech = e.conv === state.current ? speechTextForTurn(e.data, tts.lastText.get(e.conv), (seq) => tts.finals.get(`${e.conv}/${seq}`)) : null;
			if (tts.enabled && speech) speakSummary(speech);
			else if (tts.enabled && e.conv === state.current && Number.isInteger(e.data?.report_event_seq)) {
				requestReportSpeech(e.conv, e.data.report_event_seq);
			}
			break;
		}
	}
	if (e.conv === state.current) {
		trackSeq(e);
		renderEvent(e);
	}
}

// Improvement 71: the gateway's voice setting. Off hides and stops the voice features; the block after clap applies it.
// `enabled` starts as on, so the buttons don't jump; `known` says that the gateway has told the setting (bug 815).
// `unsupported` is the sentence of a gateway that cannot run voice, from its setting answer, or null (improvement 700).
const voice = { enabled: true, known: false, busy: false, reads: 0, install: null, unsupported: null };
const tts = {
	enabled: localStorage.getItem(TTS_KEY) === "1",
	queue: Promise.resolve(),
	audio: null,
	lastText: new Map(),
	lastTextSeq: new Map(),
	finals: new Map(),
	pendingReports: new Map(),
	gen: 0,
};
const FINALS_MAX = 400;

/** Stored final messages by `conv/seq`, so a report-only turn can pick its published message for speech. */
// Bug 82: a missed older final from a late history page is shown but does not replace the newest answer.
function setLastText(conv, seq, text) {
	if (typeof seq === "number") {
		if (seq < (tts.lastTextSeq.get(conv) ?? 0)) return;
		tts.lastTextSeq.set(conv, seq);
	}
	tts.lastText.set(conv, text);
}

function rememberFinal(conv, seq, text) {
	if (!seq || typeof text !== "string") return;
	tts.finals.set(`${conv}/${seq}`, text);
	while (tts.finals.size > FINALS_MAX) tts.finals.delete(tts.finals.keys().next().value);
}

/** Resolve a report-only turn from its exact stored event when that message was outside the loaded history window. */
function requestReportSpeech(conv, seq) {
	const key = `${conv}/${seq}`;
	if (tts.pendingReports.has(key)) return;
	const timeout = setTimeout(() => tts.pendingReports.delete(key), 30_000);
	tts.pendingReports.set(key, { conv, seq, timeout, speak: true });
	sendPendingReportSpeech({ conv, seq });
}

function sendPendingReportSpeech(report) {
	if (!send({ type: "history.get", conv: report.conv, before: report.seq + 1, limit: 1 })) return;
	historyRequests.push({ kind: "report", conv: report.conv, seq: report.seq });
}

function resendPendingReportSpeech() {
	for (const report of tts.pendingReports.values()) {
		if (report.speak) sendPendingReportSpeech(report);
	}
}

function clearPendingReportSpeech(conv) {
	for (const [key, report] of tts.pendingReports) {
		if (conv !== undefined && !key.startsWith(`${conv}/`)) continue;
		report.speak = false;
	}
}

function resolveReportSpeech(request, page) {
	const key = `${request.conv}/${request.seq}`;
	const report = tts.pendingReports.get(key);
	if (report) {
		clearTimeout(report.timeout);
		tts.pendingReports.delete(key);
	}
	const event = (page.events ?? []).find((candidate) =>
		candidate.type === "message.final" && candidate.seq === request.seq,
	);
	if (!event) return;
	rememberFinal(page.conv, event.seq, event.data.text);
	if (report?.speak && tts.enabled && page.conv === state.current) void speakSummary(event.data.text);
}

function stopSpeech() {
	tts.gen += 1;
	if (tts.audio) tts.audio.pause();
}
const ttsButton = $("toggle-tts");

/** A switch that this page itself keeps (voice, low-spec): its position and the words of its state beside it. */
function renderStateSwitch(button, on, words = t(on ? "switch.on" : "switch.off")) {
	button.setAttribute("aria-checked", String(on));
	$(`${button.id}-state`).textContent = words;
}

function renderTtsToggle() {
	renderStateSwitch(ttsButton, tts.enabled);
}

async function postJson(path, payload) {
	const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
	if (!res.ok) {
		const body = await res.json().catch(() => ({}));
		throw new Error(body.error ?? String(res.status));
	}
	return res;
}

async function fetchSpeech(text) {
	return URL.createObjectURL(await (await postJson("/api/tts", { text })).blob());
}

function playSpeech(url) {
	tts.audio = new Audio(url);
	return new Promise((resolve) => {
		tts.audio.onended = resolve;
		tts.audio.onerror = resolve;
		tts.audio.onpause = resolve;
		tts.audio.play().catch((err) => {
			systemLine(t("voice.playbackFailed", { error: err }), true);
			resolve();
		});
	}).finally(() => {
		tts.audio = null;
	});
}

// 답변을 문장 묶음으로 나눠 조각마다 합성하고, 한 조각을 재생하는 동안 다음 조각을 미리 받아 둡니다.
// (합성이 재생보다 빨라서 조각 사이가 끊기지 않고, 첫 소리가 전체 합성을 기다리지 않습니다.)
function speak(text, { force = false, maxChunks = Infinity } = {}) {
	const gen = tts.gen;
	const active = () => voice.enabled && (force || tts.enabled) && tts.gen === gen;
	tts.queue = tts.queue.then(async () => {
		if (!active()) return;
		let next = null;
		try {
			const chunks = (await (await postJson("/api/tts/chunks", { text })).json()).chunks.slice(0, maxChunks);
			let index = 0;
			next = chunks.length ? fetchSpeech(chunks[0]) : null;
			while (next && active()) {
				const url = await next;
				index += 1;
				next = index < chunks.length ? fetchSpeech(chunks[index]) : null;
				if (active()) await playSpeech(url);
				URL.revokeObjectURL(url);
			}
		} catch (err) {
			systemLine(t("voice.ttsFailed", { error: err instanceof Error ? err.message : err }), true);
		}
		next?.then(URL.revokeObjectURL, () => {});
	});
}

async function speakSummary(text) {
	if (!voice.enabled) return;
	try {
		const { summary } = await (await postJson("/api/tts/summary", { text })).json();
		devLog("in", { type: "tts.summary", data: { summary } });
		speak(summary);
	} catch (err) {
		systemLine(t("voice.summaryFailed", { error: err instanceof Error ? err.message : err }), true);
		speak(text, { maxChunks: 2 });
	}
}

function readLastInFull() {
	const text = tts.lastText.get(state.current);
	if (!text) {
		systemLine(t("voice.nothingToRead"));
		return;
	}
	if (tts.audio) tts.audio.pause();
	speak(text, { force: true });
}

ttsButton.onclick = () => {
	tts.enabled = !tts.enabled;
	localStorage.setItem(TTS_KEY, tts.enabled ? "1" : "0");
	if (!tts.enabled) {
		clearPendingReportSpeech();
		if (tts.audio) tts.audio.pause();
	}
	renderTtsToggle();
};
renderTtsToggle();

let omoStatus = null;

function setOmo(status) {
	omoStatus = status;
	renderOmo();
	if (status === "ready") void loadModels();
	else {
		modelLoad += 1;
		modelReady = false;
		modelSelect.disabled = true;
		thinkingSelect.disabled = true;
	}
}

function renderOmo() {
	if (omoStatus === null) return;
	const ready = omoStatus === "ready";
	const checking = ready && state.ws?.readyState === WebSocket.OPEN && isUnknown(activity, state.current);
	els.omo.textContent = t(checking ? "engine.checking" : ready ? "engine.ready" : omoStatus === "connecting" ? "engine.connecting" : "engine.down");
	els.omo.classList.toggle("ok", ready);
}

// ---- omo model choice (GET/PUT /api/model) and main's thinking level (PUT /api/model/thinking); other clients follow via model.changed ----
const modelSelect = $("model-select");
const modelDesignated = $("model-designated");
const modelPending = $("model-pending");
const thinkingChoice = $("thinking-choice");
const thinkingSelect = $("thinking-select");
const PROVIDER_LABELS = { "anthropic-subscription": "Claude", "chatgpt-subscription": "GPT" };
let modelInfo = null;
let modelConv = null;
let modelLoad = 0;
let modelReady = false;
/** The level the engine chose because the new model does not offer the old one: said until the next read or another level. */
let thinkingMoved = null;
const FOLLOW_GLOBAL = "follow-global";

function renderThinking(info) {
	const levels = state.current === "main" ? info.thinkingLevels ?? [] : [];
	const level = levels.includes(info.thinkingLevel) ? info.thinkingLevel : "";
	const options = levels.map(value => new Option(t(`model.thinking.${value}`), value));
	if (!level) {
		const unnamed = new Option(t("model.thinking.tip"), "");
		unnamed.disabled = true;
		options.unshift(unnamed);
	}
	thinkingSelect.replaceChildren(...options);
	thinkingSelect.value = level;
	thinkingSelect.title = level ? t("model.thinking.current", { level: t(`model.thinking.${level}`) }) : t("model.thinking.tip");
	thinkingSelect.setAttribute("aria-label", thinkingSelect.title);
	thinkingSelect.setAttribute("aria-describedby", "model-pending");
	thinkingSelect.disabled = modelSelect.disabled;
	thinkingChoice.hidden = levels.length < 2;
}

/** The thinking level to speak of after `before` became `after`, or null. The same answer can come twice, as an event and as a response. */
function movedThinkingLevel(before, after) {
	const level = after.thinkingLevel;
	if (state.current !== "main" || !level || !before?.thinkingLevel || level === before.thinkingLevel) return level === thinkingMoved ? level : null;
	const sameModel = before.current?.provider === after.current?.provider && before.current?.id === after.current?.id;
	return sameModel || after.thinkingLevels?.includes(before.thinkingLevel) ? null : level;
}

function renderModels(info) {
	if ((info.conv ?? "main") !== state.current) return;
	thinkingMoved = movedThinkingLevel(modelInfo, info);
	modelInfo = info;
	modelConv = state.current;
	modelReady = true;
	modelSelect.replaceChildren();
	const source = state.current === "main" ? "global" : info.source;
	// Command21: "conversation" (this conversation's own model) is changeable like global; only its PUT is scoped.
	const changeable = source === "global" || source === "conversation";
	const designated = source === "dedicated" ? info.dedicated : null;
	// Command27 (N5): an undesignated agent conversation can drop its own choice and follow the global model again.
	const followable = changeable && state.current !== "main" && Boolean(state.conversations.find(c => c.id === state.current)?.agentId);
	const following = followable && source === "global";
	modelDesignated.hidden = !designated;
	modelDesignated.textContent = t("model.designatedStatus");
	const selected = designated ?? info.current ?? info.choice ?? null;
	if (source === "dedicated" && designated) {
		modelSelect.append(new Option(designated.name, `${designated.provider}/${designated.id}`));
	} else if (!changeable) {
		modelSelect.append(new Option(t("model.unknown"), ""));
	} else {
		const groups = new Map();
		for (const m of info.options) {
			if (!groups.has(m.provider)) groups.set(m.provider, []);
			groups.get(m.provider).push(m);
		}
		if (followable) modelSelect.append(new Option(t("model.followGlobal"), FOLLOW_GLOBAL));
		// F3: an agent conversation that does not follow global and has no model yet still shows the placeholder.
		if (!following && !selected) modelSelect.append(new Option(t(info.sessionActive === false ? "model.notStarted" : "model.unknown"), ""));
		for (const [provider, models] of groups) {
			const group = document.createElement("optgroup");
			group.label = PROVIDER_LABELS[provider] ?? provider;
			for (const m of models) group.append(new Option(m.name, `${m.provider}/${m.id}`));
			modelSelect.append(group);
		}
		if (selected && !info.options.some(m => m.provider === selected.provider && m.id === selected.id)) {
			const existing = new Option(selected.name, `${selected.provider}/${selected.id}`);
			existing.disabled = true;
			modelSelect.append(existing);
		}
	}
	modelSelect.value = following ? FOLLOW_GLOBAL : selected && (changeable || designated) ? `${selected.provider}/${selected.id}` : "";
	modelSelect.title = designated ? t("model.designated", { name: `${designated.name} (${designated.provider}/${designated.id})` })
		: info.current ? t("model.current", { name: info.current.name }) : t("model.title");
	const notices = [];
	if (!changeable && !designated) notices.push(t("model.unknown"));
	if (info.sessionActive === false) notices.push(t("model.notStarted"));
	else if (designated && (!info.current || designated.provider !== info.current.provider || designated.id !== info.current.id)) {
		notices.push(info.current ? t("model.current", { name: info.current.name }) : t("model.unknown"));
	}
	const pending = info.pending ?? null;
	if (pending) {
		notices.push(t("model.pending", { name: pending.name }));
		modelSelect.title += t("model.pendingSuffix", { name: pending.name });
	}
	if (thinkingMoved) notices.push(t("model.thinkingChanged", { level: t(`model.thinking.${thinkingMoved}`) }));
	modelPending.hidden = notices.length === 0;
	modelPending.textContent = notices.join(" · ");
	modelPending.title = pending
		? `${notices.join(" · ")} · ${t("model.pending.tip", { name: pending.name, current: info.current?.name ?? t("model.currentFallback") })}`
		: notices.join(" · ");
	modelPending.setAttribute("role", "status");
	modelSelect.setAttribute("aria-label", modelSelect.title);
	modelSelect.setAttribute("aria-describedby", "model-pending");
	modelSelect.disabled = !changeable || info.options.length === 0 || omoStatus !== "ready";
	renderThinking(info);
	renderSide();
}

async function loadModels(retry = true) {
	const conv = state.current, load = ++modelLoad;
	modelReady = false;
	modelSelect.disabled = true;
	thinkingSelect.disabled = true;
	thinkingMoved = null;
	if (modelConv !== conv) {
		modelInfo = null;
		modelConv = conv;
		thinkingChoice.hidden = true;
		modelDesignated.hidden = true;
		modelSelect.replaceChildren(new Option(t("model.loading"), ""));
		modelSelect.title = t("model.loading");
		modelPending.hidden = true;
	}
	try {
		const res = await fetch(conv === "main" ? "/api/model" : `/api/model?conv=${encodeURIComponent(conv)}`);
		const body = await res.json();
		if (load !== modelLoad || conv !== state.current) return;
		if (!res.ok) {
			// I4: one more read when the first raced a session rotation.
			if (retry && body.error === "stale_model_state") return loadModels(false);
			// I6: a conversation this port may not read (for example the enrolled app port) shows as locked and unconfirmed.
			if (res.status === 404 && conv !== "main") {
				renderModels({ conv, source: "unknown", dedicated: null, current: null, pending: null, options: [], thinkingLevel: null });
				return;
			}
			throw new Error(body.error ?? res.status);
		}
		if ((body.conv ?? "main") !== conv) throw new Error("model_scope_mismatch");
		renderModels(body);
	} catch (error) {
		if (load !== modelLoad || conv !== state.current) return;
		modelSelect.disabled = true;
		modelSelect.title = t("model.loadFailed", { error: error instanceof Error ? error.message : String(error) });
		modelPending.hidden = false;
		modelPending.textContent = modelSelect.title;
		modelPending.title = modelSelect.title;
	}
}

modelSelect.onchange = async () => {
	if (!modelReady || modelConv !== state.current) return;
	if (modelSelect.disabled || (state.current !== "main" && modelInfo.source !== "global" && modelInfo.source !== "conversation")) {
		renderModels(modelInfo);
		return;
	}
	const conv = state.current;
	// Command21 q2: an agent conversation changes only itself; main and plain conversations keep the global PUT.
	const scopedPut = conv !== "main" && Boolean(state.conversations.find(c => c.id === conv)?.agentId);
	// Command27 (N5): "follow global" removes this agent conversation's own choice.
	const followGlobal = scopedPut && modelSelect.value === FOLLOW_GLOBAL;
	const chosen = modelInfo.options.find(m => `${m.provider}/${m.id}` === modelSelect.value);
	if (!chosen && !followGlobal) { renderModels(modelInfo); return; }
	await saveModelChange(scopedPut ? `/api/model?conv=${encodeURIComponent(conv)}` : "/api/model", followGlobal ? { method: "DELETE" }
		: { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: chosen.provider, modelId: chosen.id }) }, {
		select: modelSelect,
		applied: body => conv === "main" || scopedPut ? renderModels(body) : loadModels(),
		failed: error => t("model.changeFailed", { error: error instanceof Error ? error.message : String(error) }),
	});
};

thinkingSelect.onchange = async () => {
	if (!modelReady || modelConv !== state.current || thinkingSelect.disabled) return;
	const level = thinkingSelect.value;
	await saveModelChange("/api/model/thinking", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ level }) }, {
		select: thinkingSelect,
		applied: renderModels,
		failed: () => t("model.thinkingFailed"),
	});
};

/** Saves a choice of either picker with both locked. A refused one reads the real state again and says so beside it. */
async function saveModelChange(path, init, { select, applied, failed }) {
	const conv = state.current, load = ++modelLoad;
	modelReady = false;
	modelSelect.disabled = true;
	thinkingSelect.disabled = true;
	thinkingMoved = null;
	try {
		const res = await fetch(path, init);
		const body = await res.json();
		if (load !== modelLoad || conv !== state.current) return;
		if (!res.ok) throw new Error(body.error ?? res.status);
		await applied(body);
	} catch (error) {
		if (load !== modelLoad || conv !== state.current) return;
		const refresh = modelLoad + 1;
		await loadModels();
		if (refresh !== modelLoad || conv !== state.current) return;
		const message = failed(error);
		select.title = `${message} · ${select.title}`;
		modelPending.textContent = modelPending.hidden ? message : `${message} · ${modelPending.textContent}`;
		modelPending.hidden = false;
		modelPending.title = modelPending.textContent;
	}
}

function sendWebPresence(visible = document.visibilityState === "visible") {
	if (state.ws?.readyState === WebSocket.OPEN) send({ type: "client.presence", data: { visible } });
}
document.addEventListener("visibilitychange", () => sendWebPresence());
window.addEventListener("pagehide", () => sendWebPresence(false));
window.addEventListener("pageshow", () => sendWebPresence());

/** The profile block's connection line: connecting (the page's first state), connected, or waiting to reconnect. */
let connState = "connecting";

function renderConn() {
	els.conn.textContent = t(`conn.${connState}`);
	$("conn").dataset.state = connState;
	// Improvement 827: a phone-wide page hides the sidebar with this line, so a lost connection gets a line of its own there (.conn-lost).
	const lost = connState === "waiting" ? els.conn.textContent : "";
	// Each write is read out again, and every try that fails comes here.
	if (els.connLost.textContent === lost) return;
	// That line moves the top of the messages. They scroll by as much, so the text being read stays where it is on the screen.
	const at = els.messages.scrollTop, top = els.messages.getBoundingClientRect().top;
	els.connLost.textContent = lost;
	scroll.place(at + els.messages.getBoundingClientRect().top - top);
}
renderConn();

/** The timer of the next try after a loss. */
let reconnect = 0;

/** The Work screen's "connect now": the next try at once, unless one is already on its way. */
function reconnectNow() {
	if (state.ws?.readyState !== WebSocket.CLOSED) return;
	clearTimeout(reconnect);
	connect();
}

/** Callbacks belong to the socket that registered them: once state.ws moves on, a late open/message/close changes nothing. */
function connect() {
	const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
	const generation = beginGeneration(activity);
	const statusGeneration = beginStatusGeneration(workStatus);
	decisionGeneration = generation;
	beginDetailGeneration(inbox.state, generation);
	state.ws = ws;
	ws.onopen = () => {
		if (ws !== state.ws) return;
		historyRequests.length = 0;
		connState = "connected";
		renderConn();
		renderOmo();
		inbox.online = true;
		void securityInbox.connect();
		void allowedValues.connect();
		void securityBaseline.connect();
		renderInboxOnline();
		send({ type: "hello", data: { client: "web-dev", version: "0.1.0", capabilities: { hostFileAttachments: 1, sendModes: 1, textReceipts: 1 } } });
		sendWebPresence();
		resendPendingReportSpeech();
		void readUiLanguage();
		void fonts.read();
		void readVoiceSetting();
		void readSecuritySetting();
		void repoSecurity.read();
		void mainGoal.read();
		void heavySlots.read();
		void readFormal();
		void notificationSettings.connect();
		void readVoiceInstall();
		// Improvement 700: the list says what this gateway cannot run, so open settings read it again from a gateway that came back.
		if (settings.open) void scheduledRuns.reload();
		// Also after an update restarted the gateway: the new version and the update result show without a reload.
		loadUpdateStatus();
	};
	ws.onmessage = (m) => {
		if (ws !== state.ws) return;
		const e = JSON.parse(m.data);
		// First, so that a stored message replaces its waiting row, and a resend is ahead of the request for the missed history.
		outbox.receive(e);
		onServerEvent(e, generation, statusGeneration);
	};
	ws.onclose = () => {
		if (ws !== state.ws) return;
		endGeneration(activity, generation);
		tellLogoTurn();
		if (endStatusGeneration(workStatus, statusGeneration)) renderWorkStatusAll();
		connState = "waiting";
		outbox.disconnect();
		documents.disconnect();
		renderConn();
		renderOmo();
		state.sessionTransitions.clear();
		// A forced change's frames are live only: one missed while disconnected would leave its status line up for good.
		state.sessionForces.clear();
		renderSessionTransition();
		inbox.online = false;
		securityDetailsRequested.clear();
		securityInbox.disconnect();
		allowedValues.disconnect();
		securityBaseline.disconnect();
		notificationSettings.disconnect();
		historyRequests.length = 0;
		renderInboxOnline();
		reconnect = setTimeout(connect, 1500);
	};
}

// Message references (backlog 28): tags for stored messages of the open conversation, sent as their event seqs.
const refs = { state: createReferences(), tray: $("ref-tray"), list: $("ref-list"), note: $("ref-note") };

function renderReferences() {
	renderReferenceTray(refs, refs.state, (seq, chip) => {
		const at = [...refs.list.children].indexOf(chip);
		const hadFocus = chip.contains(document.activeElement);
		if (!removeReference(refs.state, seq)) return;
		renderReferences();
		if (hadFocus) (refs.list.children[Math.min(at, refs.list.children.length - 1)] ?? els.input).focus();
	}, roleLabels());
}

function addReferenceFromRow(row) {
	const source = rowSource(row);
	if (!source) return;
	if (addReference(refs.state, state.current, source) === "added") els.input.focus();
	els.app.classList.remove("picking-ref");
	renderReferences();
}

/** "Refer to a message" of the clip menu: every message shows its reference button until one is taken, or the user goes on writing. */
function pickReference() {
	els.app.classList.add("picking-ref");
	refs.note.textContent = t("refs.pick");
	refs.tray.hidden = false;
	[...els.messages.querySelectorAll(".msg-ref-btn")].at(-1)?.focus();
}
for (const type of ["input", "keydown"]) els.composer.addEventListener(type, () => {
	if (!els.app.classList.contains("picking-ref")) return;
	els.app.classList.remove("picking-ref");
	renderReferences();
});

els.messages.addEventListener("contextmenu", (ev) => {
	const row = ev.target instanceof Element ? ev.target.closest(".msg[data-ref-seq]") : null;
	if (!row) return;
	ev.preventDefault();
	addReferenceFromRow(row);
});
els.messages.addEventListener("click", (ev) => {
	const button = ev.target instanceof Element ? ev.target.closest(".msg-ref-btn") : null;
	if (button) addReferenceFromRow(button.closest(".msg"));
});

const bookmark = createBookmark({
	list: els.messages,
	jump: $("nav-mark"),
	open: () => state.current === "main",
	save: saveBookmark,
	seek: seekBookmarked,
});

async function saveBookmark(seq) {
	try {
		const res = await fetch("/api/bookmark", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ seq }) });
		if (!res.ok) throw new Error(`http_${res.status}`);
	} catch (error) {
		console.warn("bookmark save:", error);
		systemLine(t("bookmark.saveFailed"), true);
	}
}

/**
 * Bug 890: a press sends the text as it stands in the field. The keyboard may still compose its last syllable, as it does with the end of
 * every Korean text; leaving the field ends that, and the focus comes back at once, so a phone keeps its keyboard. The Enter key that ends
 * a composition never comes here (the field's keydown).
 */
function endComposition() {
	if (!documents.composing) return;
	els.input.blur();
	els.input.focus({ preventScroll: true });
}

/** Sends the draft; with a `mode` (web/sendmode.js) main starts a new work with it. */
function sendText(mode = null) {
	if (state.sessionTransitions.has(state.current)) return;
	endComposition();
	if (attach.interceptSend?.(mode)) return;
	cancelAutoSend();
	const text = els.input.value.trim();
	const plan = planSend(text, refs.state, parseOptionCommand, attach.items.length);
	if (plan.kind === "none") return;
	if (plan.kind === "blocked") {
		refs.state.notice = plan.notice;
		renderReferences();
		return;
	}
	if (plan.kind === "upload") {
		void sendWithImages(text, mode);
		return;
	}
	if (plan.kind === "command") {
		els.input.value = "";
		els.input.style.height = "";
		sendModes.render();
		scrollToBottom(true);
		void applyOptionCommand(plan.command);
		return;
	}
	// Not taken by the socket (offline): the draft and the tags stay for a retry.
	if (!send({ type: "input.text", conv: state.current, data: withMode(mode, plan.data) })) return;
	attach.onSent?.(state.current);
	clearReferences(refs.state);
	renderReferences();
	els.input.value = "";
	els.input.style.height = "";
	sendModes.render();
	scrollToBottom(true);
}

/** Whether the open conversation can start a work in a mode: the gateway said it takes modes, and no registered agent owns it. */
function startsWorks() {
	return state.sendModes && !currentConversation()?.agentId;
}

/**
 * Ultra send and Swarm send: the draft goes out with its mode, never silently without it. A command list that is still on
 * its way is waited for; a mode the conversation does not offer is said, and the draft stays. An empty draft and a typed
 * command take no mode and go the plain way.
 */
async function sendWithMode(mode) {
	endComposition();
	const conv = state.current, draft = els.input.value;
	if (!takesMode(draft)) return sendText();
	slash.failed = false;
	while (startsWorks() && !slash.omo && !slash.failed) {
		loadSlashCommands();
		await slash.loading;
		if (state.current !== conv || els.input.value !== draft) return;
	}
	if (startsWorks() && offersMode(slash.omo, mode)) return sendText(mode);
	systemLine(t("sendmode.unavailable", { mode: t(`sendmode.${mode}`) }), true);
	scrollToBottom();
}

// Image attachments: picked, pasted or dropped images wait in the tray, are uploaded on send, and go out by name.
const MAX_ATTACH = 4;
const MAX_SIDE = 2048;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const attach = { items: [], busy: false, tray: $("attach-tray"), input: $("attach-input"), button: $("attach") };
const documentSources = new Map();
const documentDraftViews = new Map();
const documents = mountHostFiles({
	input: els.input, menu: $("host-file-menu"), tray: $("document-tray"), note: $("document-note"), fileRow: $("attach-file"),
}, {
	conv: () => state.current,
	conversations: () => state.conversations.map(c => c.id),
	request: hostFileRequest,
	locked: () => attach.busy || state.sessionTransitions.has(state.current),
	closeSlash: () => closeSlashMenu(),
	changed: () => {
		const draft = documents.current();
		attach.documentLocked = !!draft.submission;
		attach.documentCount = draft.items.length;
		els.input.readOnly = !!draft.submission;
		$("send").disabled = state.sessionTransitions.has(state.current)
			|| (!!draft.items.length && !documents.ready()) || !!draft.submission;
		$("attach-open").disabled = !!draft.submission || state.sessionTransitions.has(state.current);
		sendModes.render();
	},
	selected: (draft, span) => {
		if (draft.conv === state.current && documents.current() === draft) {
			els.input.value = replaceAttachmentQuery(els.input.value, span);
			els.input.dispatchEvent(new Event("input"));
		} else {
			const view = documentDraftViews.get(draft.conv);
			if (view?.draftId === draft.id) view.text = replaceAttachmentQuery(view.text, span);
		}
	},
	// Replaces the typed "@" path with a chosen folder's path and lets the input event list that folder.
	rewrite: (span, text) => {
		const value = els.input.value, start = span.start;
		if (value.slice(span.start, span.end) !== span.raw) return;
		els.input.value = value.slice(0, start) + text + value.slice(span.end);
		els.input.setSelectionRange(start + text.length, start + text.length);
		els.input.focus();
		els.input.dispatchEvent(new Event("input"));
	},
	retry: draft => void transmitDocumentSubmission(draft),
	refuse: mountRefusalNotice(),
});
attach.interceptSend = (mode) => {
	if (!documents.current().items.length && !documents.current().submission && !referencedDocuments().length) return false;
	void sendDocumentComposition(mode);
	return true;
};
attach.onSent = conv => { documentDraftViews.delete(conv); documents.drafts.reset(conv); };
function saveDocumentDraftView() {
	documentDraftViews.set(state.current, {
		draftId: documents.current().id, text: els.input.value,
		references: { ...refs.state, items: [...refs.state.items] }, images: attach.items,
	});
}
function restoreDocumentDraftView() {
	const view = documentDraftViews.get(state.current);
	els.input.value = view?.text ?? "";
	refs.state = view?.references ?? createReferences();
	attach.items = view?.images ?? [];
	renderReferences();
	renderTray();
}
function referencedDocuments() {
	return refs.state.items.flatMap(r => documentSources.get(`${state.current}:${r.seq}`) ?? []);
}
async function sendDocumentComposition(mode = null) {
	const draft = documents.current();
	if (draft.submission || attach.busy) return;
	if (!documents.ready()) { documents.refuseSend("pending"); return; }
	const ids = draft.items.map(i => i.id);
	if (new Set([...ids, ...referencedDocuments().map(d => d.id)]).size > 4) {
		documents.refuseSend("limit"); return;
	}
	// Preserve the existing image+reference preflight and upload semantics.
	const plan = planSend(els.input.value, refs.state, () => null, attach.items.length);
	if (plan.kind === "blocked") { refs.state.notice = plan.notice; renderReferences(); return; }
	draft.submission = {
		id: crypto.randomUUID(), state: "uploading", mode, text: els.input.value,
		references: referenceSeqs(refs.state), attachments: ids, images: [...attach.items], uploaded: [],
	};
	const referenceState = refs.state;
	referenceState.locked = true;
	documents.close();
	documents.render();
	try {
		for (const item of draft.submission.images) draft.submission.uploaded.push(await uploadImage(item.file));
		await transmitDocumentSubmission(draft);
	} catch (e) {
		if (!(e instanceof Error)) throw e;
		draft.notice = e.message;
		draft.submission = null;
	} finally {
		if (!draft.submission) referenceState.locked = false;
		documents.render();
		renderTray();
		renderReferences();
		els.input.readOnly = !!documents.current().submission;
	}
}
async function transmitDocumentSubmission(draft) {
	const s = draft.submission;
	if (!s || (s.state !== "uploading" && s.state !== "uncertain")) return;
	if (!documents.ready(draft)) return;
	s.state = "awaiting";
	const data = withMode(s.mode, inputData(s.text, { images: s.uploaded, references: s.references }));
	if (s.attachments.length) data.attachments = [...s.attachments];
	data.submissionId = s.id;
	if (!send({ type: "input.text", conv: draft.conv, data })) s.state = "uncertain";
	draft.notice = t(s.state === "uncertain" ? "documents.uncertain" : "documents.sending");
	documents.render();
}
function finishDocumentSubmission(event, accepted) {
	const draft = documents.drafts.get(event.conv);
	const s = draft.submission;
	if (!s || event.data?.submissionId !== s.id) return;
	if (accepted && s.attachments.length) {
		const received = (Array.isArray(event.data.attachments) ? event.data.attachments : []).filter(validDocument).map(d => d.id);
		if (JSON.stringify(received) !== JSON.stringify(s.attachments)) return;
	}
	if (!accepted) {
		draft.notice = event.data.message ?? event.data.error ?? "send_failed";
		draft.submission = null;
		const view = documentDraftViews.get(draft.conv);
		if (view) view.references.locked = false;
	} else {
		for (const image of s.images) URL.revokeObjectURL(image.url);
		documentDraftViews.delete(draft.conv);
		documents.drafts.reset(draft.conv);
		if (state.current === draft.conv) {
			attach.items = [];
			clearReferences(refs.state);
			els.input.value = "";
			els.input.style.height = "";
		}
	}
	if (state.current === draft.conv) {
		refs.state.locked = false;
		els.input.readOnly = false;
		renderTray(); renderReferences(); documents.render();
	}
}

function imageStrip(names) {
	const strip = document.createElement("div");
	strip.className = "msg-images";
	for (const name of names) {
		const a = document.createElement("a");
		a.href = `/api/media/${encodeURIComponent(name)}`;
		a.target = "_blank";
		a.rel = "noopener noreferrer";
		const img = document.createElement("img");
		img.src = a.href;
		img.alt = t("attach.imageAlt");
		img.loading = "lazy";
		img.addEventListener("load", () => scrollToBottom());
		a.appendChild(img);
		strip.appendChild(a);
	}
	return strip;
}

function renderTray() {
	attach.tray.replaceChildren();
	attach.tray.hidden = attach.items.length === 0;
	attach.items.forEach((item, i) => {
		const box = document.createElement("div");
		box.className = "attach-thumb";
		const img = document.createElement("img");
		img.className = "attach-picture";
		img.src = item.url;
		img.alt = item.file.name || t("attach.imageAlt");
		const remove = document.createElement("button");
		remove.type = "button";
		remove.textContent = "×";
		remove.title = t("attach.remove");
		remove.disabled = attach.busy;
		remove.onclick = () => {
			URL.revokeObjectURL(item.url);
			attach.items.splice(i, 1);
			renderTray();
		};
		box.append(img, remove);
		attach.tray.appendChild(box);
	});
	if (attach.busy) {
		const note = document.createElement("span");
		note.className = "attach-note";
		note.textContent = t("attach.uploading");
		attach.tray.appendChild(note);
	}
	sendModes.render();
}

function addAttachments(files) {
	if (attach.busy || attach.documentLocked) {
		systemLine(t("attach.busy"));
		return;
	}
	const images = [...files].filter((f) => /^image\/(png|jpeg|gif|webp)$/.test(f.type));
	const others = [...files].filter((f) => !images.includes(f));
	if (others.length > 0 && !documents.refuseFiles(els.composer, others)) systemLine(t("attach.types"), true);
	for (const file of images) {
		if (attach.items.length >= MAX_ATTACH) {
			systemLine(t("attach.max", { max: MAX_ATTACH }), true);
			break;
		}
		attach.items.push({ file, url: URL.createObjectURL(file) });
	}
	renderTray();
	els.input.focus();
}

/** Big photos are shrunk to MAX_SIDE and re-encoded as JPEG before upload; GIFs go as they are (animation). */
async function prepareImage(file) {
	if (file.type === "image/gif") return file;
	const bitmap = await createImageBitmap(file);
	const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
	if (scale === 1 && file.size <= 4 * 1024 * 1024) {
		bitmap.close();
		return file;
	}
	const canvas = document.createElement("canvas");
	canvas.width = Math.round(bitmap.width * scale);
	canvas.height = Math.round(bitmap.height * scale);
	canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	return await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode failed"))), "image/jpeg", 0.85));
}

async function uploadImage(file) {
	const image = await prepareImage(file);
	if (image.size > MAX_UPLOAD_BYTES) throw new Error(t("attach.tooLarge"));
	const form = new FormData();
	form.append("image", image, file.name || "image");
	const res = await fetch("/api/upload", { method: "POST", body: form });
	const body = await res.json().catch(() => ({}));
	if (res.status === 413) throw new Error(t("attach.rejected413"));
	if (!res.ok || !body.name) throw new Error(body.error ?? String(res.status));
	return body.name;
}

async function sendWithImages(text, mode = null) {
	if (attach.busy || state.sessionTransitions.has(state.current)) return;
	// The conversation and the tags as they are now go out with the images; the tags are locked until the upload ends.
	const conv = state.current;
	const draft = els.input.value;
	const items = [...attach.items];
	const referenceState = refs.state;
	const references = referenceSeqs(refs.state);
	attach.busy = true;
	refs.state.locked = true;
	renderTray();
	renderReferences();
	try {
		const names = [];
		for (const item of items) names.push(await uploadImage(item.file));
		if (state.sessionTransitions.has(conv)) return;
		if (!send({ type: "input.text", conv, data: withMode(mode, inputData(text, { images: names, references })) })) return;
		for (const item of items) URL.revokeObjectURL(item.url);
		if (state.current === conv) attach.items = [];
		clearReferences(referenceState);
		attach.onSent?.(conv);
		if (state.current === conv && els.input.value === draft) {
			els.input.value = "";
			els.input.style.height = "";
		}
		if (state.current === conv) scrollToBottom(true);
	} catch (error) {
		systemLine(t("attach.uploadFailed", { error: error.message }), true);
	} finally {
		attach.busy = false;
		referenceState.locked = false;
		renderTray();
		renderReferences();
	}
}

attach.button.onclick = () => attach.input.click();
/** The clip menu's way to the menus that a typed character opens: the character goes to the text field as if typed there. */
function typeTrigger(character) {
	const { value, selectionStart: at } = els.input;
	els.input.focus();
	els.input.setRangeText(at > 0 && !/\s/.test(value[at - 1]) ? ` ${character}` : character, at, els.input.selectionEnd, "end");
	els.input.dispatchEvent(new Event("input"));
}
mountMenu({ button: $("attach-open"), menu: $("attach-menu"), doc: document });
$("attach-file").onclick = () => { if (!documents.refuseFiles(els.composer)) typeTrigger("@"); };
$("attach-ref").onclick = pickReference;
$("attach-command").onclick = () => typeTrigger("/");
// A command is a draft of its own, so a draft with words has no command menu.
$("attach-open").addEventListener("click", () => { $("attach-command").disabled = els.input.value.trim() !== ""; });
attach.input.onchange = () => {
	addAttachments(attach.input.files);
	attach.input.value = "";
};
els.input.addEventListener("paste", (ev) => {
	const files = [...(ev.clipboardData?.files ?? [])];
	if (files.length === 0) return;
	ev.preventDefault();
	addAttachments(files);
});
for (const zone of [els.messages, els.composer]) {
	zone.addEventListener("dragover", (ev) => {
		if ([...ev.dataTransfer.types].includes("Files")) ev.preventDefault();
	});
	zone.addEventListener("drop", (ev) => {
		if (!ev.dataTransfer.files.length) return;
		ev.preventDefault();
		addAttachments(ev.dataTransfer.files);
	});
}

const deviceBanner = $("device-requests");
const requestAlert = $("device-request-alert");

async function deviceAction(id, path, method) {
	const res = await fetch(`/api/devices/${id}${path}`, { method });
	if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? String(res.status));
}

const DEVICE_STATUSES = ["approved", "denied"];

// Contract 6 (work 56d17a48): a phone that scanned a QR code on the encrypted connection waits until somebody at the computer
// allows it. Its request shows in the place of the QR code (the settings) and as a row above the chat, for a user who has
// the settings closed. web/enroll.js holds the requests and their answers; the functions here only draw them.

/** Writes a text only when it changed, so a line a screen reader follows is said once though it is drawn every second. */
function setText(node, text) {
	if (node.textContent !== text) node.textContent = text;
}

function requestButton(kind, action) {
	const button = make("button", `btn ${kind}`);
	button.type = "button";
	button.dataset.action = action;
	return button;
}

/**
 * The two answers of a request: off while an answer is on its way, gone once the phone is allowed. When the keyboard focus
 * is on one of them at that moment it stays with the request, so the next key does not go to the page behind.
 */
function drawAnswers(node, request) {
	const [allow, deny] = node.querySelectorAll("button");
	const held = node.contains(document.activeElement) && document.activeElement !== node;
	setText(allow, t("device.allow"));
	setText(deny, t("common.deny"));
	allow.disabled = deny.disabled = request.busy;
	allow.hidden = deny.hidden = request.allowed;
	if (held && (request.busy || request.allowed)) node.focus();
}

/**
 * One node for each request in `container`. The node of a request that stays is kept, so its buttons keep their place and
 * the keyboard focus while the settings draw the time again every second. When the request that held the focus is gone, the
 * focus goes to `next()`; the focus of a user who is somewhere else is never touched.
 */
function drawRequests(container, requests, create, update, next) {
	const focused = container.contains(document.activeElement) ? document.activeElement.closest("[data-request-id]") : null;
	for (const node of [...container.children]) {
		if (!requests.some((request) => request.id === node.dataset.requestId)) node.remove();
	}
	for (const request of requests) {
		let node = [...container.children].find((child) => child.dataset.requestId === request.id);
		if (!node) {
			node = create(request);
			node.dataset.requestId = request.id;
			node.tabIndex = -1;
			container.append(node);
		}
		update(node, request);
	}
	if (focused !== null && !focused.isConnected) next().focus();
}

/** A phone that asks to connect, in the place of the QR code: who it is, the number to compare with the phone, and the two answers. */
function requestCard(request) {
	const card = make("div", "enroll-request");
	card.setAttribute("role", "listitem");
	const head = make("div", "enroll-request-head");
	const main = make("div", "device-main");
	main.append(make("span", "device-name"), make("span", "device-sub"));
	head.append(main, make("span", "enroll-request-left"));
	const line = make("p", "enroll-message");
	line.setAttribute("role", "status");
	const buttons = make("div", "update-buttons");
	buttons.append(requestButton("ok", "approve"), requestButton("danger", "deny"));
	for (const button of buttons.children) button.onclick = () => void enrollment.answer(request.id, button.dataset.action);
	card.append(head, make("div", "enroll-request-code"), line, buttons);
	return card;
}

function updateRequestCard(card, request) {
	setText(card.querySelector(".device-name"), request.name);
	setText(card.querySelector(".device-sub"), request.model);
	setText(card.querySelector(".enroll-request-left"), request.left);
	setText(card.querySelector(".enroll-request-code"), request.code);
	const line = card.querySelector(".enroll-message");
	setText(line, request.line);
	line.classList.toggle("error", request.error);
	drawAnswers(card, request);
	card.querySelector(".update-buttons").hidden = request.allowed;
}

/** The same request above the chat. A request that is over leaves the page, so the chat says it. */
function requestRow(request) {
	const row = make("div", "device-request");
	const text = make("span");
	text.append(make("span", "device-request-lead"), make("b"), make("span", "device-request-line"));
	row.append(text, requestButton("ok", "approve"), requestButton("danger", "deny"));
	for (const button of row.querySelectorAll("button")) {
		button.onclick = () => enrollment.answer(request.id, button.dataset.action).then((over) => {
			if (over !== null) systemLine(over, true);
		});
	}
	return row;
}

function updateRequestRow(row, request) {
	setText(row.querySelector(".device-request-lead"), t("device.request", { name: request.name, model: request.model }));
	setText(row.querySelector("b"), request.code);
	setText(row.querySelector(".device-request-line"), request.allowed ? ` · ${request.line}` : ` · ${request.line} ${t("device.requestEnds")}`);
	drawAnswers(row, request);
}

/** Without a list it draws what the enrollment holds now, for a new language. */
function renderDeviceRequests(requests = enrollment.view().requests) {
	drawRequests(deviceBanner, requests, requestRow, updateRequestRow, () => els.input);
}

async function listDevicesCommand(deleteIndex) {
	const res = await fetch("/api/devices");
	if (!res.ok) throw new Error(res.status === 403 ? t("device.macOnly") : String(res.status));
	// The list is of the registered devices; a phone that asks to connect is answered in its own place.
	const devices = (await res.json()).filter((device) => !openRequest(device));
	if (deleteIndex !== undefined) {
		const target = devices[deleteIndex - 1];
		if (!target) throw new Error(t("device.missing", { index: deleteIndex }));
		await deviceAction(target.id, "", "DELETE");
		systemLine(t("device.deleted", { name: target.name }));
		return;
	}
	const status = (value) => (DEVICE_STATUSES.includes(value) ? t(`device.status.${value}`) : value);
	const when = (ts) => (ts ? new Date(ts).toLocaleString(uiLocale(), { dateStyle: "medium", timeStyle: "medium", hourCycle: "h23" }) : t("device.neverSeen"));
	const list = devices.map((d, i) => t("device.listItem", { index: i + 1, name: d.name, status: status(d.status), when: when(d.lastSeen) })).join(" / ");
	systemLine(devices.length ? t("device.list", { list }) : t("device.none"));
}

async function applyOptionCommand(command) {
	// Improvement 700: a gateway that cannot run voice answers with its sentence; "voice is off" would read as a hint to turn it on.
	const unsupported = unsupportedReply(command, voice.unsupported);
	if (unsupported !== null) {
		systemLine(unsupported);
		scrollToBottom();
		return;
	}
	if (needsVoice(command) && !voice.enabled) {
		systemLine(VOICE_DISABLED_LINE);
		scrollToBottom();
		return;
	}
	if (command.kind === "readFull") {
		readLastInFull();
		return;
	}
	if (command.kind === "devices" || command.kind === "deviceDelete") {
		await listDevicesCommand(command.index).catch((err) => systemLine(t("device.commandFailed", { error: err.message }), true));
		scrollToBottom();
		return;
	}
	if (command.kind === "voice") await setVoiceEnabled(command.value);
	if (command.kind === "set" && command.option === "tts" && tts.enabled !== command.value) ttsButton.onclick();
	if (command.kind === "set" && command.option === "wake" && Boolean(wake.vad) !== command.value) await wakeButton.onclick();
	if (command.kind === "set" && command.option === "clap" && Boolean(clap.ctx) !== command.value) await clapButton.onclick();
	systemLine(sentenceOf(voice.unsupported) ?? optionStatusLine(voice.enabled, { tts: tts.enabled, wake: Boolean(wake.vad), clap: Boolean(clap.ctx) }));
	scrollToBottom();
}

els.composer.addEventListener("submit", (ev) => {
	ev.preventDefault();
	if ($("host-file-menu").contains(document.activeElement)) return;
	if (!sendModes.press()) sendText();
});
const slash = { el: $("slash-menu"), omo: null, loading: null, failed: false, items: [], index: 0 };
const bends = bendsBackdrop(navigator);
$("send-modes").classList.toggle("refract", bends);
const sendModes = mountSendModes($("send-modes"), {
	conv: () => state.current,
	draft: () => els.input.value,
	commands: () => slash.omo,
	works: () => startsWorks(),
	blocked: () => !startsWorks() || !slash.el.hidden || documents.visible || attach.busy || $("send").disabled || $("send").classList.contains("counting"),
	load: () => loadSlashCommands(),
	// A command list that could not be read is asked for again with the next draft.
	emptied: () => { slash.failed = false; },
	send: (mode) => {
		if (mode) void sendWithMode(mode);
		else sendText();
	},
	input: els.input,
	sendButton: $("send"),
	stopButton: $("interrupt"),
	outside: $("send-outside"),
	nav: document.querySelector(".scroll-nav"),
	lens: bends ? $("send-lens-map") : null,
	mac: /^(Mac|iP)/.test(navigator.platform),
});

function loadSlashCommands() {
	// The list is the open conversation's: an agent session's skills are its allowlist (the gateway filters them).
	if (slash.omo || slash.failed) return;
	const conv = state.current;
	slash.loading ??= fetch(`/api/commands?conv=${encodeURIComponent(conv)}`)
		.then(async (res) => {
			if (!res.ok) throw new Error(String(res.status));
			const list = await res.json();
			if (conv !== state.current) return;
			slash.omo = list;
			slash.failed = false;
		})
		.catch(() => {
			slash.failed = true;
		})
		.finally(() => {
			slash.loading = null;
			renderSlashMenu();
			sendModes.render();
		});
}

function closeSlashMenu() {
	slash.el.hidden = true;
	slash.items = [];
}

function resetSlashCommands() {
	slash.omo = null;
	slash.failed = false;
	closeSlashMenu();
}

function renderSlashMenu() {
	const query = slashQuery(els.input.value);
	if (query === null) return closeSlashMenu();
	loadSlashCommands();
	slash.items = filterCommands([...(slash.omo ?? []), ...supportedCommands(visibleCommands(WEB_COMMANDS, voice.enabled), voice.unsupported)], query);
	slash.index = Math.min(slash.index, Math.max(0, slash.items.length - 1));
	const rows = slash.items.map((c, i) => {
		const row = document.createElement("div");
		row.className = `slash-item${i === slash.index ? " active" : ""}`;
		row.setAttribute("role", "option");
		const name = document.createElement("span");
		name.className = "slash-name";
		name.textContent = `/${c.name}`;
		const desc = document.createElement("span");
		desc.className = "slash-desc";
		desc.textContent = c.description;
		desc.title = c.description;
		const src = document.createElement("span");
		src.className = "slash-src";
		src.textContent = SOURCE_LABELS[c.source] ?? c.source;
		row.append(name, desc, src);
		row.addEventListener("pointerdown", (ev) => {
			ev.preventDefault();
			pickSlashCommand(i);
		});
		return row;
	});
	const note = slash.loading ? t("slash.loading") : slash.failed ? t("slash.failed") : rows.length === 0 ? t("slash.empty") : "";
	if (note) {
		const div = document.createElement("div");
		div.className = "slash-note";
		div.textContent = note;
		rows.push(div);
	}
	slash.el.replaceChildren(...rows);
	slash.el.hidden = false;
	slash.el.querySelector(".slash-item.active")?.scrollIntoView({ block: "nearest" });
}

function pickSlashCommand(i) {
	const c = slash.items[i];
	if (!c) return;
	els.input.value = commandInsertText(c);
	els.input.dispatchEvent(new Event("input"));
	closeSlashMenu();
	els.input.focus();
	els.input.setSelectionRange(els.input.value.length, els.input.value.length);
}

function slashMenuKey(ev) {
	if (slash.el.hidden || ev.isComposing || ev.keyCode === 229 || documents.composing) return false;
	if (ev.key === "Escape") {
		closeSlashMenu();
		return true;
	}
	if (slash.items.length === 0) return false;
	if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
		const step = ev.key === "ArrowDown" ? 1 : -1;
		slash.index = (slash.index + step + slash.items.length) % slash.items.length;
		renderSlashMenu();
		return true;
	}
	if (ev.key === "Tab" || (ev.key === "Enter" && !ev.shiftKey)) {
		pickSlashCommand(slash.index);
		return true;
	}
	return false;
}

// Bug 298: the key that commits an IME composition (web/slash.js slashComposition). The host-file picker is asked first, as
// before; then this guard consumes that key while the slash menu is open, so it neither picks a command nor sends.
const slashIme = slashComposition();
els.input.addEventListener("keydown", (ev) => {
	if (ev.isComposing || ev.keyCode === 229 || documents.composing) { slashIme.composingKey(ev); return; }
	if (documents.key(ev)) { ev.preventDefault(); sendModes.render(); return; }
	if (slashIme.consumes(ev, !slash.el.hidden)) { ev.preventDefault(); return; }
	if (slashMenuKey(ev)) {
		ev.preventDefault();
		return;
	}
	if (slash.el.hidden) {
		const recalled = recallKey(ev, els.input, recall.rec, recall.sent.map((s) => s.text));
		if (recalled !== null) {
			ev.preventDefault();
			cancelAutoSend();
			els.input.value = recalled;
			els.input.setSelectionRange(recalled.length, recalled.length);
			els.input.style.height = "auto";
			els.input.style.height = `${Math.min(els.input.scrollHeight, 200)}px`;
			sendModes.render();
			return;
		}
	}
	if (ev.key === "Escape") cancelAutoSend("Esc");
	if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) {
		ev.preventDefault();
		const mode = enterMode(ev);
		if (mode) void sendWithMode(mode);
		else sendText();
	}
});
els.input.addEventListener("keyup", (ev) => slashIme.keyup(ev.key, ev.timeStamp));
els.input.addEventListener("input", (ev) => {
	if (ev.isTrusted) {
		cancelAutoSend(t("voice.autoSendCancel.edited"));
		resetRecall(recall.rec);
	}
	els.input.style.height = "auto";
	els.input.style.height = `${Math.min(els.input.scrollHeight, 200)}px`;
	slash.index = 0;
	if (!documents.composing && !ev.isComposing) {
		documents.input();
		if (!documents.visible) renderSlashMenu();
	}
	sendModes.render();
});
els.input.addEventListener("compositionstart", () => { closeSlashMenu(); slashIme.composition(true); documents.composition(true); });
els.input.addEventListener("compositionend", () => { slashIme.composition(false); documents.composition(false); if (!documents.visible) renderSlashMenu(); sendModes.render(); });
els.input.addEventListener("click", () => { slashIme.release(); documents.input(); });
els.input.addEventListener("blur", (ev) => { if (!$("host-file-menu").contains(ev.relatedTarget)) documents.close(); });
els.input.addEventListener("blur", () => { slashIme.release(); closeSlashMenu(); });
// Leaving or entering the text field closes or keeps its menus, and what a press on the send button offers follows.
for (const type of ["blur", "focus"]) els.input.addEventListener(type, () => sendModes.render());
slash.el.addEventListener("pointerdown", (ev) => ev.preventDefault());
$("interrupt").onclick = () => send({ type: "input.interrupt", conv: state.current, data: {} });
// Bug 283: while the open agent's definition changed, the question says that the new session applies it, and the
// request opens that session at once (agent-ux todo 21); main and an unchanged agent keep the plain rotation.
function confirmRotation() {
	const view = headerView(currentConversation(), agentState.list);
	if (!confirm(t(staleNotice(view).confirmKey))) return;
	send(rotateRequest(state.current, view));
}

// Work 6f7ef2d9, the one New session button: an agent conversation asks its question and rotates at once. Main first asks the
// gateway what holds its session, because a plain rotation of a held session is refused; receiveForcePreview acts on the answer.
function rotateCurrentSession() {
	if (headerView(currentConversation(), agentState.list).agent) confirmRotation();
	else askForcePreview(false);
}
$("rotate-session").onclick = rotateCurrentSession;

// New session of main (work 6f7ef2d9). Nothing holds the session: the plain question and request, as in an agent conversation.
// Something holds it (a running turn, an open question, background work): a card says why, and what a forced change would move
// and stop; its danger button sends the forced request, which the gateway schedules. web/force-session.js decides every text.
// `asked` is the conversation whose preview the page asked for, and `refused` says that it asked because the gateway had just
// held a plain request; `conv` and `preview` are the open card's conversation and the gateway's answer.
const forceEls = {
	dialog: $("force-dialog"), title: $("force-title"), body: $("force-body"), note: $("force-note"),
	confirm: $("force-confirm"), cancel: $("force-cancel"),
};
const forceView = { asked: null, refused: false, conv: null, preview: null };

function askForcePreview(refused) {
	forceView.asked = send({ type: "conversation.force.preview", conv: state.current }) ? state.current : null;
	forceView.refused = refused;
}

/**
 * Only the answer to this page's own request counts, and only while that conversation is still the open one. Nothing holds
 * the session: the plain question and request. After a refusal the gateway's error line already answered that press, so the
 * question is not asked a second time. Otherwise the card opens.
 */
function receiveForcePreview(e) {
	if (e.conv !== forceView.asked || e.conv !== state.current) return;
	forceView.asked = null;
	if (forceCard(e.data, timeLabel) === null) {
		if (!forceView.refused) confirmRotation();
		return;
	}
	forceView.conv = e.conv;
	forceView.preview = e.data;
	forceEls.note.textContent = "";
	renderForceCard();
	forceEls.dialog.showModal();
	// Like the page's other confirmations, the card opens on the choice that changes nothing.
	forceEls.cancel.focus();
}

/**
 * The gateway held main's plain request after all (a turn that started after its preview): the page asks again what holds the
 * session, and that answer opens the card. An agent conversation has no forced change: its refusal stays the chat's error line.
 */
function receiveRotationHeld(e) {
	if (e.conv !== state.current || !rotationHeld(e.data) || headerView(currentConversation(), agentState.list).agent) return;
	askForcePreview(true);
}

/** The open card drawn from the gateway's preview in the UI language; every text is set as DOM text. */
function renderForceCard() {
	if (forceView.preview === null) return;
	const card = forceCard(forceView.preview, timeLabel);
	const part = (tag, className, piece) => {
		const node = make(tag, className, piece.text);
		node.setAttribute("data-part", piece.id);
		return node;
	};
	forceEls.title.textContent = card.title;
	const blocks = [];
	if (card.intro !== null) blocks.push(make("p", "update-note force-intro", card.intro));
	if (card.unavailableReason !== null) blocks.push(make("p", "update-line force-reason", card.unavailableReason));
	for (const section of card.sections) {
		const block = make("section", "settings-section");
		const title = make("span", "", section.title);
		title.id = `force-${section.id}-title`;
		block.setAttribute("aria-labelledby", title.id);
		const label = make("div", "section-label");
		label.append(title);
		const lines = make("ul", "force-lines");
		lines.append(...section.lines.map((line) => part("li", "update-line", line)));
		block.append(label, lines, ...section.notes.map((note) => part("p", "update-note", note)));
		blocks.push(block);
	}
	forceEls.body.replaceChildren(...blocks);
	for (const [id, button] of [["confirm", forceEls.confirm], ["cancel", forceEls.cancel]]) {
		const model = card.buttons.find((candidate) => candidate.id === id);
		button.hidden = model === undefined;
		if (model !== undefined) button.textContent = model.label;
	}
}

/** A refusal comes back as an error line in the chat; while disconnected the card stays open and says so. */
function confirmForce() {
	if (!send({ type: "conversation.rotate", conv: forceView.conv, force: true })) {
		forceEls.note.textContent = t("common.disconnected");
		return;
	}
	forceEls.dialog.close();
}

forceEls.confirm.onclick = confirmForce;
forceEls.cancel.onclick = () => forceEls.dialog.close();
forceEls.dialog.addEventListener("close", () => {
	forceView.conv = null;
	forceView.preview = null;
});
// The card fills the dialog, so a click that lands on the dialog itself is a click on the backdrop: it cancels, like the
// settings overlays.
forceEls.dialog.addEventListener("click", (ev) => {
	if (ev.target === forceEls.dialog) forceEls.dialog.close();
});
// The page's shortcuts (Ctrl+E, Ctrl+C) listen on the document: a key pressed in the modal card stays in the card.
forceEls.dialog.addEventListener("keydown", (ev) => ev.stopPropagation());
function toggleDevPanel() {
	pages.show("chat");
	const open = els.app.classList.toggle("dev-hidden") === false;
	pages.relayout();
	arrangeRows();
	$("toggle-dev").setAttribute("aria-expanded", String(open));
}
$("toggle-dev").onclick = toggleDevPanel;
$("close-dev").onclick = () => {
	toggleDevPanel();
	$("head-more").focus();
};
mountMenu({ button: $("head-more"), menu: $("head-menu"), doc: document });
$("menu-voice").onclick = () => openSettings("voice");
// A phone has the usage at the top of the Work screen, a wider page in the side column.
$("menu-usage").onclick = () => {
	if (matchMedia(`(max-width: ${PHONE}px)`).matches) openWork();
	else unfoldInsight("usage");
};
$("clear-dev").onclick = () => {
	els.devLog.innerHTML = "";
	devLast = null;
};

let recorder = null;
let chunks = [];
let micState = "idle";

/** The mic button reads its state: idle, recording (press to send) or recognizing the recording. */
function setMicState(state) {
	micState = state;
	els.mic.classList.toggle("recording", state === "recording");
	els.mic.classList.toggle("busy", state === "recognizing");
	const label = t(state === "recording" ? "composer.mic.recording" : state === "recognizing" ? "composer.mic.recognizing" : "composer.mic");
	els.mic.setAttribute("aria-label", label);
	els.mic.textContent = state === "idle" ? "" : label;
}
setMicState("idle");

els.mic.onclick = async () => {
	if (recorder && recorder.state === "recording") {
		recorder.stop();
		return;
	}
	if (!voice.enabled) return;
	try {
		const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		if (!voice.enabled) {
			for (const t of stream.getTracks()) t.stop();
			return;
		}
		chunks = [];
		recorder = new MediaRecorder(stream);
		recorder.ondataavailable = (ev) => chunks.push(ev.data);
		recorder.onstop = async () => {
			for (const track of stream.getTracks()) track.stop();
			if (!voice.enabled) {
				setMicState("idle");
				return;
			}
			setMicState("recognizing");
			const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
			const form = new FormData();
			form.append("audio", blob, "voice.webm");
			try {
				const res = await fetch(`/api/voice?conv=${encodeURIComponent(state.current)}`, { method: "POST", body: form });
				const body = await res.json();
				if (!res.ok) systemLine(t("voice.sttFailed", { error: body.error }), true);
			} catch (err) {
				systemLine(t("voice.sttFailed", { error: err }), true);
			} finally {
				setMicState("idle");
			}
		};
		recorder.start();
		setMicState("recording");
	} catch (err) {
		systemLine(t("voice.micUnavailable", { error: err }), true);
	}
};

const WAKE_SAMPLE_RATE = 16000;
const WAKE_ARMED_MS = 8000;
const wakeButton = $("toggle-wake");
const WAKE_LABELS = { off: "switch.off", loading: "voice.wakeLoading", listening: "voice.wakeListening", armed: "voice.wakeArmed" };

function setWakeStatus(status) {
	wake.status = status;
	renderStateSwitch(wakeButton, status !== "off", t(WAKE_LABELS[status]));
	renderComposerMode();
}

/** The line in the composer: who the message goes to, or what the wake word is waiting for. */
function renderComposerMode() {
	const listening = wake.status !== "off";
	const line = $("composer-mode");
	line.classList.toggle("listening", listening);
	line.textContent = listening ? t(WAKE_LABELS[wake.status]) : t("composer.mode", { name: speaker().name });
}

function chime(frequency = 880) {
	const ctx = new AudioContext();
	const osc = ctx.createOscillator();
	const gain = ctx.createGain();
	osc.frequency.value = frequency;
	gain.gain.setValueAtTime(0.15, ctx.currentTime);
	gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
	osc.connect(gain).connect(ctx.destination);
	osc.start();
	osc.stop(ctx.currentTime + 0.25);
	osc.onended = () => ctx.close();
}

async function transcribeSamples(samples, prompt) {
	const form = new FormData();
	form.append("audio", encodeWav(samples, WAKE_SAMPLE_RATE), "wake.wav");
	if (prompt) form.append("prompt", prompt);
	const res = await fetch("/api/transcribe", { method: "POST", body: form });
	const body = await res.json();
	if (!res.ok) throw new Error(body.error ?? String(res.status));
	return String(body.text ?? "").trim();
}

function fillComposer(text) {
	els.input.value = text;
	els.input.dispatchEvent(new Event("input"));
	els.input.focus();
}

function disarm() {
	wake.armedUntil = 0;
	if (wake.vad) setWakeStatus("listening");
}

function arm() {
	wake.armedUntil = Date.now() + WAKE_ARMED_MS;
	setWakeStatus("armed");
	setTimeout(() => {
		if (wake.armedUntil && Date.now() >= wake.armedUntil) disarm();
	}, WAKE_ARMED_MS + 50);
}

const AUTO_SEND_SECONDS = 3;
const autoSend = { timer: null, left: 0 };
const sendButton = $("send");

function cancelAutoSend(reason) {
	if (!autoSend.timer) return;
	clearInterval(autoSend.timer);
	autoSend.timer = null;
	sendButton.classList.remove("counting");
	renderSendButton();
	if (reason) systemLine(t("voice.autoSendCancelled", { reason }));
}

/** "Send", or "Send 3" while a voice command counts down to its automatic send. */
function renderSendButton() {
	const label = autoSend.timer ? t("composer.sendIn", { n: autoSend.left }) : t("composer.send");
	sendButton.setAttribute("aria-label", label);
	sendButton.textContent = autoSend.timer ? label : "";
	sendModes.render();
}
renderSendButton();

function scheduleAutoSend() {
	cancelAutoSend();
	autoSend.left = AUTO_SEND_SECONDS;
	sendButton.classList.add("counting");
	autoSend.timer = setInterval(() => {
		autoSend.left -= 1;
		if (autoSend.left > 0) {
			renderSendButton();
			return;
		}
		sendText();
	}, 1000);
	renderSendButton();
}

function voiceCommand(text) {
	fillComposer(text);
	scheduleAutoSend();
}

function stopForTripleHey() {
	stopSpeech();
	cancelAutoSend();
	send({ type: "input.interrupt", conv: state.current, data: {} });
	systemLine(t("voice.tripleHey"));
	chime();
	arm();
}

async function onWakeSegment(samples, armed, duringSpeech) {
	if (!voice.enabled) return;
	let text;
	try {
		text = await transcribeSamples(samples, armed ? null : t("voice.wakePrompt"));
	} catch (err) {
		systemLine(t("voice.wakeSttFailed", { error: err instanceof Error ? err.message : err }), true);
		return;
	}
	devLog("in", { type: "wake.heard", data: { text, armed, duringSpeech } });
	if (isTripleHey(text)) {
		stopForTripleHey();
		return;
	}
	if (duringSpeech) return;
	if (autoSend.timer && isCancelWord(text)) {
		cancelAutoSend(t("voice.autoSendCancel.voice"));
		return;
	}
	const hit = matchWake(text);
	if (!armed && !hit && text) els.input.placeholder = t("voice.heard", { text: text.slice(0, 40) });
	else els.input.placeholder = t("composer.placeholder");
	if (armed) {
		disarm();
		const command = hit ? hit.command : text;
		if (command) voiceCommand(command);
		return;
	}
	if (!hit) return;
	chime();
	if (hit.command) voiceCommand(hit.command);
	else arm();
}

async function stopWake() {
	const current = wake.vad;
	if (!current) return;
	wake.vad = null;
	wake.armedUntil = 0;
	setWakeStatus("off");
	await current.destroy();
}

wakeButton.onclick = async () => {
	if (wake.vad) {
		await stopWake();
		return;
	}
	if (!voice.enabled) return;
	setWakeStatus("loading");
	try {
		wake.vad = await vad.MicVAD.new({
			model: "v5",
			baseAssetPath: "/vendor/",
			onnxWASMBasePath: "/vendor/",
			onSpeechStart: () => {
				if (wake.armedUntil) wake.armedUntil = Date.now() + 30000;
			},
			onSpeechEnd: (samples) => {
				const armed = wake.armedUntil > 0;
				const duringSpeech = Boolean(tts.audio);
				wake.queue = wake.queue.then(() => onWakeSegment(samples, armed, duringSpeech));
			},
		});
		// Voice went off while the model loaded: nothing may listen now.
		if (!voice.enabled) {
			await stopWake();
			return;
		}
		setWakeStatus("listening");
	} catch (err) {
		wake.vad = null;
		setWakeStatus("off");
		systemLine(t("voice.wakeStartFailed", { error: err instanceof Error ? err.message : err }), true);
	}
};
setWakeStatus("off");

const clap = { ctx: null, stream: null };
const clapButton = $("toggle-clap");

function renderClapToggle() {
	renderStateSwitch(clapButton, Boolean(clap.ctx), clap.ctx?.state === "suspended" ? t("voice.clapSuspended") : undefined);
}

async function onDoubleClap() {
	devLog("in", { type: "clap.double", data: { wakeWasOn: Boolean(wake.vad) } });
	chime(wake.vad ? 440 : 880);
	await wakeButton.onclick();
}

async function startClap() {
	const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
	const ctx = new AudioContext();
	try {
		await ctx.audioWorklet.addModule("/clap-worklet.js");
		const node = new AudioWorkletNode(ctx, "clap-peak");
		const detector = new ClapDetector();
		node.port.onmessage = (ev) => {
			if (tts.audio) return;
			if (detector.feed(ev.data.t, ev.data.peak)) void onDoubleClap();
		};
		ctx.createMediaStreamSource(stream).connect(node).connect(ctx.destination);
	} catch (err) {
		for (const t of stream.getTracks()) t.stop();
		await ctx.close();
		throw err;
	}
	clap.ctx = ctx;
	clap.stream = stream;
	// Voice went off while the mic opened: nothing may listen now.
	if (!voice.enabled) await stopClap();
}

async function stopClap() {
	for (const t of clap.stream?.getTracks() ?? []) t.stop();
	await clap.ctx?.close();
	clap.ctx = null;
	clap.stream = null;
}

clapButton.onclick = async () => {
	if (!voice.enabled) return;
	try {
		if (clap.ctx) await stopClap();
		else await startClap();
	} catch (err) {
		systemLine(t("voice.clapStartFailed", { error: err instanceof Error ? err.message : err }), true);
	}
	// The stored choice is the user's own; a stop forced by the voice setting is not written.
	if (voice.enabled) localStorage.setItem(CLAP_KEY, clap.ctx ? "1" : "0");
	renderClapToggle();
};

renderClapToggle();
const micAvailable = Boolean(navigator.mediaDevices?.getUserMedia);
if (!micAvailable) els.app.classList.add("no-mic");

/** Starts clap detection once the gateway has said that voice is on: the user's stored choice and a mic. */
function autoStartClap() {
	if (!restorePlan(localStorage, micAvailable).clap) return;
	startClap()
		.then(() => {
			renderClapToggle();
			if (clap.ctx?.state !== "suspended") return;
			document.addEventListener("pointerdown", () => clap.ctx?.resume().then(renderClapToggle), { once: true, capture: true });
		})
		.catch((err) => systemLine(t("voice.clapEnableFailed", { error: err instanceof Error ? err.message : err }), true));
}

// ---- Improvement 71: the gateway's voice setting (one on/off for the STT, TTS and mlx-serve servers) ----
const voiceButton = $("toggle-voice");
// Improvement 700: on a gateway that cannot run voice the toggle is disabled and the info button beside it opens a note with the
// gateway's sentence (web/voice.js mountVoiceBlock). The note stands under the setting's row, and placeTip keeps it on the screen.
const voiceNote = $("voice-unsupported");
const voiceBlock = mountVoiceBlock({
	doc: document, toggle: voiceButton, why: $("voice-why"), note: voiceNote,
	place: () => {
		const at = $("voice-why").getBoundingClientRect();
		voiceNote.style.left = "0px";
		voiceNote.style.top = "0px";
		const spot = placeTip({ left: at.left, right: at.right, top: at.top, bottom: $("toggle-voice-row").getBoundingClientRect().bottom },
			voiceNote.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight });
		voiceNote.style.left = `${Math.round(spot.left)}px`;
		voiceNote.style.top = `${Math.round(spot.top)}px`;
	},
});
// The place was worked out for the old size of the window.
window.addEventListener("resize", () => voiceBlock.close());

function renderVoiceToggle() {
	renderStateSwitch(voiceButton, voice.enabled);
	voiceBlock.render(voice.unsupported);
	// The line under the name says how to turn voice on, so where that cannot be done it is the gateway's sentence.
	$("toggle-voice-summary").textContent = sentenceOf(voice.unsupported) ?? t("head.voice.tip");
}

/** Off: the four controls disappear, anything running stops, the stored choices stay. On: they are restored. Null (not read) changes nothing. */
async function applyVoiceSetting(enabled) {
	if (enabled === null) return;
	const changed = voice.enabled !== enabled;
	const first = !voice.known;
	voice.known = true;
	voice.enabled = enabled;
	els.app.classList.toggle(VOICE_OFF_CLASS, !enabled);
	renderVoiceToggle();
	landFirst(voiceButton);
	if (!changed) {
		// Voice is on from the start of the page. Clap detection the user has already started by hand keeps its microphone.
		if (first && !clap.ctx) autoStartClap();
		return;
	}
	renderSlashMenu();
	if (enabled) {
		tts.enabled = restorePlan(localStorage, micAvailable).tts;
		renderTtsToggle();
		autoStartClap();
		return;
	}
	stopSpeech();
	clearPendingReportSpeech();
	if (recorder && recorder.state === "recording") recorder.stop();
	await stopWake();
	await stopClap();
	renderClapToggle();
}

/** GET on connect and on every reconnect; a result older than a later event, PUT or read is dropped. */
async function readVoiceSetting() {
	const read = ++voice.reads;
	const body = await fetchVoiceSetting(fetch);
	if (read !== voice.reads) return;
	// Improvement 700: only an answer says whether this gateway can run voice. A failed read keeps what the last answer said; an
	// answer without the sentence (the gateway was updated) opens the toggle, the typed commands and the slash menu again.
	if (body !== null) {
		voice.unsupported = voiceUnsupportedFrom(body);
		renderVoiceToggle();
		if (!slash.el.hidden) renderSlashMenu();
	}
	await applyVoiceSetting(voiceEnabledFrom(body));
}

/** PUT from the header toggle or /voice on|off; the response applies the value (the voice.updated event repeats it). */
async function setVoiceEnabled(enabled) {
	if (voice.busy) return;
	voice.busy = true;
	try {
		const res = await fetch(VOICE_SETTING_PATH, voiceSettingRequest(enabled));
		const body = await res.json().catch(() => ({}));
		// A refusal with the gateway's own sentence (voice_unsupported, improvement 700) is reported with that sentence.
		if (!res.ok) throw new Error(refusalText(res.status, body));
		voice.reads += 1;
		await applyVoiceSetting(voiceEnabledFrom(body));
	} catch (err) {
		systemLine(t("voice.settingFailed", { error: err instanceof Error ? err.message : err }), true);
	} finally {
		voice.busy = false;
	}
}

voiceButton.onclick = () => setVoiceEnabled(!voice.enabled);
renderVoiceToggle();

// ---- Improvement 165: the security check of every user message (settings toggle, blocked draft back in the composer) ----
const SECURITY_CHECK_PATH = "/api/settings/security-check";
const notificationSettings = setupNotificationSettings({ choice: $("notification-mode"), status: $("notification-status") });
const security = { enabled: true, busy: false, read: 0 };
const securityButton = $("toggle-security");

function renderSecurityToggle() {
	renderSwitch(securityButton, security.enabled);
}

function applySecurityBody(body) {
	const told = typeof body?.enabled === "boolean";
	if (told) security.enabled = body.enabled;
	renderSecurityToggle();
	if (told) landFirst(securityButton);
}

async function readSecuritySetting() {
	const request = ++security.read;
	const socket = state.ws;
	try {
		const res = await fetch(SECURITY_CHECK_PATH, { cache: "no-store" });
		const body = await res.json();
		if (res.ok && request === security.read && socket === state.ws && inbox.online) applySecurityBody(body);
	} catch {
		// Offline: the reconnect reads it again.
	}
}

async function setSecurityEnabled(enabled) {
	if (security.busy) return;
	security.busy = true;
	try {
		const res = await fetch(SECURITY_CHECK_PATH, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled }) });
		const body = await res.json().catch(() => ({}));
		if (!res.ok) throw new Error(body.error ?? String(res.status));
		applySecurityBody(body);
	} catch (err) {
		systemLine(t("settings.security.message.saveFailed", { error: err instanceof Error ? err.message : err }), true);
	} finally {
		security.busy = false;
	}
}

// ---- Improvement 250 and bug 259: the repository security check switch and the formal verification tool rows ----
const repoSecurity = setupSwitch({ path: "/api/settings/repo-security-check", button: $("toggle-repo-security"), nameKey: "settings.security.repo.title" });
const mainGoal = setupSwitch({ path: "/api/settings/main-goal", button: $("toggle-main-goal"), nameKey: "settings.mainGoal.title" });
// Improvement 514: 헤비슬롯 auto-sizing is off on an install that has no slot folder, so the switch shows off until the gateway answers.
const heavySlots = setupSwitch({ path: "/api/settings/heavy-slots", button: $("toggle-heavy-slots"), nameKey: "settings.heavySlots.title", enabled: false });

/**
 * A role=switch setting with GET/PUT {enabled} at `path`; `nameKey` names it in the failure line and `enabled` is what it
 * shows before the first answer. An answer is dropped when a newer state (the setting's event, another answer) arrived
 * while it was on the wire, so a slow answer never puts an older state back.
 */
function setupSwitch({ path, button, nameKey, enabled = true }) {
	const sw = { enabled, busy: false, seen: 0 };
	const render = () => renderSwitch(button, sw.enabled);
	sw.render = render;
	sw.apply = (body) => {
		const told = typeof body?.enabled === "boolean";
		if (told) {
			sw.enabled = body.enabled;
			sw.seen += 1;
		}
		render();
		if (told) landFirst(button);
	};
	sw.read = async () => {
		const seen = sw.seen;
		try {
			const res = await fetch(path, { cache: "no-store" });
			const body = res.ok ? await res.json() : null;
			if (seen === sw.seen) sw.apply(body);
		} catch { /* Offline: the reconnect reads it again. */ }
	};
	button.onclick = async () => {
		if (sw.busy) return;
		sw.busy = true;
		const seen = sw.seen;
		try {
			const res = await fetch(path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: !sw.enabled }) });
			const body = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(body.error ?? String(res.status));
			if (seen === sw.seen) sw.apply(body);
		} catch (err) {
			systemLine(t("settings.switchFailed", { name: t(nameKey), error: err instanceof Error ? err.message : err }), true);
		} finally {
			sw.busy = false;
		}
	};
	render();
	return sw;
}

const FORMAL_PATH = "/api/settings/formal-verification";
/**
 * Bug 377: the formal verification group is hidden. Its text promised checks of concurrent designs, but the repo has no
 * TLA+ model yet, nothing runs `bun run formal:check` on its own, and the switch adds no duty to the session rules.
 * Only the UI is hidden: the API, the install code, formal:check, the saved choices and installed tools stay as they are.
 * Improvement 375 (the concurrency test work) sets this back to true and removes `hidden` from #formal-verification in
 * index.html, once the switch adds the duty to new sessions and a first model exists.
 */
const FORMAL_SETTINGS_SHOWN = false;
const FORMAL_STATUSES = ["off", "not_installed", "installing", "installed", "failed"];
const formal = { state: null, busy: false };

/** A known install status reads in the UI language; an unknown one from a newer gateway shows as it is. */
function formalStatusText(status) {
	if (!FORMAL_STATUSES.includes(status)) return status;
	return t(`settings.formal.status.${status}`);
}

/** The tool's full description for its info icon: the dictionary's when it knows the tool, else the gateway's text. */
function formalToolDetail(tool) {
	const key = `settings.formal.tool.${tool.id}.detail`;
	const text = t(key);
	return text === key ? tool.description : text;
}

/** The 1-2 line summary under a tool row: the dictionary's when it knows the tool, else the gateway's description. */
function formalToolSummary(tool) {
	const key = `settings.formal.toolSummary.${tool.id}`;
	const text = t(key);
	return text === key ? tool.description : text;
}

/**
 * The install control of a tool row by its status (bug 259): "install" shows the Install button (not installed, or the
 * last install failed), "installing" hides it while the install runs, null shows nothing (installed, off, or a status
 * from a newer gateway).
 */
function formalInstallAction(status) {
	if (status === "not_installed" || status === "failed") return "install";
	if (status === "installing") return "installing";
	return null;
}

/**
 * One row per tool, shaped like the security check rows: "<label> · <status>", the info icon with the full description,
 * the Install button when the status asks for it, and the switch ("use this tool in checks once it is installed"; it
 * never installs). The summary and, after a failed install, its reason sit under the row. Every switch and Install
 * button is disabled while an install runs (state.busy). A tool's row and its switch stay in the page from one state to the
 * next, so the switch slides to a new value (web/DESIGN.md 6); what stands around the switch is built anew.
 */
function renderFormal() {
	const s = formal.state;
	const busy = s?.busy === true;
	const list = $("formal-tools");
	const shown = new Map([...list.children].map((item) => [item.dataset.tool, item]));
	keep(list, (s?.tools ?? []).map((tool) => {
		const item = shown.get(tool.id) ?? make("li", "formal-tool");
		item.dataset.tool = tool.id;
		const row = item.querySelector(".switch-row") ?? make("div", "switch-row");
		const label = make("span", "switch-label", `${tool.label} · ${formalStatusText(tool.status)}`);
		label.id = `formal-tool-${tool.id}-label`;
		const summary = make("p", "update-note switch-summary", formalToolSummary(tool));
		summary.id = `formal-tool-${tool.id}-summary`;
		const parts = [label, infoTipButton(formalToolDetail(tool))];
		const action = formalInstallAction(tool.status);
		if (action === "install") {
			const install = make("button", "text-btn formal-install", t("settings.formal.install"));
			install.type = "button";
			install.setAttribute("aria-describedby", label.id);
			install.disabled = busy;
			install.onclick = () => installFormal(tool.id);
			parts.push(install);
		}
		if (action === "installing") item.setAttribute("aria-busy", "true");
		else item.removeAttribute("aria-busy");
		const button = row.querySelector(".switch") ?? make("button", "switch");
		button.type = "button";
		button.setAttribute("role", "switch");
		button.setAttribute("aria-labelledby", label.id);
		button.setAttribute("aria-describedby", summary.id);
		renderSwitch(button, tool.enabled, busy);
		button.onclick = () => changeFormal(`${FORMAL_PATH}/tools/${encodeURIComponent(tool.id)}`, !tool.enabled);
		keep(row, [...parts, button]);
		keep(item, tool.error ? [row, summary, make("p", "update-note error", t("settings.formal.tool.error", { error: tool.error }))] : [row, summary]);
		return item;
	}));
}

/**
 * Whether a state from the gateway replaces the shown one (bug 259): the answer to an Install request can arrive after the
 * events of an install that already ended, so a state with a lower revision than the shown one is dropped. A state without
 * a revision (an older gateway) always replaces it.
 */
function formalStateNewer(current, body) {
	if (!body || !Array.isArray(body.tools)) return false;
	if (typeof body.revision !== "number" || typeof current?.revision !== "number") return true;
	return body.revision >= current.revision;
}

function applyFormal(body) {
	if (formalStateNewer(formal.state, body)) formal.state = body;
	renderFormal();
}

async function readFormal() {
	try { const res = await fetch(FORMAL_PATH, { cache: "no-store" }); if (res.ok) applyFormal(await res.json()); } catch { /* Offline: the reconnect reads it again. */ }
}

async function changeFormal(path, enabled) {
	if (formal.busy) return;
	formal.busy = true;
	try {
		const res = await fetch(path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled }) });
		const body = await res.json().catch(() => ({}));
		if (!res.ok) { applyFormal(body.state); throw new Error(body.error ?? String(res.status)); }
		applyFormal(body);
	} catch (err) {
		systemLine(t("settings.formal.saveFailed", { error: err instanceof Error ? err.message : err }), true);
	} finally {
		formal.busy = false;
	}
}

/**
 * The Install button of one tool: POST its install path (no body). The answer is the state with that tool "installing";
 * the progress and the result arrive as formal-verification.updated. A refusal (409 busy, 404 unknown tool) applies the
 * returned state and is reported in the chat.
 */
async function installFormal(id) {
	if (formal.busy) return;
	formal.busy = true;
	try {
		const res = await fetch(`${FORMAL_PATH}/tools/${encodeURIComponent(id)}/install`, { method: "POST" });
		const body = await res.json().catch(() => ({}));
		if (!res.ok) { applyFormal(body.state); throw new Error(body.error ?? String(res.status)); }
		applyFormal(body);
	} catch (err) {
		systemLine(t("settings.formal.installFailed", { error: err instanceof Error ? err.message : err }), true);
	} finally {
		formal.busy = false;
	}
}

/** Shows or hides the formal verification group (bug 377; see FORMAL_SETTINGS_SHOWN). */
function showFormalSettings(section, shown) {
	section.hidden = !shown;
}

showFormalSettings($("formal-verification"), FORMAL_SETTINGS_SHOWN);
renderFormal();

/** A held text comes back into an empty composer of its conversation, so the user can fix it and send again. */
function restoreDraft(conv, text) {
	if (typeof text !== "string" || state.current !== conv || els.input.value !== "" || attach.items.length || refs.state.items.length || attach.documentCount) return;
	els.input.value = text;
	sendModes.render();
	els.input.focus();
}

// Chat and inbox use the same opaque identity and dedicated sensitive detail.
const heldCards = new Map();
const securityDetailsRequested = new Set();
const securityInbox = createSecurityInbox(fetch, () => renderSecuritySurfaces());
const allowedValues = createAllowedValues(fetch, onAllowedValuesChanged);
let allowedRemoval = undefined;

function onAllowedValuesChanged() {
	// A successful read of the new endpoint establishes support; full canonical detail still gates each approval.
	securityInbox.supported(allowedValues.state.online && allowedValues.state.ready);
	renderAllowedValues();
}

function showHeldCard(held) {
	if (!securityInbox.merge(held)) return;
	if (!decisionById(inbox.state, held.id)) void syncInbox({ reset: true });
}

function securityContents(id, surface) {
	const entry = securityInbox.entries.get(id);
	const view = securityInbox.view(id);
	const held = entry.held;
	const nodes = [make("div", "security-title", t(held.source === "answer" ? "security.title.answer" : "security.title.message"))];
	const list = make("ul", "security-list");
	for (const occurrence of held.occurrences ?? []) {
		const item = make("li");
		item.append(make("span", "security-kind", occurrence.label), " ", make("code", "security-value", occurrence.canonicalValue ?? ""));
		list.append(item);
	}
	nodes.push(list);
	if (held.status === "pending") nodes.push(make("p", "security-question",
		t("security.question") + t(held.source === "answer" ? "security.question.answer" : "security.question.message")));
	const remembered = t(view.remembered === null ? "security.remembered.unknown" : view.remembered ? "security.remembered.yes" : "security.remembered.no");
	const reason = held.errorCode ? t(SECURITY_REASONS.includes(held.errorCode) ? `security.reason.${held.errorCode}` : "security.reason.unknown") : "";
	const status = make("p", `security-status${view.status === "sent" ? " confirmed" : ""}`, `${t(`security.status.${view.status}`)} · ${remembered}${reason ? ` · ${reason}` : ""}`);
	status.setAttribute("role", "status");
	nodes.push(status);
	const actions = make("div", "security-actions inbox-actions");
	const button = (label, cls, enabled, action) => {
		const b = make("button", `text-btn ${cls}`, label);
		b.type = "button"; b.disabled = !enabled; b.onclick = action; actions.append(b);
	};
	if (held.status === "pending" || view.status === "processing") {
		button(t("security.approve"), "security-approve", view.approve, () => void securityInbox.decide(id, true));
		button(t("security.cancel"), "security-cancel", view.cancel, () => void securityInbox.decide(id, false));
	}
	if (view.check || (held.status === "pending" && !completeDetail(held))) {
		button(t("security.refresh"), "security-refresh", inbox.online && !entry.busy, () => void securityInbox.detail(id));
	}
	if (held.status === "pending" && !view.approve && !entry.busy && !entry.uncertain) {
		nodes.push(make("p", "inbox-note", t("security.needsDetail")));
	}
	if (surface === "inbox" && (view.hide || view.cancel)) {
		button(t("common.delete"), "inbox-dismiss-open", true, () => {
			if (view.hide) { securityInbox.hide(id); renderInboxList(); return; }
			inbox.dismissing.add(id);
			renderInboxItem(decisionById(inbox.state, id)).querySelector(".inbox-dismiss-keep")?.focus();
		});
		if (inbox.dismissing.has(id)) {
			const box = make("div", "inbox-dismiss mode-cancel");
			box.append(make("p", "inbox-dismiss-text", t("security.dismissText")));
			const confirm = make("button", "text-btn danger security-dismiss-confirm", t("security.dismissConfirm"));
			confirm.disabled = !view.cancel;
			confirm.onclick = async () => {
				await securityInbox.decide(id, false);
				if (securityInbox.view(id).status === "cancelled") securityInbox.hide(id);
				inbox.dismissing.delete(id);
				renderInboxList();
			};
			const keep = make("button", "text-btn inbox-dismiss-keep", t("common.keep"));
			keep.onclick = () => { inbox.dismissing.delete(id); renderInboxItem(decisionById(inbox.state, id)); };
			box.append(confirm, keep); nodes.push(box);
		}
	}
	nodes.push(actions);
	return nodes;
}

const SECURITY_REASONS = ["allowlist_persist_failed", "state_persist_failed", "payload_lost", "dispatch_failed", "dispatch_unknown", "original_decision_conflict"];

function renderSecuritySurfaces() {
	for (const [id, entry] of securityInbox.entries) {
		const held = entry.held;
		if (held.source === "answer" && held.originalDecisionId) inbox.heldAnswers?.add(held.originalDecisionId);
		let card = heldCards.get(id);
		if (securityInbox.hidden.has(id)) {
			card?.remove();
			const row = inbox.nodes.get(id);
			if (row) row.hidden = true;
			continue;
		}
		if (held.conv === state.current || held.source === "answer") {
			if (!card) {
				card = make("div", "msg system security-card");
				card.dataset.heldId = id;
				card.setAttribute("role", "group");
				card.setAttribute("aria-label", t("security.cardLabel"));
				heldCards.set(id, card);
			}
			card.setAttribute("aria-busy", String(entry.busy));
			card.replaceChildren(...securityContents(id, "chat"));
			if (!card.isConnected) els.messages.append(card);
		} else card?.remove();
		const decision = decisionById(inbox.state, id);
		if (decision && inbox.state.items.has(id)) renderInboxItem(decision);
		if (!entry.restored && (held.status === "cancelled" || held.status === "failed")) {
			if (canRestoreHeld(held, {
				conv: state.current, text: els.input.value, images: attach.items.length, references: refs.state.items.length,
			})) restoreDraft(held.conv, entry.draft);
			entry.restored = true;
		}
	}
}

function renderSecurityInboxItem(decision) {
	const id = decision.id;
	let entry = securityInbox.entries.get(id);
	if (!entry) {
		// The generic row carries state only; complete canonical values come from the dedicated endpoint.
		entry = { held: decision.security, busy: false, uncertain: false, restored: false };
		securityInbox.entries.set(id, entry);
	} else if (decision.security.revision > entry.held.revision) {
		entry.held = { ...entry.held, ...decision.security };
	}
	const li = make("li", "inbox-item security-inbox-item");
	li.dataset.id = id; li.dataset.heldId = id; li.dataset.revision = String(entry.held.revision);
	li.hidden = securityInbox.hidden.has(id);
	li.setAttribute("aria-busy", String(entry.busy));
	li.append(...securityContents(id, "inbox"));
	const previous = inbox.nodes.get(id);
	if (previous?.isConnected) previous.replaceWith(li);
	inbox.nodes.set(id, li);
	if (entry.held.status === "pending" && !completeDetail(entry.held) && !securityDetailsRequested.has(id)) {
		securityDetailsRequested.add(id);
		void securityInbox.detail(id);
	}
	return li;
}

function renderAllowedValues() {
	const model = allowedValues.state;
	const list = $("security-allowed-list");
	list.replaceChildren();
	$("security-allowed-status").textContent = !model.online ? t("common.disconnected") : model.busy ? t("common.processing") : model.loading ? t("common.loading")
		: model.error || model.notice || (model.ready && model.values.length === 0 ? t("settings.security.allowed.empty") : "");
	const locked = !model.online || model.loading || model.busy || !model.ready || Boolean(model.error);
	$("security-allowed-refresh").disabled = !model.online || model.loading || model.busy;
	$("security-allowed-clear").disabled = locked || model.values.length === 0;
	// Improvement 232 (todo 21): each value's repository toggle judges against the baseline block's automatic items.
	const auto = securityBaseline.state.auto;
	for (const value of model.values) {
		const row = make("li", "security-allowed-item");
		row.dataset.allowedId = value.id;
		const client = t(value.approvedBy.client === "android" ? "security.client.android" : "security.client.web");
		row.append(make("code", "security-value", value.value), make("div", "inbox-note", `${value.label} · ${dateTimeLabel(value.approvedAt)} · ${client}`));
		const repo = repoAllowed(value);
		const blocked = repoScopeBlock(value.value, auto);
		if (blocked) row.append(make("div", "inbox-note", blocked));
		const scope = make("button", "text-btn security-scope", t(repo ? "settings.security.allowed.repoOn" : "settings.security.allowed.repoOff"));
		scope.setAttribute("aria-pressed", String(repo));
		scope.classList.toggle("on", repo);
		scope.disabled = locked || blocked !== "";
		scope.onclick = async () => { allowedRemoval = undefined; await allowedValues.setScope(value.id, !repo); renderAllowedValues(); };
		const remove = make("button", "text-btn", t("common.remove"));
		remove.disabled = locked;
		remove.onclick = () => { allowedRemoval = value.id; renderAllowedValues(); $("security-allowed-keep").focus(); };
		const actions = make("div", "update-buttons");
		actions.append(scope, remove);
		row.append(actions); list.append(row);
	}
	const confirm = $("security-allowed-confirm");
	confirm.hidden = allowedRemoval === undefined;
	$("security-allowed-remove").disabled = locked;
}

$("security-allowed-refresh").onclick = () => { allowedRemoval = undefined; void allowedValues.refresh(); };
$("security-allowed-clear").onclick = () => { allowedRemoval = null; renderAllowedValues(); $("security-allowed-keep").focus(); };
$("security-allowed-keep").onclick = () => { allowedRemoval = undefined; renderAllowedValues(); };
$("security-allowed-remove").onclick = async () => {
	if (allowedRemoval === undefined) return;
	const id = allowedRemoval;
	allowedRemoval = undefined;
	await allowedValues.remove(id);
	renderAllowedValues();
};

// ---- Improvement 232 (todo 20): the repository baseline terms, read-only automatic items and the exported file's state ----
const securityBaseline = createSecurityBaseline(fetch, onSecurityBaselineChanged);
let baselineRemoval = undefined;

function onSecurityBaselineChanged() {
	renderSecurityBaseline();
	// The remembered values' repository toggles judge against this block's automatic items (todo 21).
	renderAllowedValues();
}

function renderSecurityBaseline() {
	const model = securityBaseline.state;
	const list = $("security-baseline-list");
	list.replaceChildren();
	$("security-baseline-status").textContent = !model.online ? t("common.disconnected") : model.busy ? t("common.processing") : model.loading ? t("common.loading")
		: model.error || model.notice || (model.ready && model.terms.length === 0 ? t("settings.security.baseline.empty") : "");
	const locked = !model.online || model.loading || model.busy || !model.ready || Boolean(model.error);
	$("security-baseline-refresh").disabled = !model.online || model.loading || model.busy;
	$("security-baseline-add").disabled = locked;
	const exported = $("security-baseline-export");
	exported.textContent = !model.ready ? "" : t("settings.security.baseline.file", { revision: model.revision, state: model.exportError ? t("settings.security.baseline.exportFailed", { error: model.exportError })
		: model.exportedAt ? t("settings.security.baseline.exportedAt", { time: dateTimeLabel(model.exportedAt) }) : t("settings.security.baseline.notExported") });
	exported.classList.toggle("error", model.ready && model.exportError !== null);
	for (const [label, value] of model.ready && model.auto ? [[t("settings.security.baseline.home"), model.auto.home], [t("settings.security.baseline.user"), model.auto.user]] : []) {
		const row = make("li", "security-allowed-item security-baseline-auto");
		row.append(make("code", "security-value", value), make("div", "inbox-note", t("settings.security.baseline.autoNote", { label })));
		list.append(row);
	}
	for (const term of model.terms) {
		const row = make("li", "security-allowed-item");
		row.dataset.termId = term.id;
		row.append(make("code", "security-value", term.value), make("div", "inbox-note", t("settings.security.baseline.added", { time: dateTimeLabel(term.addedAt) })));
		const remove = make("button", "text-btn", t("common.delete"));
		remove.disabled = locked;
		remove.onclick = () => { baselineRemoval = term.id; renderSecurityBaseline(); $("security-baseline-keep").focus(); };
		row.append(remove); list.append(row);
	}
	$("security-baseline-confirm").hidden = baselineRemoval === undefined;
	$("security-baseline-remove").disabled = locked;
}

/** The typed value leaves the input only when the server applied it; a rejection keeps it there for correction. */
async function submitSecurityBaseline(event) {
	event.preventDefault();
	const input = $("security-baseline-input");
	if (await securityBaseline.add(input.value)) input.value = "";
}

async function removeSecurityBaselineTerm() {
	if (baselineRemoval === undefined) return;
	const id = baselineRemoval;
	baselineRemoval = undefined;
	await securityBaseline.remove(id);
	renderSecurityBaseline();
}

$("security-baseline-form").onsubmit = submitSecurityBaseline;
$("security-baseline-refresh").onclick = () => { baselineRemoval = undefined; void securityBaseline.refresh(); };
$("security-baseline-keep").onclick = () => { baselineRemoval = undefined; renderSecurityBaseline(); };
$("security-baseline-remove").onclick = removeSecurityBaselineTerm;

securityButton.onclick = () => setSecurityEnabled(!security.enabled);
renderSecurityToggle();

// ---- Todo 26: an npm install installs the voice servers on demand; the section is hidden everywhere else ----
const voiceInstallButton = $("voice-install");

// The whole section goes with the button: where voice is installed, or cannot be installed here, its words would offer nothing.
function renderVoiceInstall() {
	const view = voiceInstallView(voice.install);
	$("voice-install-settings").hidden = view.hidden;
	voiceInstallButton.textContent = view.text;
	voiceInstallButton.disabled = view.disabled;
}

async function readVoiceInstall() {
	try {
		const res = await fetch(VOICE_INSTALL_PATH, { cache: "no-store" });
		voice.install = res.ok ? await res.json() : null;
	} catch {
		voice.install = null;
	}
	renderVoiceInstall();
}

async function startVoiceInstall() {
	voiceInstallButton.disabled = true;
	try {
		const res = await fetch(VOICE_INSTALL_PATH, { method: "POST" });
		const body = await res.json().catch(() => ({}));
		if (!res.ok) throw new Error(body.error ?? String(res.status));
		voice.install = body;
	} catch (err) {
		systemLine(t("voice.installStartFailed", { error: err instanceof Error ? err.message : err }), true);
	}
	renderVoiceInstall();
}

voiceInstallButton.onclick = () => void startVoiceInstall();

const memoController = setupMemo({ uploadImage, reportError: (message) => systemLine(message, true), copy: copyMemo });

// ---- 확인함: the server's durable decisions (GET /api/decisions), independent of the loaded chat page ----
const inbox = {
	state: createInbox(),
	heldAnswers: new Set(),
	open: false,
	loading: false,
	resync: false,
	error: null,
	online: false,
	returnFocus: null,
	forms: new Map(),
	notes: new Map(),
	nodes: new Map(),
	/** Items whose delete confirmation is open, and those whose delete request is in flight. */
	dismissing: new Set(),
	dismissBusy: new Set(),
	/** Held file reads this screen allowed or denied (the latest copy, kept listed with the outcome until deleted), and the ids with a review call in flight. */
	reviewed: new Map(),
	reviewBusy: new Set(),
	el: $("inbox"),
	list: $("inbox-list"),
	toggle: $("toggle-inbox"),
	badge: $("inbox-badge"),
	status: $("inbox-status"),
	summary: $("inbox-summary"),
	more: $("inbox-more"),
	foot: document.querySelector(".inbox-foot"),
	title: $("inbox-title"),
};
let decisionGeneration = 0;

function make(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

function dateTimeLabel(value) {
	const d = new Date(value);
	if (Number.isNaN(d.getTime())) return "";
	if (d.toDateString() === new Date().toDateString()) return timeLabel(d.toISOString());
	return d.toLocaleString(uiLocale(), { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

function describeAnswer(a) {
	if (!a || typeof a !== "object") return "";
	if (a.cancelled === true) return t("decision.later");
	if (typeof a.value === "string") return optionLabel(a.value);
	if (typeof a.confirmed === "boolean") return t(a.confirmed ? "common.yes" : "common.no");
	if (a.answers && typeof a.answers === "object") {
		const parts = Object.values(a.answers).map((x) => [...(x.selected ?? []), x.text].filter(Boolean).join(", "));
		if (a.comment) parts.push(a.comment);
		return parts.join(" / ");
	}
	return "";
}

async function fetchDecisions(cursor) {
	const query = `limit=${INBOX_PAGE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
	const res = await fetch(`/api/decisions?${query}`, { cache: "no-store", headers: featureHeaders(), signal: AbortSignal.timeout(30_000) });
	const body = await res.json().catch(() => null);
	if (!res.ok) throw new Error(body?.error ?? String(res.status));
	return body;
}

// The confirmation session of this screen for agent tool permissions (294 C3): one page nonce from POST
// /api/agent-tool-client beside the HttpOnly cookie the gateway sets. A gateway restart or an expired nonce drops the
// token so the next call takes a new one; the refused POST itself is never replayed.
let agentToolClient = null;
let agentToolClientPromise = null;
let agentToolClientRefused = false;

async function ensureAgentToolClient() {
	if (agentToolClient) return agentToolClient;
	agentToolClientPromise ??= (async () => {
		try {
			const res = await fetch(AGENT_TOOL_CLIENT_PATH, { method: "POST", headers: { [AGENT_TOOL_CLIENT_HEADER]: "1" }, cache: "no-store", signal: AbortSignal.timeout(30_000) });
			const result = interpretClientIssue(res.status, await res.json().catch(() => null));
			agentToolClient = result.kind === "ready" ? result.client : null;
			agentToolClientRefused = result.kind === "refused";
		} catch {
			agentToolClient = null;
			agentToolClientRefused = false;
		} finally {
			agentToolClientPromise = null;
		}
		return agentToolClient;
	})();
	return agentToolClientPromise;
}

/** An owner call (list, revoke, edit, tab picker) with this screen's session; `client: false` means no session could be had. */
async function agentToolFetch(path, init = {}) {
	const client = await ensureAgentToolClient();
	if (!client) return { status: 0, body: null, client: false };
	let res;
	try {
		res = await fetch(path, { ...init, cache: "no-store", headers: { ...(init.headers ?? {}), ...ownerHeaders(client) }, signal: AbortSignal.timeout(30_000) });
	} catch {
		return { status: 0, body: null, client: true };
	}
	const body = await res.json().catch(() => null);
	if (res.status === 403 && clientExpired(body?.error)) agentToolClient = null;
	return { status: res.status, body, client: true };
}

function agentToolClientLine(prefix) {
	return t(`${prefix}.${agentToolClientRefused ? "clientUnavailable" : "clientOffline"}`);
}

/** `refresh`: load the current copy even though one is cached (a mounted card the reset page no longer lists). */
/** The mounted cards a detail load reports to: every card of the decision id, so a second card never waits on the first. */
function detailCards(id, card) {
	const cards = [...els.messages.querySelectorAll(`.approval[data-decision-id="${CSS.escape(id)}"]`)];
	return card?.isConnected && !cards.includes(card) ? [...cards, card] : cards;
}

async function loadDecisionDetail(id, card, { refresh = false } = {}) {
	const generation = decisionGeneration;
	if ((!refresh && decisionById(inbox.state, id)) || !inbox.online || !beginDetailLoad(inbox.state, id, generation)) return;
	const retry = () => void loadDecisionDetail(id, card, { refresh });
	try {
		const res = await fetch(`/api/decisions/${encodeURIComponent(id)}`, { cache: "no-store", headers: featureHeaders(), signal: AbortSignal.timeout(30_000) });
		const body = await res.json().catch(() => null);
		if (!res.ok) {
			if (!failDetailLoad(inbox.state, id, generation)) return;
			for (const shown of detailCards(id, card)) setCardState(shown, { disabled: true, note: t("decision.detailFailedStatus", { status: res.status }), retry });
			return;
		}
		const result = finishDetailLoad(inbox.state, id, generation, body);
		if (!result.accepted) {
			if (result.reason === "mismatch") for (const shown of detailCards(id, card)) setCardState(shown, { disabled: true, note: t("decision.idMismatch"), retry });
			return;
		}
		const decision = decisionById(inbox.state, id);
		if (decision) syncCard(decision);
	} catch (err) {
		if (!failDetailLoad(inbox.state, id, generation)) return;
		for (const shown of detailCards(id, card)) setCardState(shown, {
			disabled: true,
			note: t("decision.detailFailed", { error: err instanceof Error ? err.message : String(err) }),
			retry,
		});
	}
}

/** `reset` after (re)connect replaces the loaded set with the server's first page; a cursor appends the next page. */
async function syncInbox({ reset = false, cursor = null } = {}) {
	if (inbox.loading) {
		if (reset) inbox.resync = true;
		return;
	}
	const counterEpoch = reset ? beginPageReset(inbox.state) : inbox.state.counterEpoch;
	const generation = decisionGeneration;
	inbox.loading = true;
	inbox.error = null;
	renderInboxStatus();
	try {
		const page = await fetchDecisions(cursor);
		if (generation !== decisionGeneration) return;
		if (reset) {
			dropSocketSubmissions(inbox.state);
		}
		applyPage(inbox.state, page, { reset, counterEpoch });
		for (const decision of page.decisions) if (decision.security) {
			securityInbox.merge(decision.security);
			if (decision.security.status === "pending") void securityInbox.detail(decision.id);
		}
		renderInboxList();
		for (const decision of inbox.state.items.values()) syncCard(decision);
		if (reset) {
			for (const card of els.messages.querySelectorAll(".approval")) {
				const request = cardRequests.get(card);
				if (!request) continue;
				const explicitId = typeof request.decisionId === "string" ? request.decisionId : null;
				if (explicitId) {
					const decision = decisionById(inbox.state, explicitId);
					if (decision) {
						syncCard(decision);
						// Unresolved in the cache but not on the fresh page: it may have been answered or expired while no event
						// could arrive (for example during a disconnect), so the card asks for the current copy.
						if (isUnresolved(decision) && !inbox.state.items.has(explicitId)) void loadDecisionDetail(explicitId, card, { refresh: true });
					} else {
						if (!card.classList.contains("resolved")) setCardState(card, { disabled: true, note: t("common.checking") });
						void loadDecisionDetail(explicitId, card);
					}
					continue;
				}
				const bound = decisionForAction(inbox.state, request.actionId);
				if (bound) {
					syncCard(bound);
					continue;
				}
				if (card.classList.contains("resolved") || card.dataset.decisionRevision !== undefined) continue;
				const busy = inbox.state.inflight.has(submitKey(null, request.actionId, inbox.state));
				setCardState(card, { disabled: busy, note: busy ? t("common.sending") : null });
			}
		}
	} catch (err) {
		inbox.error = err instanceof Error ? err.message : String(err);
	} finally {
		inbox.loading = false;
		renderInboxStatus();
		renderInboxBadge();
		if (inbox.resync) {
			inbox.resync = false;
			void syncInbox({ reset: true });
		}
	}
}

function renderInboxBadge() {
	const c = inbox.state.counters;
	const n = badgeCount(c);
	tellLogo({ asks: n });
	inbox.badge.hidden = n === 0;
	inbox.badge.textContent = String(n);
	inbox.toggle.setAttribute("aria-label", n ? t("inbox.toggle.label", { count: n }) : t("inbox.title"));
	inbox.summary.textContent = c ? t("inbox.summary", { pending: c.pending + c.needsReview, submitted: c.submitted }) : "";
	renderUpdateGate();
}

function renderInboxStatus() {
	const s = inbox.status;
	s.classList.toggle("error", Boolean(inbox.error) && inbox.online);
	s.replaceChildren();
	if (!inbox.online) s.append(t("inbox.offline"));
	else if (inbox.loading) s.append(t("common.loading"));
	else if (inbox.error) {
		s.append(t("inbox.loadFailed", { error: inbox.error }));
		const retry = make("button", "text-btn", t("common.retry"));
		retry.type = "button";
		retry.onclick = () => void syncInbox({ reset: !inbox.state.loaded });
		s.append(retry);
	}
}

function renderInboxOnline() {
	renderInboxStatus();
	if (!inbox.online) lostAt = Date.now();
	renderSide();
	if (inbox.online) refreshUsage(lostAt !== null);
	for (const decision of inbox.state.items.values()) renderInboxItem(decision);
	for (const card of els.messages.querySelectorAll(".approval[data-decision-revision]")) {
		const decision = decisionById(inbox.state, card.dataset.decisionId);
		if (decision) renderCardBody(card, decision);
	}
}

/** What a decision is about, in one line: on its card, in the inbox and on its ticket in the side column. */
function decisionTitle(decision) {
	if (isToolCard(decision)) return toolCardTitle(decision);
	if (decision.security) return t("security.cardLabel");
	if (isArtifactReview(decision)) return artifactReviewView(decision, { agentName: agentDisplayName, mainName: agentName }).title;
	return decision.payload?.title || t(decision.permission ? "approval.permissionRequest" : "approval.question");
}

/** What the side column and the Work screen show beside the drawing: the tickets, the counts and the detail of a work. */
function renderSide(view = boardView()) {
	if (!side) return;
	const ticket = (decision, done) => ({
		id: decision.id, title: decisionTitle(decision), done, at: done ? decision.updatedAt : decision.createdAt,
		from: decision.work?.title ?? (decision.ownerConv === "main" ? agentName : conversationTitle(decision.ownerConv)),
	});
	const waiting = sortedDecisions(inbox.state);
	// The gateway's list holds what still waits. An answered one stays as a used ticket while this page has it.
	const answered = [...inbox.state.details.values()].filter((decision) => decision.answer && !isUnresolved(decision) && decision.reason !== "user_cancelled");
	side.todo.render([...waiting.map((decision) => ticket(decision, false)), ...answered.map((decision) => ticket(decision, true))]);
	// The number of the folded column is about the accounts of the default agent's model, also while another conversation is open.
	if (modelConv === "main" && modelInfo) mainProvider = USAGE_PROVIDERS[modelInfo.current?.provider] ?? null;
	// Its mark is about every account at its five-hour limit, whatever the provider.
	const reached = side.usage.reached();
	side.strip.render({ usage: side.usage.summary(mainProvider), reached, works: view.slots.filter((slot) => slot !== null).length, decisions: badgeCount(inbox.state.counters) });
	watchReset();
	side.work.update({ view, online: connState !== "waiting", lastAt: lostAt, decisions: waiting.map((decision) => ({ id: decision.id, workId: askedWork(decision) })) });
}

/** The providers of the usage panel by the engine's names; the default agent's one is null until its model is known. */
const USAGE_PROVIDERS = { "anthropic-subscription": "claude", "chatgpt-subscription": "chatgpt" };
let mainProvider = null;

// The one wait of the page for a reset of a usage limit (watchReset), or null while it waits for none.
let resetTimer = null;

/**
 * At a reset the old percent and the mark of the folded column are wrong at once, also when no new answer comes and nobody touches the page, and a little
 * later the new value can be read (bug 1065). One timer waits for whichever comes first, the next reset on screen or the time to read again
 * (web/usage.js usageAgainAt), and then draws the usage and asks if it is time; every draw of the side takes the timer of the draw before it away. Only a
 * time still to come is waited for, so a page that is hidden or gets no new answer does not go round. A wait longer than a timer can hold comes due at
 * once and then again and again, as on a device whose clock is far behind, so it is cut to the longest one.
 */
function watchReset() {
	clearTimeout(resetTimer);
	const now = Date.now();
	const next = Math.min(...[side.usage.nextReset(), side.usage.againAt()].filter((time) => time !== null && time > now));
	resetTimer = Number.isFinite(next) ? setTimeout(() => {
		side.usage.redraw();
		renderSide();
		refreshUsage();
	}, Math.min(next - now, 2 ** 31 - 1)) : null;
}

// The gateway keeps what it read for ten minutes or until a limit resets, so asking more often gives nothing new; a page nobody looks at does not ask.
const USAGE_EVERY_MS = 600_000;
let usageAskedAt = 0;

/**
 * `now`: something changed what the last answer says (an account, the connection), so the ten minutes do not count. A hidden page asks
 * then as soon as someone looks at it. A limit that has reset since the last answer is asked for once: whatever comes back, the page has asked after it.
 */
function refreshUsage(now = false) {
	if (now) usageAskedAt = 0;
	if (!side || document.hidden) return;
	const time = Date.now(), again = side.usage.againAt();
	if (time - usageAskedAt < USAGE_EVERY_MS && (again === null || time < again || usageAskedAt >= again)) return;
	usageAskedAt = time;
	// Ten minutes apart no read still runs, so one that does is from before a change or a reset.
	void side.usage.refresh(true).then(() => renderSide());
}
document.addEventListener("visibilitychange", () => refreshUsage());

/** An account that has to sign in again, as the first line of the chat; the button opens the accounts in the settings. */
function renderSignInNotice(account) {
	$("signin-notice").hidden = account === null;
	$("signin-text").textContent = account === null ? "" : t("head.signIn", { provider: account.provider === "claude" ? "Claude" : "ChatGPT", number: account.number });
}

/** Opens the side column, and puts the part the user pressed on screen. */
function unfoldInsight(part = null) {
	// The event log stands in the column's place.
	if (!els.app.classList.contains("dev-hidden")) toggleDevPanel();
	pages.fold(false);
	const target = { usage: $("usage"), work: statusParts.region, todo: $("todo") }[part];
	target?.scrollIntoView({ block: "nearest" });
	(target?.querySelector("[tabindex='-1']") ?? target ?? $("insight-body").querySelector("button"))?.focus({ preventScroll: true });
}

/** Keyed nodes: only the changed item is rebuilt, so typing in another item survives updates. */
function renderInboxList() {
	// A held file read this screen reviewed stays listed with its outcome after the gateway resolved it, until 삭제 hides it.
	const kept = new Map([...inbox.reviewed].filter(([id]) => !inbox.state.items.has(id)));
	const ordered = kept.size === 0 ? sortedDecisions(inbox.state) : sortedDecisions({ items: new Map([...kept, ...inbox.state.items]) });
	const keep = new Set(ordered.map((d) => d.id));
	for (const [id, node] of inbox.nodes) {
		if (keep.has(id)) continue;
		node.remove();
		inbox.nodes.delete(id);
		inbox.dismissing.delete(id);
		// The draft and note are shared with the chat card; a mounted card still answering the decision keeps them.
		const shown = decisionById(inbox.state, id);
		if (shown && isUnresolved(shown) && cardForDecision(id)) continue;
		if (inbox.heldAnswers?.has(id)) continue;
		inbox.forms.delete(id);
		inbox.notes.delete(id);
	}
	let empty = inbox.list.querySelector(".inbox-empty");
	if (ordered.length === 0) {
		if (!empty) {
			empty = make("li", "inbox-empty");
			inbox.list.append(empty);
		}
		empty.textContent = inbox.state.loaded ? t("inbox.empty") : "";
	} else empty?.remove();
	ordered.forEach((decision, index) => {
		let node = inbox.nodes.get(decision.id);
		if (!node || node.dataset.revision !== String(decision.revision)) node = renderInboxItem(decision);
		if (inbox.list.children[index] !== node) inbox.list.insertBefore(node, inbox.list.children[index] ?? null);
	});
	inbox.foot.hidden = inbox.state.nextCursor === null;
	renderSide();
}

function formFor(decision) {
	const key = JSON.stringify(decision.payload ?? null);
	let form = inbox.forms.get(decision.id);
	if (!form || form.key !== key) {
		form = { key, value: undefined, confirmed: undefined, answers: {}, comment: "" };
		inbox.forms.set(decision.id, form);
	}
	return form;
}

function noteFor(id, text, error = false) {
	if (text) inbox.notes.set(id, { text, error });
	else inbox.notes.delete(id);
}

let questionLockHintId = 0;

function makeQuestionLockHint() {
	const hint = make("p", "approval-lock-hint");
	hint.id = `approval-lock-${++questionLockHintId}`;
	hint.setAttribute("aria-live", "polite");
	return hint;
}

function syncQuestionLock({ opts, other, hint }, lock, locked = false) {
	hint.hidden = !(lock.choices || lock.text);
	hint.textContent = hint.hidden ? "" : t(lock.text ? "approval.lockedByChoice" : "approval.lockedByText");
	for (const [control, ruleLocked] of [[other, lock.text], ...Array.from(opts.children, (button) => [button, lock.choices])]) {
		control.disabled = locked || ruleLocked;
		if (ruleLocked) {
			control.setAttribute("aria-describedby", hint.id);
			control.dataset.questionInputLock = "true";
		} else {
			control.removeAttribute("aria-describedby");
			delete control.dataset.questionInputLock;
		}
	}
}

/** The method-specific answer fields over one shared draft; `onEdit` lets the other surface follow the same draft. */
function renderAnswerFields(decision, form, locked, onEdit) {
	const payload = decision.payload && typeof decision.payload === "object" ? decision.payload : {};
	const nodes = [];
	const button = (label, cls, onClick) => {
		const b = make("button", `btn ${cls}`, label);
		b.type = "button";
		b.disabled = locked;
		b.onclick = onClick;
		return b;
	};
	const pickOptions = (opts, chosen) => {
		for (const node of opts.children) {
			node.classList.toggle("picked", chosen.has(node.dataset.label));
			node.setAttribute("aria-pressed", String(chosen.has(node.dataset.label)));
		}
	};
	if (decision.method === "select") {
		const opts = make("div", "approval-options");
		for (const opt of Array.isArray(payload.options) ? payload.options : []) {
			const b = button(optionLabel(opt), decision.permission ? (OPTION_STYLE[opt] ?? "neutral") : "neutral", () => {
				form.value = form.value === opt ? undefined : opt;
				pickOptions(opts, new Set(form.value === undefined ? [] : [form.value]));
				onEdit();
			});
			b.dataset.label = opt;
			b.setAttribute("aria-pressed", String(form.value === opt));
			b.classList.toggle("picked", form.value === opt);
			opts.append(b);
		}
		nodes.push(opts);
	} else if (decision.method === "confirm") {
		const opts = make("div", "approval-options");
		for (const [label, value, cls] of [[t("common.yes"), true, "ok"], [t("common.no"), false, "danger"]]) {
			const b = button(label, cls, () => {
				form.confirmed = form.confirmed === value ? undefined : value;
				pickOptions(opts, new Set(form.confirmed === undefined ? [] : [String(form.confirmed)]));
				onEdit();
			});
			b.dataset.label = String(value);
			b.setAttribute("aria-pressed", String(form.confirmed === value));
			b.classList.toggle("picked", form.confirmed === value);
			opts.append(b);
		}
		nodes.push(opts);
	} else if (decision.method === "input" || decision.method === "editor") {
		const box = make("textarea", "approval-input");
		box.rows = decision.method === "editor" ? 6 : 2;
		box.value = form.value ?? "";
		box.disabled = locked;
		box.setAttribute("aria-label", t("approval.answerInput"));
		box.oninput = () => {
			form.value = box.value;
			onEdit();
		};
		nodes.push(box);
	} else if (decision.method === "question") {
		for (const q of Array.isArray(payload.questions) ? payload.questions : []) {
			const block = make("div", "approval-question");
			const given = (form.answers[q.id] ??= { selected: [], text: "" });
			block.append(questionHead(questionParts(q)));
			const opts = make("div", "approval-options");
			const chosen = new Set(given.selected);
			const other = make("textarea", "approval-input");
			other.rows = 1;
			const hint = makeQuestionLockHint();
			const controls = { opts, other, hint };
			const refreshLock = () => syncQuestionLock(controls, questionInputLock(q, given), locked);
			for (const o of Array.isArray(q.options) ? q.options : []) {
				const b = button(o.label, "neutral", () => {
					if (chosen.has(o.label)) chosen.delete(o.label);
					else {
						if (!q.multiSelect) chosen.clear();
						chosen.add(o.label);
					}
					given.selected = [...chosen];
					pickOptions(opts, chosen);
					refreshLock();
					onEdit();
				});
				b.dataset.label = o.label;
				b.classList.toggle("picked", chosen.has(o.label));
				b.setAttribute("aria-pressed", String(chosen.has(o.label)));
				if (o.description) b.append(cardMarkdown("small", "approval-option-desc", o.description));
				opts.append(b);
			}
			other.placeholder = t("approval.otherPlaceholder");
			other.value = given.text;
			other.setAttribute("aria-label", t("approval.otherFor", { question: q.question }));
			other.oninput = () => {
				given.text = other.value;
				refreshLock();
				onEdit();
			};
			refreshLock();
			block.append(opts, other, hint);
			nodes.push(block);
		}
		const comment = make("textarea", "approval-input");
		comment.rows = 2;
		comment.placeholder = t("approval.commentPlaceholder");
		comment.value = form.comment;
		comment.disabled = locked;
		comment.setAttribute("aria-label", t("approval.comment"));
		comment.oninput = () => {
			form.comment = comment.value;
			onEdit();
		};
		nodes.push(comment);
	}
	return nodes;
}

/** The saved question and choices of an item that takes no answer now: outlined tags, never buttons. */
function renderSavedChoices(decision) {
	const saved = originalChoices(decision);
	if (!saved.length) return null;
	const box = make("div", "inbox-choices");
	box.append(make("div", "inbox-choices-label", t("decision.originalChoices")));
	for (const group of saved) {
		const block = make("div", "approval-question");
		if (group.parts) block.append(questionHead(group.parts));
		else if (group.title) block.append(make("div", "approval-qtitle", group.title));
		const list = make("ul", "inbox-choice-list");
		for (const o of group.options) {
			const item = make("li", null, decision.method === "select" ? optionLabel(o.label) : o.label);
			if (o.description) item.append(cardMarkdown("small", "approval-option-desc", o.description));
			list.append(item);
		}
		block.append(list);
		box.append(block);
	}
	return box;
}

/** The answer that lost a conflict, or the unconfirmed one under review: read-only, never resent as it was. */
function renderReference(decision) {
	const lost = reference(inbox.state, decision);
	if (lost) {
		return make("div", "inbox-reference", t("decision.lostAnswer", { answer: describeAnswer(lost.response) || t("common.none") }));
	}
	if (!isReviewRequired(inbox.state, decision.id)) return null;
	const draft = inbox.state.drafts.get(decision.id);
	return draft ? make("div", "inbox-reference", t("decision.unconfirmedAnswer", { answer: describeAnswer(draft.response) || t("common.none") })) : null;
}

/**
 * The controls both surfaces share: the server-allowed mode, a recheck, the explicit latest review that unlocks a
 * locked decision, and the identical resend of an unconfirmed request. Only the inbox links to the original card.
 */
function renderDecisionActions(decision, p, { locked, busy, review, surface }) {
	const actions = make("div", surface === "card" ? "approval-actions" : "inbox-actions");
	const button = (label, cls, onClick, enabled = !locked) => {
		const b = make("button", `btn ${cls}`, label);
		b.type = "button";
		b.disabled = !enabled;
		b.onclick = onClick;
		return b;
	};
	if (review) actions.append(button(t("decision.reviewLatest"), "ok", () => reviewLatest(decision), !busy));
	else {
		// A tool card answers through its own buttons (allow this scope / do not allow, or the migration choices), never a generic send.
		if (p.mode && !isToolCard(decision)) {
			// The retry label appears once an earlier attempt is uncertain, never while that attempt is still in flight.
			const label = !busy && inbox.state.drafts.has(decision.id) ? t("decision.resend") : t(`decision.primary.${p.kind}`);
			actions.append(button(label, "ok", () => void submitDecisionForm(decision, p.mode)));
		}
		// The migration card carries its own cancel beside apply (renderToolMigrationFields).
		if (p.kind === "live" && surface === "card" && !isToolMigration(decision)) actions.append(button(t("common.cancel"), "neutral", () => void submitDecision(decision.id, "answer", { cancelled: true })));
		if (p.recheck) actions.append(button(t("decision.primary.recheck"), "neutral", () => void submitDecisionForm(decision, "recheck")));
	}
	if (busy && surface === "inbox") actions.append(make("span", "inbox-note", t("common.sending")));
	if (surface === "inbox" && canDismiss(decision) && !inbox.dismissing.has(decision.id)) {
		const remove = button(t("common.delete"), "neutral inbox-dismiss-open", () => openDismiss(decision.id), !busy && inbox.online && !inbox.dismissBusy.has(decision.id));
		remove.setAttribute("aria-label", t("inbox.deleteLabel"));
		actions.append(remove);
	}
	if (surface === "inbox") {
		const original = make("button", "link-btn", t("inbox.original"));
		original.type = "button";
		original.onclick = () => showOriginal(decision);
		actions.append(original);
	}
	return actions;
}

/** The explicit review of the latest payload: both surfaces unlock for a fresh answer; the lost draft is never replayed. */
function reviewLatest(decision) {
	if (!confirmLatest(inbox.state, decision.id)) return;
	inbox.forms.delete(decision.id);
	noteFor(decision.id, null);
	syncDecisionSurfaces(decisionById(inbox.state, decision.id) ?? decision);
}

/** Both surfaces render the same canonical decision; the surface being edited keeps its focus. */
function syncDecisionSurfaces(decision, except = null) {
	syncCard(decision, except);
	if (inbox.state.items.has(decision.id) && inbox.nodes.get(decision.id) !== except) renderInboxItem(decision);
}

/** The chat messages a question is about, quoted read-only so the inbox needs no jump to the chat. */
function renderSourceContext(payload) {
	const refs = sourceContext(payload);
	if (!refs.length) return null;
	const box = make("details", "inbox-context");
	box.append(make("summary", null, t("inbox.context", { count: refs.length })));
	for (const ref of refs) {
		const quote = make("blockquote", `inbox-context-${ref.role}`);
		quote.append(make("div", "inbox-context-role", ref.role === "user" ? t("profile.me") : "main"), make("div", "inbox-context-text", ref.text));
		box.append(quote);
	}
	return box;
}

/** An agent's name on an inbox card. One the list does not carry reads as its id, or as the neutral name while agents are locked and the page has no list (improvement 592). */
function agentDisplayName(id) {
	return agentState.list.find((agent) => agent.id === id)?.name ?? (agentState.locked ? t("agents.locked.name") : id);
}

/**
 * The tool grant card: agent, request source, tool, target and duration, the two notes and the two direct answers.
 */
function renderToolGrantFields(decision, p, locked) {
	if (isToolMigration(decision)) return renderToolMigrationFields(decision, p, locked);
	const view = toolGrantView(decision, { agentName: agentDisplayName });
	const dl = make("dl", "inbox-tool");
	for (const row of view.rows) {
		const value = make("dd", null, row.value);
		// The registered identifier only as small secondary text under the display name.
		if (row.key === "tool" && view.internalName) value.append(make("small", "tool-internal-name", view.internalName));
		dl.append(make("dt", null, row.label), value);
	}
	const nodes = [dl, make("p", "inbox-tool-note", view.note), make("p", "inbox-tool-restriction", view.restriction)];
	const outcome = toolGrantOutcomeText(decision);
	if (outcome) nodes.push(make("div", "inbox-note", outcome));
	if (!p.form) return nodes;
	const choices = make("div", "approval-options inbox-tool-choices");
	for (const choice of view.choices) {
		const button = make("button", `btn ${choice.cls}`, choice.label);
		button.type = "button";
		button.dataset.choice = choice.choice;
		button.disabled = locked;
		button.onclick = () => {
			const composed = composeToolGrantResponse(decision, { choice: choice.choice });
			if (!composed.ok) {
				noteFor(decision.id, t("decision.incomplete"), true);
				syncDecisionSurfaces(decisionById(inbox.state, decision.id) ?? decision);
				return;
			}
			void submitDecision(decision.id, "answer", composed.response);
		};
		choices.append(button);
	}
	nodes.push(choices);
	return nodes;
}

/** decision id -> { items: { [itemId]: "allow" | "deny" } }: the choices of a migration card before they are sent (C9). */
const toolMigrationDrafts = new Map();

/**
 * The migration card (C9): the agent row and the note, every existing scope as an item with its readable label, the
 * tools it covers by display name, where it applies and where it came from, and its own allow/deny pair. Apply stays off
 * until every item is chosen; cancel sends the ordinary cancel. An answered card shows each recorded choice and the outcome.
 */
function renderToolMigrationFields(decision, p, locked) {
	const view = toolMigrationView(decision, { agentName: agentDisplayName });
	if (!p.form) toolMigrationDrafts.delete(decision.id);
	const draft = toolMigrationDrafts.get(decision.id) ?? { items: {} };
	const dl = make("dl", "inbox-tool");
	for (const row of view.rows) dl.append(make("dt", null, row.label), make("dd", null, row.value));
	const nodes = [dl, make("p", "inbox-tool-note", view.note)];
	const list = make("ul", "inbox-tool-migration");
	for (const item of view.items) {
		const li = make("li", "inbox-tool-migration-item");
		li.dataset.item = item.id;
		const head = make("div", "inbox-tool-migration-head");
		head.append(make("span", "inbox-tool-migration-label", item.label));
		if (item.recorded) head.append(make("span", `inbox-chip chip-${item.recorded === "allow" ? "allowed" : "revoked"}`, item.recordedLabel));
		li.append(head);
		const facts = make("dl", "inbox-tool inbox-tool-migration-facts");
		const fact = (label, text, small = "") => {
			if (!text) return;
			const value = make("dd", null, text);
			if (small) value.append(make("small", "tool-internal-name", small));
			facts.append(make("dt", null, label), value);
		};
		fact(view.labels.tools, item.tools, item.internalNames.join(", "));
		fact(view.labels.resources, item.resources);
		fact(view.labels.source, item.source);
		li.append(facts);
		if (p.form && !item.recorded) {
			const choices = make("div", "approval-options inbox-tool-migration-choices");
			choices.setAttribute("role", "group");
			choices.setAttribute("aria-label", item.label);
			for (const choice of view.choices) {
				const chosen = draft.items[item.id] === choice.choice;
				const button = make("button", `btn ${chosen ? choice.cls : "neutral"} inbox-tool-migration-choice`, choice.label);
				button.type = "button";
				button.dataset.choice = choice.choice;
				button.setAttribute("aria-pressed", String(chosen));
				button.disabled = locked;
				button.onclick = () => {
					const current = toolMigrationDrafts.get(decision.id) ?? { items: {} };
					toolMigrationDrafts.set(decision.id, { items: { ...current.items, [item.id]: choice.choice } });
					syncDecisionSurfaces(decisionById(inbox.state, decision.id) ?? decision);
				};
				choices.append(button);
			}
			li.append(choices);
		}
		list.append(li);
	}
	nodes.push(list);
	const outcome = toolMigrationOutcomeText(decision);
	if (outcome) nodes.push(make("div", "inbox-note", outcome));
	if (!p.form) return nodes;
	const actions = make("div", "approval-options inbox-tool-choices");
	const apply = make("button", "btn ok", view.submitLabel);
	apply.type = "button";
	apply.dataset.choice = "apply";
	apply.disabled = locked || !view.items.every((item) => draft.items[item.id] === "allow" || draft.items[item.id] === "deny");
	apply.onclick = () => {
		const composed = composeToolMigrationResponse(decision, draft);
		if (!composed.ok) {
			noteFor(decision.id, t("toolMigration.incomplete"), true);
			syncDecisionSurfaces(decisionById(inbox.state, decision.id) ?? decision);
			return;
		}
		void submitDecision(decision.id, "answer", composed.response);
	};
	const cancel = make("button", "btn neutral", view.cancelLabel);
	cancel.type = "button";
	cancel.dataset.choice = "cancel";
	cancel.disabled = locked;
	cancel.onclick = () => void submitDecision(decision.id, "answer", { cancelled: true });
	actions.append(apply, cancel);
	nodes.push(actions);
	return nodes;
}

/**
 * The owner card of a held collaboration file read (purpose collaboration_artifact_review): who reads, which file, which
 * part, what the security check found (kinds and counts only) or could not check, and the two direct answers through
 * the owner hold route. The outcome line stays on the card after the gateway resolves the hold.
 */
function renderArtifactReviewItem(decision) {
	const view = artifactReviewView(decision, { agentName: agentDisplayName, mainName: agentName });
	const busy = inbox.reviewBusy.has(decision.id);
	const li = make("li", "inbox-item kind-artifact-review inbox-item-tool");
	li.dataset.id = decision.id;
	li.dataset.revision = String(decision.revision);
	li.dataset.holdId = view.holdId;
	li.dataset.reviewState = view.state;
	li.setAttribute("aria-busy", String(busy));
	const head = make("div", "inbox-item-head");
	head.append(
		make("span", "inbox-work", decision.ownerConv === "main" ? t("inbox.mainConversation") : conversationTitle(decision.ownerConv)),
		make("span", `inbox-chip chip-${decision.status}`, view.chip ?? STATUS_LABELS[decision.status] ?? decision.status),
	);
	const question = make("div", "inbox-question", view.title);
	question.id = `inbox-q-${decision.id}`;
	li.setAttribute("aria-labelledby", question.id);
	li.append(head, question);
	const dl = make("dl", "inbox-tool");
	for (const row of view.rows) {
		const dd = make("dd", null, row.value);
		dd.dataset.row = row.key;
		dl.append(make("dt", null, row.label), dd);
	}
	li.append(dl);
	if (view.warning) {
		const warning = make("p", "inbox-tool-note inbox-review-unscanned", view.warning);
		warning.setAttribute("role", "note");
		li.append(warning);
	}
	if (view.question) li.append(make("p", "inbox-tool-restriction", view.question));
	if (view.outcome) li.append(make("div", "inbox-note inbox-review-outcome", view.outcome));
	const meta = make("dl", "inbox-meta");
	meta.append(make("dt", null, t("inbox.meta.created")), make("dd", null, dateTimeLabel(decision.createdAt)));
	li.append(meta);
	// The receipt's line stands in until the gateway's own copy carries the outcome; a refusal stays until the next click.
	const note = inbox.notes.get(decision.id);
	const shown = note && (note.error || !view.outcome) ? note : null;
	const noteEl = make("div", `inbox-note inbox-review-line${shown?.error ? " error" : ""}`, shown?.text ?? "");
	noteEl.setAttribute("role", "status");
	li.append(noteEl);
	if (view.pending) {
		const choices = make("div", "approval-options inbox-tool-choices");
		for (const choice of view.choices) {
			const button = make("button", `btn ${choice.cls}`, choice.label);
			button.type = "button";
			button.dataset.choice = choice.choice;
			button.disabled = busy || !inbox.online;
			button.onclick = () => void reviewArtifactHold(decision, choice.choice);
			choices.append(button);
		}
		li.append(choices);
	} else if (!isUnresolved(decision) && inbox.reviewed.has(decision.id)) {
		const actions = make("div", "inbox-actions");
		const hide = make("button", "text-btn inbox-review-hide", t("common.delete"));
		hide.type = "button";
		hide.onclick = () => {
			inbox.reviewed.delete(decision.id);
			inbox.notes.delete(decision.id);
			renderInboxList();
		};
		actions.append(hide);
		li.append(actions);
	}
	const previous = inbox.nodes.get(decision.id);
	if (previous?.isConnected) previous.replaceWith(li);
	inbox.nodes.set(decision.id, li);
	return li;
}

function conversationTitle(convId) {
	return state.conversations.find((row) => row.id === convId)?.title ?? convId;
}

/**
 * One click = one owner call (POST /api/agent-collaboration/holds/:holdId) with the HttpOnly client cookie and the page
 * nonce (collaborationFetch renews a stale nonce once), the revision on screen and a fresh submissionId. The answer is
 * shown as it is: the receipt's outcome, or the refusal; a conflict reloads the latest decision so the next click uses it.
 */
async function reviewArtifactHold(decision, choice) {
	const request = artifactReviewRequest(decision, choice);
	if (!request || inbox.reviewBusy.has(decision.id) || !inbox.online) return;
	inbox.reviewBusy.add(decision.id);
	inbox.reviewed.set(decision.id, decision);
	noteFor(decision.id, null);
	renderInboxItem(decision);
	const { status, body } = await collaborationFetch(request);
	inbox.reviewBusy.delete(decision.id);
	const outcome = artifactReviewOutcome(status, body);
	devLog("in", { type: "artifact-review.answer", data: { id: decision.id, choice, status, result: outcome.kind, error: body?.error ?? null } });
	if (!outcome.ok) inbox.reviewed.delete(decision.id);
	noteFor(decision.id, outcome.line, !outcome.ok);
	if (outcome.kind === "conflict" || outcome.kind === "gone" || outcome.kind === "network") void loadDecisionDetail(decision.id, null, { refresh: true });
	const current = decisionById(inbox.state, decision.id) ?? inbox.reviewed.get(decision.id) ?? decision;
	if (outcome.ok) inbox.reviewed.set(decision.id, current);
	renderInboxItem(current);
	renderInboxList();
}

function renderInboxItem(decision) {
	if (decision.security) return renderSecurityInboxItem(decision);
	if (isArtifactReview(decision)) return renderArtifactReviewItem(decision);
	const p = presentation(decision);
	const payload = decision.payload && typeof decision.payload === "object" ? decision.payload : {};
	const tool = isToolCard(decision);
	const form = formFor(decision);
	const busy = isSubmitting(inbox.state, decision);
	const review = isReviewRequired(inbox.state, decision.id);
	const locked = busy || !inbox.online || review;
	const li = make("li", `inbox-item kind-${p.kind}${tool ? " inbox-item-tool" : ""}`);
	li.dataset.id = decision.id;
	li.dataset.revision = String(decision.revision);
	li.setAttribute("aria-busy", String(busy));
	const head = make("div", "inbox-item-head");
	head.append(
		// F3 D3: an agent conversation's card is headed by the agent's name, as the review card is, never by its conversation id.
		make("span", "inbox-work", decision.work ? decision.work.title : decision.ownerConv === "main" ? t("inbox.mainConversation") : conversationTitle(decision.ownerConv)),
		make("span", `inbox-chip chip-${decision.status}`, STATUS_LABELS[decision.status] ?? decision.status),
	);
	const question = make("div", "inbox-question", decisionTitle(decision));
	question.id = `inbox-q-${decision.id}`;
	li.setAttribute("aria-labelledby", question.id);
	li.append(head, question);
	if (!tool && payload.detail) li.append(detailBlock(decision.permission, payload.detail));
	const context = renderSourceContext(payload);
	if (context) li.append(context);
	if (decision.answer && !tool) li.append(make("div", "inbox-note", t("decision.myAnswer", { answer: describeAnswer(decision.answer) })));
	if (tool) li.append(...renderToolGrantFields(decision, p, locked));
	else if (p.form) li.append(...renderAnswerFields(decision, form, locked, () => syncDecisionSurfaces(decisionById(inbox.state, decision.id) ?? decision, li)));
	else {
		// No answer is taken now, but the question and its choices still read here, not only on the original card.
		const saved = renderSavedChoices(decision);
		if (saved) li.append(saved);
	}
	const lost = renderReference(decision);
	if (lost) li.append(lost);
	const meta = make("dl", "inbox-meta");
	const row = (label, value) => {
		if (!value) return;
		meta.append(make("dt", null, label), make("dd", null, value));
	};
	row(t("inbox.meta.created"), dateTimeLabel(decision.createdAt));
	row(t("inbox.meta.deadline"), decision.deadlineAt === null ? (decision.bindingState === "live" ? t("inbox.meta.none") : "") : `${dateTimeLabel(decision.deadlineAt)}${decision.bindingState === "expired" ? t("inbox.meta.expired") : ""}`);
	if (!tool) {
		row(t("inbox.meta.state"), `${bindingLabel(decision)}${decision.required ? t("inbox.meta.required") : ""}`);
		row(t("inbox.meta.waitReason"), waitReason(decision));
	}
	li.append(meta);
	const note = inbox.notes.get(decision.id);
	const noteEl = make("div", `inbox-note${note?.error ? " error" : ""}`, note?.text ?? "");
	noteEl.setAttribute("role", "status");
	li.append(noteEl);
	li.append(renderDecisionActions(decision, p, { locked, busy, review, surface: "inbox" }));
	if (inbox.dismissing.has(decision.id) && canDismiss(decision)) li.append(renderDismissConfirm(decision));
	const previous = inbox.nodes.get(decision.id);
	if (previous?.isConnected) previous.replaceWith(li);
	inbox.nodes.set(decision.id, li);
	return li;
}

/**
 * Deleting asks once, inline: an answered or ended item only leaves the inbox; a question still waiting is cancelled to
 * its asker, and the confirmation says so before anything is sent.
 */
function openDismiss(id) {
	const decision = decisionById(inbox.state, id);
	if (!decision) return;
	inbox.dismissing.add(id);
	renderInboxItem(decision).querySelector(".inbox-dismiss-keep")?.focus();
}

function closeDismiss(id) {
	inbox.dismissing.delete(id);
	const decision = decisionById(inbox.state, id);
	if (decision) renderInboxItem(decision).querySelector(".inbox-dismiss-open")?.focus();
}

function renderDismissConfirm(decision) {
	const mode = dismissMode(decision);
	const text = DISMISS_TEXT[mode];
	const busy = inbox.dismissBusy.has(decision.id);
	const box = make("div", `inbox-dismiss mode-${mode}`);
	box.setAttribute("role", "group");
	box.setAttribute("aria-label", t("inbox.dismiss.label"));
	box.append(make("p", "inbox-dismiss-text", text.prompt));
	const row = make("div", "inbox-actions");
	const confirm = make("button", "btn danger inbox-dismiss-confirm", busy ? t("inbox.dismiss.busy") : text.confirm);
	confirm.type = "button";
	confirm.disabled = busy || !inbox.online;
	confirm.onclick = () => void dismissDecision(decision.id);
	const keep = make("button", "btn neutral inbox-dismiss-keep", t("common.keep"));
	keep.type = "button";
	keep.disabled = busy;
	keep.onclick = () => closeDismiss(decision.id);
	row.append(confirm, keep);
	box.append(row);
	return box;
}

/** Deletes against the revision on screen; the closed decision leaves the list here and, by its update, everywhere. */
async function dismissDecision(id) {
	const decision = decisionById(inbox.state, id);
	if (!decision || !inbox.online || inbox.dismissBusy.has(id)) return;
	inbox.dismissBusy.add(id);
	noteFor(id, null);
	renderInboxItem(decision);
	let result;
	try {
		const res = await fetch(`/api/decisions/${encodeURIComponent(id)}/dismiss`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ expectedRevision: decision.revision }),
			signal: AbortSignal.timeout(30_000),
		});
		result = interpretAnswerResponse(res.status, await res.json().catch(() => null));
	} catch (err) {
		result = { kind: "offline", error: err instanceof Error ? err.message : String(err) };
	}
	inbox.dismissBusy.delete(id);
	inbox.dismissing.delete(id);
	devLog("in", { type: "decision.dismiss", data: { id, revision: decision.revision, result: result.kind, error: result.error ?? null } });
	switch (result.kind) {
		case "accepted":
			applyDecision(inbox.state, result.decision);
			break;
		case "conflict":
			if (result.decision) applyDecision(inbox.state, result.decision);
			noteFor(id, t("inbox.dismiss.conflict"), true);
			break;
		case "gone":
			forgetDecision(inbox.state, id);
			break;
		case "unavailable":
		case "rejected":
			noteFor(id, t("inbox.dismiss.rejected", { status: result.status ?? 400, error: result.error ? ` ${result.error}` : "" }), true);
			break;
		default:
			noteFor(id, t("inbox.dismiss.offline"), true);
	}
	const current = decisionById(inbox.state, id);
	if (current) {
		if (isUnresolved(current)) renderInboxItem(current);
		syncCard(current);
	}
	renderInboxList();
	renderInboxBadge();
}

/** The shared submit of either surface: the typed response comes from the one draft, the mode from the server. */
async function submitDecisionForm(decision, mode) {
	const id = decision.id;
	if (!inbox.online) {
		noteFor(id, t("decision.offline.send"), true);
		syncDecisionSurfaces(decision);
		return;
	}
	let response;
	if (mode === "answer" || mode === "resume") {
		const composed = composeResponse(decision, formFor(decision));
		if (!composed.ok) {
			noteFor(id, t(composed.reason === "incomplete" ? "decision.incomplete" : "decision.unsupportedRecheck"), true);
			syncDecisionSurfaces(decision);
			return;
		}
		response = composed.response;
	}
	await submitDecision(id, mode, response);
}

async function submitDecision(id, mode, response) {
	const decision = decisionById(inbox.state, id);
	if (!decision) return;
	if (!inbox.online) {
		noteFor(id, t("decision.offline.send"), true);
		syncDecisionSurfaces(decision);
		return;
	}
	const body = buildRequest(inbox.state, decision, mode, response);
	if (!body) {
		noteFor(id, t("decision.staleRequest"), true);
		syncDecisionSurfaces(decision);
		return;
	}
	if (!beginSubmit(inbox.state, id, "http")) return;
	noteFor(id, null);
	syncDecisionSurfaces(decision);
	// A tool card answer (294 C3: grant, action, migration) carries this screen's confirmation session; without one nothing is sent.
	const tool = ownerAnswerRequired(decision);
	const client = tool ? await ensureAgentToolClient() : null;
	let result;
	if (tool && !client) result = { kind: "client", error: null };
	else {
		try {
			const res = await fetch(`/api/decisions/${encodeURIComponent(id)}/answer`, {
				method: "POST",
				headers: { "content-type": "application/json", ...(client ? ownerHeaders(client) : {}) },
				body: JSON.stringify(body),
				signal: AbortSignal.timeout(30_000),
			});
			const answer = await res.json().catch(() => null);
			result = interpretAnswerResponse(res.status, answer);
			if (tool && res.status === 403 && clientExpired(answer?.error)) {
				agentToolClient = null;
				result = { kind: "expired", error: answer.error };
			}
		} catch (err) {
			result = { kind: "offline", error: err instanceof Error ? err.message : String(err) };
		}
	}
	endSubmit(inbox.state, id);
	devLog("in", { type: "decision.answer", data: { id, mode: body.mode, submissionId: body.submissionId, result: result.kind, error: result.error ?? null } });
	settleSubmit(decision, result);
}

function settleSubmit(decision, result) {
	const id = decision.id;
	const tool = ownerAnswerRequired(decision);
	switch (result.kind) {
		case "accepted":
			inbox.forms.delete(id);
			inbox.state.drafts.delete(id);
			inbox.state.reviewRequired.delete(id);
			applyDecision(inbox.state, result.decision);
			tellLogo({ answered: true });
			break;
		case "conflict":
			inbox.forms.delete(id);
			noteConflict(inbox.state, decision, result.decision);
			noteFor(id, tool ? toolErrorText(result.error, 409) : t("decision.conflict"), true);
			break;
		case "blocked":
			// Improvement 165: the answer is held; the card decides. The typed answer stays in the form for a fix.
			inbox.state.drafts.delete(id);
			noteFor(id, t("decision.blocked", { message: result.message }), true);
			if (result.held) showHeldCard(result.held);
			break;
		case "rejected":
			inbox.state.drafts.delete(id);
			if (result.decision) applyDecision(inbox.state, result.decision);
			noteFor(id, tool ? toolErrorText(result.error, 400) : t("decision.rejected", { error: result.error ?? "invalid" }), true);
			break;
		case "client":
			// No confirmation session: the gateway refused this origin, or it could not be reached. Nothing was sent.
			inbox.state.drafts.delete(id);
			noteFor(id, agentToolClientLine("toolGrant"), true);
			break;
		case "expired":
			inbox.state.drafts.delete(id);
			noteFor(id, toolErrorText(result.error, 403), true);
			break;
		case "gone": {
			forgetDecision(inbox.state, id);
			for (const card of els.messages.querySelectorAll(`.approval[data-decision-id="${CSS.escape(id)}"]`)) {
				card.removeAttribute("aria-busy");
				setCardState(card, { disabled: true, note: t("decision.gone") });
			}
			break;
		}
		case "unavailable":
			noteFor(id, tool ? toolErrorText(result.error, result.status) : t("decision.unavailable", { status: result.status, error: result.error ? ` ${result.error}` : "" }), true);
			break;
		default:
			noteFor(id, t("decision.offline.kept"), true);
	}
	const current = decisionById(inbox.state, id);
	if (current) syncDecisionSurfaces(current);
	renderInboxList();
	renderInboxBadge();
}

function onDecisionUpdated(data) {
	const decision = data.decision;
	if (!decision) return;
	const before = decisionById(inbox.state, decision.id);
	const result = applyUpdate(inbox.state, data);
	// Answered on another device, or in the chat.
	if (result.changed && before && isUnresolved(before) && !isUnresolved(decision) && decision.answer) tellLogo({ answered: true });
	if (decision.security) {
		securityInbox.merge(decision.security);
		if (decision.security.status === "pending") void securityInbox.detail(decision.id);
	}
	if (inbox.reviewed.has(decision.id) && decision.revision >= (inbox.reviewed.get(decision.id)?.revision ?? 0)) inbox.reviewed.set(decision.id, decision);
	renderInboxBadge();
	if (!result.changed) return;
	if (endSocketSubmit(inbox.state, decision)) setCardBusy(originalActionId(decision), false);
	if (isUnresolved(decision)) {
		inbox.notes.delete(decision.id);
		renderInboxItem(decision);
	}
	syncCard(decision);
	renderInboxList();
}

/** A socket error for a card answer releases its in-flight slot; the latest decision, when sent, replaces ours. */
function onActionError(data) {
	const decision = decisionForAction(inbox.state, data.actionId);
	endSocketActionSubmit(inbox.state, decision, data.actionId);
	setCardBusy(data.actionId, false);
	if (data.decision && decision) {
		noteConflict(inbox.state, decision, data.decision);
		noteFor(decision.id, t("decision.conflict"), true);
	} else if (data.decision) applyDecision(inbox.state, data.decision);
	const currentId = decision?.id ?? data.decision?.id;
	const current = currentId ? decisionById(inbox.state, currentId) : null;
	if (current) {
		if (inbox.state.items.has(current.id)) renderInboxItem(current);
		syncCard(current);
		renderInboxList();
	}
}

function openInbox() {
	if (inbox.open) return;
	inbox.open = true;
	inbox.returnFocus = document.activeElement;
	inbox.el.hidden = false;
	pages.show("inbox");
	if (!inbox.state.loaded && !inbox.loading) void syncInbox({ reset: true });
	inbox.title.focus();
}

function closeInbox() {
	if (!inbox.open) return;
	inbox.open = false;
	inbox.el.hidden = true;
	pages.left("inbox");
	const back = inbox.returnFocus;
	inbox.returnFocus = null;
	(back instanceof HTMLElement && back !== document.body && document.contains(back) ? back : inbox.toggle).focus();
}

/** The inbox at one decision: from its card in the chat, from the side column or from the detail of a work. */
function openInboxAt(id) {
	openInbox();
	const item = inbox.nodes.get(id);
	if (!item) return;
	item.scrollIntoView({ block: "center" });
	(item.querySelector("button, textarea") ?? inbox.title).focus({ preventScroll: true });
}

/**
 * What the chat goes to as soon as its history has brought it: `find` gives its element, `show` puts that in place, `missing` is said
 * when the history ends without it, and `page` is how much of the history one step asks for.
 */
let sought = null;

/** Jumps to the original card in its conversation, paging back through history until it is on screen. */
function showOriginal(decision) {
	const actionId = originalActionId(decision);
	sought = { conv: decision.ownerConv, find: () => cardFor(actionId), show: showCard, missing: "inbox.originalMissing" };
	closeInbox();
	if (state.current !== decision.ownerConv) {
		selectConversation(decision.ownerConv);
		return;
	}
	locate();
}

function showCard(card) {
	scroll.pinned = false;
	card.scrollIntoView({ block: "center" });
	card.classList.add("located");
	card.addEventListener("blur", () => card.classList.remove("located"), { once: true });
}

/** Back to the marked message (web/bookmark.js). It comes to the top, where ▲ puts a message too, and new ones leave it there. */
function seekBookmarked(seq) {
	sought = {
		conv: "main", page: HISTORY_SEEK_PAGE, missing: "bookmark.missing",
		find: () => els.messages.querySelector(`.msg[data-mark-seq="${seq}"]`), show: (row) => scroll.jumpTo(rowTop(row)),
	};
	locate();
}

function locate() {
	const target = sought;
	if (!target || state.current !== target.conv || hist.conv !== target.conv) return;
	const found = target.find();
	if (found) {
		sought = null;
		target.show(found);
		found.tabIndex = -1;
		found.focus({ preventScroll: true });
		updateScrollNav();
		return;
	}
	if (hist.loading) return;
	if (hist.hasMore && hist.oldest !== null) {
		loadOlder(target.page);
		return;
	}
	sought = null;
	systemLine(t(target.missing), true);
}

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
inbox.el.addEventListener("keydown", (ev) => {
	if (ev.isComposing) return;
	if (ev.key === "Escape") {
		ev.preventDefault();
		closeInbox();
	}
});
inbox.toggle.onclick = () => (inbox.open ? closeInbox() : openInbox());
// The shortcuts win over the text field's own Ctrl+E (macOS: move to line end); End or Cmd+Right still does that.
document.addEventListener("keydown", (ev) => {
	const panel = panelShortcut(ev, hasTextSelection(window.getSelection(), document.activeElement));
	if (!panel) return;
	ev.preventDefault();
	if (ev.repeat) return;
	if (panel === "events") toggleDevPanel();
	else inbox.toggle.click();
});
inbox.more.onclick = () => void syncInbox({ cursor: inbox.state.nextCursor });
renderInboxBadge();
renderInboxStatus();

// 설정 (plan Todo 15): a screen of the menu with eight panes, one shown at a time (data-pane). The page shows the enrollment token only inside the QR; the view model
// (web/enroll.js) never contains it, and this renderer writes only the view's texts and the SVG into the DOM. The 등록 글 복사
// button (bug 760) hands the QR's text to the clipboard, not to the page.
const settings = { el: $("settings"), toggle: $("toggle-settings"), title: $("settings-title"), nav: $("settings-nav"), body: $("settings-body"), open: false, returnFocus: null };

/** On a phone the list of panes is a screen of its own, and a chosen pane covers it (`pane-open`, style.css). */
function showPane(pane) {
	settings.el.classList.add("pane-open");
	for (const button of settings.nav.children) {
		if (button.dataset.showPane === pane) button.setAttribute("aria-current", "true");
		else button.removeAttribute("aria-current");
	}
	for (const section of settings.body.children) section.classList.toggle("pane-current", section.dataset.pane === pane);
	if (settings.el.dataset.pane !== pane) settings.body.scrollTop = 0;
	settings.el.dataset.pane = pane;
}
for (const button of settings.nav.children) button.onclick = () => showPane(button.dataset.showPane);
showPane("display");
$("settings-back").onclick = () => {
	settings.el.classList.remove("pane-open");
	settings.nav.querySelector('[aria-current="true"]').focus();
};

// The colours and the effects of this browser (web/look.js); nothing goes to the gateway.
function renderLook() {
	const look = readLook(localStorage);
	applyLook(document.documentElement, look);
	for (const name of ["theme", "spec"]) {
		const choices = [...$(`${name}-choice`).children];
		slideMark(choices.find((choice) => choice.dataset.choice === look[name]), () => {
			for (const choice of choices) {
				const on = choice.dataset.choice === look[name];
				choice.setAttribute("aria-checked", String(on));
				choice.tabIndex = on ? 0 : -1;
			}
		});
	}
}
for (const [id, write] of [["theme-choice", writeTheme], ["spec-choice", writeSpec]]) {
	const choices = [...$(id).children];
	for (const choice of choices) choice.onclick = () => {
		write(localStorage, choice.dataset.choice);
		renderLook();
	};
	$(id).addEventListener("keydown", (ev) => {
		const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[ev.key];
		if (step === undefined) return;
		ev.preventDefault();
		const next = choices[(choices.indexOf(document.activeElement) + step + choices.length) % choices.length];
		next.click();
		next.focus();
	});
}
renderLook();
window.addEventListener("storage", renderLook);

const enrollEls = { requests: $("enroll-requests"), qr: $("enroll-qr"), left: $("enroll-left"), message: $("enroll-message"), note: $("enroll-note"), renew: $("enroll-renew"), copy: $("enroll-copy"), reenroll: $("device-reenroll"), devices: $("device-list") };

function deviceRow(row, armedId) {
	const li = document.createElement("li");
	li.className = "device-row";
	const main = document.createElement("div");
	main.className = "device-main";
	const name = document.createElement("span");
	name.className = "device-name";
	name.textContent = row.name;
	name.title = row.name;
	const sub = document.createElement("span");
	sub.className = "device-sub";
	sub.textContent = `${row.model} · ${row.lastSeen}${row.approved ? "" : ` · ${row.status}`}`;
	main.append(name, sub);
	if (row.reenroll !== null) {
		li.classList.add("reenroll");
		main.append(make("span", "device-sub device-reenroll", row.reenroll));
	}
	const revoke = document.createElement("button");
	revoke.type = "button";
	revoke.className = `text-btn device-revoke${armedId === row.id ? " armed" : ""}`;
	revoke.textContent = armedId === row.id ? REVOKE_ARMED_LABEL : REVOKE_LABEL;
	revoke.setAttribute("aria-label", `${row.name} ${REVOKE_LABEL}`);
	revoke.onclick = () => enrollment.revoke(row.id).catch((err) => systemLine(t("settings.devices.revokeFailed", { error: err.message }), true));
	li.append(main, revoke);
	return li;
}

function renderEnrollment(view, svg, rows, armedId) {
	renderDeviceRequests(view.requests);
	enrollEls.qr.replaceChildren();
	if (view.qr && svg) enrollEls.qr.append(new DOMParser().parseFromString(svg, "image/svg+xml").documentElement);
	enrollEls.qr.hidden = !view.qr;
	enrollEls.left.textContent = view.countdown ?? "";
	enrollEls.message.textContent = view.message;
	enrollEls.message.hidden = view.message === "";
	enrollEls.message.classList.toggle("error", view.error);
	enrollEls.note.textContent = view.note ?? "";
	enrollEls.note.hidden = view.note === null;
	enrollEls.renew.hidden = !view.renew;
	enrollEls.copy.hidden = !view.qr;
	// After the Create button is drawn: it takes the keyboard focus of a request that is gone.
	drawRequests(enrollEls.requests, view.requests, requestCard, updateRequestCard, () => view.renew ? enrollEls.renew : settings.title);
	setup.phones(rows.length);
	const notice = reenrollNotice(rows);
	enrollEls.reenroll.textContent = notice ?? "";
	enrollEls.reenroll.hidden = notice === null;
	if (rows.length === 0) {
		const empty = document.createElement("li");
		empty.className = "device-empty";
		empty.textContent = NO_DEVICES_LINE;
		enrollEls.devices.replaceChildren(empty);
		return;
	}
	enrollEls.devices.replaceChildren(...rows.map((row) => deviceRow(row, armedId)));
}

// Plan Todo 22: the header's new version line and the 설정 "업데이트" area (texts from web/update.js).
function renderVersionNotice(notice) {
	const line = noticeLine(notice);
	$("update-notice-text").textContent = line ?? "";
	$("update-notice-short").textContent = notice === null ? "" : t("update.latest", { version: notice.latest });
	$("update-notice").hidden = line === null;
}

// The last GET /api/update/status answer (null before the first), drawn again in a new language.
let updateStatus = null;

function renderUpdate(status) {
	updateStatus = status;
	const view = updateView(status);
	$("update-current").textContent = view.current;
	$("update-latest").textContent = view.latest;
	$("update-note").textContent = view.note ?? "";
	$("update-note").hidden = view.note === null;
	showUpdateError(view.error);
	$("update-warning").textContent = view.warning ?? "";
	$("update-warning").hidden = view.warning === null;
	$("update-changelog").hidden = view.changelogUrl === null;
	if (view.changelogUrl !== null) $("update-changelog").href = view.changelogUrl;
	renderVersionNotice(parseNotice(status));
	updateFlow.latest = parseNotice(status)?.latest ?? null;
	$("update-run").hidden = !canUpdate(status);
	renderUpdateGate();
}

/** Waiting inbox questions hold the update button (2026-10-18 user decision); the inbox counters keep it current. */
function renderUpdateGate() {
	const line = $("update-run").hidden ? null : questionGate(inbox.state.counters);
	$("update-questions-line").textContent = line ?? "";
	$("update-questions").hidden = line === null;
	$("update-run").disabled = line !== null;
}

function showUpdateError(line) {
	$("update-error").textContent = line ?? "";
	$("update-error").hidden = line === null;
}

/** The "지금 확인" button: the gateway looks the registry up now and answers with the new status. */
async function checkUpdateNow() {
	const button = $("update-check");
	button.disabled = true;
	button.textContent = t("settings.update.checking");
	const res = await fetch(UPDATE_CHECK_PATH, { method: "POST" }).catch(() => null);
	const body = res?.ok ? await res.json().catch(() => null) : null;
	button.disabled = false;
	button.textContent = t("settings.update.checkNow");
	if (body !== null) renderUpdate(body);
	else showUpdateError(checkFailedLine(res?.status ?? 0));
}

// The version this page first loaded on: a stored ok result that ended there is stale after a reload (live update.result is not filtered).
let pageVersion = null;

function loadUpdateStatus() {
	updateNews.read(() => fetch(UPDATE_STATUS_PATH)
		.then((res) => (res.ok ? res.json() : null))
		.catch((error) => {
			console.warn("update status load:", error);
			return null;
		})
		.then((status) => {
			renderUpdate(status);
			if (pageVersion === null && typeof status?.current === "string") pageVersion = status.current;
			return fetch(UPDATE_STATE_PATH);
		})
		.then((res) => (res.ok ? res.json() : null))
		.then((state) => progressLine(state, pageVersion)))
		.catch((error) => console.warn("update state load:", error));
}

// Plan Todo 23: the update button. Each 409 answer becomes one question in the 설정 area; its button asks again.
const updateFlow = { latest: null, force: false, confirmSchema: false, onGo: null };

function showUpdateProgress(line) {
	$("update-progress").textContent = line ?? "";
	$("update-progress").hidden = line === null;
}

const updateNews = createUpdateNews(showUpdateProgress);

function askUpdate(message, { text = null, input = false, go, onGo }) {
	$("update-ask").hidden = false;
	$("update-ask-message").textContent = message;
	$("update-ask-text").textContent = text ?? "";
	$("update-ask-text").hidden = text === null;
	$("update-ask-input").value = "";
	$("update-ask-input").hidden = !input;
	$("update-ask-go").textContent = go;
	updateFlow.onGo = onGo;
}

// Plan web-onboarding-login todo 3: the update consent, the schema confirmation and the access form are Mac-only on the server
// (src/owner-guard.ts); they carry this page's owner proof (ensureAgentToolClient). A refusal for an expired session changed
// nothing on the server, so it is sent once more with a new session.
async function macOwnerFetch(send, retried = false) {
	const client = await ensureAgentToolClient();
	const res = await send(client ? ownerHeaders(client) : {});
	if (retried || res.status !== 403 || !clientExpired((await res.clone().json().catch(() => null))?.error)) return res;
	agentToolClient = null;
	return macOwnerFetch(send, true);
}

async function requestUpdate() {
	$("update-ask").hidden = true;
	if (updateFlow.latest === null) return;
	const version = updateFlow.latest;
	const res = await macOwnerFetch((owner) => fetch(UPDATE_PATH, { method: "POST", headers: { "content-type": "application/json", ...owner },
		body: JSON.stringify({ version, force: updateFlow.force, confirmSchema: updateFlow.confirmSchema }) })).catch(() => null);
	const step = updateStep(res?.status ?? 0, res === null ? null : await res.json().catch(() => null));
	if (step.kind === "started") {
		updateFlow.force = false;
		updateFlow.confirmSchema = false;
		updateNews.tell(step.line);
	} else if (step.kind === "consent") {
		askUpdate(step.message, { text: step.text, input: true, go: t("settings.update.consentGo"), onGo: async () => {
			const answer = $("update-ask-input").value;
			const sent = await macOwnerFetch((owner) => fetch(UPDATE_CONSENT_PATH, { method: "POST", headers: { "content-type": "application/json", ...owner },
				body: JSON.stringify({ version, ...step.accept, answer }) })).catch(() => null);
			const body = sent === null ? null : await sent.json().catch(() => null);
			if (sent?.status === 200) return requestUpdate();
			$("update-ask-message").textContent = body?.message ?? t("settings.update.consentFailed");
		} });
	} else if (step.kind === "schema") {
		askUpdate(step.message, { text: step.lines.join("\n"), go: t("common.continue"), onGo: () => {
			updateFlow.confirmSchema = true;
			return requestUpdate();
		} });
	} else if (step.kind === "busy") {
		askUpdate(step.message, { go: t("settings.update.force"), onGo: () => {
			updateFlow.force = true;
			return requestUpdate();
		} });
	} else if (step.kind === "questions") {
		$("update-questions-line").textContent = step.message;
		$("update-questions").hidden = false;
	} else updateNews.tell(step.message);
}

$("update-check").onclick = () => void checkUpdateNow();
$("update-run").onclick = () => void requestUpdate();
$("update-ask-go").onclick = () => void updateFlow.onGo?.();
$("update-questions-open").onclick = () => openInbox();
$("update-notice-open").onclick = () => openSettings("update");

const copyText = (text) => copyWorkId(text, { clipboard: navigator.clipboard, execCopy: (value) => legacyCopy(document, value) });

const enrollment = createEnrollment({
	fetch: (path, init) => fetch(path, init),
	// The gateway takes Allow and Deny only on the computer itself (src/owner-guard.ts), so they carry this page's owner proof.
	ownerFetch: (path, init) => macOwnerFetch((owner) => fetch(path, { ...init, headers: owner })),
	announce: (text) => { requestAlert.textContent = text; },
	copy: copyText,
	now: Date.now,
	qrcode: globalThis.qrcode,
	setInterval: (fn, ms) => setInterval(fn, ms),
	clearInterval: (timer) => clearInterval(timer),
	render: renderEnrollment,
});

// 외부 접속 (plan Todo 27): pick again while the gateway runs. The server resolves and checks the address. Web onboarding
// todo 12: while the app port is off, a choice turns it on; the server answers 202 {restarting:true} and restarts the gateway alone.
const accessEls = { current: $("access-current"), problem: $("access-problem"), form: $("access-form"), choice: $("access-choice"), domain: $("access-domain"), save: $("access-save"), note: $("access-note"), message: $("access-message"), ask: $("access-ask"), body: null };
const ACCESS_CHOICES = ["lan", "tailscale", "domain"];
const publicNetwork = mountPublicNetwork({
	row: $("access-public"), button: $("toggle-public-network"), status: $("access-public-status"), t,
	draw: (button, on, locked) => {
		renderSwitch(button, on, locked);
		landFirst(button);
	},
	submit: (payload) => submitAccess(payload, ""),
});
const unusedPorts = mountUnusedPorts({
	row: $("access-unused"), text: $("access-unused-text"), button: $("access-unused-close"), status: $("access-unused-status"), t,
	submit: (payload) => submitAccess(payload, ""),
	closed: () => showAccessMessage(t("settings.access.unused.closed"), false),
});

function showAccessMessage(text, error) {
	accessEls.message.textContent = text;
	accessEls.message.classList.toggle("error", error);
}

/** Both phone QR codes carry the address in use: "" when the gateway takes the Mac's own, null while none is chosen (bug 761). */
function setPhoneAddress(address) {
	enrollment.setAddress(address);
	appDownload.setAddress(address);
}

/** The state of the access method by name, for the guide of the first setup (web/setup-guide.js). */
function markAccess(state) {
	$("access-settings").dataset.access = state;
}

/** What follows from the method in the field: the domain box, the line that says what Home Wi-Fi only does, and what the switch for public networks says. */
function renderAccessChoice() {
	accessEls.domain.hidden = accessEls.choice.value !== "domain";
	accessEls.note.hidden = accessEls.choice.value !== "lan";
	publicNetwork.render(accessEls.body, accessEls.choice.value);
}

/** The last GET /api/access answer, drawn again in a new language. */
function renderAccess(body) {
	const off = !(body.appPort > 0);
	const wall = firewallView(body);
	setPhoneAddress(off || wall?.held || body.invalid ? null : body.access?.url ?? "");
	const choice = body.access && ACCESS_CHOICES.includes(body.access.choice) ? t(body.access.choice === "lan" ? "settings.access.homeWifi" : `settings.access.${body.access.choice}`) : body.access?.choice;
	const before = firewallView(accessEls.body);
	accessEls.body = body;
	accessEls.ask.hidden = !wall?.canAsk;
	if (wall) showAccessMessage(wall.text, wall.problem);
	else if (before) showAccessMessage("", false);
	accessEls.current.textContent = off ? t("settings.access.portOff")
		: body.access ? t(wall?.held ? "settings.access.held" : "settings.access.current", { choice, url: body.access.url }) : body.invalid ? t("settings.access.invalid") : t("settings.access.unset");
	// Contract 1 (work 56d17a48): the gateway keeps running when it cannot open the encrypted connection, and says why in a
	// whole sentence of the user's language, which is shown as it is.
	const problem = body.problem ?? null;
	accessEls.problem.textContent = problem ?? "";
	accessEls.problem.hidden = problem === null;
	if (body.access) accessEls.choice.value = body.access.choice;
	if (body.access?.choice === "domain" && accessEls.domain.value === "") accessEls.domain.value = body.access.url;
	renderAccessChoice();
	unusedPorts.render(body);
	markAccess(wall?.waiting ? "approval" : wall?.canAsk ? "denied" : problem !== null || body.invalid ? "problem" : off || !body.access ? "unset" : "set");
}

async function loadAccess() {
	let body;
	try {
		body = await (await fetch("/api/access")).json();
	} catch (err) {
		accessEls.body = null;
		setPhoneAddress(undefined);
		accessEls.current.textContent = t("settings.access.readFailed", { error: err.message });
		markAccess("unread");
		return;
	}
	renderAccess(body);
	if (firewallView(body)?.waiting) void followApproval();
}

// The 60 s the plan allows the restart, checked once a second. The old process can still answer at first, so the wait ends
// only when /api/health answers and /api/access shows the app port on.
const ACCESS_RESTART_MS = 60_000;
const ACCESS_POLL_MS = 1_000;

async function waitAppPortOn() {
	const end = Date.now() + ACCESS_RESTART_MS;
	while (Date.now() < end) {
		await new Promise((resolve) => setTimeout(resolve, ACCESS_POLL_MS));
		const signal = AbortSignal.timeout(Math.max(1, end - Date.now()));
		const health = await fetch("/api/health", { cache: "no-store", signal }).catch(() => null);
		if (!health?.ok) continue;
		const body = await fetch("/api/access", { cache: "no-store", signal }).then((res) => res.json()).catch(() => null);
		if (body?.appPort > 0) {
			renderAccess(body);
			return true;
		}
	}
	return false;
}

async function appPortOpens() {
	showAccessMessage(t("settings.access.restarting"), false);
	if (await waitAppPortOn()) return accessSettled();
	showAccessMessage(t("settings.access.restartSlow", { seconds: ACCESS_RESTART_MS / 1000 }), true);
	markAccess("problem");
}

/** After a change was drawn: says that it is done, or waits for the answer to the Windows approval window. */
function accessSettled() {
	const wall = firewallView(accessEls.body);
	if (!wall) showAccessMessage(t("settings.access.changed"), false);
	else if (wall.waiting) void followApproval();
}

let approvalWait = 0;

/**
 * Improvement 700: shows what the answer to the Windows approval window led to. After a yes the gateway opens the port when it is asked.
 * The switch for public networks and the notice of an unused port say themselves what became of it.
 */
async function followApproval() {
	const wait = ++approvalWait;
	const { switching } = firewallView(accessEls.body);
	const body = await untilAnswered({
		read: async () => await (await fetch("/api/access", { cache: "no-store" })).json(),
		sleep: () => new Promise((resolve) => setTimeout(resolve, 2 * ACCESS_POLL_MS)), gone: () => wait !== approvalWait,
	});
	if (body === null) return;
	renderAccess(body);
	if (!switching) accessSettled();
}

accessEls.choice.onchange = renderAccessChoice;
/** Sends a change and draws what the gateway says then; `done` is said when nothing is left to wait for. False when the gateway did not take it. */
async function submitAccess(payload, done = t("settings.access.changed")) {
	accessEls.save.disabled = accessEls.ask.disabled = true;
	markAccess("saving");
	showAccessMessage(t("settings.access.checking"), false);
	try {
		const res = await macOwnerFetch((owner) => fetch("/api/access", { method: "POST", headers: { "content-type": "application/json", ...owner }, body: JSON.stringify(payload) }));
		const body = await res.json();
		if (!res.ok) {
			showAccessMessage(body.message ?? t("settings.access.failedHttp", { status: res.status }), true);
			markAccess("problem");
			return false;
		}
		if (res.status === 202 && body.restarting === true) await appPortOpens();
		else {
			await loadAccess();
			if (!firewallView(accessEls.body)) showAccessMessage(done, false);
		}
		return true;
	} catch (err) {
		showAccessMessage(t("settings.access.failed", { error: err.message }), true);
		markAccess("problem");
		return false;
	} finally {
		accessEls.save.disabled = accessEls.ask.disabled = false;
	}
}

accessEls.form.onsubmit = (ev) => {
	ev.preventDefault();
	return submitAccess({ choice: accessEls.choice.value, ...(accessEls.choice.value === "domain" ? { domain: accessEls.domain.value.trim() } : {}) });
};
accessEls.ask.onclick = () => submitAccess({ ask: true });

// Web onboarding todo 7 (plan web-onboarding-login): the "Model accounts" section and the setup steps of
// /setup. An account that must sign in again is told in the section's summary line and by a line above the chat, which is there
// only as long as such an account is (the renewed design of work 52664c6d brought it back; work c9818246 had removed a line that
// always stood there). Their rules and drawing live in web/accounts.js and web/onboarding.js; this block only binds them to the page. The accounts routes are Mac-only on the server (src/owner-guard.ts), so each request
// carries this page's owner proof; the status every caller may read goes through the plain fetch.
const accountsRequest = (path, init = {}) => macOwnerFetch((owner) => fetch(path, { ...init, cache: "no-store", headers: { ...(init.headers ?? {}), ...owner } }));
const accountsPanel = mountAccounts({
	document, body: $("accounts-body"), request: accountsRequest, fetch: (path, init) => fetch(path, init),
	setTimeout: (run, ms) => setTimeout(run, ms), clearTimeout: (timer) => clearTimeout(timer),
	onStatus: (status) => {
		setup.status(status);
		refreshUsage(true);
	}, copy: copyText,
});
const setup = mountSetup({
	pathname: location.pathname, navigate: (path) => location.assign(path), open: () => openSettings(), settings: settings.el, title: settings.title,
	intro: $("setup-intro"), foot: $("setup-foot"), count: $("setup-count"), back: $("setup-back"), skip: $("setup-skip"), next: $("setup-next"),
	document, steps: $("setup-steps"), logo: (brand) => mountLogo(brand, { win: window }), summary: $("setup-summary"), section: (id) => $(id),
});

// Improvement 477: the "Scheduled runs" settings section (web/schedules.js). Reading the list needs a trusted page only; the
// gateway takes a change only with this page's owner proof, like the accounts routes, because a saved script later runs with
// nobody watching. The section is read when the settings open and again on scheduled-runs.updated while they are open.
const scheduledRuns = mountScheduledRuns({
	document, body: $("scheduled-runs-body"), request: accountsRequest, fetch: (path, init) => fetch(path, init), locale: uiLocale,
	workTitle: (id) => workStatus.current?.items.find((item) => item.kind === "work" && item.id === id)?.title ?? null,
	copyWorkId: copyText,
});

// 앱 내려받기 (plan Todo 20): the APK download QR. Like the enrollment QR, the link token lives only inside the drawing.
const apkEls = { qr: $("apk-qr"), left: $("apk-left"), version: $("apk-version"), message: $("apk-message"), renew: $("apk-renew") };
// The windows the phone shows during the installation stand under the QR code (web/install-steps.js).
const apkSteps = mountInstallSteps($("apk-steps"), document);

function renderAppDownload(view, svg) {
	apkEls.qr.replaceChildren();
	if (view.qr && svg) apkEls.qr.append(new DOMParser().parseFromString(svg, "image/svg+xml").documentElement);
	apkEls.qr.hidden = !view.qr;
	apkEls.left.textContent = view.countdown ?? "";
	apkEls.version.textContent = view.version ?? "";
	apkEls.version.hidden = view.version === null;
	apkEls.message.textContent = view.message;
	apkEls.message.classList.toggle("error", view.error);
	apkEls.renew.hidden = !view.renew;
	apkSteps.show(view.steps);
}

const appDownload = createAppDownload({
	fetch: (path, init) => fetch(path, init),
	now: Date.now,
	qrcode: globalThis.qrcode,
	setInterval: (fn, ms) => setInterval(fn, ms),
	clearInterval: (timer) => clearInterval(timer),
	render: renderAppDownload,
});
apkEls.renew.onclick = () => void appDownload.renew();

// 정리 (improvement 66, housekeeping todo 13): two roles in one list. Nothing is cleaned until the user ticks 회수 rows and
// presses the button; 상태 정리 rows wait for main and kept items are information only.
const gcEls = {
	summary: $("gc-summary"), list: $("gc-list"), message: $("gc-message"), clean: $("gc-clean"), all: $("gc-all"), allLabel: $("gc-all-label"),
	audit: $("gc-audit"), auditList: $("gc-audit-list"),
};

// Only an enabled box belongs to a row that can be ticked: a kept item has a disabled box and a 상태 정리 row has none.
function gcBoxes() {
	return [...gcEls.list.querySelectorAll("input[type=checkbox]:enabled")];
}

// Improvement 142: the 전체 선택 box and the clean button follow the ticked rows.
function gcSync() {
	const ticked = gcTicked().length;
	const state = selectAllState(ticked, gcBoxes().length);
	gcEls.allLabel.hidden = state.hidden;
	gcEls.all.checked = state.checked;
	gcEls.all.indeterminate = state.indeterminate;
	gcEls.clean.disabled = ticked === 0;
}

gcEls.all.onchange = () => {
	const boxes = gcBoxes();
	const tick = selectAllTarget(gcTicked().length, boxes.length);
	for (const box of boxes) box.checked = tick;
	gcSync();
};

function gcTicked() {
	return [...gcEls.list.querySelectorAll("input[type=checkbox]:enabled:checked")].map((box) => box.value);
}

function gcRow(row) {
	const li = document.createElement("li");
	const line = document.createElement(row.role === "reconcile" ? "div" : "label");
	const kept = row.role === "gc" && !row.selectable;
	line.className = kept ? "gc-row readonly" : "gc-row";
	if (row.role === "reconcile") {
		const mark = document.createElement("span");
		mark.className = "gc-mark";
		line.append(mark);
	} else {
		const box = document.createElement("input");
		box.type = "checkbox";
		box.value = row.id;
		box.disabled = !row.selectable;
		box.onchange = gcSync;
		line.append(box);
	}
	const main = document.createElement("span");
	main.className = "gc-main";
	const head = document.createElement("span");
	head.className = "gc-line";
	const name = document.createElement("span");
	name.className = "gc-name";
	name.textContent = row.label;
	name.title = row.title;
	head.append(name);
	if (row.badge !== null) {
		const badge = document.createElement("span");
		badge.className = "gc-badge";
		badge.textContent = row.badge;
		head.append(badge);
	}
	const sub = document.createElement("span");
	sub.className = "gc-sub";
	sub.textContent = row.sub;
	main.append(head, sub);
	if (row.note !== null) {
		const note = document.createElement("span");
		note.className = "gc-note";
		note.textContent = row.note;
		main.append(note);
	}
	line.append(main);
	li.append(line);
	return li;
}

function gcGroup(group) {
	const li = document.createElement("li");
	li.className = "gc-group";
	li.hidden = group.hidden;
	const head = document.createElement("div");
	head.className = "gc-group-head";
	const title = document.createElement("span");
	title.textContent = group.title;
	const count = document.createElement("span");
	count.className = "gc-count";
	count.textContent = String(group.count);
	head.append(title, count);
	const rows = document.createElement("ul");
	rows.className = "gc-rows";
	rows.setAttribute("aria-label", group.title);
	rows.append(...group.rows.map(gcRow));
	li.append(head, rows);
	return li;
}

/** The last GET /api/housekeeping answer (null when the gateway did not answer), drawn again in a new language. */
function renderGc(body) {
	gcEls.body = body;
	const view = gcView(body);
	gcEls.summary.textContent = view.summary;
	gcEls.summary.classList.toggle("error", view.error);
	gcEls.list.replaceChildren(...view.groups.map(gcGroup));
	gcSync();
	renderGcAudit();
}

const loadGc = gcLoader((path) => fetch(path, { cache: "no-store" }), renderGc);

// 기록 보기: the last 20 audit lines, newest first. The button text follows the open state in the current language.
function renderGcAudit() {
	const open = !gcEls.auditList.hidden;
	gcEls.audit.textContent = t(open ? "settings.gc.auditHide" : "settings.gc.audit");
	gcEls.audit.setAttribute("aria-expanded", String(open));
	if (!open) return;
	const view = auditView(gcEls.auditBody);
	const items = view.rows.map((row) => {
		const li = document.createElement("li");
		li.textContent = `${dateTimeLabel(row.at)} · ${row.text}`;
		li.title = row.title;
		li.classList.toggle("error", row.error);
		return li;
	});
	if (view.line !== "") {
		const li = document.createElement("li");
		li.className = view.error ? "gc-audit-line error" : "gc-audit-line";
		li.textContent = view.line;
		items.push(li);
	}
	gcEls.auditList.replaceChildren(...items);
}

async function loadGcAudit() {
	let body = null;
	try {
		const res = await fetch(`${HOUSEKEEPING_AUDIT_PATH}?limit=${AUDIT_LINES}`, { cache: "no-store" });
		if (res.ok) body = await res.json();
	} catch {
		body = null;
	}
	gcEls.auditBody = body;
	renderGcAudit();
}

gcEls.audit.onclick = async () => {
	gcEls.auditList.hidden = !gcEls.auditList.hidden;
	if (gcEls.auditList.hidden) renderGcAudit();
	else await loadGcAudit();
};

gcEls.clean.onclick = async () => {
	const ids = gcTicked();
	if (ids.length === 0) return;
	gcEls.clean.disabled = true;
	try {
		const res = await fetch(HOUSEKEEPING_CLEAN_PATH, cleanRequest(ids));
		gcEls.message.textContent = res.ok ? cleanResultLine(await res.json()) : t("settings.gc.failedHttp", { status: res.status });
		gcEls.message.classList.toggle("error", !res.ok);
	} catch (err) {
		gcEls.message.textContent = t("settings.gc.failed", { error: err.message });
		gcEls.message.classList.add("error");
	}
	await loadGc();
	if (!gcEls.auditList.hidden) await loadGcAudit();
};

// Automatic cleanup (improvement 683): one switch and one period for the "Leftover update files" items, under the log.
// web/gc.js decides what the controls show and what is sent. The gateway checks every value, so only its answer is shown
// as saved: a refused or failed change names its reason and the saved values stay. One request runs at a time, and the
// controls are off while it runs.
const autoCleanEls = {
	toggle: $("toggle-gc-auto"), days: $("gc-auto-days"), custom: $("gc-auto-custom"), customDays: $("gc-auto-custom-days"), save: $("gc-auto-save"),
	status: $("gc-auto-status"),
};
// `body` is the last answer (absent before the first one). `choice` is what the period select shows: the saved choice, or
// the user's pick until the gateway answers. `failure` holds the answer and the fallback text of the last change that was
// not saved, so its line follows the language.
const autoClean = { busy: false, choice: "7", failure: null };

function renderAutoClean() {
	const view = autoCleanView(autoClean.body, dateTimeLabel);
	const locked = autoClean.busy || view.error;
	renderSwitch(autoCleanEls.toggle, view.enabled, locked);
	autoCleanEls.days.value = autoClean.choice;
	autoCleanEls.days.disabled = locked;
	autoCleanEls.custom.hidden = autoClean.choice !== "custom";
	autoCleanEls.customDays.disabled = locked;
	autoCleanEls.save.disabled = locked;
	const failure = autoClean.failure;
	autoCleanEls.status.textContent = failure === null ? view.status : autoCleanErrorLine(failure.body, failure.fallback);
	autoCleanEls.status.classList.toggle("error", failure !== null || view.error);
}

/** A GET or PUT answer (null when the gateway did not answer) is what the controls show; the custom field takes the saved days. */
function showAutoClean(body) {
	const view = autoCleanView(body, dateTimeLabel);
	autoClean.body = body;
	autoClean.choice = view.choice;
	autoClean.failure = null;
	autoCleanEls.customDays.value = view.custom;
	renderAutoClean();
	if (body !== null) landFirst(autoCleanEls.toggle);
}

async function loadAutoClean() {
	if (autoClean.busy) return;
	autoClean.busy = true;
	autoClean.failure = null;
	if ("body" in autoClean) renderAutoClean();
	let body = null;
	try {
		const res = await fetch(AUTO_CLEAN_PATH, { cache: "no-store" });
		if (res.ok) body = await res.json();
	} catch {
		body = null;
	}
	autoClean.busy = false;
	showAutoClean(body);
}

/** Sends one change: `{ enabled }` or `{ days }`. */
async function saveAutoClean(change) {
	if (autoClean.busy) return;
	autoClean.busy = true;
	autoClean.failure = null;
	renderAutoClean();
	let saved = false;
	let body = null;
	let fallback = "";
	try {
		const res = await fetch(AUTO_CLEAN_PATH, autoCleanRequest(change));
		saved = res.ok;
		fallback = `HTTP ${res.status}`;
		body = await res.json().catch(() => null);
	} catch (err) {
		fallback = err instanceof Error ? err.message : String(err);
	}
	autoClean.busy = false;
	if (saved) {
		showAutoClean(body);
		return;
	}
	autoClean.failure = { body, fallback };
	// A refused custom text stays in its field to be corrected; any other pick goes back to the saved choice.
	if (autoClean.choice !== "custom") autoClean.choice = autoCleanView(autoClean.body, dateTimeLabel).choice;
	renderAutoClean();
}

autoCleanEls.toggle.onclick = () => void saveAutoClean({ enabled: !autoClean.body.enabled });

autoCleanEls.days.onchange = () => {
	autoClean.choice = autoCleanEls.days.value;
	if (autoClean.choice === "custom") {
		autoClean.failure = null;
		renderAutoClean();
		return;
	}
	void saveAutoClean({ days: Number(autoClean.choice) });
};

autoCleanEls.custom.onsubmit = (ev) => {
	ev.preventDefault();
	void saveAutoClean({ days: autoCleanDays(autoCleanEls.customDays.value) });
};

/** `pane` names what the caller is about; without one the last pane stays, and a phone starts at the list of panes. */
function openSettings(pane = null) {
	if (pane !== null) showPane(pane);
	if (settings.open) return;
	if (pane === null) settings.el.classList.remove("pane-open");
	settings.open = true;
	settings.returnFocus = document.activeElement;
	settings.el.hidden = false;
	pages.show("settings");
	void enrollment.start();
	showAccessMessage("", false);
	void loadAccess();
	void accountsPanel.start();
	void scheduledRuns.start();
	appDownload.start();
	gcEls.message.textContent = "";
	gcEls.auditList.hidden = true;
	void loadGc();
	void loadAutoClean();
	settings.title.focus();
}

function closeSettings() {
	if (!settings.open) return;
	settings.open = false;
	settings.el.hidden = true;
	pages.left("settings");
	enrollment.stop();
	appDownload.stop();
	const back = settings.returnFocus;
	settings.returnFocus = null;
	(back instanceof HTMLElement && back !== document.body && document.contains(back) ? back : settings.toggle).focus();
	// At /setup the settings are the setup itself: closing them leaves setup (web/onboarding.js).
	setup.closed();
}

/** A sign-in error line: the settings at the accounts section. */
function openAccounts() {
	openSettings("accounts");
	$("accounts").focus({ preventScroll: true });
}
$("signin-open").onclick = openAccounts;

settings.el.addEventListener("keydown", (ev) => {
	if (ev.isComposing) return;
	if (ev.key === "Escape") {
		ev.preventDefault();
		closeSettings();
	}
});
settings.toggle.onclick = () => openSettings();
enrollEls.renew.onclick = () => void enrollment.renew();
enrollEls.copy.onclick = () => void enrollment.copy();

// 설정 "매뉴얼": GET /api/manual in the UI language, rendered with the chat Markdown renderer; the first-line language
// links and the header button switch to the other language in place.
const manualEls = { el: $("manual"), open: $("manual-open"), close: $("manual-close"), title: $("manual-title"), lang: $("manual-lang"), status: $("manual-status"), body: $("manual-body") };
const manualView = { open: false, lang: getLanguage(), load: 0 };

function showManualStatus(text, error = false) {
	manualEls.status.textContent = text;
	manualEls.status.classList.toggle("error", error);
	manualEls.status.hidden = text === "";
}

/**
 * The heading of the drawn manual that [anchor] names, or null. The anchor of a heading is its text as a link to it
 * writes it: lower case, punctuation dropped, a hyphen for each space ("Heavy slots" is "heavy-slots").
 */
function manualSection(anchor) {
	if (!anchor) return null;
	const anchorOf = (heading) => heading.textContent.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
	return [...manualEls.body.querySelectorAll("h1, h2, h3, h4, h5, h6")].find((heading) => anchorOf(heading) === anchor) ?? null;
}

async function loadManual(lang, anchor = "") {
	const load = ++manualView.load;
	manualView.lang = lang;
	manualEls.lang.textContent = t(`language.name.${otherLang(lang)}`);
	manualEls.el.lang = lang;
	showManualStatus(t("manual.loading"));
	let status = 0;
	let text = "";
	try {
		const res = await fetch(manualUrl(lang));
		status = res.status;
		if (res.ok) text = await res.text();
	} catch (error) {
		console.warn("manual:", error);
	}
	if (load !== manualView.load) return;
	if (text === "") {
		manualEls.body.innerHTML = "";
		showManualStatus(manualFailureText(status), true);
		return;
	}
	showManualStatus("");
	renderMarkdown(manualEls.body, text);
	const section = manualSection(anchor);
	if (section) section.scrollIntoView({ block: "start" });
	else manualEls.body.scrollTop = 0;
}

function showManual() {
	manualView.open = true;
	manualEls.el.hidden = false;
	manualEls.open.setAttribute("aria-expanded", "true");
	manualEls.title.focus();
}

function openManual(ev) {
	if (manualView.open) return;
	showManual();
	manualView.opener = ev.currentTarget;
	void loadManual(getLanguage());
}

/** The manual at the section [anchor] names: opened there, or moved there when it is already open. */
function openManualAt(anchor) {
	if (!manualView.open) showManual();
	void loadManual(getLanguage(), anchor);
}

/**
 * A click on a manual link outside the manual: an element that names a section in `data-manual-anchor`. The first-run
 * tour's 헤비슬롯 step draws one (web/tour.js) and ends itself on that click, before this listener hears it.
 */
function openManualLink(ev) {
	const link = ev.target instanceof Element ? ev.target.closest("[data-manual-anchor]") : null;
	if (link) openManualAt(link.getAttribute("data-manual-anchor"));
}

function closeManual() {
	if (!manualView.open) return;
	manualView.open = false;
	manualView.load++;
	manualEls.el.hidden = true;
	manualEls.open.setAttribute("aria-expanded", "false");
	(manualView.opener ?? manualEls.open).focus();
	manualView.opener = null;
}

manualEls.open.onclick = openManual;
$("manual-settings-open").onclick = openManual;
manualEls.close.onclick = closeManual;
manualEls.lang.onclick = () => void loadManual(otherLang(manualView.lang));
document.addEventListener("click", openManualLink);
// Bug 764: renderMarkdown makes every link open a new tab, so the links that stay in the manual are followed here.
manualEls.body.addEventListener("click", (ev) => {
	const href = ev.target instanceof Element ? ev.target.closest("a")?.getAttribute("href") : null;
	const anchor = manualLinkAnchor(href);
	const lang = manualLinkLang(href);
	if (anchor === null && lang === null) return;
	ev.preventDefault();
	if (lang === null) manualSection(anchor)?.scrollIntoView({ block: "start" });
	else void loadManual(lang);
});
manualEls.el.addEventListener("click", (ev) => {
	if (ev.target === manualEls.el) closeManual();
});
manualEls.el.addEventListener("keydown", (ev) => {
	if (ev.isComposing) return;
	if (ev.key === "Escape") {
		ev.preventDefault();
		closeManual();
		return;
	}
	if (ev.key !== "Tab") return;
	const focusable = [...manualEls.el.querySelectorAll(FOCUSABLE)].filter((node) => node.offsetParent !== null);
	if (focusable.length === 0) return;
	const first = focusable[0];
	const last = focusable.at(-1);
	if (ev.shiftKey && (document.activeElement === first || document.activeElement === manualEls.title)) {
		ev.preventDefault();
		last.focus();
	} else if (!ev.shiftKey && document.activeElement === last) {
		ev.preventDefault();
		first.focus();
	}
});

// 에이전트 (agent-sessions todo 10, design D5): web/agents.js decides; this block draws the sidebar group above 대화, the
// header's name and stale badge, and the 에이전트 dialog (목록, editor, 공통 기본값, 보관함) over /api/agents.
// agentState itself sits beside `state` near the top: the profile and bubble speaker read it from the first paint.
const agentEls = {
	list: $("agent-list"), manage: $("agent-manage"),
	head: $("agent-head"), headIcon: $("agent-head-icon"), headName: $("agent-head-name"), stale: $("agent-stale"), staleText: $("agent-stale-text"), rotate: $("rotate-session"),
	toggle: $("toggle-agents"), el: $("agents"), close: $("agents-close"), title: $("agents-title"), status: $("agents-status"), applyNow: $("agents-apply-now"), body: $("agents-body"),
	nav: { list: $("agents-nav-list"), defaults: $("agents-nav-defaults"), trash: $("agents-nav-trash") },
};
// `preview` is the can/cannot box's state (todo 12: the gateway's evaluation of the editor's text, its request sequence and
// whether an answer is pending); `uploads` holds every agent's upload queue by id (the files picked for its source/ folder,
// agent-ux todo 14) and `uploading` the ids whose runner is active: a queue keeps going out when another editor opens and a
// second editor's queue starts at once (review fix B1); `lastDaily` is the open agent's newest daily note date from its detail
// (todo 15); `fileTrash` its deleted files, `fileConfirm` the path whose in-row delete confirmation is open and `fileTrashOpen`
// the disclosure state (todo 16). The files picked on a create screen live on that screen's editor state (`pendingUploads`,
// todo 18 fix): the create request and the draft autosave take them from the state they were given, never from another screen.
// While the editor's own save is on the wire, its agent.updated is that save, not a change made elsewhere. `models` is the list the
// model row chooses from (improvement 348): GET /api/model `options`, asked once per editor load (`load` names the load that asked).
let editorSaving = false;
const agentView = { open: false, runtime: { agentId: null, status: "idle", body: null, seq: 0 }, view: "list", editor: null, files: [], returnFocus: null, load: 0, skills: { status: "idle", commands: null }, models: { status: "idle", options: null, load: -1 }, drafts: [], preview: { status: "loading", fields: null, seq: 0, pending: false }, uploads: new Map(), uploading: new Set(), lastDaily: null, fileTrash: [], fileConfirm: null, fileTrashOpen: false, applyNow: null };
// The create screen's autosave (todo 11, 18): durable per draft id - one PUT per quiet period with the latest state of each draft, one
// request per draft on the wire, and a state that became due is never dropped by closing or by another screen.
const draftAutosave = createDraftSaver(saveDraft);
// The capability preview (todo 12, 18): disposable and owned by the open editor - the gateway evaluates the editor's current text, one
// request on the wire with the latest state after it; closing, opening another editor or a save answer discards what waits.
const capabilityPreview = createPreviewRequester(requestPreview, { delayMs: PREVIEW_DELAY_MS });

/**
 * Every editor change lands here: the state is replaced, a new agent's draft autosave is touched (todo 11), and the box asks
 * the gateway again (todo 12). The edit moves the preview sequence on (todo 12 fix 4): an answer still on the wire belongs to
 * older text and is dropped when it lands, and the box stays busy until the answer for this text arrives.
 */
function commitEditor(next) {
	agentView.editor = next;
	if (next.kind === "new" && next.draftId) draftAutosave.touch(next);
	if (next.kind === "defaults") return;
	agentView.preview = { ...agentView.preview, seq: agentView.preview.seq + 1, pending: true };
	document.getElementById("pe-capabilities")?.setAttribute("aria-busy", "true");
	capabilityPreview.touch(next);
}

/**
 * The can/cannot box at the top of an agent's editor (agent-ux todo 12): two columns from the gateway's own evaluation of
 * the editor's current text (POST /api/agents/preview; web/agents.js capabilities), each line with its detail as the
 * tooltip. Until the first answer it says it is checking; text the gateway refuses shows a line instead of a guess, and so
 * does a request that brought no answer (the gateway could not be reached); while a newer answer is pending the last valid
 * one stays, marked busy.
 */
function renderCapabilities() {
	const preview = agentView.preview;
	const box = document.createElement("div");
	box.className = "pe-capabilities";
	box.id = "pe-capabilities";
	box.setAttribute("role", "group");
	box.setAttribute("aria-label", t("agents.cap.title"));
	box.setAttribute("aria-busy", String(preview.pending || preview.status === "loading"));
	box.dataset.state = preview.status;
	if (preview.status !== "ready") {
		const line = document.createElement("p");
		line.className = "pe-cap-line";
		line.id = "pe-cap-line";
		line.textContent = t(preview.status === "loading" ? "agents.cap.loading" : preview.status === "failed" ? "agents.cap.failed" : "agents.cap.unavailable");
		box.append(line);
		return box;
	}
	const result = capabilities(preview.fields, editorToolAccess(), editorSkillRuntime());
	for (const [kind, items] of [["can", result.can], ["cannot", result.cannot]]) {
		const column = document.createElement("section");
		column.className = `pe-cap ${kind}`;
		const heading = document.createElement("h4");
		heading.className = "pe-cap-title";
		heading.textContent = t(`agents.cap.${kind}`);
		const list = document.createElement("ul");
		for (const item of items) {
			const li = document.createElement("li");
			li.dataset.cap = item.key;
			li.textContent = item.text;
			// The page tooltip (web/tooltip.js, bug 90): shown on hover and on focus, so the line is focusable.
			li.tabIndex = 0;
			li.setAttribute("data-tip-keep", "");
			li.setAttribute("data-tip", item.tip);
			list.append(li);
		}
		column.append(heading, list);
		box.append(column);
	}
	return box;
}

function refreshCapabilities() {
	document.getElementById("pe-capabilities")?.replaceWith(renderCapabilities());
}

/**
 * The tool lines' input of the can/cannot box (agent isolation todo 26): the open agent's loaded tool permission list. A new agent starts
 * managed with no grant (src/agent/api.ts), so its box lists no tool; anything else not loaded yet leaves the tool lines out.
 */
function editorToolAccess() {
	const editor = agentView.editor;
	if (editor?.kind === "new") return newAgentToolAccess();
	return editor?.kind === "agent" && agentToolView.agentId === editor.id && agentToolView.status === "ready" ? toolAccess(agentToolView.page) : null;
}

/**
 * H-G02 (agent isolation todo 26 attempt 2): what the open agent's session applied, GET /api/agents/:id/runtime, for the box's skill line.
 * Only the newest read applies; a read that failed is shown as unconfirmed (skillsRuntime of nothing), never as applied.
 */
async function loadAgentRuntime(agentId) {
	const seq = agentView.runtime.seq + 1;
	agentView.runtime = { agentId, status: "loading", body: null, seq };
	let body = null;
	try {
		body = await agentApi({ method: "GET", path: `${AGENTS_PATH}/${encodeURIComponent(agentId)}/runtime` });
	} catch (error) {
		devLog("in", { type: "agent.runtime.failed", data: { agentId, error: error?.message ?? String(error) } });
		body = null;
	}
	if (agentView.runtime.seq !== seq) return;
	agentView.runtime = { agentId, status: body === null ? "failed" : "ready", body, seq };
	refreshCapabilities();
}

/** The box's skill input for the open editor: undefined for a new agent or while the read is on the wire, else the read's state. */
function editorSkillRuntime() {
	const editor = agentView.editor;
	const runtime = agentView.runtime;
	if (editor?.kind !== "agent" || runtime.agentId !== editor.id || runtime.status === "loading" || runtime.status === "idle") return undefined;
	return skillsRuntime(runtime.status === "ready" ? runtime.body : null);
}

/**
 * POST the editor's text for the box. While the request is on the wire the box keeps its last valid answer, marked busy
 * (marked here too, since the controller sends a queued state right after an answer cleared the mark). The answer is
 * applied only while it is the newest request of the editor that owns the preview, for its current text: a later request
 * or an edit moves the sequence on, and closing, another editor or a save answer discards the preview and moves its owner
 * token on (todo 18 fix 2) - the older answer is dropped, the box staying busy for the request that follows. A request
 * that brought no answer leaves the box `failed` (todo 12 fix 4), never an older answer marked ready.
 */
async function requestPreview(state, token) {
	const seq = ++agentView.preview.seq;
	agentView.preview = { ...agentView.preview, pending: true };
	document.getElementById("pe-capabilities")?.setAttribute("aria-busy", "true");
	let answer = null;
	try {
		answer = await agentApi(previewRequest(state));
	} catch {
		answer = null;
	}
	if (!capabilityPreview.owns(token) || seq !== agentView.preview.seq) return;
	agentView.preview = { ...previewState(answer), seq, pending: false };
	refreshCapabilities();
}

/** The box's state for a newly opened editor: the gateway's fields when a detail or save answer already holds them, else checking until the first request answers. */
function resetPreview(fields = null) {
	const seq = agentView.preview.seq + 1;
	agentView.preview = fields ? { status: "ready", fields, seq, pending: false } : { status: "loading", fields: null, seq, pending: true };
}

/**
 * PUT the draft (one request per draft on the wire, see createDraftSaver). The status line under the create form says
 * when it was saved, or why not (editing goes on); it is written only while that draft is the open editor's, so an answer
 * for an earlier draft never shows as the newest save. A 409 draft_closed means the gateway archived the draft meanwhile
 * (it was created or discarded, maybe from another tab): the line says so, the text stays, and that id is not saved again.
 */
async function saveDraft(state) {
	const current = () => agentView.editor?.draftId === state.draftId;
	if (current()) setDraftStatus(t("agents.draft.saving"), "");
	try {
		// The draft lists the queued files of the state being saved by name and size (todo 18): a deferred state still carries its own
		// files once another screen is open; a reopened draft keeps the names it had until new files are picked.
		const files = state.pendingUploads?.length ? draftFileList(state.pendingUploads) : state.draftFiles ?? [];
		await agentApi(draftRequest(state, files));
		if (current()) setDraftStatus(t("agents.draft.saved", { time: new Date().toLocaleTimeString(uiLocale(), { hour: "numeric", minute: "2-digit" }) }), "ok");
	} catch (error) {
		if (!current()) return false;
		if (error.code === "draft_closed") {
			agentView.editor = { ...agentView.editor, draftId: null };
			setDraftStatus(error.message, "warn");
			return false;
		}
		setDraftStatus(t("agents.draft.failed", { reason: error.message }), "warn");
		return false;
	}
}

function setDraftStatus(text, kind) {
	const line = document.getElementById("pe-draft-status");
	if (!line) return;
	line.textContent = text;
	line.className = `pe-draft-status${kind ? ` ${kind}` : ""}`;
}

/** GET /api/agents/drafts for the list screen's reopen button (todo 11); a failure leaves the cached rows. */
async function refreshDrafts(load) {
	try {
		const rows = draftRows(await agentApi({ method: "GET", path: DRAFTS_PATH }));
		if (load !== agentView.load) return;
		agentView.drafts = rows;
		if (agentView.view === "list") renderAgentList();
	} catch (error) {
		console.warn("agent drafts:", error);
	}
}

/**
 * Reopens a draft from the list (todo 11). What this page still owes that draft lands first - a state due behind its wire
 * included - so the GET answers the latest persisted state and the reopened editor never saves an older file list over a
 * newer one (todo 18 fix 3); the list says it is waiting. The wait is bounded (todo 18 fix 4): a save that never answers
 * must not block the list, so after DRAFT_REOPEN_WAIT_MS the draft opens from the newest state this page holds, with a
 * note, and the autosave goes on behind it. A failed save also recovers the local state, with retry guidance instead of a stale GET.
 * A reopen whose navigation token is no longer current (the user opened another
 * editor, the list or closed the dialog meanwhile) does nothing.
 */
async function openDraft(id) {
	const load = agentView.load;
	try {
		showAgentStatus(t("agents.draft.waiting"));
		let bound = null;
		const saved = await Promise.race([draftAutosave.settle(id), new Promise((resolve) => { bound = setTimeout(() => resolve(null), DRAFT_REOPEN_WAIT_MS); })]);
		if (bound !== null) clearTimeout(bound);
		if (load !== agentView.load) return;
		const local = saved === false || saved === null ? draftAutosave.latest(id) : null;
		const draft = local ? { id, source: composeSource(local), files: local.pendingUploads?.length ? draftFileList(local.pendingUploads) : local.draftFiles ?? [] } : await agentApi(draftLoadRequest(id));
		if (load !== agentView.load) return;
		await showAgentView("editor", null, draft);
		if (agentView.load !== load + 1) return;
		showAgentStatus(local && saved === null ? t("agents.draft.unsettled") : "", local && saved === null ? "warn" : "");
		if (local && saved === false) setDraftStatus(t("agents.draft.recovered"), "warn");
	} catch (error) {
		if (load === agentView.load) showAgentStatus(error.message, "error");
	}
}

async function discardDraft(id) {
	try {
		await agentApi(discardDraftRequest(id));
		agentView.drafts = agentView.drafts.filter((draft) => draft.id !== id);
		showAgentStatus(t("agents.draft.discarded"), "ok");
		renderAgentList();
	} catch (error) {
		showAgentStatus(error.message, "error");
	}
}

/**
 * One agent API request. A refusal throws the Korean/English line with the gateway's `code`, `field` and `status` on
 * the error (saveErrorLine turns them into save-specific sentences, todo 13); a request that never got an answer
 * throws with `network: true`.
 */
async function agentApi(request) {
	let res;
	try {
		res = await fetch(request.path, { method: request.method, headers: request.headers, body: request.body });
	} catch (error) {
		throw Object.assign(new Error(error instanceof Error ? error.message : String(error)), { code: null, field: null, status: 0, network: true });
	}
	const body = await res.json().catch(() => null);
	if (!res.ok) throw Object.assign(new Error(errorLine(body, res.status)), { code: typeof body?.error === "string" ? body.error : null, field: typeof body?.field === "string" ? body.field : null, status: res.status, network: false });
	return body;
}

/** The only writer of the agent list: every write moves its stamp on (T21W-B2). */
function writeAgents(list) {
	agentState.writes += 1;
	agentState.list = list;
}

/**
 * Reads the gateway's agent list. The answer lands only when nothing was written to the list after the request went
 * out (freshListAnswer); an overtaken answer is dropped and asked once more, and that answer follows the same rule.
 * The same request is how the page learns the agent lock (improvement 592): HTTP 423 agents_locked locks, a list unlocks.
 */
async function loadAgents(again = true) {
	const sent = agentState.writes;
	try {
		const list = await agentApi({ method: "GET", path: AGENTS_PATH });
		if (agentState.locked) setAgentsLocked(false);
		if (!Array.isArray(list)) return;
		if (!freshListAnswer(sent, agentState.writes)) {
			if (again) await loadAgents(false);
			return;
		}
		writeAgents(list);
		agentState.loaded = true;
		renderAgentGroup();
		renderAgentHeader();
		renderApplyNow();
		// The list may arrive after the transcript was painted (first load) or changed while this page was offline
		// (reconnect): the open conversation's rows, reference labels and profile follow it (bug 284).
		repaintSpeaker();
		if (agentView.open && agentView.view === "list") renderAgentList();
		refreshTargetRows();
	} catch (error) {
		if (lockedFailure(error)) setAgentsLocked(true);
		else console.warn("agents load:", error);
	}
}

/**
 * Improvement 592: the gateway's agent lock as the agent list request answered it (web/agent-lock.js). While locked the
 * sidebar group is one line, only main opens, and the agents dialog stays on its locked panel without the view buttons.
 * The two buttons that open the dialog stay: their titles say the short locked line instead of what the dialog offers on a
 * gateway that is not locked. The first-run tour leaves its steps about agents out (web/tour.js TOUR_TEXT_ATTR).
 */
function setAgentsLocked(locked) {
	if (agentState.locked === locked) return;
	agentState.locked = locked;
	agentView.view = locked ? "locked" : "list";
	for (const button of Object.values(agentEls.nav)) button.hidden = locked;
	for (const [button, tip] of [[agentEls.manage, "side.agentManage.tip"], [agentEls.toggle, "head.agents.tip"]]) {
		const key = locked ? "agents.locked.side" : tip;
		button.dataset.i18nAttr = `title:${key}`;
		button.title = t(key);
	}
	if (locked) agentEls.toggle.dataset.tourText = "agents.locked.side";
	else delete agentEls.toggle.dataset.tourText;
	// Leaving an agent's conversation redraws the sidebar group with the rest of the page; otherwise it is drawn here.
	if (locked && !selectableWhileLocked(currentConversation())) selectConversation("main");
	else renderAgentGroup();
	if (!agentView.open) return;
	showAgentStatus("");
	void showAgentView("list");
}

function agentSidebarView() {
	return { current: state.current, running: state.running, busy: (id) => isBusy(activity, id), pending: state.pendingByConv };
}

function currentConversation() {
	return state.conversations.find((c) => c.id === state.current) ?? null;
}

function peSpan(className, text) {
	const el = document.createElement("span");
	el.className = className;
	el.textContent = text;
	return el;
}

function peButton(text, onClick, id, className = "text-btn", act) {
	const button = document.createElement("button");
	button.type = "button";
	button.className = className;
	button.textContent = text;
	if (id) button.id = id;
	if (act) button.dataset.act = act;
	button.onclick = onClick;
	return button;
}

function peSection(title, note) {
	const el = document.createElement("section");
	el.className = "pe-section";
	const label = document.createElement("div");
	label.className = "section-label";
	label.append(peSpan("", title));
	el.append(label);
	if (note) {
		const p = document.createElement("p");
		p.className = "pe-note";
		p.textContent = note;
		el.append(p);
	}
	return el;
}

function renderAgentGroup() {
	if (agentState.locked) {
		agentEls.list.replaceChildren(lockedRow(document, t));
		return;
	}
	const items = sidebarItems(state.conversations, agentState.list, agentSidebarView());
	agentEls.list.replaceChildren();
	if (items.length === 0) {
		const empty = document.createElement("li");
		empty.className = "agent-empty";
		empty.textContent = EMPTY_AGENTS_LINE;
		agentEls.list.append(empty);
		return;
	}
	for (const item of items) {
		const li = document.createElement("li");
		li.className = `${item.active ? "active" : ""}${item.pending ? " pending" : ""}${item.running ? " running" : ""}${item.stale ? " stale" : ""}`;
		li.title = item.description ? `${item.name} · ${item.description}` : item.name;
		li.dataset.conv = item.convId;
		const run = peSpan("agent-run", "");
		run.title = t("agent.answering");
		li.append(peSpan("agent-icon", item.icon), peSpan("agent-conv-name", item.name), peSpan("agent-stale-dot", t("agent.stale")), run, peSpan("dot", ""));
		li.onclick = () => selectConversation(item.convId);
		agentEls.list.appendChild(li);
	}
}

/** The header's agent block and the new-session button: while the definition changed, the status says so and the button is the way to apply it (bug 283). */
function renderAgentHeader() {
	const view = headerView(currentConversation(), agentState.list);
	const notice = staleNotice(view);
	agentEls.rotate.classList.toggle("attention", notice.attention);
	agentEls.rotate.textContent = t(notice.labelKey);
	agentEls.rotate.setAttribute("aria-label", t(notice.labelKey));
	agentEls.head.hidden = !view.agent;
	if (!view.agent) return;
	agentEls.headIcon.textContent = view.icon;
	agentEls.headName.textContent = view.name;
	agentEls.headName.title = view.name;
	agentEls.stale.hidden = !notice.shown;
	agentEls.stale.title = STALE_TITLE;
	if (notice.shown) agentEls.staleText.textContent = t(notice.textKey);
}

/** agent.applied of a conversation: the list follows the new session's sha (a write, so an older list answer cannot undo it). */
function receiveAgentApplied(conv, data) {
	writeAgents(applyAgentApplied(agentState.list, conv, data));
	renderAgentHeader();
	renderAgentGroup();
	renderApplyNow();
}

function receiveAgentUpdate(data) {
	const result = applyAgentUpdate(agentState.list, state.conversations, data);
	writeAgents(result.agents);
	state.conversations = result.conversations;
	if (result.removedConv && result.removedConv === state.current) selectConversation("main");
	else if (result.restoredConv) selectConversation(result.restoredConv);
	else {
		renderConversations();
		renderAgentHeader();
		repaintSpeaker(data?.id);
	}
	if (agentView.open && agentView.view === "list") renderAgentList();
	refreshTargetRows();
	// The open editor's own save answers through saveAgentEditor; only a change made elsewhere is followed here.
	switch (agentView.open && !editorSaving ? editorUpdateAction(agentView.editor, data) : null) {
		case "reload": void reloadOpenEditor(data.id); break;
		case "changed": showAgentStatus(t("agents.changedElsewhere"), "error"); break;
	}
}

/** An untouched editor of an agent whose saved definition changed elsewhere shows the gateway's current definition. */
async function reloadOpenEditor(id) {
	const load = agentView.load;
	try {
		const detail = await agentApi({ method: "GET", path: `${AGENTS_PATH}/${encodeURIComponent(id)}` });
		const editor = agentView.editor;
		if (load !== agentView.load || editorSaving || editor?.kind !== "agent" || editor.id !== id || editor.dirty === true) return;
		agentView.editor = editorState(detail, "agent");
		capabilityPreview.discard();
		resetPreview(detail.fields);
		renderAgentEditor();
		showAgentStatus(t("agents.changedElsewhere.reloaded"), "ok");
	} catch (error) {
		if (load === agentView.load) showAgentStatus(t("agents.changedElsewhere"), "error");
	}
}

/**
 * After agent metadata changed (bug 284): the open agent conversation's rows and reference labels follow its name and
 * icon, and the sidebar profile is redrawn. [agentId] limits the row repaint to one agent's update (a realtime
 * `agent.updated`); without it (a list refresh) the open agent conversation is repainted whatever changed.
 */
function repaintSpeaker(agentId = null) {
	const view = speaker();
	if (view.agent && (agentId === null || view.agentId === agentId)) {
		nameAgentRows(document.querySelectorAll(".msg:not(.mine)"), view.name);
		iconAgentRows(document.querySelectorAll(".msg:not(.mine)"), null, view.icon);
		for (const label of document.querySelectorAll('[data-role="assistant"]')) label.textContent = view.name;
	}
	refreshCollaborationCards();
	renderAgentProfile();
}

/** The dialog's status line; [apply] is the "지금 적용" target a changed save offers beside it (todo 21), else no button. */
function showAgentStatus(text, kind = "", apply = null) {
	agentEls.status.textContent = text;
	agentEls.status.className = `agents-status${kind ? ` ${kind}` : ""}`;
	agentView.applyNow = apply;
	renderApplyNow();
}

function renderApplyNow() {
	agentEls.applyNow.hidden = agentState.locked || !applyNowShown(agentView.applyNow, agentState.list);
}

/**
 * Sends the rotation that opens [target]'s next session at once, subscribed to its conversation's events before the
 * request goes out; resolves with applyWatch's outcome, or "unconfirmed" when nothing decides it within APPLY_WAIT_MS.
 */
function watchApply(target) {
	return new Promise((resolve) => {
		const follow = applyWatch(target);
		let timer = null;
		const finish = (result) => {
			applyWaits.delete(listen);
			clearTimeout(timer);
			resolve(result);
		};
		const listen = (event) => {
			const result = follow(event);
			if (result !== null) finish(result);
		};
		timer = setTimeout(() => finish("unconfirmed"), APPLY_WAIT_MS);
		applyWaits.add(listen);
		if (!send({ type: "conversation.rotate", conv: target.convId, open: true })) finish("unconfirmed");
	});
}

/** "지금 적용": the same question as the header button, then the rotation; the outcome is said in the status line. */
async function applyAgentNow() {
	const target = agentView.applyNow;
	if (!target || agentEls.applyNow.disabled) return;
	if (!confirm(t("head.newSession.confirm.apply"))) return;
	agentEls.applyNow.disabled = true;
	const result = await watchApply(target);
	agentEls.applyNow.disabled = false;
	// Whatever the outcome (a timeout included), the header and the button follow the gateway's agent state (T21W-B1).
	void loadAgents();
	// Only a turn that held the rotation leaves the button to press again once the answer ends.
	showAgentStatus(applyLine(result), result === "applied" ? "ok" : "error", result === "turn_running" ? target : null);
}

function openAgents(view = "list", target = null) {
	if (!agentView.open) {
		agentView.open = true;
		agentView.returnFocus = document.activeElement;
		agentEls.el.hidden = false;
		for (const button of [agentEls.toggle, agentEls.manage]) button.setAttribute("aria-expanded", "true");
	}
	showAgentStatus("");
	void showAgentView(view, target);
	agentEls.title.focus();
}

function closeAgents() {
	if (!agentView.open) return;
	// A change made less than the quiet period ago is saved now; the request outlives the dialog. The preview is discarded.
	draftAutosave.flush();
	capabilityPreview.discard();
	agentView.open = false;
	agentView.load += 1;
	agentView.editor = null;
	agentView.skills = { status: "idle", commands: null };
	agentEls.el.hidden = true;
	agentEls.body.replaceChildren();
	for (const button of [agentEls.toggle, agentEls.manage]) button.setAttribute("aria-expanded", "false");
	const back = agentView.returnFocus;
	agentView.returnFocus = null;
	(back instanceof HTMLElement && back !== document.body && document.contains(back) ? back : agentEls.toggle).focus();
}

async function showAgentView(view, target = null, draft = null) {
	draftAutosave.flush();
	capabilityPreview.discard();
	// Improvement 592: setAgentsLocked holds the dialog on this view, so every way in (list, editor, defaults, archive) shows the locked panel.
	if (agentView.view === "locked") {
		agentView.load += 1;
		agentView.editor = null;
		agentEls.body.replaceChildren(lockedPanel(document, t));
		return;
	}
	agentView.view = view;
	for (const [name, button] of Object.entries(agentEls.nav)) button.setAttribute("aria-current", String(name === view));
	const load = ++agentView.load;
	agentEls.body.replaceChildren();
	if (view === "list") {
		renderAgentList();
		void refreshDrafts(load);
		return;
	}
	if (view === "trash") {
		await renderAgentTrash(load);
		return;
	}
	try {
		if (view === "defaults") {
			const body = await agentApi({ method: "GET", path: DEFAULTS_PATH });
			if (load !== agentView.load) return;
			agentView.editor = editorState(body, "defaults");
		} else if (target === null) {
			// The field registry rides on the defaults answer; a new agent has no detail to take it from yet.
			const defaults = await agentApi({ method: "GET", path: DEFAULTS_PATH });
			if (load !== agentView.load) return;
			// A reopened draft brings its text and id (todo 11); a fresh create screen makes a new id. defaults.md rides along as the
			// gateway parsed it (`fields`), the shared layer under the agent's own values that the can/cannot box and the rows read (todo 12 fix 2).
			agentView.editor = { ...editorState({ registry: defaults.registry, source: draft?.source, draftId: draft?.id ?? newDraftId(), defaultsFields: defaults.fields }, "new"), draftFiles: Array.isArray(draft?.files) ? draft.files : [], pendingUploads: [] };
			agentView.files = [];
			agentView.lastDaily = null;
			agentView.fileTrash = [];
			agentView.fileConfirm = null;
			// The box asks the gateway at once for the fresh or reopened text (todo 12).
			resetPreview();
			capabilityPreview.touch(agentView.editor);
			capabilityPreview.flush();
		} else {
			const detail = await agentApi({ method: "GET", path: `${AGENTS_PATH}/${encodeURIComponent(target)}` });
			const [files, trash] = await Promise.all([agentApi({ method: "GET", path: filesPath(target) }).catch(() => []), agentApi({ method: "GET", path: fileTrashPath(target) }).catch(() => [])]);
			if (load !== agentView.load) return;
			// The detail carries the parsed shared layer (`defaultsFields`) beside the merged fields, which are the gateway's evaluation of this untouched text (todo 12).
			agentView.editor = editorState(detail, "agent");
			agentView.files = fileRows(files);
			// The agent's own queue stays (a run started in an earlier visit goes on, failed rows keep their 다시 시도); only the rows
			// done by now are dropped - their files are in the list.
			agentView.uploads.set(target, uploadQueue(target).filter((row) => row.status !== "done"));
			agentView.lastDaily = typeof detail.lastDaily === "string" ? detail.lastDaily : null;
			agentView.fileTrash = fileTrashRows(trash);
			agentView.fileConfirm = null;
			resetPreview(detail.fields);
			void loadAgentRuntime(target);
		}
	} catch (error) {
		if (load === agentView.load) showAgentStatus(error.message, "error");
		return;
	}
	renderAgentEditor();
}

function renderAgentList() {
	const items = sidebarItems(state.conversations, agentState.list, agentSidebarView());
	const section = peSection(t("agents.list"), t("agents.list.note"));
	const actions = document.createElement("div");
	actions.className = "pe-actions";
	actions.append(peButton(t("side.newAgent"), () => openAgents("editor", null), "pe-new", "text-btn primary"));
	// Drafts of the create screen (todo 11): a button beside + 에이전트 opens their list.
	const drafts = agentView.drafts;
	const draftList = renderDraftList(drafts);
	draftList.hidden = true;
	if (drafts.length > 0) {
		const open = peButton(t("agents.draft.open", { count: drafts.length }), () => {
			draftList.hidden = !draftList.hidden;
			open.setAttribute("aria-expanded", String(!draftList.hidden));
		}, "pe-drafts-open");
		open.setAttribute("aria-expanded", "false");
		open.setAttribute("aria-controls", "pe-draft-list");
		actions.append(open);
	}
	const list = document.createElement("ul");
	list.className = "pe-list";
	list.id = "pe-agent-list";
	if (items.length === 0) {
		const empty = document.createElement("li");
		empty.className = "pe-empty";
		empty.textContent = EMPTY_AGENTS_LINE;
		list.append(empty);
	}
	for (const item of items) {
		const li = document.createElement("li");
		li.className = "pe-list-row";
		li.dataset.agent = item.agentId;
		const main = document.createElement("div");
		main.className = "pe-list-main";
		const name = document.createElement("div");
		name.className = "pe-list-name";
		name.append(peSpan("", item.name));
		if (item.stale) name.append(peSpan("agent-stale", t("agent.stale")));
		const sub = document.createElement("div");
		sub.className = "pe-list-sub";
		sub.textContent = item.description;
		sub.title = item.description;
		main.append(name, sub);
		const rowActions = document.createElement("div");
		rowActions.className = "pe-list-actions";
		rowActions.append(
			peButton(t("agents.openConversation"), () => {
				selectConversation(item.convId);
				closeAgents();
			}, undefined, "text-btn", "open"),
			peButton(t("common.edit"), () => openAgents("editor", item.agentId), undefined, "text-btn", "edit"),
		);
		li.append(peSpan("agent-icon", item.icon), main, rowActions);
		list.append(li);
	}
	section.append(actions, draftList, list);
	agentEls.body.replaceChildren(section);
}

/** The create screen's drafts (todo 11): name or 이름 없음, when it was saved, reopen, and discard with an in-row confirmation. */
function renderDraftList(drafts) {
	const list = document.createElement("ul");
	list.className = "pe-list pe-draft-list";
	list.id = "pe-draft-list";
	for (const draft of drafts) {
		const li = document.createElement("li");
		li.className = "pe-list-row";
		li.dataset.draft = draft.id;
		const main = document.createElement("div");
		main.className = "pe-list-main";
		const name = document.createElement("div");
		name.className = "pe-list-name";
		name.textContent = draft.name ?? t("agents.draft.unnamed");
		const sub = document.createElement("div");
		sub.className = "pe-list-sub";
		sub.textContent = draft.updatedAt ? t("agents.draft.savedAt", { time: new Date(draft.updatedAt).toLocaleString(uiLocale()) }) : "";
		main.append(name, sub);
		const confirmBox = document.createElement("div");
		confirmBox.className = "inbox-dismiss mode-cancel pe-draft-discard";
		confirmBox.hidden = true;
		const text = document.createElement("p");
		text.className = "inbox-dismiss-text";
		text.textContent = t("agents.draft.discard.confirm");
		const buttons = document.createElement("div");
		buttons.className = "pe-actions";
		buttons.append(
			peButton(t("agents.draft.discard"), () => void discardDraft(draft.id), undefined, "text-btn danger", "discard-confirm"),
			peButton(t("common.cancel"), () => { confirmBox.hidden = true; }, undefined, "text-btn", "discard-cancel"),
		);
		confirmBox.append(text, buttons);
		const rowActions = document.createElement("div");
		rowActions.className = "pe-list-actions";
		rowActions.append(
			peButton(t("agents.draft.load"), () => void openDraft(draft.id), undefined, "text-btn primary", "load"),
			peButton(t("agents.draft.discard"), () => { confirmBox.hidden = !confirmBox.hidden; }, undefined, "text-btn", "discard"),
		);
		li.append(peSpan("agent-icon", "✎"), main, rowActions, confirmBox);
		list.append(li);
	}
	return list;
}

function renderEditorRow(row) {
	const wrap = document.createElement("div");
	wrap.className = "pe-row";
	wrap.dataset.field = row.name;
	const id = `pe-field-${row.name.replaceAll(".", "-")}`;
	const label = document.createElement("label");
	label.className = "pe-label";
	label.htmlFor = id;
	label.textContent = row.label;
	if (row.help) {
		const help = document.createElement("small");
		help.textContent = row.help;
		label.append(help);
	}
	const control = document.createElement("div");
	control.className = "pe-control";
	const line = document.createElement("div");
	line.className = "pe-control-line";
	const error = document.createElement("p");
	error.className = "pe-error";
	let input;
	// A change updates the state and this row's origin tag only: redrawing the form here would replace the field the
	// user is moving to (its change fires while focus travels) and lose what they type next.
	const apply = (raw) => {
		const result = widgetValue(row, raw);
		if (result.error) {
			error.textContent = result.error;
			input.setAttribute("aria-invalid", "true");
			return;
		}
		error.textContent = "";
		input.removeAttribute("aria-invalid");
		commitEditor(setField(agentView.editor, row.name, result.value));
		refreshEditorRow(wrap, row.name);
	};
	if (row.widget === "toggle") {
		// The settings switch (role=switch, aria-checked), not a checkbox; the label's `for` names it.
		const toggle = document.createElement("div");
		toggle.className = "pe-toggle";
		input = document.createElement("button");
		input.type = "button";
		input.className = "switch";
		input.id = id;
		input.setAttribute("role", "switch");
		renderSwitch(input, row.value === true);
		toggle.append(input, peSpan("", t(row.value === true ? "common.onShort" : "common.offShort")));
		input.addEventListener("click", () => apply(input.getAttribute("aria-checked") !== "true"));
		line.append(toggle);
	} else if (row.widget === "select") {
		input = document.createElement("select");
		input.className = "pe-input pe-select";
		input.id = id;
		input.append(new Option(t(row.own ? "agents.clearOption" : "agents.inheritOption"), ""));
		for (const option of row.options ?? []) input.append(new Option(option, option));
		input.value = typeof row.value === "string" ? row.value : "";
		input.addEventListener("change", () => apply(input.value));
		line.append(input);
	} else if (row.widget === "model-select") {
		// Improvement 348: the dedicated model is one choice among the models the gateway can run now (the header's list and its
		// provider groups), never typed. The chosen option's exact provider/id pair is written in one change and the empty entry
		// removes the override in one change (web/agents.js modelSelectValue). While the list loads or failed, or came back empty,
		// this row alone is disabled, with a status line and a retry; the saved pair stays, as a disabled entry when the list
		// cannot name it (outside the list, half a pair, no list yet). The list is asked once per editor load.
		if (agentView.models.load !== agentView.load) loadModelOptions();
		const view = modelSelection(row, agentView.models.options, agentView.models.status);
		input = document.createElement("select");
		input.className = "pe-input pe-select pe-model-select";
		input.id = id;
		input.append(new Option(t(row.own ? "agents.clearOption" : "agents.inheritOption"), ""));
		if (view.current && view.current.kind !== "listed") {
			const saved = new Option(view.current.label, view.current.key);
			saved.disabled = true;
			input.append(saved);
		}
		for (const group of view.groups) {
			const optgroup = document.createElement("optgroup");
			optgroup.label = PROVIDER_LABELS[group.provider] ?? group.provider;
			for (const option of group.options) optgroup.append(new Option(option.name, option.key));
			input.append(optgroup);
		}
		input.value = view.value;
		input.disabled = view.disabled;
		input.addEventListener("change", () => {
			// The choice is resolved against the loaded list first (web/agents.js modelSelectValue): the option's exact pair, "" for
			// the empty entry, or the unknown key itself, which widgetValue refuses on the row without touching the state.
			const chosen = modelSelectValue(agentView.models.options, input.value);
			apply(chosen.error ? input.value : chosen.value ?? "");
		});
		line.append(input);
		if (view.state !== "ready" || view.current?.kind === "unavailable") {
			const status = document.createElement("p");
			status.className = "pe-skills-status";
			status.id = `${id}-status`;
			status.setAttribute("role", "status");
			status.append(peSpan("", t(view.current?.kind === "unavailable" ? "agents.model.unavailableHelp" : `agents.model.${view.state}`)));
			if (view.state !== "loading" && view.current?.kind !== "unavailable") status.append(peButton(t("agents.model.retry"), () => { loadModelOptions(); refreshModelRows(); }, `${id}-retry`), peSpan("", t("agents.model.keep")));
			input.setAttribute("aria-describedby", status.id);
			line.append(status);
		}
	} else if (row.widget === "skills") {
		// The check list is a group named by the row label, not a labelable control (todo 10).
		label.removeAttribute("for");
		label.id = `${id}-label`;
		input = renderSkillsControl(row, apply, id);
		input.setAttribute("aria-labelledby", label.id);
		line.append(input);
	} else if (row.widget === "targets") {
		label.removeAttribute("for");
		label.id = `${id}-label`;
		input = renderTargetsControl(row, apply, id);
		input.setAttribute("aria-labelledby", label.id);
		line.append(input);
	} else if (row.widget === "textarea") {
		input = document.createElement("textarea");
		input.className = "pe-textarea";
		input.id = id;
		input.rows = 2;
		input.value = Array.isArray(row.value) ? row.value.join(", ") : typeof row.value === "string" ? row.value : "";
		// Text is committed as it is typed so the draft autosave (todo 11) sees it; a number waits for change (its validation).
		input.addEventListener("input", () => apply(input.value));
		line.append(input);
	} else {
		input = document.createElement("input");
		input.className = `pe-input${row.widget === "number" ? " pe-number" : ""}`;
		input.id = id;
		input.type = row.widget === "number" ? "number" : "text";
		if (row.min !== undefined) input.min = String(row.min);
		if (row.max !== undefined) input.max = String(row.max);
		input.value = row.value === null || row.value === undefined ? "" : String(row.value);
		input.addEventListener(row.widget === "number" ? "change" : "input", () => apply(input.value));
		line.append(input);
	}
	if (row.required) input.required = true;
	const origin = peSpan(`pe-origin ${row.origin}`, row.originLabel);
	origin.title = t("agents.origin.tip", { origin: row.originLabel });
	line.append(origin);
	if (row.clearable) line.append(peClearButton(wrap, row.name, id));
	if (row.unparsed) {
		const note = peSpan("pe-origin pe-unparsed", t("agents.unparsed"));
		note.title = t("agents.unparsed.tip");
		line.append(note);
	}
	control.append(line, error);
	wrap.append(label, control);
	return wrap;
}

/** The installed skill commands for the check list (todo 10), fetched once per open dialog; a failure keeps the saved values. */
function loadSkillCommands() {
	if (agentView.skills.status === "loading") return;
	agentView.skills = { status: "loading", commands: null };
	agentApi({ method: "GET", path: "/api/commands?conv=main" })
		.then((list) => { agentView.skills = { status: "ready", commands: Array.isArray(list) ? list : [] }; })
		.catch(() => { agentView.skills = { status: "failed", commands: null }; })
		.finally(() => refreshSkillRows());
}

/** The open editor's skills row drawn again from the loaded (or failed) list; the editor state is untouched. */
function refreshSkillRows() {
	if (!agentView.open || !agentView.editor) return;
	for (const wrap of document.querySelectorAll('#pe-form .pe-row[data-field="skills"]')) {
		const row = editorRows(agentView.editor).find((r) => r.kind === "field" && r.name === "skills");
		if (row) wrap.replaceWith(renderEditorRow(row));
	}
}

/**
 * The models the gateway can run now, for the open editor's model row (improvement 348): GET /api/model, the list and
 * provider groups the header's selector shows, asked once per editor load. The answer lands only while the load that asked
 * is still the open one (agentView.load): an editor opened meanwhile asks for its own list and a late answer, success or
 * failure, is dropped, so it can neither redraw nor touch the new editor. A failed list disables the row alone; the saved
 * pair and every other field stay as they are.
 */
function loadModelOptions() {
	const load = agentView.load;
	agentView.models = { status: "loading", options: null, load };
	agentApi({ method: "GET", path: "/api/model" }).then(
		(body) => { if (load === agentView.load) agentView.models = { status: "ready", options: Array.isArray(body?.options) ? body.options : [], load }; },
		() => { if (load === agentView.load) agentView.models = { status: "failed", options: null, load }; },
	).finally(() => { if (load === agentView.load) refreshModelRows(); });
}

/** The open editor's model row drawn again from the loaded (or failed) list; the editor state is untouched. */
function refreshModelRows() {
	if (!agentView.open || !agentView.editor) return;
	for (const wrap of document.querySelectorAll('#pe-form .pe-row[data-field="model"]')) {
		const row = editorRows(agentView.editor).find((r) => r.kind === "field" && r.name === "model");
		if (row) wrap.replaceWith(renderEditorRow(row));
	}
}

/**
 * The directional targets check list (agent-collaboration-292 C-10): every other agent the gateway lists, one checkbox
 * each, never this agent itself; a saved id the list no longer carries (a deleted agent) stays checked with a 없음 tag so
 * the owner can uncheck it. The gateway refuses new requests to it either way.
 */
function renderTargetsControl(row, apply, id) {
	const box = document.createElement("div");
	box.className = "pe-skills pe-targets";
	box.id = id;
	box.setAttribute("role", "group");
	const selfId = agentView.editor?.kind === "agent" ? agentView.editor.id : null;
	const { loaded, options } = targetOptions(agentState.loaded ? agentState.list : null, selfId, row.value);
	if (!loaded) {
		const line = document.createElement("p");
		line.className = "pe-skills-status";
		line.setAttribute("role", "status");
		line.textContent = t("agents.targets.loading");
		box.append(line);
	}
	const list = document.createElement("div");
	list.className = "pe-skill-list";
	if (loaded && options.length === 0) {
		const empty = document.createElement("p");
		empty.className = "pe-skills-empty";
		empty.textContent = t("agents.targets.none");
		list.append(empty);
	}
	const checked = new Set(options.filter((option) => option.checked).map((option) => option.id));
	for (const option of options) {
		const item = document.createElement("label");
		item.className = `pe-skill pe-target${option.missing ? " missing" : ""}`;
		item.dataset.agentId = option.id;
		const input = document.createElement("input");
		input.type = "checkbox";
		input.value = option.id;
		input.checked = option.checked;
		input.disabled = !loaded;
		input.addEventListener("change", () => {
			if (input.checked) checked.add(option.id);
			else checked.delete(option.id);
			apply(options.filter((candidate) => checked.has(candidate.id)).map((candidate) => candidate.id));
		});
		item.append(input, peSpan("pe-target-name", option.name));
		if (option.missing) {
			const tag = peSpan("pe-skill-missing", t("agents.targets.missing"));
			// Not a kept-tip spot (web/tooltip.js, bug 161): the explanation becomes the tag's aria-description.
			tag.title = t("agents.targets.missing.tip");
			item.append(tag);
		} else item.append(peSpan("pe-skill-desc", option.id));
		list.append(item);
	}
	box.append(list);
	return box;
}

/** The open editor's targets row drawn again after the agent list changed (a load, a rename, a delete); the editor state is untouched. */
function refreshTargetRows() {
	if (!agentView.open || !agentView.editor) return;
	for (const wrap of document.querySelectorAll('#pe-form .pe-row[data-field="collaboration.targets"]')) {
		const row = editorRows(agentView.editor).find((r) => r.kind === "field" && r.name === "collaboration.targets");
		if (row) wrap.replaceWith(renderEditorRow(row));
	}
}

/**
 * The allowed-skills check list (agent-ux todo 10): the installed skills from GET /api/commands?conv=main, one checkbox
 * each (its description as the tooltip); a saved name that is not installed stays checked at the top with a tag; a
 * search box appears over ten rows. While the list loads or could not be loaded, the saved names are shown read-only
 * with a retry button, and saving keeps the value either way.
 */
function renderSkillsControl(row, apply, id) {
	const box = document.createElement("div");
	box.className = "pe-skills";
	box.id = id;
	box.setAttribute("role", "group");
	if (agentView.skills.status === "idle") loadSkillCommands();
	const { status } = agentView.skills;
	const { loaded, options } = skillOptions(agentView.skills.commands, row.value);
	if (!loaded) {
		const line = document.createElement("p");
		line.className = "pe-skills-status";
		line.setAttribute("role", "status");
		line.append(peSpan("", t(status === "failed" ? "agents.skills.loadFailed" : "agents.skills.loading")));
		if (status === "failed") line.append(peButton(t("agents.skills.retry"), () => loadSkillCommands(), `${id}-retry`), peSpan("", t("agents.skills.keep")));
		box.append(line);
	}
	const list = document.createElement("div");
	list.className = "pe-skill-list";
	const noMatch = document.createElement("p");
	noMatch.className = "pe-skills-empty";
	noMatch.textContent = t(loaded && options.length === 0 ? "agents.skills.none" : "agents.skills.noMatch");
	noMatch.hidden = !(loaded && options.length === 0);
	if (loaded && options.length > 10) {
		const search = document.createElement("input");
		search.type = "search";
		search.className = "pe-input pe-skill-search";
		search.id = `${id}-search`;
		search.placeholder = t("agents.skills.search");
		search.setAttribute("aria-label", t("agents.skills.search"));
		search.addEventListener("input", () => {
			const query = search.value.trim().toLowerCase();
			let shownRows = 0;
			for (const item of list.querySelectorAll(".pe-skill")) {
				const hit = !query || item.dataset.name.includes(query);
				item.hidden = !hit;
				if (hit) shownRows += 1;
			}
			noMatch.hidden = shownRows > 0;
		});
		box.append(search);
	}
	const checked = new Set(options.filter((option) => option.checked).map((option) => option.name));
	for (const option of options) {
		const item = document.createElement("label");
		item.className = `pe-skill${option.installed === false ? " missing" : ""}`;
		item.dataset.name = option.name.toLowerCase();
		const input = document.createElement("input");
		input.type = "checkbox";
		input.value = option.name;
		input.checked = option.checked;
		input.disabled = !loaded;
		input.addEventListener("change", () => {
			if (input.checked) checked.add(option.name);
			else checked.delete(option.name);
			apply(options.filter((candidate) => checked.has(candidate.name)).map((candidate) => candidate.name));
		});
		item.append(input, peSpan("pe-skill-name", option.name));
		if (option.installed === false) {
			const tag = peSpan("pe-skill-missing", t("agents.skills.notInstalled"));
			tag.setAttribute("data-tip-keep", "");
			tag.setAttribute("data-tip", t("agents.skills.notInstalled.tip"));
			item.append(tag);
		}
		if (option.description) {
			// The full description is the row's page tooltip (web/tooltip.js); the line shows it clipped.
			item.setAttribute("data-tip-keep", "");
			item.setAttribute("data-tip", option.description);
			item.append(peSpan("pe-skill-desc", option.description));
		}
		list.append(item);
	}
	list.append(noMatch);
	box.append(list);
	return box;
}

/**
 * A prohibited field (agent-ux todo 8): its label, a switch that stays off and cannot be turned on, and the reason as
 * visible text the switch is described by. Prohibited rows that share one reason share one paragraph: [helpId] names
 * it and [drawHelp] says whether this row draws it (the last row of the run does). Nothing here touches the editor state,
 * so the saved source never carries a value for the field.
 */
function renderForbiddenRow(row, helpId, drawHelp) {
	const wrap = document.createElement("div");
	wrap.className = "pe-row pe-forbidden";
	wrap.dataset.field = row.name;
	const id = `pe-field-${row.name.replaceAll(".", "-")}`;
	const label = document.createElement("label");
	label.className = "pe-label";
	label.htmlFor = id;
	label.textContent = row.label;
	const control = document.createElement("div");
	control.className = "pe-control";
	const line = document.createElement("div");
	line.className = "pe-control-line";
	const holder = document.createElement("div");
	holder.className = "pe-toggle";
	const toggle = document.createElement("button");
	toggle.type = "button";
	toggle.className = "switch";
	toggle.id = id;
	toggle.setAttribute("role", "switch");
	toggle.setAttribute("aria-checked", "false");
	toggle.setAttribute("aria-disabled", "true");
	toggle.disabled = true;
	toggle.setAttribute("aria-describedby", helpId);
	holder.append(toggle, peSpan("", t("common.offShort")));
	line.append(holder);
	control.append(line);
	if (drawHelp) {
		const help = document.createElement("p");
		help.className = "pe-help";
		help.id = helpId;
		help.textContent = row.help;
		control.append(help);
	}
	wrap.append(label, control);
	return wrap;
}

function peClearButton(wrap, name, id) {
	const clear = peButton(t("agents.clearOverride"), () => {
		commitEditor(clearField(agentView.editor, name));
		const row = editorRows(agentView.editor).find((r) => r.kind === "field" && r.name === name);
		// A switch stays in the page and takes the value it falls back to, so it slides there (web/DESIGN.md 6); any other field is drawn anew.
		if (row?.widget === "toggle") refreshEditorRow(wrap, name);
		else if (row) wrap.replaceWith(renderEditorRow(row));
	}, `${id}-clear`, "pe-clear");
	clear.title = t("agents.clearOverride.tip");
	return clear;
}

function refreshEditorRow(wrap, name) {
	const row = editorRows(agentView.editor).find((r) => r.kind === "field" && r.name === name);
	if (!row) return;
	const origin = wrap.querySelector(".pe-origin:not(.pe-unparsed)");
	if (origin) {
		origin.className = `pe-origin ${row.origin}`;
		origin.textContent = row.originLabel;
		origin.title = t("agents.origin.tip", { origin: row.originLabel });
	}
	wrap.querySelector(".pe-unparsed")?.remove();
	const clear = wrap.querySelector(".pe-clear");
	if (row.clearable && !clear && origin) origin.after(peClearButton(wrap, name, `pe-field-${name.replaceAll(".", "-")}`));
	else if (!row.clearable && clear) clear.remove();
	const toggleSwitch = wrap.querySelector(".pe-toggle .switch");
	if (toggleSwitch) renderSwitch(toggleSwitch, row.value === true);
	const toggleText = wrap.querySelector(".pe-toggle span");
	if (toggleText) toggleText.textContent = t(row.value === true ? "common.onShort" : "common.offShort");
	const select = wrap.querySelector("select.pe-select");
	if (select?.options[0]) select.options[0].textContent = t(row.own ? "agents.clearOption" : "agents.inheritOption");
}

/**
 * The how-to-write box above the role instructions (agent-ux todo 9): a native disclosure with the four headings the body
 * should cover (web/agents.js roleGuideItems), open while creating an agent and folded in an existing agent's editor.
 */
function renderRoleGuide(open) {
	const guide = document.createElement("details");
	guide.className = "pe-guide";
	guide.id = "pe-role-guide";
	guide.open = open;
	const summary = document.createElement("summary");
	summary.textContent = t("agents.roleGuide.title");
	const list = document.createElement("ul");
	for (const item of roleGuideItems()) {
		const li = document.createElement("li");
		li.dataset.item = item.key;
		const label = document.createElement("b");
		label.textContent = item.label;
		li.append(label, `: ${item.text}`);
		list.append(li);
	}
	guide.append(summary, list);
	return guide;
}

/**
 * The knowledge file section (agent-ux todo 15): three blocks, each headed by its name and its knowledge/ path - 올린 자료
 * (the upload zone and the source/ files), 결과물 (outputs/) and 기록 (MEMORY.md and notes/, read-only, with the newest daily
 * note date). Uploads apply at once; the note says so.
 */
function renderAgentFiles(id) {
	const section = peSection(t("agents.files"), t("agents.files.note"));
	const areas = fileAreas(agentView.files);
	const blocks = document.createElement("div");
	blocks.className = "pe-areas";
	blocks.id = "pe-files";
	const source = renderFileArea("source", "knowledge/source/", areas.source, id);
	source.insertBefore(renderUploadZone({ id: "pe-source-upload", label: t("agents.sourceFile.label"), rows: uploadQueue(id), onFiles: (files) => void uploadAgentSources(id, files), onRetry: (key) => retryAgentUpload(id, key) }), source.lastElementChild);
	const notes = renderFileArea("notes", "notes/, MEMORY.md", areas.notes, id);
	const daily = document.createElement("p");
	daily.className = "pe-last-daily";
	daily.id = "pe-last-daily";
	daily.append(peSpan("", lastDailyLine(agentView.lastDaily)), infoTipButton(t("agents.lastDaily.tip")));
	notes.append(daily);
	blocks.append(source, renderFileArea("outputs", "knowledge/outputs/", areas.outputs, id), notes);
	section.append(blocks, renderFileTrash(id, agentView.fileTrash));
	return section;
}

/**
 * The create screen's 올린 자료 block (agent-ux todo 18): the same zone, but the picked files wait in the browser as queued
 * rows (만들기 뒤 올립니다) until the create request answered; only their names and sizes go to the draft.
 */
function renderNewAgentFiles() {
	const section = peSection(t("agents.area.source"), t("agents.newFiles.note"));
	section.append(renderUploadZone({ id: "pe-new-upload", label: t("agents.sourceFile.label"), rows: agentView.editor?.pendingUploads ?? [], onFiles: queueNewAgentFiles }));
	return section;
}

/** The picked files join the create screen's own queue, on its editor state, and the draft autosave gets that state (todo 18 fix). */
function queueNewAgentFiles(files) {
	const editor = agentView.editor;
	if (editor?.kind !== "new") return;
	agentView.editor = { ...editor, pendingUploads: [...(editor.pendingUploads ?? []), ...queuedUploadRows(files)] };
	redrawUploadRows("pe-new-upload", agentView.editor.pendingUploads, null);
	if (agentView.editor.draftId) draftAutosave.touch(agentView.editor);
}

/** The file section drawn again in place after a file action (the rest of the form, and what is typed in it, stays). */
function redrawAgentFiles(id) {
	document.getElementById("pe-files")?.closest(".pe-section")?.replaceWith(renderAgentFiles(id));
}

/** The file list and the deleted files read again after an action (todo 16); a failure keeps the lists as they were. */
async function refreshKnowledge(id) {
	const [files, trash] = await Promise.all([agentApi({ method: "GET", path: filesPath(id) }), agentApi({ method: "GET", path: fileTrashPath(id) })]);
	if (agentView.editor?.id !== id) return;
	agentView.files = fileRows(files);
	agentView.fileTrash = fileTrashRows(trash);
}

/** After that agent's turn ended (todo 17): the lists and the last daily note date are read again and the section redrawn; a failure leaves it as it was. */
async function refreshKnowledgeAfterTurn(id) {
	try {
		const detail = await agentApi({ method: "GET", path: `${AGENTS_PATH}/${encodeURIComponent(id)}` });
		await refreshKnowledge(id);
		if (agentView.editor?.id !== id) return;
		agentView.lastDaily = typeof detail.lastDaily === "string" ? detail.lastDaily : null;
		redrawAgentFiles(id);
	} catch (error) {
		console.warn("agent files refresh:", error);
	}
}

/**
 * 내려받기 (todo 17): the file is fetched first so a refusal (a file deleted meanwhile, 404) becomes a sentence and a fresh
 * list instead of a saved error body; a good answer is saved through a blob link with the file's own name.
 */
async function downloadKnowledgeFile(id, file) {
	let res;
	try {
		res = await fetch(downloadPath(id, file.path));
	} catch (error) {
		showAgentStatus(t("agents.file.download.failed", { name: file.name, reason: error instanceof Error ? error.message : String(error) }), "error");
		return;
	}
	if (!res.ok) {
		const body = await res.json().catch(() => null);
		showAgentStatus(t("agents.file.download.failed", { name: file.name, reason: errorLine(body, res.status) }), "error");
		await refreshKnowledge(id).catch(() => {});
		if (agentView.editor?.id === id) redrawAgentFiles(id);
		return;
	}
	const url = URL.createObjectURL(await res.blob());
	const link = document.createElement("a");
	link.href = url;
	link.download = file.name;
	document.body.append(link);
	link.click();
	link.remove();
	URL.revokeObjectURL(url);
}

function trashIcon() {
	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	svg.setAttribute("viewBox", "0 0 16 16");
	svg.setAttribute("width", "13");
	svg.setAttribute("height", "13");
	svg.setAttribute("aria-hidden", "true");
	const glyph = document.createElementNS("http://www.w3.org/2000/svg", "path");
	glyph.setAttribute("fill", "currentColor");
	glyph.setAttribute("d", "M6 1h4l1 1.5h3V5H2V2.5h3L6 1zM3 6h10l-1 9H4L3 6z");
	svg.append(glyph);
	return svg;
}

/**
 * One block of the file section: the area's name, its path as a code tag, the info tooltip with the detail, and its rows. A
 * source/ or outputs/ file carries a 삭제 button (todo 16); pressing it opens the confirmation under that row.
 */
function renderFileArea(area, path, rows, id) {
	const block = document.createElement("div");
	block.className = `pe-area pe-area-${area}`;
	block.id = `pe-area-${area}`;
	const head = document.createElement("div");
	head.className = "pe-area-head";
	const code = document.createElement("code");
	code.className = "pe-area-path";
	code.textContent = path;
	head.append(peSpan("pe-area-title", t(`agents.area.${area}`)), code, infoTipButton(t(`agents.area.${area}.tip`)));
	const list = document.createElement("ul");
	list.className = "pe-files";
	list.id = `pe-files-${area}`;
	if (rows.length === 0) {
		const empty = document.createElement("li");
		empty.className = "pe-empty";
		// An empty 결과물 block says how results get there (todo 17).
		empty.textContent = area === "outputs" ? t("agents.outputs.empty") : t("agents.files.none");
		list.append(empty);
	}
	for (const file of rows) {
		const li = document.createElement("li");
		li.className = "pe-file";
		li.dataset.path = file.path;
		const name = peSpan(`pe-file-name ${file.type}`, `${"\u00a0\u00a0".repeat(file.depth)}${file.type === "directory" ? `${file.name}/` : file.name}`);
		name.title = file.path;
		li.append(name);
		const originTag = fileOriginLabel(file);
		if (originTag) {
			const tag = peSpan(`pe-file-origin ${originTag.origin}`, originTag.text);
			// Not a kept-tip spot (web/tooltip.js, bug 161): the explanation becomes the tag's aria-description.
			tag.title = originTag.tip;
			li.append(tag);
		}
		const modified = modifiedLabel(file.modifiedAt, uiLocale());
		if (modified) li.append(peSpan("pe-file-time", modified));
		li.append(peSpan("pe-file-size", file.label));
		if (downloadable(file)) {
			const link = document.createElement("a");
			link.className = "text-btn pe-file-download";
			link.href = downloadPath(id, file.path);
			link.download = file.name;
			link.textContent = t("agents.file.download");
			link.dataset.act = "download-file";
			link.setAttribute("aria-label", t("agents.file.download.label", { name: file.name }));
			link.addEventListener("click", (ev) => {
				ev.preventDefault();
				void downloadKnowledgeFile(id, file);
			});
			li.append(link);
		}
		if (deletableFile(file)) {
			const remove = peButton(t("agents.file.delete"), () => {
				agentView.fileConfirm = agentView.fileConfirm === file.path ? null : file.path;
				redrawAgentFiles(id);
				document.querySelector(`.pe-file-confirm [data-act="${agentView.fileConfirm === null ? "delete-file" : "keep-file"}"]`)?.focus();
			}, null, "text-btn danger pe-file-delete", "delete-file-open");
			remove.prepend(trashIcon());
			remove.setAttribute("aria-label", t("agents.file.delete.label", { name: file.name }));
			remove.setAttribute("aria-expanded", String(agentView.fileConfirm === file.path));
			li.append(remove);
		}
		list.append(li);
		if (agentView.fileConfirm === file.path) list.append(renderFileConfirm(id, file));
	}
	block.append(head, list);
	return block;
}

/** The in-row confirmation under a file (the inbox-dismiss box the agent delete uses): what the archive means, then 삭제 or 취소. */
function renderFileConfirm(id, file) {
	const li = document.createElement("li");
	li.className = "pe-file-confirm-row";
	const box = document.createElement("div");
	box.className = "inbox-dismiss mode-cancel pe-file-confirm";
	box.dataset.path = file.path;
	const text = document.createElement("p");
	text.className = "inbox-dismiss-text";
	text.textContent = fileDeleteText(file);
	const buttons = document.createElement("div");
	buttons.className = "pe-actions";
	const confirm = peButton(t("agents.file.delete"), () => void deleteKnowledgeFile(id, file.path), null, "text-btn danger", "delete-file");
	confirm.setAttribute("aria-label", t("agents.file.delete.label", { name: file.name }));
	const keep = peButton(t("common.cancel"), () => {
		agentView.fileConfirm = null;
		redrawAgentFiles(id);
		document.querySelector(`.pe-file[data-path="${CSS.escape(file.path)}"] .pe-file-delete`)?.focus();
	}, null, "text-btn", "keep-file");
	buttons.append(confirm, keep);
	box.append(text, buttons);
	li.append(box);
	return li;
}

/** The 삭제한 파일 disclosure under the blocks: the archived files of this agent with 되살리기, and what happens after 30 days. */
function renderFileTrash(id, rows) {
	const details = document.createElement("details");
	details.className = "pe-guide pe-file-trash";
	details.id = "pe-file-trash";
	details.open = agentView.fileTrashOpen;
	details.addEventListener("toggle", () => { agentView.fileTrashOpen = details.open; });
	const summary = document.createElement("summary");
	summary.textContent = fileTrashLabel(rows.length);
	const note = document.createElement("p");
	note.className = "pe-note";
	note.textContent = t("agents.files.trash.note");
	const list = document.createElement("ul");
	list.className = "pe-files pe-file-trash-list";
	list.id = "pe-file-trash-list";
	if (rows.length === 0) {
		const empty = document.createElement("li");
		empty.className = "pe-empty";
		empty.textContent = t("agents.files.trash.empty");
		list.append(empty);
	}
	for (const row of rows) {
		const li = document.createElement("li");
		li.className = "pe-file pe-file-trash-row";
		li.dataset.entry = row.entry;
		const name = peSpan("pe-file-name", row.path);
		name.title = row.path;
		const when = peSpan("pe-file-size", row.deletedAt ? `${row.label}${t("agents.deletedAt", { time: new Date(row.deletedAt).toLocaleString(uiLocale()) })}` : row.label);
		const restore = peButton(t("agents.file.restore"), () => void restoreKnowledgeFile(id, row.entry), null, "text-btn", "restore-file");
		restore.setAttribute("aria-label", t("agents.file.restore.label", { name: row.name }));
		li.append(name, when, restore);
		list.append(li);
	}
	details.append(summary, note, list);
	return details;
}

/** POST files/delete (todo 2): the file moves to this agent's archive; both lists are read again and the line says how to get it back. */
async function deleteKnowledgeFile(id, path) {
	const name = path.slice(path.lastIndexOf("/") + 1);
	for (const button of document.querySelectorAll(".pe-file-confirm .text-btn")) button.disabled = true;
	try {
		await agentApi(fileDeleteRequest(id, path));
		agentView.fileConfirm = null;
		await refreshKnowledge(id);
		showAgentStatus(t("agents.file.deleted", { name }), "ok");
	} catch (error) {
		showAgentStatus(error.message, "error");
	}
	if (agentView.editor?.id === id) redrawAgentFiles(id);
}

/** POST files/trash/<entry>/restore (todo 2): the file returns to its folder (under a new name when the old one is taken again). */
async function restoreKnowledgeFile(id, entry) {
	for (const button of document.querySelectorAll(".pe-file-trash-row .text-btn")) button.disabled = true;
	try {
		const result = await agentApi(fileRestoreRequest(id, entry));
		await refreshKnowledge(id);
		showAgentStatus(t("agents.file.restored", { path: typeof result?.path === "string" ? result.path : entry }), "ok");
	} catch (error) {
		showAgentStatus(error.message, "error");
	}
	if (agentView.editor?.id === id) redrawAgentFiles(id);
}

/**
 * The upload component (agent-ux todo 14): a dashed drop zone with the styled 파일 고르기 button over a hidden `multiple`
 * file input (the browser's own control is never shown), a drag highlight, and one progress row per queued file (name,
 * size, bar, state word with its icon, 다시 시도 on a refused upload). The caller keeps the queue (web/agents.js uploadRows)
 * and gets the picked FileList in onFiles and a failed row's key in onRetry.
 */
function renderUploadZone({ id, label, onFiles, onRetry = null, rows = [], multiple = true }) {
	const zone = document.createElement("div");
	zone.className = "pe-upload-zone";
	zone.id = id;
	const input = document.createElement("input");
	input.type = "file";
	input.multiple = multiple;
	input.hidden = true;
	input.id = `${id}-input`;
	input.setAttribute("aria-label", label);
	input.addEventListener("change", () => {
		if (input.files?.length) onFiles(input.files);
		input.value = "";
	});
	const prompt = document.createElement("div");
	prompt.className = "pe-upload-prompt";
	const pick = peButton(t("agents.upload.pick"), () => input.click(), `${id}-pick`, "text-btn pe-upload-pick");
	pick.setAttribute("data-tip-keep", "");
	pick.setAttribute("data-tip", t("agents.upload.pick.tip", { max: formatBytes(UPLOAD_MAX_BYTES) }));
	prompt.append(peSpan("pe-upload-hint", t("agents.upload.drop")), pick);
	zone.append(input, prompt);
	// Files dragged over the zone: the chat and the memo accept a drop the same way (dragover preventDefault, then drop);
	// the zone also shows it. The depth counter keeps the highlight while the pointer crosses the zone's children.
	const draggingFiles = (ev) => [...(ev.dataTransfer?.types ?? [])].includes("Files");
	let depth = 0;
	zone.addEventListener("dragenter", (ev) => {
		if (!draggingFiles(ev)) return;
		ev.preventDefault();
		depth += 1;
		zone.classList.toggle("dragging", true);
	});
	zone.addEventListener("dragover", (ev) => {
		if (!draggingFiles(ev)) return;
		ev.preventDefault();
		zone.classList.toggle("dragging", true);
	});
	zone.addEventListener("dragleave", () => {
		depth = Math.max(0, depth - 1);
		if (depth === 0) zone.classList.toggle("dragging", false);
	});
	zone.addEventListener("drop", (ev) => {
		if (!ev.dataTransfer?.files?.length) return;
		ev.preventDefault();
		depth = 0;
		zone.classList.toggle("dragging", false);
		onFiles(ev.dataTransfer.files);
	});
	zone.append(renderUploadRows(id, rows, onRetry));
	return zone;
}

/** The queue rows of one zone: drawn by renderUploadZone and replaced in place while an upload runs (the form is not rebuilt). */
function renderUploadRows(zoneId, rows, onRetry) {
	const list = document.createElement("ul");
	list.className = "pe-upload-rows";
	list.id = `${zoneId}-rows`;
	list.setAttribute("aria-label", t("agents.upload.rows.label"));
	list.hidden = rows.length === 0;
	for (const row of rows) {
		const li = document.createElement("li");
		li.className = `pe-upload-row ${row.status}`;
		li.dataset.key = row.key;
		const head = document.createElement("div");
		head.className = "pe-upload-head";
		const name = peSpan("pe-file-name", row.name);
		name.title = row.name;
		const state = peSpan(`pe-upload-state ${row.status}`, uploadStateLine(row));
		state.setAttribute("role", "status");
		head.append(name, peSpan("pe-file-size", formatBytes(row.size)), state);
		// 다시 시도 only where a new request could succeed: a file the web itself refused stays failed (retryUpload says so).
		if (onRetry && row.status === "failed" && retryUpload([row], row.key)[0].status === "waiting") {
			const retry = peButton(t("agents.upload.retry"), () => onRetry(row.key), null, "text-btn pe-upload-retry", "retry");
			retry.setAttribute("aria-label", t("agents.upload.retry.label", { name: row.name }));
			head.append(retry);
		}
		const bar = document.createElement("div");
		bar.className = "pe-upload-bar";
		bar.setAttribute("role", "progressbar");
		bar.setAttribute("aria-label", t("agents.upload.progress.label", { name: row.name }));
		bar.setAttribute("aria-valuemin", "0");
		bar.setAttribute("aria-valuemax", "100");
		bar.setAttribute("aria-valuenow", String(Math.round(row.progress * 100)));
		const fill = document.createElement("div");
		fill.className = "pe-upload-fill";
		fill.style.width = `${Math.round(row.progress * 100)}%`;
		bar.append(fill);
		li.append(head, bar);
		list.append(li);
	}
	return list;
}

/** One zone's rows redrawn from the queue; nothing happens when the zone is not on the page any more. */
function redrawUploadRows(zoneId, rows, onRetry) {
	document.getElementById(`${zoneId}-rows`)?.replaceWith(renderUploadRows(zoneId, rows, onRetry));
}

/**
 * POST one file as multipart through XMLHttpRequest (fetch cannot report upload progress). Resolves the gateway's JSON
 * answer; a refusal rejects like agentApi (the UI line as the message, `code` and `status` on the error), a request that
 * never got an answer with `network: true`.
 */
function uploadWithProgress(path, file, onProgress) {
	return new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open("POST", path);
		xhr.responseType = "json";
		xhr.upload.onprogress = (ev) => {
			if (ev.lengthComputable && ev.total > 0) onProgress(ev.loaded / ev.total);
		};
		xhr.onload = () => {
			const body = xhr.response;
			if (xhr.status >= 200 && xhr.status < 300) resolve(body);
			else reject(Object.assign(new Error(errorLine(body, xhr.status)), { code: typeof body?.error === "string" ? body.error : null, field: null, status: xhr.status, network: false }));
		};
		xhr.onerror = () => reject(Object.assign(new Error(t("agents.upload.network")), { code: null, field: null, status: 0, network: true }));
		xhr.onabort = xhr.onerror;
		const form = new FormData();
		form.append("file", file, file.name);
		xhr.send(form);
	});
}

/**
 * The 도구 권한 section of an agent's editor (294 C8/C10): one agent at a time, its loaded page
 * (GET /api/agents/:id/tool-permissions), the grants busy with a request, the open scope drafts and the revoke-all
 * confirmation. Drafts survive a reload; a conflict shows the current content beside the draft.
 */
const agentToolView = { agentId: null, status: "idle", page: null, note: null, busy: new Set(), editing: new Map(), confirmAll: false, seq: 0, search: freshToolSearch() };

/** The permission search of the open agent: its query, the loaded catalog (GET .../tool-permissions/catalog) and the adds in flight. */
function freshToolSearch() {
	return { query: "", status: "idle", catalog: null, note: null, adding: new Set() };
}

/**
 * The section drawn again in its place. The section, its list and the rows of the grants stay in the page, so the switch of a
 * grant slides off when the grant is revoked (web/DESIGN.md 6); everything else is built anew.
 */
function refreshToolPermissions() {
	const section = document.getElementById("pe-tools");
	if (agentToolView.agentId && section) drawToolPermissions(section, agentToolView.agentId);
}

function renderToolPermissions(agentId) {
	const view = agentToolView;
	if (view.agentId !== agentId) {
		Object.assign(view, { agentId, status: "loading", page: null, note: null, busy: new Set(), editing: new Map(), confirmAll: false, search: freshToolSearch() });
		void loadToolPermissions(agentId, { force: false });
	}
	const section = peSection(t("agents.tool.title"), t("agents.tool.note"));
	section.id = "pe-tools";
	section.classList.add("pe-tools");
	drawToolPermissions(section, agentId);
	return section;
}

/** Draws what the section shows under its title and its note: those two stand first and stay. */
function drawToolPermissions(section, agentId) {
	const view = agentToolView;
	section.setAttribute("aria-busy", String(view.status === "loading"));
	const status = make("p", `pe-tool-status${view.note?.error ? " error" : ""}`,
		view.status === "loading" ? t("agents.tool.loading") : view.status === "unsupported" ? t("agents.tool.unsupported") : view.note?.text ?? "");
	status.setAttribute("role", "status");
	const [title, note] = section.children;
	const parts = [title, note, status];
	if (view.status === "failed") parts.push(peButton(t("agents.tool.retry"), () => void loadToolPermissions(agentId, { force: true }), null, "text-btn pe-tool-retry"));
	const page = view.page;
	if (!page) return keep(section, parts);
	parts.push(make("p", "pe-note pe-tool-summary", accessSummary(page.policy)), make("p", "pe-note pe-tool-applied", applicationLine(page)));
	if (page.policy?.accessState === "blocked") {
		// After revoke-all: the gateway refuses every agent request (agent_access_blocked), so the way back is the owner's own add below; nothing is sent by itself.
		const help = make("p", "pe-note pe-tool-pending pe-tool-blocked", t("agents.tool.blocked.help"));
		help.append(peButton(t("agents.tool.blocked.search"), () => focusToolSearch(), null, "link-btn"));
		parts.push(help);
	}
	const pending = Array.isArray(page.pending) ? page.pending.length : 0;
	if (pending > 0) {
		const line = make("p", "pe-note pe-tool-pending", t("agents.tool.pending", { count: pending }));
		line.append(peButton(t("agents.tool.openInbox"), () => openInbox(), null, "link-btn"));
		parts.push(line);
	}
	const rows = toolGrantRows(page, { toolName, operationLabel, scopeText });
	// While access is blocked the recovery line above says how tools come back; the agent cannot ask, so the empty-list hint is left out.
	if (rows.length === 0) {
		if (page.policy?.accessState !== "blocked") parts.push(make("p", "pe-empty", t("agents.tool.empty")));
	}
	else {
		const list = section.querySelector(".pe-tool-list") ?? make("ul", "pe-list pe-tool-list");
		const shown = new Map([...list.children].map((li) => [li.dataset.grant, li]));
		keep(list, rows.map((row) => renderToolGrantRow(agentId, row, page, shown.get(row.id))));
		parts.push(list);
	}
	parts.push(renderToolSearch(agentId));
	const all = make("div", "pe-tool-all");
	const revokeAll = peButton(t("agents.tool.revokeAll"), () => {
		view.confirmAll = true;
		refreshToolPermissions();
		document.getElementById("pe-tools")?.querySelector(".pe-tool-all-confirm .text-btn")?.focus();
	}, "pe-tool-revoke-all", "text-btn danger");
	// Revoke-all needs open access only: an agent with no grant, or with pending requests only, can be blocked too.
	revokeAll.disabled = view.status !== "ready" || !revokeAllAvailable(page) || view.busy.has("all");
	all.append(revokeAll);
	if (view.confirmAll && !revokeAll.disabled) {
		const confirm = make("div", "inbox-dismiss mode-cancel pe-tool-all-confirm");
		confirm.append(make("p", "inbox-dismiss-text", t("agents.tool.all.confirm")));
		const actions = make("div", "pe-actions");
		actions.append(
			peButton(t("agents.tool.all.keep"), () => {
				view.confirmAll = false;
				refreshToolPermissions();
			}, null, "text-btn"),
			peButton(t("agents.tool.all.go"), () => void revokeAllGrants(agentId), null, "text-btn danger"),
		);
		confirm.append(actions);
		all.append(confirm);
	}
	parts.push(all);
	keep(section, parts);
}

/**
 * One grant: tool, state chip, operations and target, the original confirmation, the role=switch (off = revoke at once) and the row
 * actions. `li` is the row the grant has on the page, when it has one: the row, the holder of its switch and the switch stay, so
 * the switch slides to a new value, and the rest of the row is built anew.
 */
function renderToolGrantRow(agentId, row, page, li = make("li", "pe-list-row pe-tool-row")) {
	const view = agentToolView;
	const grant = page.items.find((item) => item.id === row.id);
	const busy = view.busy.has(row.id);
	const off = row.state === "revoked" || row.state === "blocked";
	li.dataset.grant = row.id;
	li.setAttribute("aria-busy", String(busy));
	const main = make("div", "pe-list-main pe-tool-main");
	const name = make("div", "pe-list-name pe-tool-name", row.tool);
	if (row.internalName) name.append(make("small", "tool-internal-name", row.internalName));
	name.append(make("span", `inbox-chip chip-${row.state}`, row.stateLabel));
	main.append(name, make("div", "pe-list-sub pe-tool-sub", row.target));
	main.append(make("div", "pe-tool-meta", t("agents.tool.meta", { decision: row.origin, revision: row.revision })));
	const holder = li.querySelector(".pe-tool-switch") ?? make("div", "pe-tool-switch");
	const toggle = holder.querySelector(".switch") ?? make("button", "switch");
	toggle.type = "button";
	toggle.id = `pe-tool-switch-${row.id}`;
	toggle.setAttribute("role", "switch");
	toggle.setAttribute("aria-label", t("agents.tool.switch.label", { tool: row.tool }));
	toggle.removeAttribute("aria-describedby");
	toggle.onclick = off ? null : () => void revokeGrant(agentId, grant);
	renderSwitch(toggle, !off, busy || off);
	keep(holder, [toggle, make("span", null, t(off ? "common.offShort" : "common.onShort"))]);
	const parts = [main, holder];
	if (off) {
		// Back on is not a switch flip: the agent's next request is allowed in the inbox (C8). While all access is blocked the agent
		// cannot ask, so the blocked help above the list is the only recovery line (todo 29 F1).
		if (page.policy?.accessState !== "blocked") {
			const why = make("p", "pe-note pe-tool-reallow", t("agents.tool.reallow"));
			why.id = `pe-tool-reallow-${row.id}`;
			toggle.setAttribute("aria-describedby", why.id);
			parts.push(why);
		}
		keep(li, parts);
		return li;
	}
	const actions = make("div", "pe-list-actions pe-tool-actions");
	const edit = peButton(t("agents.tool.edit"), () => {
		if (view.editing.has(row.id)) view.editing.delete(row.id);
		else view.editing.set(row.id, scopeDraft(grant));
		refreshToolPermissions();
	}, null, "text-btn");
	edit.disabled = busy;
	edit.setAttribute("aria-expanded", String(view.editing.has(row.id)));
	const revoke = peButton(t("agents.tool.revoke"), () => void revokeGrant(agentId, grant), null, "text-btn");
	revoke.disabled = busy;
	actions.append(edit, revoke);
	parts.push(actions);
	if (view.editing.has(row.id)) parts.push(renderScopeEditor(agentId, grant, row));
	keep(li, parts);
	return li;
}

/** The edit line: the kind of change (C8) and the exact operations and values it adds or removes. */
function diffLine(grant, edit) {
	const parts = [editLine(edit.kind)];
	const operations = (list) => list.map((operation) => operationLabel(grant.toolKey, operation)).join(", ");
	const values = (scope) => Object.entries(scope).map(([key, list]) => `${key} ${list.join(", ")}`).join("; ");
	if (edit.added.operations.length) parts.push(t("agents.tool.edit.addedOps", { list: operations(edit.added.operations) }));
	if (Object.keys(edit.added.scope).length) parts.push(t("agents.tool.edit.addedScope", { list: values(edit.added.scope) }));
	if (edit.removed.operations.length) parts.push(t("agents.tool.edit.removedOps", { list: operations(edit.removed.operations) }));
	if (Object.keys(edit.removed.scope).length) parts.push(t("agents.tool.edit.removedScope", { list: values(edit.removed.scope) }));
	return parts.join(" ");
}

/**
 * The inline scope editor of one grant: every list value of the scope as text (fewer values narrow, more widen).
 * The diff line and the save button update in place, so typing
 * never redraws the field under the caret.
 */
function renderScopeEditor(agentId, grant, row) {
	const view = agentToolView;
	const draft = view.editing.get(row.id);
	const box = make("div", "pe-tool-edit");
	box.setAttribute("role", "group");
	box.setAttribute("aria-label", t("agents.tool.edit"));
	const diff = make("p", "pe-note pe-tool-diff");
	const save = peButton(t("common.save"), () => void submitScopeEdit(agentId, grant), null, "text-btn primary");
	const update = () => {
		const edit = classifyEdit(grant, draft);
		diff.textContent = diffLine(grant, edit);
		diff.classList.toggle("widen", edit.kind === "widen");
		save.disabled = edit.kind === "same" || view.busy.has(row.id);
	};
	for (const [key, text] of Object.entries(draft.text)) {
		const field = make("label", "pe-tool-scope-field");
		field.append(make("span", "pe-tool-edit-label", t("agents.tool.edit.scope", { key })));
		const area = make("textarea", "pe-textarea pe-tool-scope");
		area.rows = 2;
		area.value = text;
		area.setAttribute("aria-label", key);
		area.addEventListener("input", () => {
			draft.text[key] = area.value;
			draft.scope[key] = parseScopeText(area.value);
			update();
		});
		field.append(area);
		box.append(field);
	}
	const actions = make("div", "pe-actions pe-tool-edit-actions");
	actions.append(save, peButton(t("common.cancel"), () => {
		view.editing.delete(row.id);
		refreshToolPermissions();
	}, null, "text-btn"));
	box.append(diff, actions);
	update();
	return box;
}

/**
 * The permission search (item 2): one input; an empty query lists nothing, a query lists the matching (tool, operation)
 * rows of the owner catalog with 추가 or the 허용됨 mark. The rows redraw in place, so typing never redraws the input.
 */
function renderToolSearch(agentId) {
	const view = agentToolView;
	const search = view.search ?? (view.search = freshToolSearch());
	const box = make("div", "pe-tool-search");
	box.setAttribute("role", "search");
	const input = make("input", "pe-input pe-tool-search-input");
	input.type = "search";
	input.id = "pe-tool-search";
	input.placeholder = t("agents.tool.search.placeholder");
	input.setAttribute("aria-label", t("agents.tool.search.label"));
	input.setAttribute("autocomplete", "off");
	input.value = search.query;
	const results = make("div", "pe-tool-search-results");
	results.id = "pe-tool-search-results";
	results.setAttribute("aria-live", "polite");
	input.addEventListener("input", () => {
		search.query = input.value;
		if (search.query.trim() !== "" && search.status === "idle") void loadToolCatalog(agentId, { force: true });
		renderToolSearchResults(agentId, results);
	});
	if (search.query.trim() !== "" && search.status === "idle") void loadToolCatalog(agentId, { force: true });
	renderToolSearchResults(agentId, results);
	box.append(input, results);
	return box;
}

function renderToolSearchResults(agentId, results) {
	const search = agentToolView.search;
	results.replaceChildren();
	const query = search.query.trim();
	if (query === "") return;
	const status = make("p", `pe-tool-status${search.note?.error ? " error" : ""}`,
		search.status === "loading" ? t("agents.tool.search.loading") : search.status === "unsupported" ? t("agents.tool.search.unsupported") : search.note?.text ?? "");
	status.setAttribute("role", "status");
	results.append(status);
	if (search.status === "failed") results.append(peButton(t("agents.tool.retry"), () => void loadToolCatalog(agentId, { force: true }), null, "text-btn pe-tool-retry"));
	if (!search.catalog) return;
	const rows = searchToolCatalog(search.catalog, query);
	if (rows.length === 0) {
		results.append(make("p", "pe-empty pe-tool-search-empty", t("agents.tool.search.empty")));
		return;
	}
	const list = make("ul", "pe-list pe-tool-results");
	for (const row of rows) list.append(renderToolSearchRow(agentId, row));
	results.append(list);
}

/** One result: display name, operation label (and its description), the small internal name, and 추가 or the 허용됨 mark. */
function renderToolSearchRow(agentId, row) {
	const li = make("li", "pe-list-row pe-tool-result");
	li.dataset.tool = row.toolName;
	const main = make("div", "pe-list-main pe-tool-main");
	const name = make("div", "pe-list-name pe-tool-name", row.tool);
	name.append(make("small", "tool-internal-name", row.toolName));
	main.append(name, make("div", "pe-list-sub pe-tool-sub", row.about));
	li.append(main);
	if (row.granted) {
		// The mark is the grant row's own state (allowed only after the sessions' ACK); a grant the loaded list does not hold is unconfirmed.
		const mark = toolGrantMark(agentToolView.page, row.toolName) ?? { state: "unknown", label: grantStateLabel("unknown") };
		li.append(make("span", `inbox-chip chip-${mark.state}`, mark.label));
		return li;
	}
	const add = peButton(t("agents.tool.search.add"), () => void addToolGrant(agentId, row), null, "text-btn primary pe-tool-add");
	add.setAttribute("aria-label", t("agents.tool.search.addLabel", { tool: row.tool }));
	add.disabled = agentToolView.search.adding.has(row.toolName);
	li.append(add);
	return li;
}

function refreshToolSearchResults(agentId) {
	const results = document.getElementById("pe-tool-search-results");
	if (results && agentToolView.agentId === agentId) renderToolSearchResults(agentId, results);
}

/** The blocked-access recovery: the permission search takes the focus, and the owner picks the tool to add there. */
function focusToolSearch() {
	document.getElementById("pe-tool-search")?.focus();
}

/** The catalog of the open agent; `force` (typing, retry) drops an earlier note, a reload after an add keeps its explanation. */
async function loadToolCatalog(agentId, { force = false } = {}) {
	const view = agentToolView;
	const search = view.search;
	if (view.agentId !== agentId || search.status === "loading") return;
	search.status = "loading";
	if (force) search.note = null;
	refreshToolSearchResults(agentId);
	const request = toolCatalogRequest(agentId);
	let answer = await agentToolFetch(request.path, { method: "GET" });
	// A read may take the renewed session once; a POST never repeats by itself.
	if (answer.client && answer.status === 403 && clientExpired(answer.body?.error)) answer = await agentToolFetch(request.path, { method: "GET" });
	if (view.agentId !== agentId || view.search !== search) return;
	if (!answer.client) {
		search.status = "failed";
		search.note = { text: t(agentToolClientRefused ? "agents.tool.error.forbidden" : "agents.tool.error.network"), error: true };
	} else {
		const result = interpretPermissionResponse(answer.status, answer.body);
		if (result.kind === "ok" && answer.body && Array.isArray(answer.body.tools)) {
			search.status = "ready";
			search.catalog = answer.body;
		} else if (result.kind === "unsupported") {
			search.status = "unsupported";
			search.catalog = null;
		} else {
			search.status = "failed";
			search.note = { text: toolPermissionErrorLine(result.kind === "ok" ? null : result.error ?? null, result.kind === "ok" ? 500 : answer.status), error: true };
		}
	}
	refreshToolSearchResults(agentId);
}

/** 추가: the owner grants one operation at once (POST .../grant); the grant list and the catalog reload so the row shows 허용됨. */
async function addToolGrant(agentId, row) {
	const view = agentToolView;
	const search = view.search;
	const key = row.toolName;
	if (view.agentId !== agentId || search.adding.has(key)) return;
	search.adding.add(key);
	search.note = null;
	refreshToolSearchResults(agentId);
	const request = toolGrantRequest(agentId, row.toolName, row.operations, crypto.randomUUID());
	const answer = await agentToolFetch(request.path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request.body) });
	search.adding.delete(key);
	if (view.agentId !== agentId || view.search !== search) return;
	const result = answer.client ? interpretPermissionResponse(answer.status, answer.body) : { kind: "network" };
	if (result.kind === "ok") {
		view.note = { text: t("agents.tool.search.added", { tool: row.tool }), error: false };
		search.status = "idle";
		search.catalog = null;
		void loadToolCatalog(agentId);
		void loadToolPermissions(agentId);
		return;
	}
	search.note = { text: toolPermissionFailure(answer), error: true };
	if (RELOAD_AFTER.has(result.kind)) {
		search.status = "idle";
		search.catalog = null;
		void loadToolCatalog(agentId);
	} else refreshToolSearchResults(agentId);
}

/**
 * Every page of the open agent's grants (GET .../tool-permissions, then each nextCursor) at one policy revision. A stale cursor or a page
 * of another revision starts over from the first page, at most twice; any failure drops the loaded list, so no older grant
 * or switch stays on screen. Only reads repeat; a POST never does.
 */
async function loadToolPermissions(agentId, { force = false } = {}) {
	const view = agentToolView;
	if (view.agentId !== agentId) return;
	const seq = ++view.seq;
	view.status = "loading";
	if (force) view.note = null;
	refreshToolPermissions();
	let collected = null;
	let cursor = null;
	const STALE_RESTARTS = 2;
	let restarts = 0;
	let failure = null;
	for (;;) {
		const request = toolPermissionsRequest(agentId, cursor);
		let answer = await agentToolFetch(request.path, { method: "GET" });
		// A read may take the renewed session once; a POST never repeats by itself.
		if (answer.client && answer.status === 403 && clientExpired(answer.body?.error)) answer = await agentToolFetch(request.path, { method: "GET" });
		if (view.agentId !== agentId || seq !== view.seq) return;
		if (!answer.client) {
			failure = { kind: "network" };
			break;
		}
		const result = interpretPermissionResponse(answer.status, answer.body);
		const step = result.kind === "ok" ? collectToolPage(collected, answer.body, agentId) : null;
		if (step?.kind === "more") {
			collected = step.page;
			cursor = step.cursor;
			continue;
		}
		if (step?.kind === "done") {
			collected = step.page;
			break;
		}
		const stale = result.kind === "stale" || step?.kind === "stale";
		if (stale && restarts < STALE_RESTARTS) {
			restarts += 1;
			collected = null;
			cursor = null;
			continue;
		}
		failure = step ? (stale ? { kind: "stale", error: "cursor_stale", status: 409 } : { kind: "invalid", error: null, status: 500 }) : { ...result, status: answer.status };
		break;
	}
	if (failure === null) {
		view.status = "ready";
		view.page = collected;
	} else {
		view.page = null;
		view.status = failure.kind === "unsupported" ? "unsupported" : "failed";
		if (failure.kind === "network") view.note = { text: t(agentToolClientRefused ? "agents.tool.error.forbidden" : "agents.tool.error.network"), error: true };
		else if (failure.kind !== "unsupported") view.note = { text: toolPermissionErrorLine(failure.error ?? null, failure.status), error: true };
	}
	refreshToolPermissions();
	refreshCapabilities();
}

function toolPermissionFailure(answer) {
	if (!answer.client) return t(agentToolClientRefused ? "agents.tool.error.forbidden" : "agents.tool.error.network");
	const result = interpretPermissionResponse(answer.status, answer.body);
	return toolPermissionErrorLine(result.error ?? null, answer.status);
}

const RELOAD_AFTER = new Set(["conflict", "stale", "gone"]);

/** OFF on the switch or 권한 회수: revoked at once, no second confirmation (C8); the gateway's answer names any running work. */
async function revokeGrant(agentId, grant) {
	const view = agentToolView;
	if (!grant || view.agentId !== agentId || view.busy.has(grant.id)) return;
	view.busy.add(grant.id);
	view.note = null;
	refreshToolPermissions();
	const request = revokeRequest(agentId, grant, crypto.randomUUID());
	const answer = await agentToolFetch(request.path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request.body) });
	view.busy.delete(grant.id);
	if (view.agentId !== agentId) return;
	const result = answer.client ? interpretPermissionResponse(answer.status, answer.body) : { kind: "network" };
	if (result.kind === "ok") {
		view.page = applyRevoke(view.page, grant.id, answer.body);
		view.editing.delete(grant.id);
		view.note = { text: revokeLine(answer.body), error: false };
		refreshToolPermissions();
		return;
	}
	view.note = { text: toolPermissionFailure(answer), error: true };
	if (RELOAD_AFTER.has(result.kind)) void loadToolPermissions(agentId);
	else refreshToolPermissions();
}

/** C10 revoke-all after the inline confirmation: every grant revoked and pending cards closed; agent requests stay refused until the owner adds a tool from the search. */
async function revokeAllGrants(agentId) {
	const view = agentToolView;
	if (view.agentId !== agentId || !revokeAllAvailable(view.page) || view.busy.has("all")) return;
	view.busy.add("all");
	view.confirmAll = false;
	view.note = null;
	refreshToolPermissions();
	const request = revokeAllRequest(agentId, view.page.policy, crypto.randomUUID());
	const answer = await agentToolFetch(request.path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request.body) });
	view.busy.delete("all");
	if (view.agentId !== agentId) return;
	const result = answer.client ? interpretPermissionResponse(answer.status, answer.body) : { kind: "network" };
	view.note = result.kind === "ok" ? { text: t("agents.tool.revokedAll"), error: false } : { text: toolPermissionFailure(answer), error: true };
	if (result.kind === "ok" || RELOAD_AFTER.has(result.kind)) void loadToolPermissions(agentId);
	else refreshToolPermissions();
}

/** POST .../edit: 200 narrowed and applied, 202 widened and sent to the inbox, 409 keeps the draft beside the reloaded content (C8). */
async function submitScopeEdit(agentId, grant) {
	const view = agentToolView;
	const draft = view.editing.get(grant.id);
	if (!draft || view.agentId !== agentId || view.busy.has(grant.id) || classifyEdit(grant, draft).kind === "same") return;
	view.busy.add(grant.id);
	view.note = null;
	refreshToolPermissions();
	const request = editRequest(agentId, grant, draft, crypto.randomUUID());
	const answer = await agentToolFetch(request.path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request.body) });
	view.busy.delete(grant.id);
	if (view.agentId !== agentId) return;
	const result = answer.client ? interpretPermissionResponse(answer.status, answer.body) : { kind: "network" };
	if (result.kind === "ok" || result.kind === "confirm") {
		const updated = result.kind === "ok" && answer.body && typeof answer.body === "object" ? answer.body.grant : null;
		if (updated && typeof updated === "object" && view.page) {
			const policyRevision = typeof answer.body.policyRevision === "number" ? answer.body.policyRevision : view.page.policy.policyRevision;
			view.page = { ...view.page, items: view.page.items.map((item) => (item.id === grant.id ? updated : item)), policy: { ...view.page.policy, policyRevision } };
		}
		view.editing.delete(grant.id);
		view.note = { text: t(result.kind === "ok" ? "agents.tool.edit.narrowed" : "agents.tool.edit.sent"), error: false };
		refreshToolPermissions();
		return;
	}
	view.note = { text: toolPermissionFailure(answer), error: true };
	if (RELOAD_AFTER.has(result.kind)) void loadToolPermissions(agentId);
	else refreshToolPermissions();
}

function receiveToolPermissionsEvent(data) {
	if (agentToolView.agentId && policyEventStale(agentToolView.page, data)) void loadToolPermissions(agentToolView.agentId);
}

function renderAgentEditor() {
	const editor = agentView.editor;
	if (!editor) return;
	const focused = document.activeElement?.id || null;
	const form = document.createElement("form");
	form.className = "pe-form";
	form.id = "pe-form";
	form.noValidate = true;
	form.addEventListener("submit", (ev) => {
		ev.preventDefault();
		void saveAgentEditor();
	});
	const isDefaults = editor.kind === "defaults";
	const fields = peSection(isDefaults ? t("agents.defaultsSection") : editor.kind === "new" ? t("agents.new") : t("agents.settingsFor", { name: editor.name ?? "" }),
		t(isDefaults ? "agents.defaults.note" : "agents.editor.note"));
	if (editor.kind === "new") {
		// The draft line (todo 11): what the autosave did last; a reopened draft lists the files it had picked.
		const note = document.createElement("p");
		note.className = "pe-note";
		note.textContent = t("agents.draft.note");
		const status = document.createElement("p");
		status.className = "pe-draft-status";
		status.id = "pe-draft-status";
		status.setAttribute("role", "status");
		// A redraw keeps the last line; a reopened draft (it has text already) says so; a fresh screen says nothing yet.
		status.textContent = document.getElementById("pe-draft-status")?.textContent ?? (Object.keys(editor.own).length > 0 || editor.body ? t("agents.draft.loaded") : "");
		fields.append(note, status);
		if (editor.draftFiles?.length) {
			const files = document.createElement("p");
			files.className = "pe-note pe-draft-files";
			files.id = "pe-draft-files";
			files.textContent = t("agents.draft.files", { names: editor.draftFiles.map((file) => file.name).join(", ") });
			fields.append(files);
		}
	}
	if (!isDefaults) fields.append(renderCapabilities());
	const rows = editorRows(editor);
	for (let index = 0; index < rows.length; index += 1) {
		const row = rows[index];
		if (row.kind === "group") {
			const group = document.createElement("div");
			group.className = "section-label pe-group";
			group.append(peSpan("", row.label));
			if (row.help) group.append(peSpan("pe-group-help", row.help));
			fields.append(group);
			continue;
		}
		if (row.kind === "forbidden") {
			// Consecutive prohibited rows with one reason share one paragraph, drawn under the last of them.
			let last = index;
			while (rows[last + 1]?.kind === "forbidden" && rows[last + 1].help === row.help) last += 1;
			fields.append(renderForbiddenRow(row, `pe-field-${rows[last].name.replaceAll(".", "-")}-help`, last === index));
			continue;
		}
		fields.append(renderEditorRow(row));
	}
	const instructionsKey = isDefaults ? "agents.sharedInstructions" : "agents.roleInstructions";
	const bodySection = peSection(t(instructionsKey), t(`${instructionsKey}.note`));
	if (!isDefaults) bodySection.append(renderRoleGuide(editor.kind === "new"));
	const bodyArea = document.createElement("textarea");
	bodyArea.className = "pe-textarea pe-body";
	bodyArea.id = "pe-body";
	bodyArea.value = editor.body;
	if (!isDefaults) bodyArea.placeholder = t("agents.roleInstructions.placeholder");
	bodyArea.setAttribute("aria-label", t(instructionsKey));
	bodyArea.addEventListener("input", () => commitEditor(setBody(agentView.editor, bodyArea.value)));
	bodySection.append(bodyArea);
	const rawSection = peSection(t("agents.rawSection"), t("agents.raw.note"));
	const rawArea = document.createElement("textarea");
	rawArea.className = "pe-textarea pe-mono";
	rawArea.id = "pe-unknown";
	rawArea.value = editor.unknownRaw;
	rawArea.spellcheck = false;
	rawArea.setAttribute("aria-label", t("agents.raw.label"));
	rawArea.addEventListener("input", () => commitEditor(setUnknownRaw(agentView.editor, rawArea.value)));
	rawSection.append(rawArea);
	form.append(fields, bodySection, rawSection);
	const existing = editor.kind === "agent" && editor.id;
	if (existing) form.append(renderToolPermissions(editor.id));
	if (existing) form.append(renderAgentFiles(editor.id));
	if (editor.kind === "new") form.append(renderNewAgentFiles());
	let deleteBox = null;
	let deleteInput = null;
	const error = document.createElement("p");
	error.className = "pe-error";
	error.id = "pe-form-error";
	const actions = document.createElement("div");
	actions.className = "pe-actions";
	const save = document.createElement("button");
	save.type = "submit";
	save.className = "text-btn primary";
	save.id = "pe-save";
	save.textContent = t(editor.kind === "new" ? "common.create" : "common.save");
	actions.append(save);
	if (existing) {
		actions.append(peButton(t("agents.clone"), () => void cloneAgent(editor.id), "pe-clone"));
		actions.append(peSpan("pe-spacer", ""));
		actions.append(peButton(t("common.delete"), () => {
			deleteBox.hidden = !deleteBox.hidden;
			if (!deleteBox.hidden) deleteInput.focus();
		}, "pe-delete-open", "text-btn danger"));
	}
	form.append(error, actions);
	if (existing) {
		deleteBox = document.createElement("div");
		deleteBox.className = "inbox-dismiss mode-cancel pe-delete";
		deleteBox.id = "pe-delete";
		deleteBox.hidden = true;
		const text = document.createElement("p");
		text.className = "inbox-dismiss-text";
		text.textContent = DELETE_HINT;
		deleteInput = document.createElement("input");
		deleteInput.className = "pe-input";
		deleteInput.id = "pe-delete-name";
		deleteInput.type = "text";
		deleteInput.autocomplete = "off";
		deleteInput.placeholder = editor.name ?? "";
		deleteInput.setAttribute("aria-label", t("agents.deleteName.label"));
		const confirm = peButton(t("common.delete"), () => void deleteAgent(editor.id, deleteInput.value), "pe-delete-confirm", "text-btn danger");
		confirm.disabled = true;
		deleteInput.addEventListener("input", () => {
			confirm.disabled = !deleteEnabled(deleteInput.value, editor.name);
		});
		const keep = peButton(t("common.keep"), () => {
			deleteBox.hidden = true;
			deleteInput.value = "";
			confirm.disabled = true;
		}, "pe-delete-keep");
		const buttons = document.createElement("div");
		buttons.className = "pe-actions";
		buttons.append(confirm, keep);
		deleteBox.append(text, deleteInput, buttons);
		form.append(deleteBox);
	}
	agentEls.body.replaceChildren(form);
	if (focused) document.getElementById(focused)?.focus();
}

async function cloneAgent(id) {
	try {
		const body = await agentApi(cloneRequest(id));
		receiveAgentUpdate(body);
		showAgentStatus(t("agents.created", { name: body.name }), "ok");
		await showAgentView("editor", body.id);
	} catch (error) {
		showAgentStatus(error.message, "error");
	}
}

async function deleteAgent(id, typed) {
	const editor = agentView.editor;
	if (!editor || !deleteEnabled(typed, editor.name)) return;
	try {
		await agentApi(deleteRequest(id, typed));
		showAgentStatus(t("agents.archived", { name: editor.name }), "ok");
		await showAgentView("list");
	} catch (error) {
		showAgentStatus(error.message, "error");
	}
}

/**
 * The files picked or dropped for an agent's source/ folder (agent-ux todo 14): they join that agent's queue under the zone
 * (a file over the gateway limit fails there at once and is never sent) and go out one by one, each row showing its
 * progress. The file list is read again after the run and the status line says what was uploaded.
 */
async function uploadAgentSources(id, files) {
	setUploadQueue(id, [...uploadQueue(id), ...uploadRows(files)]);
	await runAgentUploads(id);
}

/** One agent's upload queue; empty when nothing was picked for it. */
function uploadQueue(id) {
	return agentView.uploads.get(id) ?? [];
}

/** Replaces one agent's queue and redraws its zone when that agent's editor is the open one; another editor's zone is left alone. */
function setUploadQueue(id, rows) {
	agentView.uploads.set(id, rows);
	if (agentView.editor?.id === id) redrawUploadRows("pe-source-upload", rows, (key) => retryAgentUpload(id, key));
}

function retryAgentUpload(id, key) {
	setUploadQueue(id, retryUpload(uploadQueue(id), key));
	void runAgentUploads(id);
}

function setAgentUpload(id, key, patch) {
	setUploadQueue(id, advanceUpload(uploadQueue(id), key, patch));
}

/**
 * Sends one agent's waiting rows in order, one request at a time: one runner per agent (a second call while it runs only
 * leaves its rows in the queue) and the run goes on when another editor opens (review fix B1). The list and the status
 * line are refreshed only while that agent's editor is the open one - after the run, and again after the list answered.
 */
async function runAgentUploads(id) {
	if (agentView.uploading.has(id)) return;
	agentView.uploading.add(id);
	const saved = [];
	try {
		for (let row = nextUpload(uploadQueue(id)); row; row = nextUpload(uploadQueue(id))) {
			setAgentUpload(id, row.key, { status: "uploading", progress: 0 });
			try {
				const result = await uploadWithProgress(sourceUploadPath(id), row.file, (progress) => setAgentUpload(id, row.key, { status: "uploading", progress }));
				setAgentUpload(id, row.key, { status: "done", savedName: result.name });
				saved.push({ name: row.name, savedName: result.name, size: result.size });
			} catch (error) {
				setAgentUpload(id, row.key, { status: "failed", error: error.code ?? (error.network ? "network" : "rejected"), errorLine: error.message });
			}
		}
	} finally {
		agentView.uploading.delete(id);
	}
	if (agentView.editor?.id !== id) return;
	try {
		const files = await agentApi({ method: "GET", path: filesPath(id) });
		if (agentView.editor?.id !== id) return;
		agentView.files = fileRows(files);
	} catch (error) {
		if (agentView.editor?.id !== id) return;
		showAgentStatus(error.message, "error");
	}
	if (saved.length) showAgentStatus(uploadedLine(saved), "ok");
	renderAgentEditor();
}

async function renderAgentTrash(load) {
	let rows;
	try {
		rows = trashRows(await agentApi({ method: "GET", path: TRASH_PATH }));
	} catch (error) {
		if (load === agentView.load) showAgentStatus(error.message, "error");
		return;
	}
	if (load !== agentView.load) return;
	const section = peSection(t("agents.trash"), t("agents.trash.note"));
	const list = document.createElement("ul");
	list.className = "pe-list";
	list.id = "pe-trash-list";
	if (rows.length === 0) {
		const empty = document.createElement("li");
		empty.className = "pe-empty";
		empty.textContent = EMPTY_TRASH_LINE;
		list.append(empty);
	}
	for (const row of rows) {
		const li = document.createElement("li");
		li.className = "pe-list-row";
		li.dataset.entry = row.entry;
		const main = document.createElement("div");
		main.className = "pe-list-main";
		const name = document.createElement("div");
		name.className = "pe-list-name";
		name.textContent = row.name;
		const sub = document.createElement("div");
		sub.className = "pe-list-sub";
		sub.textContent = `${row.description}${row.deletedAt ? t("agents.deletedAt", { time: new Date(row.deletedAt).toLocaleString(uiLocale()) }) : ""}`;
		main.append(name, sub);
		const rowActions = document.createElement("div");
		rowActions.className = "pe-list-actions";
		const restore = peButton(t("agents.restore"), () => restoreAgent(row.entry), undefined, "text-btn primary", "restore");
		restore.disabled = restoreInFlight.has(row.entry);
		rowActions.append(restore);
		li.append(peSpan("agent-icon", row.icon), main, rowActions);
		list.append(li);
	}
	section.append(list);
	agentEls.body.replaceChildren(section);
}

/**
 * Archive entries with a restore in flight: entry -> the token of the request that owns it (gate review T22-B1). One
 * request per entry at a time, plain or under a new id: the row's 되살리기 and the notice's retry are locked while it
 * runs (a row or notice drawn meanwhile comes up locked too), and a reply whose request no longer owns the entry is
 * dropped, so a late refusal can never overwrite a completed restore.
 */
const restoreInFlight = new Map();

/**
 * A restore from the archive (plan todo 22). The gateway's 409 `exists` means the entry's id is live again (the agent
 * was deleted twice and one copy restored): a notice under the row explains it and offers the same restore with
 * `{ newId: true }`, which keeps both. There is no overwrite choice.
 */
async function restoreAgent(entry, newId = false) {
	if (restoreInFlight.has(entry)) return;
	const token = {};
	restoreInFlight.set(entry, token);
	lockRestore(entry, true);
	const request = restoreRequest(entry, { newId });
	let outcome;
	try {
		const res = await fetch(request.path, { method: request.method, headers: request.headers, body: request.body });
		outcome = restoreOutcome(res.status, await res.json().catch(() => null));
	} catch (error) {
		outcome = { kind: "error", message: error.message };
	}
	if (restoreInFlight.get(entry) !== token) return;
	restoreInFlight.delete(entry);
	lockRestore(entry, false);
	if (outcome.kind === "restored") {
		receiveAgentUpdate(outcome.detail);
		showAgentStatus(t(newId ? "agents.restored.newId" : "agents.restored", { name: outcome.detail.name }), "ok");
		await showAgentView("list");
	} else if (outcome.kind === "conflict") showRestoreConflict(entry, outcome.id);
	else if (newId) showRestoreConflictError(entry, outcome.message);
	else showAgentStatus(outcome.message, "error");
}

/** The row's 되살리기 and the notice's retry of one entry, as drawn now, locked while its request runs. */
function lockRestore(entry, locked) {
	for (const button of [archiveRow(entry)?.querySelector('[data-act="restore"]'), restoreConflictBox(entry)?.querySelector('[data-act="restore-new-id"]')]) {
		if (button) button.disabled = locked;
	}
}

function archiveRow(entry) {
	return [...document.querySelectorAll("#pe-trash-list li[data-entry]")].find((li) => li.dataset.entry === entry) ?? null;
}

/** The notice under an archive row after a 409 `exists`: the cause, [새 ID로 되살리기] and [취소]. A second 409 replaces it. */
function showRestoreConflict(entry, id) {
	const row = archiveRow(entry);
	if (!row) {
		showAgentStatus(t("agents.restore.conflict", { id }), "error");
		return;
	}
	restoreConflictBox(entry)?.remove();
	const box = document.createElement("li");
	box.className = "inbox-dismiss pe-restore-conflict";
	box.dataset.conflict = entry;
	box.tabIndex = -1;
	const text = document.createElement("p");
	text.className = "inbox-dismiss-text";
	text.textContent = t("agents.restore.conflict", { id });
	const error = document.createElement("p");
	error.className = "pe-error";
	const buttons = document.createElement("div");
	buttons.className = "pe-actions";
	const retry = peButton(t("agents.restore.newId"), () => restoreAgent(entry, true), undefined, "text-btn primary", "restore-new-id");
	retry.disabled = restoreInFlight.has(entry);
	buttons.append(retry, peButton(t("common.cancel"), () => box.remove(), undefined, "text-btn", "restore-cancel"));
	box.append(text, error, buttons);
	row.after(box);
	box.focus();
}

/** A failed retry under a new id: the reason stays in the notice, next to the button; without the notice it is the status line. */
function showRestoreConflictError(entry, message) {
	const line = t("agents.restore.newId.failed", { reason: message });
	const error = restoreConflictBox(entry)?.querySelector(".pe-error");
	if (error) error.textContent = line;
	else showAgentStatus(line, "error");
}

function restoreConflictBox(entry) {
	return [...document.querySelectorAll("#pe-trash-list li[data-conflict]")].find((li) => li.dataset.conflict === entry) ?? null;
}

agentEls.manage.onclick = () => (agentView.open ? closeAgents() : openAgents("list"));
agentEls.toggle.onclick = () => (agentView.open ? closeAgents() : openAgents("list"));
agentEls.close.onclick = closeAgents;
agentEls.applyNow.onclick = () => void applyAgentNow();
for (const [view, button] of Object.entries(agentEls.nav)) button.onclick = () => openAgents(view);
agentEls.el.addEventListener("click", (ev) => {
	if (ev.target === agentEls.el) closeAgents();
});
agentEls.el.addEventListener("keydown", (ev) => {
	if (ev.isComposing) return;
	if (ev.key === "Escape") {
		ev.preventDefault();
		closeAgents();
		return;
	}
	if (ev.key !== "Tab") return;
	const focusable = [...agentEls.el.querySelectorAll(FOCUSABLE)].filter((node) => node.offsetParent !== null);
	if (focusable.length === 0) return;
	const first = focusable[0];
	const last = focusable.at(-1);
	if (ev.shiftKey && (document.activeElement === first || document.activeElement === agentEls.title)) {
		ev.preventDefault();
		last.focus();
	} else if (!ev.shiftKey && document.activeElement === last) {
		ev.preventDefault();
		first.focus();
	}
});
void loadAgents();

/**
 * Save the open editor (todo 13, bug 285). An unchanged text is not sent. After a save, the merged sha the gateway
 * answered decides the line: unchanged, or saved while an open session keeps the previous definition (the gateway
 * accepts a save while the agent is answering; the stale state then shows in the conversation header), or saved for
 * the next session. A refusal becomes a sentence and the editor keeps its state.
 */
async function saveAgentEditor() {
	const editor = agentView.editor;
	if (!editor) return;
	const errors = validateEditor(editor);
	const errorEl = document.getElementById("pe-form-error");
	if (errors.length) {
		if (errorEl) errorEl.textContent = errors.map((e) => e.message).join(" \u00b7 ");
		showAgentStatus(t("agents.notSaved"), "error");
		return;
	}
	if (errorEl) errorEl.textContent = "";
	if (unchangedSource(editor)) {
		showAgentStatus(t("agents.saved.unchanged"), "ok");
		return;
	}
	const save = document.getElementById("pe-save");
	if (save) save.disabled = true;
	try {
		// A new agent: what waits for this draft is saved and its wire awaited first, so no draft request can follow the create
		// request that archives the draft; the gateway refuses a late one from another tab (draft_closed).
		if (editor.kind === "new") await draftAutosave.settle(editor.draftId);
		editorSaving = true;
		const body = await agentApi(saveRequest(editor)).finally(() => { editorSaving = false; });
		if (editor.kind === "defaults") {
			agentView.editor = editorState(body, "defaults");
			showAgentStatus(t("agents.defaultsSaved"), "ok");
			renderAgentEditor();
			return;
		}
		receiveAgentUpdate(body);
		if (editor.kind === "new") {
			agentView.drafts = agentView.drafts.filter((draft) => draft.id !== editor.draftId);
			// The files picked on the create screen that sent this request (captured with its editor state, todo 18) go out only now,
			// after the definition exists, into the created agent's own queue - never another screen's files (T18-B1). While that screen
			// is still the open one, the dialog moves to the new agent's editor, whose zone shows the progress, or closes when nothing
			// was picked; a screen that was closed or replaced meanwhile is left alone and the uploads run behind it (review fix B1).
			const queued = uploadsAfterCreate(body, editor.pendingUploads);
			const stillOpen = agentView.open && agentView.editor?.kind === "new" && agentView.editor.draftId === editor.draftId;
			systemLine(t("agents.created.line", { name: body.name }));
			if (!queued) {
				if (stillOpen) closeAgents();
				return;
			}
			if (stillOpen) await showAgentView("editor", queued.id);
			setUploadQueue(queued.id, queued.rows);
			if (stillOpen) showAgentStatus(t("agents.created.uploading", { name: body.name, count: queued.rows.filter((row) => row.status === "waiting").length }), "ok");
			void runAgentUploads(queued.id);
			return;
		}
		const outcome = saveOutcome(editor, body);
		agentView.editor = editorState(body, "agent");
		// The save answer's merged fields are the gateway's evaluation of the saved text; a preview still on the wire is superseded.
		capabilityPreview.discard();
		resetPreview(body.fields);
		showAgentStatus(t(!outcome.changed ? "agents.saved.unchanged" : outcome.stale ? "agents.saved" : "agents.saved.next"), "ok", applyNowTarget(outcome, body));
		renderAgentEditor();
	} catch (error) {
		showAgentStatus(saveErrorLine(error, editor.registry), "error");
	} finally {
		const button = document.getElementById("pe-save");
		if (button) button.disabled = false;
	}
}

/** The open agent dialog redrawn from its state: the list, the archive (fetched again) or the editor (unsaved edits kept). */
function rerenderAgentDialog() {
	if (!agentView.open) return;
	if (agentView.view === "list") renderAgentList();
	else if (agentView.view === "trash") void showAgentView("trash");
	else if (agentView.editor) renderAgentEditor();
}

/**
 * A language change: applyI18n (web/i18n.js) has already translated the static page; everything app.js draws from state
 * is drawn again here. Lines already in the transcript stay as they were written; their labels (read marker, tags,
 * thinking) carry data-i18n, so applyI18n has redrawn them already (bug 260).
 */
function rerenderLanguage() {
	renderLanguageSelect();
	renderConn();
	renderOmo();
	if (modelInfo && modelReady && modelConv === state.current) renderModels(modelInfo);
	renderTtsToggle();
	renderClapToggle();
	setWakeStatus(wake.status);
	renderVoiceToggle();
	renderVoiceInstall();
	setMicState(micState);
	renderSendButton();
	els.input.placeholder = t("composer.placeholder");
	lastSent.el.dataset.label = t("chat.lastSent.prefix");
	updateScrollNav();
	arrangeRows();
	renderConversations();
	renderLook();
	syncStatusFold();
	renderWorkStatusAll();
	renderTray();
	renderReferences();
	documents.render();
	renderDeviceRequests();
	if (!slash.el.hidden) renderSlashMenu();
	renderInboxBadge();
	renderInboxOnline();
	renderInboxList();
	renderSecuritySurfaces();
	renderSecurityToggle();
	repoSecurity.render();
	mainGoal.render();
	heavySlots.render();
	renderFormal();
	renderAllowedValues();
	renderSecurityBaseline();
	renderUpdate(updateStatus);
	// The gateway wrote the update's step and the firewall's sentence, so they are read again in the new language.
	if (!$("update-progress").hidden) loadUpdateStatus();
	if (accessEls.body?.firewall || accessEls.body?.publicNetwork || accessEls.body?.unusedPorts) void loadAccess();
	else if (accessEls.body) renderAccess(accessEls.body);
	if (settings.open) {
		enrollment.paint();
		appDownload.paint();
		if ("body" in gcEls) renderGc(gcEls.body);
		if ("body" in autoClean) renderAutoClean();
	}
	renderAgentGroup();
	renderAgentHeader();
	rerenderAgentDialog();
	renderSessionTransition();
	renderForceCard();
	if (manualView.open) void loadManual(getLanguage());
}

onLanguageChange(rerenderLanguage);

// Plan agent-ux todo 23: the first-run tour starts once per browser (localStorage zgw.tour.done); the settings button replays it.
const tour = installTour(document, window, localStorage, (screen, pane) => {
	if (screen === "settings") openSettings(pane);
	else pages.show(screen);
}, sendModes.show);
$("tour-replay").onclick = () => {
	closeSettings();
	tour.start();
};
// Web onboarding todo 7: at /setup the setup steps take the page. The tour would cover them, so it starts on the normal page,
// which setup loads when it ends.
if (setup.active) {
	setup.start();
	// Only the first setup has this guide: who adds an account later in the settings knows the page.
	registerStrings(guideStrings);
	watchGuide(document, window, { page: "setup", say: t, storage: sessionStorage, now: Date.now });
} else if (autoStartWanted(localStorage)) tour.start();

side = {
	usage: createUsagePanel({
		section: $("usage"), storage: localStorage, now: Date.now, fetchUsage: () => fetch("/api/usage", { cache: "no-store" }),
		openAccounts, fold: () => {
			pages.fold(true);
			$("insight-strip").querySelector("button")?.focus();
		}, onSignIn: renderSignInNotice,
	}),
	todo: createTodo({ section: $("todo"), open: openInboxAt, openAll: openInbox }),
	strip: createStrip({ el: $("insight-strip"), unfold: unfoldInsight }),
	work: createWorkPage({
		counts: $("work-counts"), notes: $("work-notes"), detail: $("work-detail"), fetchDetail: (id) => fetch(`/api/works/${encodeURIComponent(id)}`, { cache: "no-store" }),
		copyId: copyText, openInbox: openInboxAt, reconnect: reconnectNow, now: Date.now, agentName: () => agentName,
	}),
};
// ---- the conversation of a work (web/workchat.js) and its to-do list (web/worktodo.js) ----
// Work 5417268e. The conversation stands on the Work screen in the place of the drawing, and the detail of the same work beside it, with
// the list as its second tab. A gateway that has one of the two closed does not name it in the first frame, and the page is as without it.
registerStrings(workChatStrings);
registerStrings(workTodoStrings);
const workChatHost = make("section", "page");
workChatHost.hidden = true;
$("work-page").after(workChatHost);

/** What a chat function of this page draws, without the message list seeing it: with `sink` set, a row lands in a spare box. */
function caught(draw) {
	const box = sink = make("div");
	try {
		return draw() ?? box.firstElementChild;
	} finally {
		sink = null;
	}
}
const workChat = mountWorkChat(workChatHost, {
	t, send, fetch: (path, init) => fetch(path, init), id: () => crypto.randomUUID(), now: () => Date.now(),
	names: () => ({ user: nickname, main: agentName }),
	stateLabel: stateWord,
	draw: {
		row: (spec) => caught(() => messageRow(spec)),
		text: textBlock,
		ownText,
		retext: renderMessage,
		// imageStrip scrolls the message list when a picture has loaded. A copy of the picture does not.
		pictures(names) {
			const strip = imageStrip(names);
			for (const picture of strip.querySelectorAll("img")) picture.replaceWith(picture.cloneNode());
			return strip;
		},
		// renderProgress keeps a line by its item, to write to it again. The view keeps its own lines, so this one is forgotten at once.
		tool: (line) => caught(() => {
			renderProgress({ data: { ...line, itemId: line } });
			progressEls.delete(line);
		}),
		note: (text, error) => caught(() => systemLine(text, error)),
		arrange(parts) {
			drawDays(workChatHost, parts.flat(), new Date(), uiLocale(), t);
			for (const rows of parts) groupReplies(rows, answeredMark);
		},
	},
	questions: (workId) => sortedDecisions(inbox.state).filter((decision) => decision.workId === workId && !decision.security && !isArtifactReview(decision)).map(({ id, createdAt }) => ({ id, at: createdAt })).reverse(),
	question(id) {
		const card = make("div", "approval");
		renderCardBody(card, decisionById(inbox.state, id));
		return card;
	},
	upload: uploadImage, refuseFiles: documents.refuseFiles, held: showHeldCard, clearSlot: dismissWorkSlot,
	back: leaveWorkChat,
	details: (id) => side.work.select(id),
});
// Whoever comes back to the page on another day reads "Yesterday" where "Today" stood, also before anything new comes.
document.addEventListener("visibilitychange", () => {
	if (document.hidden) return;
	arrangeRows();
	workChat.days();
});
// The cards of its questions follow their decisions as the cards of the message list do.
const syncListCards = syncCard, drawInboxList = renderInboxList;
syncCard = (decision, except = null) => {
	syncListCards(decision, except);
	const card = workChatHost.querySelector(`.approval[data-decision-id="${CSS.escape(decision.id)}"]`);
	if (card && card !== except) renderCardBody(card, decision);
};
renderInboxList = () => {
	drawInboxList();
	workChat.questions();
	tellDetail();
};
/** The work whose conversation shows, or null. */
let workShown = null;

function openWorkChat(id) {
	const phone = matchMedia(`(max-width: ${PHONE}px)`).matches;
	if (pages.at !== "work") openWork();
	// On a phone the conversation is a step of its own in the history, behind the one of the Work screen.
	if (workChatHost.hidden && phone) history.pushState({ page: "work", workChat: true }, "");
	workChatHost.hidden = false;
	// Not only out of reach: the drawing has layers of its own, which would show over the conversation. Hidden, it also stands still.
	$("work-page").hidden = true;
	els.app.classList.add("work-talk");
	workShown = id;
	// Beside the conversation stands the detail of the same work. On a phone it is a layer, which the conversation has a button for.
	if (!phone) side.work.select(id);
	workChat.open(id);
}

function hideWorkChat() {
	if (workChatHost.hidden) return;
	workChat.close();
	workShown = null;
	workChatHost.hidden = true;
	$("work-page").hidden = false;
	els.app.classList.remove("work-talk");
	if (pages.at === "work") $("work-page-title").focus();
}
window.addEventListener("popstate", () => { if (!history.state?.workChat) hideWorkChat(); });

function leaveWorkChat() {
	if (history.state?.workChat) history.back();
	else hideWorkChat();
}
// A work that left the board, by a press here or on another screen, takes its conversation with it: the detail beside it is of another work then.
const drawWorkStatus = renderWorkStatusAll;
renderWorkStatusAll = () => {
	drawWorkStatus();
	const { mode, slots } = boardView();
	if (workShown !== null && mode !== "unavailable" && !slots.some((row) => row?.id === workShown)) leaveWorkChat();
};

/** What the detail of a work shows of its conversation: only for the work whose conversation is on screen. */
const workTalk = {
	controls: (id) => (id === workShown ? workChat.controls : null),
	events: (id) => (id === workShown ? workChat.events() : []),
};
/** The detail asks for the events when it is drawn, so it is drawn again when the conversation has new ones. */
function tellDetail() {
	if (workShown !== null) side.work.talk(workTalk);
}
let workTodo = null;
const workTodoPane = {
	label: () => t("worktodo.tab"),
	mount(host, workId) {
		workTodo = mountWorkTodo(host, { t, send });
		workTodo.open(workId);
	},
	leave() {
		workTodo.close();
		workTodo = null;
	},
};
onLanguageChange(() => {
	workChat.language();
	workTodo?.language();
});
applyWaits.add((frame) => {
	if (frame.type === "state.snapshot") {
		// Every card then opens the conversation of its work, and the tour says so.
		const offered = frame.data.workChat === true;
		statusParts.onTalk = offered ? openWorkChat : undefined;
		statusParts.region.toggleAttribute("data-talk", offered);
		renderWorkStatusAll();
		side.work.talk(offered ? workTalk : null);
		side.work.offer(frame.data.workTodo === true ? workTodoPane : null);
	}
	workChat.frame(frame);
	if (frame.conv === `work:${workShown}` && frame.type !== "work.chat.delta") tellDetail();
	workTodo?.frame(frame);
});
renderSide();

// ---- the lines of the steps in the two chats ----
// A step is what the agent just did, one line each. They are hidden until the user turns them on, chat by chat (Settings, Display and
// language). The choice belongs to this browser (web/look.js), and another tab of it follows at once.
const stepSwitches = Object.entries({ main: $("toggle-steps"), work: $("toggle-work-steps") });

function renderSteps() {
	for (const [chat, button] of stepSwitches) renderStateSwitch(button, readSteps(localStorage, chat));
	showSteps();
	workChat.steps(readSteps(localStorage, "work"));
}

/**
 * The main chat as the switch says. Under another screen it has no height, and nobody can tell which row the user was reading: it takes
 * the choice when it is back, which its size says before it is painted.
 */
function showSteps() {
	const hide = !readSteps(localStorage, "main");
	if (els.messages.clientHeight === 0 || els.messages.classList.contains("no-steps") === hide) return;
	scroll.keep(rowsOf(els.messages), () => {
		els.messages.classList.toggle("no-steps", hide);
		arrangeRows();
	});
	updateScrollNav();
	fillViewport();
}
// The "1" of 4.0.0-beta means nothing to readSteps. This takes it out of the storage, and an open tab of that version hides its steps with
// it. A later version can drop this line: no choice depends on it.
for (const key of Object.values(STEPS_KEYS)) if (localStorage.getItem(key) === "1") localStorage.setItem(key, "0");
for (const [chat, button] of stepSwitches) button.onclick = () => {
	writeSteps(localStorage, chat, !readSteps(localStorage, chat));
	renderSteps();
};
new ResizeObserver(showSteps).observe(els.messages);
window.addEventListener("storage", renderSteps);
onLanguageChange(renderSteps);
// A gateway without the conversation of a work has nothing for its switch.
applyWaits.add((frame) => { if (frame.type === "state.snapshot") $("toggle-work-steps-row").hidden = frame.data.workChat !== true; });
renderSteps();
connect();

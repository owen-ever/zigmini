import { registerStrings, t } from "./i18n.js";
import strings from "./i18n/devlog.js";

registerStrings(strings);

/**
 * The chat line for a main turn end (turn.completed), or null. The work status drawing already shows whether Zig is working,
 * so a normal end appears only in this event log. An abnormal end ("interrupted") stays in the chat: a work report turn
 * interrupted on reattach has no other notice.
 */
export function chatTurnEndLine(data) {
	if (data.status === "completed") return null;
	return t("devlog.turnEnd", { status: data.status, error: data.error ? ` (${JSON.stringify(data.error)})` : "" });
}

const CATEGORY = {
	"message.user": "chat",
	"message.delta": "chat",
	"message.final": "chat",
	"message.precomment": "chat",
	"thinking.delta": "think",
	"thinking.final": "think",
	"progress.update": "tool",
	"action.request": "approval",
	"action.resolved": "approval",
	"turn.started": "turn",
	"turn.completed": "turn",
	error: "error",
	notice: "system",
	"omo.status": "system",
	"state.snapshot": "system",
	history: "system",
	"conversation.created": "system",
	"conversation.thread": "system",
	"memo.updated": "memo",
	"bookmark.updated": "system",
	"profile.updated": "system",
	"fonts.updated": "system",
	"voice.updated": "system",
	"voice.install.progress": "system",
	"version.available": "system",
	"update.progress": "system",
	"update.result": "system",
	"wake.heard": "voice",
	"clap.double": "voice",
	"tts.summary": "voice",
};

const clip = (s, n = 90) => {
	const t = String(s ?? "").replace(/\s+/g, " ").trim();
	return t.length > n ? `${t.slice(0, n)}…` : t;
};

function summary(type, d = {}) {
	switch (type) {
		case "message.user":
		case "message.final":
		case "message.precomment":
		case "thinking.final":
			return clip(d.text);
		case "message.delta":
		case "thinking.delta":
			return clip(d.delta);
		case "progress.update":
			return clip(`${d.kind ?? ""} ${d.status ?? ""} · ${d.summary ?? ""}`);
		case "action.request":
			return clip(d.title || d.method);
		case "action.resolved": {
			const a = d.answer ?? {};
			const v = a.kind === "value" ? a.value : a.kind === "confirm" ? (a.confirmed ? t("devlog.yes") : t("devlog.no")) : t("devlog.cancel");
			return clip(`${v} (${d.by})${a.reason ? ` · ${a.reason}` : ""}`);
		}
		case "turn.started":
			return t("devlog.turnStarted");
		case "turn.completed":
			return clip(t("devlog.turnCompleted", { status: d.status }));
		case "error":
		case "notice":
			return clip(d.message);
		case "omo.status":
			return clip(t("devlog.engineStatus", { status: d.status, detail: d.detail ? ` · ${d.detail}` : "" }));
		case "state.snapshot":
			return t("devlog.snapshot", { conversations: d.conversations?.length ?? 0, approvals: d.approvals?.length ?? 0, engine: d.omo });
		case "history":
			return t("devlog.history", { conversation: d.conv, count: d.events?.length ?? 0 });
		case "conversation.created":
			return clip(t("devlog.newConversation", { title: d.title }));
		case "conversation.thread":
			return clip(d.threadId);
		case "profile.updated":
			return clip(t("devlog.profile", { nickname: d.nickname ?? "", agent: d.agentName ? ` · ${t("devlog.agent")} ${d.agentName}` : "" }));
		case "voice.updated":
			return d.enabled === false ? t("devlog.voiceOff") : t("devlog.voiceOn");
		case "voice.install.progress":
			return clip(t("devlog.voiceInstall", { state: d.state, index: d.index, total: d.total, message: d.message ?? "" }));
		case "version.available":
			return clip(t("devlog.versionAvailable", { latest: d.latest ?? "?", current: d.current ?? "?" }));
		case "update.progress":
			return clip(t("devlog.updateProgress", { from: d.from ?? "?", to: d.to ?? "?", label: d.label ?? d.phase ?? "" }));
		case "update.result":
			return clip(t("devlog.updateResult", { result: d.ok ? t("devlog.success") : d.rolledBack ? t("devlog.rollback") : t("devlog.failure"), from: d.from ?? "?", to: d.to ?? "?" }));
		case "memo.updated":
			return t("devlog.memo", { count: d.text?.length ?? 0, size: d.width ? ` · ${d.width}×${d.height}` : "" });
		case "wake.heard":
			return clip(t("devlog.wakeHeard", { text: d.text ?? "", armed: d.armed ? ` · ${t("devlog.armed")}` : "", speaking: d.duringSpeech ? ` · ${t("devlog.speaking")}` : "" }));
		case "clap.double":
			return d.wakeWasOn ? t("devlog.clapWakeOff") : t("devlog.clapWakeOn");
		case "tts.summary":
			return clip(d.summary);
		case "input.text":
			return clip(d.text);
		case "input.action":
			return clip(`${d.actionId} → ${d.value ?? (d.confirmed !== undefined ? d.confirmed : t("devlog.cancel"))}`);
		case "hello":
			return clip(`${d.client} ${d.version}`);
		default:
			return clip(JSON.stringify(d));
	}
}

export function describeEvent(dir, obj) {
	const type = String(obj?.type ?? "?");
	const data = obj?.data ?? {};
	const out = dir === "out";
	const cat = out ? "out" : type === "notice" && data.level === "error" ? "error" : (CATEGORY[type] ?? "other");
	const streaming = !out && (type === "message.delta" || type === "thinking.delta");
	return {
		cat,
		type: type === "history.get" ? `history.get ${obj.conv ?? ""}`.trim() : type,
		text: type === "history.get" ? "" : summary(type, data),
		mergeKey: streaming ? `${type}:${data.itemId}` : null,
	};
}


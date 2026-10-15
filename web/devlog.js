/**
 * The chat line for a main turn end (turn.completed), or null. The 작업 상태 drawing already shows whether Zig is working,
 * so a normal end appears only in this event log. An abnormal end ("interrupted") stays in the chat: a work report turn
 * interrupted on reattach has no other notice.
 */
export function chatTurnEndLine(data) {
	if (data.status === "completed") return null;
	return `응답 완료: ${data.status}${data.error ? ` (${JSON.stringify(data.error)})` : ""}`;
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
	"profile.updated": "system",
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
			const v = a.kind === "value" ? a.value : a.kind === "confirm" ? (a.confirmed ? "예" : "아니오") : "취소";
			return clip(`${v} (${d.by})${a.reason ? ` · ${a.reason}` : ""}`);
		}
		case "turn.started":
			return "작업 시작";
		case "turn.completed":
			return clip(`응답 완료 · ${d.status}`);
		case "error":
		case "notice":
			return clip(d.message);
		case "omo.status":
			return clip(`omo ${d.status}${d.detail ? ` · ${d.detail}` : ""}`);
		case "state.snapshot":
			return `대화 ${d.conversations?.length ?? 0} · 승인 대기 ${d.approvals?.length ?? 0} · omo ${d.omo}`;
		case "history":
			return `${d.conv} 기록 ${d.events?.length ?? 0}건`;
		case "conversation.created":
			return clip(`새 대화 ${d.title}`);
		case "conversation.thread":
			return clip(d.threadId);
		case "profile.updated":
			return clip(`닉네임 ${d.nickname ?? ""}${d.agentName ? ` · 에이전트 ${d.agentName}` : ""}`);
		case "voice.updated":
			return d.enabled === false ? "음성 꺼짐" : "음성 켜짐";
		case "voice.install.progress":
			return clip(`음성 설치 ${d.state} ${d.index}/${d.total} ${d.message ?? ""}`);
		case "version.available":
			return clip(`새 버전 ${d.latest ?? "?"} (지금 ${d.current ?? "?"})`);
		case "update.progress":
			return clip(`업데이트 ${d.from ?? "?"} → ${d.to ?? "?"}: ${d.label ?? d.phase ?? ""}`);
		case "update.result":
			return clip(`업데이트 ${d.ok ? "성공" : d.rolledBack ? "실패, 되돌림" : "실패"} ${d.from ?? "?"} → ${d.to ?? "?"}`);
		case "memo.updated":
			return `쪽지 ${d.text?.length ?? 0}자${d.width ? ` · ${d.width}×${d.height}` : ""}`;
		case "wake.heard":
			return clip(`"${d.text ?? ""}"${d.armed ? " · 말씀하세요 상태" : ""}${d.duringSpeech ? " · 음성 답변 중" : ""}`);
		case "clap.double":
			return d.wakeWasOn ? "박수 두 번 → 호출어 끔" : "박수 두 번 → 호출어 켬";
		case "tts.summary":
			return clip(d.summary);
		case "input.text":
			return clip(d.text);
		case "input.action":
			return clip(`${d.actionId} → ${d.value ?? (d.confirmed !== undefined ? d.confirmed : "취소")}`);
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

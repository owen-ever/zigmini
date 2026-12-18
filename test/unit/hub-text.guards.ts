import { ok, strictEqual, throws } from "node:assert/strict";
import { join } from "node:path";
import type { Envelope } from "../../src/protocol.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { type Modules as RigModules, load as loadRig, withHub } from "./compaction-notices.guards.ts";

// Mutation guard tests for the hub's English/Korean chat text (improvement 253): the language picked when the text is made.

export interface Modules extends RigModules {
	readonly text: typeof import("../../src/server-text.ts");
	readonly transcript: typeof import("../../src/transcript.ts");
}

const message = (event: Envelope | undefined): unknown => (event?.data as { message?: unknown } | undefined)?.message;

/** Runs `body` with the mutant's own server language set to `lang`, then restores English. */
async function inLanguage(m: Modules, lang: "en" | "ko", body: () => void | Promise<void>): Promise<void> {
	m.text.setServerLanguage(() => lang);
	try {
		await body();
	} finally {
		m.text.setServerLanguage(() => "en");
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "compaction-notices-use-the-language-at-the-moment-they-are-made", run: (m) => withHub(m, async ({ hub, events }) => {
		const failed = (requestId: string) => {
			hub.onEvent({ type: "compaction_start", sessionId: "rpc-compact", reason: "threshold", requestId });
			hub.onEvent({ type: "compaction_end", sessionId: "rpc-compact", reason: "threshold", requestId, accepted: false, aborted: false,
				failure: { kind: "refused" } });
		};
		await inLanguage(m, "ko", () => failed("compact-ko"));
		failed("compact-en");
		const texts = events.filter((event) => event.type === "notice" || event.type === "error").map(message);
		strictEqual(texts[0], "대화 내용을 요약하고 있습니다. 완료될 때까지 기다려 주세요.");
		strictEqual(texts[1], "대화 요약에 실패했습니다. 이전 내용은 유지했습니다. 제공자가 요약을 거절했습니다. 원인을 해결한 뒤 다시 진행해 주세요.");
		strictEqual(texts[2], "Summarizing the conversation. Please wait until it finishes.");
		strictEqual(texts[3], "Could not summarize the conversation. The earlier content was kept. The provider refused the summary. Fix the cause, then try again.");
	}) },
	{ name: "rotation-reasons-are-named-in-the-asked-language", run: (m) => withHub(m, async ({ hub }) => {
		const label = (reason: string, lang: "en" | "ko") => (hub as unknown as { reasonLabel(reason: string, lang: string): string }).reasonLabel(reason, lang);
		strictEqual(label("size", "en"), "the session file reached 20 MB");
		strictEqual(label("size", "ko"), "세션 파일이 20MB에 닿음");
		strictEqual(label("compactions", "en"), "compaction ran 5 more times");
		strictEqual(label("compactions", "ko"), "압축이 5번 더 이어짐");
		ok(label("compaction_failed", "en").startsWith("the conversation summary failed "));
		ok(label("compaction_failed", "ko").startsWith("대화 요약이 "));
		strictEqual(label("manual", "en"), "requested directly");
		strictEqual(label("manual", "ko"), "직접 요청");
		strictEqual(label("manual_force", "en"), "forced by the user while work was in progress");
		strictEqual(label("manual_force", "ko"), "사용자가 작업 중에 강제로 새 세션을 요청함");
		strictEqual(label("age", "en"), "the session passed 3 hours and is idle");
		strictEqual(label("age", "ko"), "세션이 3시간을 넘겨 쉬는 중");
	}) },
	{ name: "a-refused-compact-notice-is-said-in-the-ui-language-and-a-protected-payload-fails", run: (m) => withHub(m, async ({ hub, events }) => {
		const refuse = (protectedPayload: boolean) =>
			(hub as unknown as { refuseCompact(conv: string, text: { en: string; ko: string }, protectedPayload: boolean): void })
				.refuseCompact("main", { en: "E", ko: "K" }, protectedPayload);
		await inLanguage(m, "ko", () => refuse(false));
		refuse(false);
		throws(() => refuse(true), /dispatch_failed/);
		const refused = events.filter((event) => (event.data as { kind?: string }).kind === "compact-refused").map(message);
		strictEqual(refused.join(","), "K,E,E");
	}) },
	{ name: "the-missed-answer-note-counts-in-both-languages", run: async (m) => {
		strictEqual(m.hub.recoveredNote(0), "");
		strictEqual(m.hub.recoveredNote(-1), "");
		strictEqual(m.hub.recoveredNote(1), " Filled in 1 missed answer.");
		strictEqual(m.hub.recoveredNote(3), " Filled in 3 missed answers.");
		await inLanguage(m, "ko", () => {
			strictEqual(m.hub.recoveredNote(1), " 놓친 답변 1개를 채웠습니다.");
			strictEqual(m.hub.recoveredNote(2), " 놓친 답변 2개를 채웠습니다.");
		});
	} },
	{ name: "the-transcript-names-a-session-change-in-the-ui-language", run: async (m) => {
		const base = { ts: "2026-11-01T00:00:00.000Z", conv: "main", session: null };
		const rotated = { reason: "manual", from: "/a.jsonl", to: "/b.jsonl" };
		strictEqual(m.transcript.toRecord("session.rotated", rotated, base)?.text, "Engine session switched (manual): /a.jsonl -> /b.jsonl");
		await inLanguage(m, "ko", () => {
			strictEqual(m.transcript.toRecord("session.rotated", rotated, base)?.text, "엔진 세션 교체 (manual): /a.jsonl -> /b.jsonl");
		});
		strictEqual(m.transcript.toRecord("session.compaction", rotated, base), null);
	} },
	{ name: "a-dialog-past-its-deadline-is-cancelled-with-a-reason-in-the-ui-language", run: async (m) => {
		const reasonAfterTimeout = (lang: "en" | "ko") => new Promise<string | null>((resolve, reject) => {
			m.text.setServerLanguage(() => lang);
			const limit = setTimeout(() => reject(new Error("dialog_timeout_not_settled")), 2000);
			new m.approvals.DialogGate(1).open({ actionId: `a-${lang}`, scope: "s", conv: "main", targetSessionPath: "/s", sourceRequestId: "r",
				legacyActionIds: [], method: "confirm", permission: false, title: "t", detail: "", options: [] }, (resolution) => {
				clearTimeout(limit);
				resolve(resolution.answer.kind === "cancel" && resolution.by === "timeout" ? resolution.answer.reason : null);
			});
		});
		try {
			strictEqual(await reasonAfterTimeout("ko"), "기한이 지나 자동으로 취소했습니다.");
			strictEqual(await reasonAfterTimeout("en"), "Cancelled automatically because the deadline passed.");
		} finally {
			m.text.setServerLanguage(() => "en");
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "private reasonLabel(reason: RotationReason, lang: Language)" },
	{ file: "src/hub.ts", anchor: "private refuseCompact(convId: string, message: Text" },
	{ file: "src/hub.ts", anchor: "export function recoveredNote(" },
	{ file: "src/transcript.ts", anchor: 'if (type === "session.rotated") {' },
	{ file: "src/approvals.ts", anchor: "const timer = setTimeout(() => {" },
];

export const load = async (src: string): Promise<Modules> => ({
	...await loadRig(src),
	text: await import(join(src, "server-text.ts")),
	transcript: await import(join(src, "transcript.ts")),
});

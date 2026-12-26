import { OmoCommandError, type OmoEvent } from "./omo/client.ts";
import type { OmoRpc } from "./omo/generations.ts";
import { sessionFileIn } from "./session-path.ts";

const INSTRUCTION =
	"[음성 요약 작업] 도구를 쓰지 말고, 형식 블록이나 머리말 없이, 아래 답변을 소리 내어 읽을 한국어 1~2문장으로 요약한 문장만 출력하세요. 파일 경로, 코드, 명령어는 빼거나 말로 풀어 주세요.\n---\n";
const ROTATE_AFTER = 20;
const TIMEOUT_MS = 30_000;

export interface SpeechSummaryOptions {
	sessionDir: string;
	cwd: string;
	models: Record<string, string>;
}

interface Worker {
	sessionId: string;
	uses: number;
}

interface Waiter {
	text: string;
	resolve: (text: string) => void;
}

interface AssistantMessage {
	role?: string;
	provider?: string;
	content?: { type?: string; text?: string }[];
}

export function parseSummaryModels(spec: string): Record<string, string> {
	const models: Record<string, string> = {};
	for (const pair of spec.split(",")) {
		const [provider, modelId] = pair.split("=").map((s) => s.trim());
		if (provider && modelId) models[provider] = modelId;
	}
	return models;
}

export class SpeechSummarizer {
	private readonly workers = new Map<string, Promise<Worker>>();
	private readonly workerSessions = new Set<string>();
	private readonly waiters = new Map<string, Waiter>();
	private queue: Promise<unknown> = Promise.resolve();
	private lastProvider: string | null = null;

	constructor(
		private readonly omo: OmoRpc,
		private readonly options: SpeechSummaryOptions,
	) {}

	onEvent(event: OmoEvent, fromMain = false): void {
		const sessionId = typeof event.sessionId === "string" ? event.sessionId : null;
		if (!sessionId) return;
		const message = event.message as AssistantMessage | undefined;
		if (!this.workerSessions.has(sessionId)) {
			if (fromMain && event.type === "message_end" && message?.role === "assistant" && message.provider) this.lastProvider = message.provider;
			return;
		}
		const waiter = this.waiters.get(sessionId);
		if (!waiter) return;
		if (event.type === "message_end" && message?.role === "assistant") {
			waiter.text = (message.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
		} else if (event.type === "agent_settled") {
			this.waiters.delete(sessionId);
			waiter.resolve(waiter.text.trim());
		}
	}

	reset(): void {
		this.workers.clear();
		this.workerSessions.clear();
		for (const waiter of this.waiters.values()) waiter.resolve("");
		this.waiters.clear();
	}

	summarize(text: string): Promise<string> {
		const run = this.queue.then(() => this.run(text));
		this.queue = run.catch(() => {});
		return run;
	}

	private async run(text: string): Promise<string> {
		const provider = this.lastProvider ?? Object.keys(this.options.models)[0];
		const modelId = provider ? this.options.models[provider] : undefined;
		if (!provider || !modelId) throw new Error(`no_summary_model:${provider ?? "none"}`);
		let worker = await this.worker(provider, modelId);
		const wait = (sessionId: string) => new Promise<string>((resolve) => this.waiters.set(sessionId, { text: "", resolve }));
		const ask = (sessionId: string) => this.omo.command("prompt", { sessionId, message: INSTRUCTION + text });
		let done = wait(worker.sessionId);
		try {
			await ask(worker.sessionId);
		} catch (error) {
			// Bug 714: an update can end the worker's session while its number is kept here. The refusal means the prompt never ran,
			// so the session is forgotten, a fresh one is opened and the summary is asked for once more.
			if (!(error instanceof OmoCommandError)) throw error;
			this.waiters.delete(worker.sessionId);
			await this.retire(provider, worker);
			worker = await this.worker(provider, modelId);
			done = wait(worker.sessionId);
			await ask(worker.sessionId);
		}
		worker.uses += 1;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const timeout = new Promise<string>((_, reject) => {
			timer = setTimeout(() => reject(new Error("summary_timeout")), TIMEOUT_MS);
		});
		try {
			const summary = await Promise.race([done, timeout]);
			if (!summary) throw new Error("summary_empty");
			return summary;
		} catch (error) {
			this.waiters.delete(worker.sessionId);
			await this.retire(provider, worker);
			throw error;
		} finally {
			clearTimeout(timer);
			if (worker.uses >= ROTATE_AFTER) await this.retire(provider, worker);
		}
	}

	private worker(provider: string, modelId: string): Promise<Worker> {
		let worker = this.workers.get(provider);
		if (!worker) {
			const sessionPath = sessionFileIn(this.options.sessionDir, `zgw-summary-${provider}-${Date.now()}.jsonl`);
			worker = this.omo
				.command<{ sessionId: string }>("open_session", {
					sessionPath,
					cwd: this.options.cwd,
					provider,
					modelId,
					thinkingLevel: "off",
					permissionPreset: "read-only",
					kind: "worker",
					auto_title: false,
				})
				.then((data) => {
					this.workerSessions.add(data.sessionId);
					return { sessionId: data.sessionId, uses: 0 };
				});
			worker.catch(() => this.workers.delete(provider));
			this.workers.set(provider, worker);
		}
		return worker;
	}

	private async retire(provider: string, worker: Worker): Promise<void> {
		if ((await this.workers.get(provider)) === worker) this.workers.delete(provider);
		this.workerSessions.delete(worker.sessionId);
		await this.omo.command("close_session", { sessionId: worker.sessionId }).catch(() => {});
	}
}

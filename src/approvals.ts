export type DialogMethod = "select" | "confirm" | "input" | "editor";

export interface DialogRequest {
	actionId: string;
	conv: string;
	method: DialogMethod;
	permission: boolean;
	title: string;
	detail: string;
	options: string[];
	createdAt: number;
	deadlineAt: number;
}

export type DialogAnswer = { kind: "value"; value: string } | { kind: "confirm"; confirmed: boolean } | { kind: "cancel"; reason: string | null };

export interface DialogResolution {
	actionId: string;
	answer: DialogAnswer;
	by: "user" | "timeout" | "cancelled";
}

type Resolver = (resolution: DialogResolution) => void;

export class DialogGate {
	private readonly pending = new Map<string, { request: DialogRequest; resolve: Resolver; timer: ReturnType<typeof setTimeout> }>();

	constructor(private readonly timeoutMs: number) {}

	open(request: Omit<DialogRequest, "createdAt" | "deadlineAt">, onResolved: Resolver): DialogRequest {
		const createdAt = Date.now();
		const full: DialogRequest = { ...request, createdAt, deadlineAt: createdAt + this.timeoutMs };
		const timer = setTimeout(() => {
			this.settle({ actionId: full.actionId, answer: { kind: "cancel", reason: "기한이 지나 자동으로 취소했습니다." }, by: "timeout" });
		}, this.timeoutMs);
		this.pending.set(full.actionId, { request: full, resolve: onResolved, timer });
		return full;
	}

	answer(actionId: string, answer: DialogAnswer): boolean {
		const entry = this.pending.get(actionId);
		if (!entry) return false;
		if (answer.kind === "value" && entry.request.method === "select" && !entry.request.options.includes(answer.value)) return false;
		return this.settle({ actionId, answer, by: "user" });
	}

	cancel(actionId: string, reason: string): boolean {
		return this.settle({ actionId, answer: { kind: "cancel", reason }, by: "cancelled" });
	}

	cancelConversation(conv: string, reason: string): void {
		for (const entry of [...this.pending.values()]) {
			if (entry.request.conv === conv) this.cancel(entry.request.actionId, reason);
		}
	}

	get(actionId: string): DialogRequest | null {
		return this.pending.get(actionId)?.request ?? null;
	}

	list(conv?: string): DialogRequest[] {
		return [...this.pending.values()].map((e) => e.request).filter((r) => conv === undefined || r.conv === conv);
	}

	private settle(resolution: DialogResolution): boolean {
		const entry = this.pending.get(resolution.actionId);
		if (!entry) return false;
		this.pending.delete(resolution.actionId);
		clearTimeout(entry.timer);
		entry.resolve(resolution);
		return true;
	}
}

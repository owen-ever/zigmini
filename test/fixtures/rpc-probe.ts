type EventBus = {
	on(channel: string, handler: (data: unknown) => void): () => void;
};

type RpcSurface = {
	emit(name: string, data: unknown): void;
	handle(name: string, handler: (data: unknown) => unknown | Promise<unknown>): void;
};

type DialogOptions = { timeout?: number };
type QuestionResponse = { status: string; answers: Record<string, unknown>; unanswered: string[]; autoResolvedAfterMs?: number };
type RuntimeContext = {
	readonly ui: {
		select(title: string, options: string[], opts?: DialogOptions): Promise<string | undefined>;
		confirm(title: string, message: string, opts?: DialogOptions): Promise<boolean>;
		input(title: string, placeholder?: string, opts?: DialogOptions): Promise<string | undefined>;
		editor(title: string, prefill?: string): Promise<string | undefined>;
		question?(request: {
			requestId: string;
			questions: { id: string; header: string; question: string; options: { label: string; description?: string }[]; multiSelect: boolean }[];
			waitForAnswer: boolean;
			timeoutMs: number;
		}): Promise<QuestionResponse>;
	};
};

type ProbeApi = {
	readonly sessionKind: string;
	readonly sessionContext: Readonly<Record<string, string>>;
	readonly events: EventBus;
	readonly rpc: RpcSurface;
	on(event: string, handler: (event: unknown, ctx: RuntimeContext) => unknown): void;
	registerTool(tool: unknown): void;
	getActiveTools(): string[];
	appendEntry(customType: string, data?: unknown): void;
};

type PermissionAsked = {
	readonly id: string;
	readonly sessionID: string;
	readonly permission: string;
	readonly patterns: readonly string[];
	readonly metadata: Readonly<Record<string, unknown>>;
	readonly correlationId?: string;
};

type PermissionReplied = {
	readonly requestID: string; readonly sessionID: string; readonly reply: string;
	readonly correlationId?: string; readonly source?: string; readonly choice?: string;
};
type InputRecord = { readonly inputId: string; readonly text?: string; readonly disposition?: string };

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}
function isStringArray(value: unknown): value is readonly string[] {
	return Array.isArray(value) && value.every((item) => typeof item === "string");
}
function parsePermissionAsked(value: unknown): PermissionAsked | undefined {
	if (!isRecord(value) || !isRecord(value.metadata) || !isStringArray(value.patterns)) return undefined;
	if (typeof value.id !== "string" || typeof value.sessionID !== "string" || typeof value.permission !== "string") return undefined;
	return { id: value.id, sessionID: value.sessionID, permission: value.permission, patterns: value.patterns, metadata: value.metadata,
		...(typeof value.correlationId === "string" ? { correlationId: value.correlationId } : {}) };
}
function parsePermissionReplied(value: unknown): PermissionReplied | undefined {
	if (!isRecord(value) || typeof value.requestID !== "string" || typeof value.sessionID !== "string" || typeof value.reply !== "string") return undefined;
	return { requestID: value.requestID, sessionID: value.sessionID, reply: value.reply,
		...(typeof value.correlationId === "string" ? { correlationId: value.correlationId } : {}),
		...(typeof value.source === "string" ? { source: value.source } : {}),
		...(typeof value.choice === "string" ? { choice: value.choice } : {}) };
}

export default function rpcProbe(pi: ProbeApi): void {
	const asked: PermissionAsked[] = [];
	const replied: PermissionReplied[] = [];
	const inputs = new Map<string, InputRecord>();
	const gates = new Map<string, {
		release: ReturnType<typeof Promise.withResolvers<void>>;
		held: ReturnType<typeof Promise.withResolvers<void>>;
		disposition: ReturnType<typeof Promise.withResolvers<string>>;
		inputId?: string;
	}>();
	let runtimeContext: RuntimeContext | undefined;
	const roleTool = pi.sessionKind === "worker" ? "zgw_worker_probe" : "zgw_main_probe";
	pi.rpc.handle("zgw.contract.input_gate", (data) => {
		if (!isRecord(data) || typeof data.token !== "string") throw new Error("invalid input gate");
		if (data.operation === "arm") {
			gates.set(data.token, { release: Promise.withResolvers<void>(), held: Promise.withResolvers<void>(), disposition: Promise.withResolvers<string>() });
			return;
		}
		const gate = gates.get(data.token);
		if (!gate) throw new Error("input gate missing");
		switch (data.operation) {
			case "held": return gate.held.promise;
			case "release": gate.release.resolve(); return;
			case "disposition": return gate.disposition.promise;
			default: throw new Error("unknown input gate operation");
		}
	});
	pi.on("input", async (event) => {
		if (!isRecord(event) || typeof event.text !== "string" || typeof event.inputId !== "string") return;
		for (const [token, gate] of gates) {
			if (!event.text.includes(token)) continue;
			gate.inputId = event.inputId;
			gate.held.resolve();
			await gate.release.promise;
		}
	});
	pi.on("input_disposition", (event) => {
		if (!isRecord(event) || typeof event.disposition !== "string") return;
		for (const gate of gates.values()) if (gate.inputId === event.inputId) gate.disposition.resolve(event.disposition);
	});
	pi.on("session_shutdown", () => { for (const gate of gates.values()) gate.release.resolve(); });

	pi.registerTool({
		name: roleTool,
		label: roleTool,
		description: "Role visibility contract probe",
		parameters: { type: "object", properties: {}, additionalProperties: false },
		async execute() {
			return { content: [{ type: "text", text: roleTool }], details: { roleTool } };
		},
	});
	if (pi.sessionKind === "worker") {
		pi.registerTool({
			name: "zgw_dialog_probe",
			label: "Dialog receipt probe",
			description: "Exercise an ordinary dialog from a real tool invocation",
			executionMode: "parallel",
			parameters: {
				type: "object",
				properties: { kind: { type: "string", enum: ["select", "confirm", "input", "editor"] }, marker: { type: "string" } },
				required: ["kind"],
				additionalProperties: false,
			},
			async execute(toolCallId: string, params: unknown, _signal: unknown, _onUpdate: unknown, ctx: RuntimeContext) {
				if (!isRecord(params) || typeof params.kind !== "string") throw new Error("invalid dialog tool params");
				let result: unknown;
				switch (params.kind) {
					case "select": result = await ctx.ui.select("Tool-owned select", ["alpha", "beta"]); break;
					case "confirm": result = await ctx.ui.confirm("Tool-owned confirm", "Continue?"); break;
					case "input": result = await ctx.ui.input("Tool-owned input", "value"); break;
					case "editor": result = await ctx.ui.editor("Tool-owned editor", "prefill"); break;
					default: throw new Error("unknown dialog tool kind");
				}
				const details = { kind: params.kind, marker: typeof params.marker === "string" ? params.marker : undefined, result, toolCallId };
				return { content: [{ type: "text", text: JSON.stringify(details) }], details };
			},
		});
	}
	pi.on("session_start", (_event, ctx) => {
		runtimeContext = ctx;
	});
	const context = (): RuntimeContext => {
		if (runtimeContext === undefined) throw new Error("runtime context unavailable");
		return runtimeContext;
	};
	const emitResult = (kind: string, result: unknown): unknown => {
		const data = { kind, result };
		pi.rpc.emit("zgw.contract.dialog_result", data);
		return data;
	};

	pi.events.on("permission_asked", (data) => {
		const event = parsePermissionAsked(data);
		if (event === undefined) return;
		asked.push(event);
		pi.appendEntry("zgw.contract.permission_asked", event);
		pi.rpc.emit("zgw.contract.permission_asked", event);
	});
	pi.events.on("permission_replied", (data) => {
		const event = parsePermissionReplied(data);
		if (event === undefined) return;
		replied.push(event);
		pi.appendEntry("zgw.contract.permission_replied", event);
		pi.rpc.emit("zgw.contract.permission_replied", event);
	});
	pi.events.on("input", (data) => {
		if (!isRecord(data) || typeof data.inputId !== "string") return;
		inputs.set(data.inputId, { inputId: data.inputId, ...(typeof data.text === "string" ? { text: data.text } : {}) });
	});
	pi.events.on("input_disposition", (data) => {
		if (!isRecord(data) || typeof data.inputId !== "string" || typeof data.disposition !== "string") return;
		inputs.set(data.inputId, { ...inputs.get(data.inputId), inputId: data.inputId, disposition: data.disposition });
	});

	pi.rpc.handle("zgw.contract.snapshot", () => ({
		sessionKind: pi.sessionKind,
		sessionContext: pi.sessionContext,
		activeTools: pi.getActiveTools(),
		asked,
		replied,
		inputs: [...inputs.values()],
	}));
	pi.rpc.handle("zgw.contract.append_entry", (data) => {
		if (!isRecord(data) || typeof data.customType !== "string") throw new Error("invalid append entry request");
		pi.appendEntry(data.customType, data.data);
		return { appended: true };
	});
	pi.rpc.handle("zgw.contract.environment", (data) => {
		if (!isRecord(data) || !isStringArray(data.names)) throw new Error("invalid environment request");
		return Object.fromEntries(data.names.map((name) => [name, process.env[name] ?? null]));
	});
	pi.rpc.handle("zgw.contract.timeout_select", async () => emitResult("timeout_select", await context().ui.select("Contract timeout", ["one"], { timeout: 25 })));
	pi.rpc.handle("zgw.contract.same_select", async (data) => {
		if (!isRecord(data) || typeof data.title !== "string" || !isStringArray(data.options)) throw new Error("invalid same-select request");
		return emitResult("same_select", await context().ui.select(data.title, [...data.options]));
	});
	pi.rpc.handle("zgw.contract.timeout_question", async () => {
		const question = context().ui.question;
		if (question === undefined) throw new Error("question UI unavailable");
		return emitResult("timeout_question", await question({
			requestId: "zgw-contract-timeout-question",
			questions: [{ id: "q1", header: "Timeout", question: "Choose one", options: [{ label: "one" }], multiSelect: false }],
			waitForAnswer: true,
			timeoutMs: 25,
		}));
	});
}

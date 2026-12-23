import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Envelope } from "../../src/protocol.ts";
import { type Capture, type CaptureOptions, captureOriginalInputs } from "../fixtures/compaction-original-input.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export interface Modules {
	readonly hub: typeof import("../../src/hub.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly client: typeof import("../../src/omo/client.ts");
	readonly security: typeof import("../../src/security-check.ts");
	readonly work: typeof import("../../src/work.ts");
	readonly original: typeof import("../../src/engine/original-input.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/engine/original-input.ts", anchor: "export function originalInputProtected(", lines: 4 },
	{ file: "src/engine/original-input.ts", anchor: "export function originalInput(", lines: 7 },
	{ file: "src/engine/original-input.ts", anchor: "export function validOriginalInput(", lines: 7 },
	{ file: "src/hub.ts", anchor: "rt.originalInputProtection = originalInputProtected(", lines: 1 },
	{ file: "src/hub.ts", anchor: "// Bug 357: only the accepted body is an original", lines: 6 },
	{ file: "src/hub.ts", anchor: "...(originalReceipt ? { originalInput: originalReceipt } : {}),", lines: 1 },
	{ file: "src/hub.ts", anchor: "private acceptedInputId(", lines: 7 },
	{ file: "src/hub.ts", anchor: "originalText: data.documentFallback ?", lines: 1 },
	{ file: "src/hub.ts", anchor: "await this.passLine(input.conv, this.enterLine(input.seq, { text: data.text, options: { originalText: data.text } }));", lines: 1 },
	{ file: "src/hub.ts", anchor: "private async logCompactionFallback(", lines: 10 },
	{ file: "src/hub.ts", anchor: "if (event.fallback !== undefined) void this.logCompactionFallback(", lines: 1 },
	{ file: "src/work.ts", anchor: "function delegatedOriginal(", lines: 6 },
	{ file: "src/work.ts", anchor: "binding.originalInput = originalInputProtected(", lines: 1 },
];

const SRC = { channel: "web" as const, adapter: "guard" };
const DOCUMENT = { id: "att-1", grantId: "grant-1", name: "plan.pdf", format: "pdf", bytes: 10, sha256: "0".repeat(64), readMode: "pages", pageCount: 1 };

type HubRig = { capture: Capture; store: InstanceType<Modules["store"]["Store"]>; hub: InstanceType<Modules["hub"]["Hub"]>; events: Envelope[] };

/** Real Hub and Store; only the engine RPC transport is the recording capture. `before` runs with the gateway still offline. */
async function withHub(m: Modules, options: CaptureOptions, run: (t: HubRig) => Promise<void>,
	before?: (store: InstanceType<Modules["store"]["Store"]>) => void): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-original-input-"));
	const store = new m.store.Store(dir);
	const capture = captureOriginalInputs(options);
	const events: Envelope[] = [];
	const rpc = Object.assign(new m.client.OmoClient("ws://127.0.0.1:1", "fixture", { onEvent() {}, onStatus() {} }), { command: capture.command });
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: join(dir, "sessions"), permissionPreset: "read-only", sttLanguage: "ko",
			rotation: { freshSessionCompactionFailures: 1 } }, (event) => events.push(event));
	hub.attachOmo(rpc as never);
	try {
		if (!store.getConversation("main")) store.createConversation("main", "main");
		before?.(store);
		await hub.onOmoStatus("ready");
		await run({ capture, store, hub, events });
	} finally {
		await hub.onOmoStatus("disconnected");
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

type WorkRig = { capture: Capture; store: InstanceType<Modules["store"]["Store"]>; router: InstanceType<Modules["work"]["WorkRouter"]>; workId: string; sessionPath: string };

/** Real Store and WorkRouter over the recording capture; the work's start command is pending until the test dispatches. */
async function withWork(m: Modules, options: CaptureOptions, run: (t: WorkRig) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-original-work-"));
	const store = new m.store.Store(dir);
	const capture = captureOriginalInputs(options);
	store.createConversation("main", "main");
	const { work } = store.createWork({ ownerConv: "main", title: "public", goal: "write the report", cwd: "/work",
		sessionPath: "/sessions/original-work.jsonl", requestKey: "original-start", sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "write the report" } });
	const router = new m.work.WorkRouter(store, { currentStatus: "ready", command: capture.command, send() {} } as never,
		{ sessionDir: "/sessions", permissionPreset: "read-only", onPublished() {}, onError() {} });
	try {
		await run({ capture, store, router, workId: work.id, sessionPath: work.sessionPath });
	} finally {
		router.stop?.();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

function lastSeq(store: HubRig["store"], type: string): number {
	return store.lastSeq("main", type);
}

function storedText(store: HubRig["store"], seq: number): unknown {
	return (store.getEvent(seq)?.data as { text?: unknown } | undefined)?.text;
}

/** Each "compaction_fallback"/"compaction_failed" line, parsed back into its fields, until `count` lines arrived. */
async function captureLog(run: (lines: { line: string; fields: Record<string, unknown> }[], next: (count: number) => Promise<void>) => Promise<void>): Promise<void> {
	const lines: { line: string; fields: Record<string, unknown> }[] = [];
	const waiters: { count: number; resolve: () => void }[] = [];
	const original = console.error;
	console.error = (...args: unknown[]) => {
		if (args[0] !== "compaction_failed" && args[0] !== "compaction_fallback") return;
		lines.push({ line: String(args[0]), fields: JSON.parse(String(args[1])) as Record<string, unknown> });
		for (const waiter of [...waiters]) if (lines.length >= waiter.count) {
			waiters.splice(waiters.indexOf(waiter), 1);
			waiter.resolve();
		}
	};
	try {
		await run(lines, (count) => lines.length >= count ? Promise.resolve() : new Promise<void>((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error(`log_lines_missing: ${lines.length}/${count}`)), 5_000);
			waiters.push({ count, resolve: () => { clearTimeout(timer); resolve(); } });
		}));
	} finally {
		console.error = original;
	}
}

const FALLBACK = { kind: "timeout", provider: "fixture-provider", model: "fixture-model", error: "summary timed out",
	inputTokens: 1200, inputTokensSource: "estimate", requestSent: true, skippedRequest: false };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "accepted body and decision answers retain receipt: typed text with a reference keeps the body apart from the wire", run: (m) => withHub(m, { protection: 1 }, async (t) => {
		// Given: an earlier message that the next one quotes.
		await t.hub.sendText("main", "earlier note", SRC, "owner");
		const quoted = lastSeq(t.store, "message.user");
		// When: the owner sends text with inner spacing, CRLF and the reference.
		await t.hub.sendText("main", "  follow  up\r\nsecond line  ", SRC, "owner", [], [quoted]);
		const seq = lastSeq(t.store, "message.user");
		// Then: the receipt holds exactly the stored body; the composed wire message is not an original.
		const prompt = t.capture.prompts()[1]!;
		const receipt = t.capture.receipts()[1];
		deepStrictEqual(receipt, { version: 1, inputId: prompt.clientInputId, origin: "human", receiptId: `zgw:message:${seq}`,
			textBlocks: ["follow  up\r\nsecond line"] });
		strictEqual(storedText(t.store, seq), "follow  up\r\nsecond line");
		ok(String(prompt.message).includes("earlier note") && prompt.message !== "follow  up\r\nsecond line");
		strictEqual(t.capture.receipts()[0]?.receiptId, `zgw:message:${quoted}`);
		ok(t.capture.receipts()[0]?.inputId !== receipt?.inputId);
	}) },
	{ name: "accepted body and decision answers retain receipt: a decision-inbox answer to main sends the stored record text", run: (m) => withHub(m, { protection: 1 }, async (t) => {
		// Given: the decision inbox atomically accepted the owner's answer as a main user message.
		const text = `ZGW_DECISION_COMMAND ${JSON.stringify({ decision_id: "d-1", response: { value: "yes" } })}`;
		const input = t.store.acceptMainUser("main", { text, src: { channel: "web", adapter: "decision-inbox" }, trust: "owner", decision_id: "d-1" });
		// When: the hub dispatches it.
		await t.hub.dispatchDecisionMain(input);
		// Then: the receipt is the stored record's text under that record's sequence.
		const prompt = t.capture.prompts()[0]!;
		deepStrictEqual(t.capture.receipts()[0], { version: 1, inputId: prompt.clientInputId, origin: "human",
			receiptId: `zgw:message:${input.seq}`, textBlocks: [text] });
		// The answer is dispatched as an admitted input exactly once.
		ok(t.store.eventsAfter("main", 0, -1).some((event) => event.type === "main.user.dispatched" &&
			(event.data as { message_seq?: unknown }).message_seq === input.seq));
	}) },
	{ name: "accepted body and decision answers retain receipt: definitely-unsent documents replay their body, not the document wrapper", run: (m) => {
		const seqs: number[] = [];
		return withHub(m, { protection: 1 }, async (t) => {
			// Then: the typed body is the original; the document-only fallback text is not typed and has no receipt.
			const prompts = t.capture.prompts();
			strictEqual(prompts.length, 2);
			ok(String(prompts[0]!.message).includes("plan.pdf") && String(prompts[0]!.message).endsWith("read the plan"));
			deepStrictEqual(t.capture.receipts()[0], { version: 1, inputId: prompts[0]!.clientInputId, origin: "human",
				receiptId: `zgw:message:${seqs[0]}`, textBlocks: ["read the plan"] });
			strictEqual(t.capture.receipts()[1], null);
			ok(typeof prompts[1]!.clientInputId === "string");
		}, (store) => {
			// Given: two accepted, never-dispatched inputs with documents (one without typed text) waiting for recovery.
			seqs.push(store.acceptMainUser("main", { text: "read the plan", src: SRC, trust: "owner", attachments: [DOCUMENT] }).seq);
			seqs.push(store.acceptMainUser("main", { text: "[Attached: plan.pdf]", documentFallback: true, src: SRC, trust: "owner", attachments: [DOCUMENT] }).seq);
		});
	} },
	{ name: "accepted body and decision answers retain receipt: a replay of an accepted input keeps its input id and receipt", run: (m) => {
		let seq = 0;
		return withHub(m, { protection: 1 }, async (t) => {
			// Then: the replay reuses the recorded input id, as both clientInputId and the receipt's inputId.
			const prompt = t.capture.prompts().at(-1)!;
			strictEqual(prompt.clientInputId, "input-replay-1");
			deepStrictEqual(t.capture.receipts().at(-1), { version: 1, inputId: "input-replay-1", origin: "human",
				receiptId: `zgw:message:${seq}`, textBlocks: ["replayed ask"] });
		}, (store) => {
			// Given: an accepted input whose main.input was recorded but whose dispatch never completed.
			seq = store.acceptMainUser("main", { text: "replayed ask", src: SRC, trust: "owner" }).seq;
			store.appendEvent("main", "main.input", { origin: "user", input_ref: { message_seq: seq }, session_path: null, handoff: null,
				input_id: "input-replay-1", wire_message: "replayed ask", native_identity: true });
			// A later main.input of another origin for the same message is not this input's dispatch.
			store.appendEvent("main", "main.input", { origin: "collaboration", input_ref: { message_seq: seq }, session_path: null, handoff: null,
				input_id: "input-other-origin", wire_message: "replayed ask", native_identity: true });
		});
	} },
	{ name: "composed history and watcher messages are not new instructions: an engine without the capability gets no receipt", run: async (m) => {
		for (const options of [{}, { protection: 2 }, { protection: "1" }, { protection: 1, clientInputIdentity: false }] as CaptureOptions[]) {
			await withHub(m, options, async (t) => {
				// When: the owner sends text to an engine that does not report exactly version 1 with client input identity.
				await t.hub.sendText("main", "plain ask", SRC, "owner");
				// Then: the prompt has no originalInput field at all.
				const prompt = t.capture.prompts()[0]!;
				ok(!("originalInput" in prompt), JSON.stringify(options));
				strictEqual(prompt.clientInputId !== undefined, options.clientInputIdentity !== false);
			});
		}
	} },
	{ name: "accepted body and decision answers retain receipt: work start, instruct and a decision answer are delegated originals", run: (m) => withWork(m, { protection: 1 }, async (t) => {
		// Given: the start command, an instruction and a decision answer, in that order.
		await t.router.dispatch(t.workId);
		t.store.addWorkCommand(t.workId, { kind: "instruct", requestKey: "instruct-1", sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "add a summary" } });
		await t.router.dispatch(t.workId);
		t.store.addWorkCommand(t.workId, { kind: "instruct", requestKey: "decision:sub-1", sourceSessionPath: "/sessions/main.jsonl",
			payload: { decision_id: "d-2", response: { value: "B" }, instructions: "The user answered B" } });
		await t.router.dispatch(t.workId);
		// Then: each receipt is the exact envelope sent, delegated, keyed by the command id.
		const prompts = t.capture.prompts();
		strictEqual(prompts.length, 3);
		prompts.forEach((prompt, index) => {
			deepStrictEqual(t.capture.receipts()[index], { version: 1, inputId: prompt.clientInputId, origin: "delegated",
				receiptId: `zgw:work-command:${String(prompt.clientInputId)}`, textBlocks: [prompt.message] });
		});
		ok(String(prompts[0]!.message).includes("\"kind\":\"start\""));
		ok(String(prompts[2]!.message).includes("The user answered B"));
	}) },
	{ name: "composed history and watcher messages are not new instructions: watcher status requests and cancels carry no receipt", run: (m) => withWork(m, { protection: 1 }, async (t) => {
		await t.router.dispatch(t.workId);
		// When: the watcher asks for status, then a cancel follows.
		t.router.requestStatus(t.workId, "watch-1", "Report your status");
		await t.router.dispatch(t.workId);
		t.store.addWorkCommand(t.workId, { kind: "cancel", requestKey: "cancel-1", sourceSessionPath: "/sessions/main.jsonl", payload: { reason: "done", mode: "cooperative" } });
		await t.router.dispatch(t.workId);
		// Then: only the start carried a receipt.
		const prompts = t.capture.prompts();
		strictEqual(prompts.length, 3);
		ok(String(prompts[1]!.message).includes("status_request"));
		deepStrictEqual(t.capture.receipts().map((receipt) => receipt?.origin ?? null), ["delegated", null, null]);
		ok(!("originalInput" in prompts[1]!) && !("originalInput" in prompts[2]!));
	}) },
	{ name: "composed history and watcher messages are not new instructions: a merge notice (work 3680071a) carries no receipt", run: (m) => withWork(m, { protection: 1 }, async (t) => {
		await t.router.dispatch(t.workId);
		// When: another work's merge notice reaches this work as an informational command.
		t.store.addWorkCommand(t.workId, { kind: "instruct", requestKey: "merge-notice-1", sourceSessionPath: t.sessionPath,
			payload: { instructions: "Gateway merge notice (informational, no report needed).", notice: "merge" } });
		await t.router.dispatch(t.workId);
		// Then: only the start carried a receipt.
		const prompts = t.capture.prompts();
		strictEqual(prompts.length, 2);
		ok(String(prompts[1]!.message).includes("Gateway merge notice"));
		deepStrictEqual(t.capture.receipts().map((receipt) => receipt?.origin ?? null), ["delegated", null]);
		ok(!("originalInput" in prompts[1]!));
	}) },
	{ name: "composed history and watcher messages are not new instructions: a work on an older engine gets no receipt", run: (m) => withWork(m, {}, async (t) => {
		await t.router.dispatch(t.workId);
		const prompt = t.capture.prompts()[0]!;
		ok(!("originalInput" in prompt));
		strictEqual(typeof prompt.clientInputId, "string");
	}) },
	{ name: "a fallback compaction logs one fallback line and never counts toward rotation", run: (m) => withHub(m, { protection: 1 }, async (t) => {
		await t.hub.sendText("main", "start a session", SRC, "owner");
		const sessionId = String(t.capture.prompts()[0]!.sessionId);
		await captureLog(async (lines, next) => {
			// When: a blocking compaction ends with a deterministic fallback, then one ends as a genuine success.
			t.hub.onEvent({ type: "compaction_start", sessionId, reason: "threshold", requestId: "fb-1" });
			t.hub.onEvent({ type: "compaction_end", sessionId, reason: "threshold", requestId: "fb-1", accepted: true, aborted: false,
				result: { summary: "fallback" }, fallback: FALLBACK });
			t.hub.onEvent({ type: "compaction_start", sessionId, reason: "threshold", requestId: "ok-1" });
			t.hub.onEvent({ type: "compaction_end", sessionId, reason: "threshold", requestId: "ok-1", accepted: true, aborted: false, result: { summary: "fine" } });
			t.hub.onEvent({ type: "compaction_end", sessionId, reason: "overflow", requestId: "fb-2", accepted: true, aborted: false,
				result: { summary: "skipped" }, fallback: { kind: "empty", provider: "unlisted", model: "x", skippedRequest: true } });
			t.hub.onEvent({ type: "compaction_end", sessionId, reason: "Not A Route", requestId: "fb-3", accepted: true, aborted: false,
				result: { summary: "odd route" }, fallback: { kind: "empty" } });
			t.hub.onEvent({ type: "compaction_end", sessionId, reason: "threshold", requestId: "fb-4", accepted: true, aborted: false,
				result: { summary: "null fallback" }, fallback: null });
			await next(4);
			// Then: one fallback line per fallback, in the compaction_failed format plus route and skippedRequest; no rotation.
			deepStrictEqual(lines[0], { line: "compaction_fallback", fields: { failureKind: "timeout", provider: "unknown", model: "unknown",
				error: "summary timed out", inputTokens: 1200, inputTokensSource: "estimate", requestSent: true, route: "threshold", skippedRequest: false } });
			deepStrictEqual(lines[1], { line: "compaction_fallback", fields: { failureKind: "empty", provider: "unknown", model: "unknown",
				error: "unknown", inputTokens: "unknown", inputTokensSource: "unknown", requestSent: "unknown", route: "overflow", skippedRequest: true } });
			strictEqual(lines[2]?.fields.route, "unknown");
			strictEqual(lines[2]?.fields.skippedRequest, "unknown");
			strictEqual(lines[3]?.fields.failureKind, "provider");
			strictEqual(lines.length, 4);
		});
		strictEqual(t.events.filter((event) => event.type === "session.rotated").length, 0);
		strictEqual(t.capture.calls.filter((call) => call.type === "close_session").length, 0);
	}) },
	{ name: "a genuine failure still logs compaction_failed and rotates at the limit", run: (m) => withHub(m, { protection: 1 }, async (t) => {
		await t.hub.sendText("main", "start a session", SRC, "owner");
		const sessionId = String(t.capture.prompts()[0]!.sessionId);
		await captureLog(async (lines, next) => {
			t.hub.onEvent({ type: "compaction_start", sessionId, reason: "threshold", requestId: "f-1" });
			t.hub.onEvent({ type: "compaction_end", sessionId, reason: "threshold", requestId: "f-1", accepted: false, aborted: false,
				failure: { kind: "quota", provider: "p", model: "m" }, errorMessage: "Compaction failed; previous context retained" });
			await next(1);
			deepStrictEqual(lines.map((line) => line.line), ["compaction_failed"]);
		});
		strictEqual(t.events.filter((event) => event.type === "session.rotated").length, 1);
	}) },
	{ name: "receipt contract rejects an id mismatch and a malformed receipt", run: async (m) => {
		const receipt = { version: 1, inputId: "in-1", origin: "human", receiptId: "zgw:message:1", textBlocks: ["text"] };
		strictEqual(m.original.validOriginalInput(receipt, "in-1"), true);
		strictEqual(m.original.validOriginalInput(receipt, "in-2"), false);
		strictEqual(m.original.validOriginalInput(null, "in-1"), false);
		strictEqual(m.original.validOriginalInput("in-1", "in-1"), false);
		for (const bad of [{ inputId: "", origin: "human" }, { inputId: "in-1", origin: "agent" }] as const) {
			let thrown = "";
			try { m.original.originalInput({ receiptId: "zgw:message:1", text: "text", ...bad } as Parameters<typeof m.original.originalInput>[0]); }
			catch (error) { thrown = error instanceof Error ? error.message : String(error); }
			strictEqual(thrown, "original_input_invalid");
		}
	} },
];

export const load = async (src: string): Promise<Modules> => ({
	hub: await import(join(src, "hub.ts")), store: await import(join(src, "store.ts")), approvals: await import(join(src, "approvals.ts")),
	client: await import(join(src, "omo/client.ts")), security: await import(join(src, "security-check.ts")), work: await import(join(src, "work.ts")),
	original: await import(join(src, "engine/original-input.ts")),
});

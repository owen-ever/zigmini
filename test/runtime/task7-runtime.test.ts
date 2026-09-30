import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { OmoEvent } from "../../src/omo/client.ts";
import { startHarness } from "../contract/harness.ts";

type NativeMessage = {
	readonly role?: string;
	readonly clientInputId?: string;
	readonly content?: string | readonly { type?: string; text?: string }[];
};
type Entry = { readonly type?: string; readonly message?: NativeMessage };

function messageText(message: NativeMessage): string {
	return typeof message.content === "string" ? message.content :
		(message.content ?? []).filter((part) => part.type === "text").map((part) => part.text ?? "").join("");
}

test("candidate RPC preserves exact input identity through plain, duplicate, skill and template inputs and reopen", async () => {
	const h = await startHarness();
	try {
		const prompts = join(h.agentDir, "prompts");
		const skills = join(h.agentDir, "skills", "identity-probe");
		mkdirSync(prompts, { recursive: true });
		mkdirSync(skills, { recursive: true });
		writeFileSync(join(prompts, "identity-template.md"), "ZGW_TEST_MAIN_PING $1\n");
		writeFileSync(join(skills, "SKILL.md"),
			"---\nname: identity-probe\ndescription: Isolated input identity probe\n---\nReturn the requested fixture token.\n");
		const path = join(h.sessionDir, "identity.jsonl");
		const source = await h.omo.command<{ sessionId: string; state: { clientInputIdentity?: boolean; queueEpoch?: string } }>("open_session", {
			sessionPath: path, cwd: h.workDir, kind: "worker", auto_title: false, retain_on_disconnect: true,
		});
		expect(source.state.clientInputIdentity).toBe(true);
		expect(source.state.queueEpoch).toBeString();
		const specs = [
			{ text: "ZGW_TEST_MAIN_PING duplicate", transformed: false },
			{ text: "ZGW_TEST_MAIN_PING duplicate", transformed: false },
			{ text: "/identity-template template_result", transformed: true },
			{ text: "/skill:identity-probe ZGW_TEST_MAIN_PING skill_result", transformed: true },
		];
		const ids: string[] = [];
		for (const spec of specs) {
			const id = crypto.randomUUID();
			ids.push(id);
			const mark = h.events.length;
			const matches = (event: OmoEvent) => event.sessionId === source.sessionId && h.events.indexOf(event) >= mark;
			const consumed = h.waitForEvent("identified native user", (event) =>
				matches(event) && event.type === "message_end" &&
				(event.message as NativeMessage | undefined)?.role === "user" &&
				(event.message as NativeMessage | undefined)?.clientInputId === id);
			const idle = consumed.then((native) => h.waitForEvent("identified native input idle", (event) =>
				event.sessionId === source.sessionId && event.type === "agent_idle" &&
				h.events.indexOf(event) > h.events.indexOf(native)));
			const submitted = (async () => {
				const receipt = await h.omo.command<{ disposition: string }>("prompt", {
					sessionId: source.sessionId, message: spec.text, clientInputId: id,
					streamingBehavior: "steer", sessionTitlePrompt: false,
				});
				expect(["started", "queued"]).toContain(receipt.disposition);
				if (receipt.disposition !== "queued") return;
				const queueMark = h.events.length;
				const state = await h.omo.command<{
					isStreaming: boolean; queueEpoch: string; ordered: { clientInputId?: string }[];
				}>("get_state", { sessionId: source.sessionId });
				if (!state.ordered.some((input) => input.clientInputId === id)) return;
				if (state.isStreaming) {
					await h.waitForEvent("queued input run idle", (event) =>
						event.sessionId === source.sessionId && event.type === "agent_idle" &&
						h.events.indexOf(event) >= queueMark);
				}
				const resumed = await h.omo.command<{ disposition: string }>("resume_queued_input", {
					sessionId: source.sessionId, clientInputId: id, queueEpoch: state.queueEpoch,
				});
				expect(["scheduled", "busy", "not_queued"]).toContain(resumed.disposition);
			})();
			const observed = Promise.all([consumed, idle, submitted]);
			const [native] = await observed;
			const text = messageText(native.message as NativeMessage);
			if (spec.transformed) expect(text).not.toBe(spec.text);
			else expect(text).toBe(spec.text);
			const history = await h.omo.command<{ entries: Entry[] }>("get_entries", { sessionId: source.sessionId });
			expect(history.entries.filter((entry) => entry.type === "message" &&
				entry.message?.role === "user" && entry.message.clientInputId === id)).toHaveLength(1);
		}
		await expect(h.omo.command("prompt", { sessionId: source.sessionId, message: "invalid identity", clientInputId: "" }))
			.rejects.toThrow("clientInputId");
		await h.omo.command("close_session", { sessionId: source.sessionId });
		const reopened = await h.omo.command<{ sessionId: string; state: { queueEpoch: string } }>("open_session", {
			sessionPath: path, cwd: h.workDir, kind: "worker", auto_title: false,
		});
		expect(reopened.state.queueEpoch).not.toBe(source.state.queueEpoch);
		const history = await h.omo.command<{ entries: Entry[] }>("get_entries", { sessionId: reopened.sessionId });
		expect(history.entries.filter((entry) => entry.message?.role === "user" && ids.includes(entry.message.clientInputId ?? ""))
			.map((entry) => entry.message?.clientInputId)).toEqual(ids);
		console.log(`INPUT_IDENTITY_TRACE ${JSON.stringify({ ids, distinctIdentities: new Set(ids).size, transformations: 2, reopened: true })}`);
	} finally {
		await h.stop();
	}
}, 120_000);

test("candidate atomically resumes an identified stranded input without duplicate or stale replay", async () => {
	const h = await startHarness({ extensions: [new URL("../fixtures/rpc-probe.ts", import.meta.url).pathname] });
	const gate = `resume_${crypto.randomUUID().replaceAll("-", "")}`;
	const token = `held_${crypto.randomUUID()}`;
	const inputId = crypto.randomUUID();
	let sessionId: string | undefined;
	let prompt: Promise<unknown> | undefined;
	const control = async (operation: string, method: string) => {
		const response = await fetch(`${h.fakeModelUrl}/__control/${operation}/${gate}`, { method, signal: AbortSignal.timeout(30_000) });
		if (!response.ok) throw new Error(`model_gate_${operation}:${response.status}`);
	};
	const inputGate = (operation: string) => h.omo.command("extension_request", {
		sessionId, name: "zgw.contract.input_gate", data: { operation, token },
	});
	try {
		const source = await h.omo.command<{ sessionId: string; state: { clientInputIdentity?: boolean; queueEpoch: string } }>("open_session", {
			sessionPath: join(h.sessionDir, "resume.jsonl"), cwd: h.workDir,
			kind: "worker", auto_title: false, retain_on_disconnect: true, permissionPreset: "read-only",
		});
		sessionId = source.sessionId;
		expect(source.state.clientInputIdentity).toBe(true);
		const mark = h.events.length;
		const matches = (event: OmoEvent) => event.sessionId === source.sessionId && h.events.indexOf(event) >= mark;
		await control("hold", "POST");
		const permission = h.waitForEvent("held run permission", (event) => matches(event) &&
			event.type === "extension_ui_request" && event.method === "select");
		const entered = control("entered", "GET");
		await Promise.all([
			permission.then((event) => h.omo.send({ type: "extension_ui_response", sessionId, id: event.id, value: "Allow once" })),
			entered,
			h.omo.command("prompt", { sessionId, message: `ZGW_TEST_INBOX_WRITE_HOLD ${gate}`, clientInputId: crypto.randomUUID(), streamingBehavior: "steer" }),
		]);
		await inputGate("arm");
		const held = inputGate("held");
		prompt = h.omo.command("prompt", {
			sessionId, message: `ZGW_TEST_MAIN_PING ${token}`, clientInputId: inputId, streamingBehavior: "steer",
		});
		// Attach a handler immediately; the actual receipt is still awaited below.
		const receipt = Promise.all([held, prompt]);
		await held;
		const settleMark = h.events.length;
		const priorIdle = h.waitForEvent("prior run idle before late enqueue", (event) =>
			event.sessionId === sessionId && h.events.indexOf(event) >= settleMark && event.type === "agent_idle");
		await Promise.all([priorIdle, control("release", "POST")]);
		await inputGate("release");
		const [, acknowledged] = await receipt;
		expect(acknowledged).toMatchObject({ disposition: "queued" });
		const queued = await h.omo.command<{ isStreaming: boolean; queueEpoch: string; ordered: { clientInputId?: string }[] }>("get_state", { sessionId });
		expect(queued.isStreaming).toBe(false);
		expect(queued.ordered.map((input) => input.clientInputId)).toEqual([inputId]);
		const resume = (id: string, epoch: string) => h.omo.command<{ disposition: string }>("resume_queued_input", {
			sessionId, clientInputId: id, queueEpoch: epoch,
		});
		expect((await resume(inputId, "stale-epoch")).disposition).toBe("stale_epoch");
		expect((await resume(crypto.randomUUID(), queued.queueEpoch)).disposition).toBe("not_queued");
		const requestsBefore = h.fakeModelRequests().length;
		const resumedMark = h.events.length;
		const consumed = h.waitForEvent("resumed original user", (event) => event.sessionId === sessionId &&
			h.events.indexOf(event) >= resumedMark && event.type === "message_end" &&
			(event.message as NativeMessage | undefined)?.clientInputId === inputId);
		const idle = consumed.then((native) => h.waitForEvent("resumed original idle", (event) =>
			event.sessionId === sessionId && h.events.indexOf(event) > h.events.indexOf(native) && event.type === "agent_idle"));
		const [responses] = await Promise.all([
			Promise.all([resume(inputId, queued.queueEpoch), resume(inputId, queued.queueEpoch)]), consumed, idle,
		]);
		expect(responses.some((response) => response.disposition === "scheduled")).toBe(true);
		expect((await resume(inputId, queued.queueEpoch)).disposition).toBe("not_queued");
		const history = await h.omo.command<{ entries: Entry[] }>("get_entries", { sessionId });
		expect(history.entries.filter((entry) => entry.message?.role === "user" && entry.message.clientInputId === inputId)).toHaveLength(1);
		expect(history.entries.filter((entry) => entry.message?.role === "assistant" && messageText(entry.message) === token)).toHaveLength(1);
		expect(h.fakeModelRequests().length - requestsBefore).toBe(1);
		console.log(`ATOMIC_RESUME_TRACE ${JSON.stringify({ inputId, dispositions: responses.map((response) => response.disposition), consumed: 1, modelRequests: 1, staleRejected: true, replayNoop: true })}`);
	} finally {
		try {
			if (sessionId) await inputGate("release");
			await control("release", "POST");
			if (prompt) await Promise.allSettled([prompt]);
		} finally {
			await h.stop();
		}
	}
}, 120_000);

import { expect, test } from "bun:test";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { OmoEvent } from "../../src/omo/client.ts";
import { startHarness } from "../contract/harness.ts";

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function binding(event: OmoEvent) {
	const value = event.nativePermission;
	if (!record(value) || typeof value.requestID !== "string" || typeof value.sessionID !== "string" ||
		typeof value.correlationId !== "string") throw new Error("native_binding_missing");
	return { requestID: value.requestID, sessionID: value.sessionID, correlationId: value.correlationId };
}

test("candidate native permission identity survives the real transport without changing choices or confusing identical dialogs", async () => {
	const h = await startHarness({ extensions: [new URL("../fixtures/rpc-probe.ts", import.meta.url).pathname] });
	const trace: unknown[] = [];
	try {
		const protocol = await h.omo.command<{ launch_profile: { core: { session_runtime: string } } }>("get_protocol_info");
		const runtime = protocol.launch_profile.core.session_runtime;
		expect(runtime).toBe(process.env.ZGW_TEST_SESSION_RUNTIME ?? "in-process");
		async function request(label: string) {
			const cwd = join(h.workDir, label);
			mkdirSync(cwd, { recursive: true });
			const opened = await h.omo.command<{ sessionId: string }>("open_session", {
				sessionPath: join(h.sessionDir, `${label}.jsonl`), cwd, kind: "worker", auto_title: false,
				permissionPreset: "read-only", retain_on_disconnect: true,
				context: { zgw_role: "work", zgw_work: label, zgw_conv: "main" },
			});
			const mark = h.events.length;
			const same = (event: OmoEvent) => event.sessionId === opened.sessionId && h.events.indexOf(event) >= mark;
			const observed = Promise.all([
				h.waitForEvent("native permission UI", (event) => same(event) && event.type === "extension_ui_request" && record(event.nativePermission)),
				h.waitForEvent("shipping native asked export", (event) => same(event) && event.type === "extension_event" && event.name === "zgw.native_permission_asked"),
				h.omo.command("prompt", { sessionId: opened.sessionId, message: "please write a note" }),
			]);
			const [ui, asked] = await observed;
			const key = binding(ui);
			expect(asked.data).toMatchObject({ id: key.requestID, sessionID: key.sessionID, correlationId: key.correlationId });
			return { ...opened, cwd, ui, key };
		}
		async function snapshot(sessionId: string) {
			return h.omo.command<{ replied: { correlationId?: string; reply: string }[] }>("extension_request", {
				sessionId, name: "zgw.contract.snapshot",
			});
		}
		async function answer(source: Awaited<ReturnType<typeof request>>, choice: string | null) {
			const mark = h.events.length;
			const receipt = h.waitForEvent("shipping exact native receipt", (event) =>
				event.sessionId === source.sessionId && h.events.indexOf(event) >= mark &&
				event.type === "extension_event" && event.name === "zgw.native_permission_replied" &&
				record(event.data) && event.data.correlationId === source.key.correlationId);
			const idle = h.waitForEvent("permission run idle", (event) =>
				event.sessionId === source.sessionId && h.events.indexOf(event) >= mark && event.type === "agent_idle");
			const finished = Promise.all([receipt, idle]);
			const feedback = choice === "Deny with feedback" ? h.waitForEvent("optional permission feedback", (event) =>
				event.sessionId === source.sessionId && h.events.indexOf(event) >= mark &&
				event.type === "extension_ui_request" && event.method === "input") : undefined;
			h.omo.send({ type: "extension_ui_response", sessionId: source.sessionId, id: source.ui.id,
				...(choice === null ? { cancelled: true } : { value: choice }) });
			if (feedback) {
				const field = await feedback;
				expect(field.required).toBe(false);
				h.omo.send({ type: "extension_ui_response", sessionId: source.sessionId, id: field.id, value: "fixture rejection reason" });
			}
			const [event] = await finished;
			expect(event.data).toMatchObject({
				...source.key,
				reply: choice === "Allow once" ? "once" : choice === "Allow always" ? "always" : "reject",
				source: choice === null ? "system" : "user",
				...(choice === null ? {} : { choice }),
			});
			expect(existsSync(join(source.cwd, "zgw-note.txt"))).toBe(choice === "Allow once" || choice === "Allow always");
			const history = await h.omo.command<{ entries: { type: string; customType?: string; data?: unknown }[] }>("get_entries", { sessionId: source.sessionId });
			expect(history.entries.some((entry) => entry.customType === "zgw.native_permission_replied" &&
				record(entry.data) && entry.data.correlationId === source.key.correlationId)).toBe(true);
			trace.push({ choice, key: source.key, persisted: true });
		}
		const a = await request("allow");
		const b = await request("wrong-source");
		h.omo.send({ type: "extension_ui_response", sessionId: b.sessionId, id: a.ui.id, value: "Deny" });
		expect((await snapshot(a.sessionId)).replied).toEqual([]);
		expect((await snapshot(b.sessionId)).replied).toEqual([]);
		const ordinary: { ui: OmoEvent; done: Promise<unknown> }[] = [];
		for (let index = 0; index < 2; index++) {
			const mark = h.events.length;
			const ui = h.waitForEvent("identical ordinary select", (event) =>
				event.sessionId === a.sessionId && h.events.indexOf(event) >= mark &&
				event.type === "extension_ui_request" && event.method === "select" && event.nativePermission === null);
			const done = h.omo.command("extension_request", { sessionId: a.sessionId, name: "zgw.contract.same_select",
				data: { title: a.ui.title, options: a.ui.options } });
			ordinary.push({ ui: await ui, done });
		}
		for (const [index, item] of ordinary.entries()) {
			expect(item.ui.id).not.toBe(a.ui.id);
			h.omo.send({ type: "extension_ui_response", sessionId: a.sessionId, id: item.ui.id, value: index === 0 ? "Allow once" : "Deny" });
		}
		await Promise.all(ordinary.map((item) => item.done));
		expect((await snapshot(a.sessionId)).replied).toEqual([]);
		await answer(a, "Allow once");
		await answer(b, "Deny");
		await answer(await request("cancel"), null);
		await answer(await request("always"), "Allow always");
		await answer(await request("feedback"), "Deny with feedback");
		expect(new Set(trace.map((item) => record(item) && record(item.key) ? item.key.correlationId : null)).size).toBe(5);
		console.log(`NATIVE_PERMISSION_IDENTITY_TRACE ${JSON.stringify({ runtime, identicalOrdinaryDialogs: 2, wrongSourceRejected: true, cases: trace })}`);
	} finally {
		await h.stop();
	}
}, 180_000);

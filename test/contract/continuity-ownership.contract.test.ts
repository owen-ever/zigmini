import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHarness, type Harness } from "./harness.ts";
import type { OmoEvent } from "../../src/omo/client.ts";

type Snapshot = {
	sessionId: string; sessionPath: string;
	goal: { goal: { id: string; status: string } };
	branch: { type: string; customType?: string; data?: { phases?: unknown } }[];
};
type ChildSnapshot = { kind: string; snapshot: {
	task_id: string; parent_session_id: string; child_session_id: string; status: string; residency_state: string;
} };
function todo(snapshot: Snapshot): unknown {
	return snapshot.branch.filter((entry) => entry.customType === "senpi.todo-state").at(-1)?.data?.phases;
}
function tasks(event: OmoEvent): { task_id: string; status: string; parent_session_id?: string }[] {
	if (event.type !== "extension_event" || event.name !== "omo.task.updated") return [];
	const data = event.data as { tasks?: { task_id: string; status: string; parent_session_id?: string }[] } | undefined;
	return data?.tasks ?? [];
}

test.each(["normal", "fail", "cancel"])("native goal todo and child survive automatic compaction %s", async (mode) => {
	let h: Harness | undefined;
	const gate = `child_${crypto.randomUUID().replaceAll("-", "")}`;
	const trace: Record<string, unknown> = {};
	try {
		h = await startHarness({
			modelFixture: new URL("../fixtures/continuity-model.ts", import.meta.url).pathname,
			extensions: [new URL("../fixtures/continuity-probe.ts", import.meta.url).pathname],
			onEvent(event) {
				if (event.type === "extension_ui_request" && event.method === "select" &&
					Array.isArray(event.options) && event.options.includes("Allow once")) {
					h?.omo.send({ type: "extension_ui_response", sessionId: event.sessionId, id: event.id, value: "Allow once" });
				}
			},
		});
		const active = h;
		const control = (path: string, method = "POST") => fetch(`${active.fakeModelUrl}${path}`, { method, signal: AbortSignal.timeout(90_000) });
		await control(`/__control/hold/${gate}`);
		const opened = await h.omo.command<{ sessionId: string }>("open_session", {
			sessionPath: join(h.sessionDir, "native-ownership.jsonl"), cwd: h.workDir,
			kind: "interactive", retain_on_disconnect: true, auto_title: false,
			context: { zgw_role: "main", zgw_conv: "main" }, permissionPreset: "read-only",
		});
		const sessionId = opened.sessionId;
		const mark = h.events.length;
		const running = h.waitForEvent("fixture child registration", (event) =>
			event.sessionId === sessionId && active.events.indexOf(event) >= mark && tasks(event).some((task) => task.status === "running"), 90_000);
		const setupIdle = h.waitForEvent("fixture setup final", (event) => {
			const message = event.message as { role?: string; content?: { text?: string }[] } | undefined;
			return event.sessionId === sessionId && active.events.indexOf(event) >= mark && event.type === "message_end" &&
				message?.role === "assistant" && message.content?.some((part) => part.text === "CONTINUITY_PARENT_READY") === true &&
				active.events.slice(mark).some((item) => item.sessionId === sessionId && item.type === "tool_execution_end" && item.toolName === "task");
		}, 90_000).then((final) => active.waitForEvent("fixture setup idle", (event) =>
			event.sessionId === sessionId && event.type === "agent_idle" && active.events.indexOf(event) > active.events.indexOf(final)));
		const childEntered = control(`/__control/entered/${gate}`, "GET");
		await Promise.all([h.omo.command("prompt", { sessionId, message: `CONTINUITY_SETUP ${gate}` }), setupIdle, childEntered, running]);
		const task = tasks(await running).find((item) => item.status === "running");
		if (!task) throw new TypeError("fixture child missing");
		await h.omo.command("prompt", { sessionId, message: "/goal pause" });
		const before = await h.omo.command<Snapshot>("extension_request", { sessionId, name: "zgw.contract.continuity_state" });
		trace.before = before;
		expect(before.goal.goal.status).toBe("paused");
		expect(todo(before)).toBeDefined();
		const readiness = await h.omo.command<{ status: string; reason: string }>("extension_request", { sessionId, name: "zgw.continuity_readiness" });
		expect(readiness.status).not.toBe("ready");
		trace.readiness = readiness;
		const beforeChild = await h.omo.command<ChildSnapshot>("extension_request", {
			sessionId, name: "omo.task.output", data: { task_id: task.task_id, mode: "status" },
		});
		trace.beforeChild = beforeChild;
		await control(`/__summary/${mode === "cancel" ? "hold" : mode}`);
		if (mode === "cancel") await control("/__control/hold/summary");
		for (let index = 0; index < 20; index++) await h.omo.command("append_user_message", {
			sessionId, content: `fixture-${index}\n${"x".repeat(30_000)}`,
		});
		const compactMark = h.events.length;
		const compacted = h.waitForEvent("owned compaction terminal", (event) =>
			event.sessionId === sessionId && event.type === "compaction_end" && active.events.indexOf(event) >= compactMark, 90_000);
		const entered = mode === "cancel" ? control("/__control/entered/summary", "GET") : undefined;
		const admission = h.omo.command<{ disposition?: string }>("prompt", { sessionId, message: "CONTINUITY_CONTINUE" }).catch((error: unknown) => ({ error: String(error) }));
		if (entered) {
			await entered;
			await h.omo.command("abort_compaction", { sessionId });
			await control("/__control/release/summary");
		}
		const [receipt, outcome] = await Promise.all([admission, compacted]);
		if (!("error" in receipt)) {
			await h.waitForEvent("compaction owning turn idle", (event) => event.sessionId === sessionId &&
				event.type === "agent_idle" && active.events.indexOf(event) >= compactMark, 90_000);
		}
		trace.compaction = outcome;
		const after = await h.omo.command<Snapshot>("extension_request", { sessionId, name: "zgw.contract.continuity_state" });
		expect(after.sessionId).toBe(before.sessionId);
		expect(after.sessionPath).toBe(before.sessionPath);
		expect(after.goal.goal.id).toBe(before.goal.goal.id);
		expect(after.goal.goal.status).toBe("paused");
		expect(todo(after)).toEqual(todo(before));
		const child = await h.omo.command<ChildSnapshot>("extension_request", { sessionId, name: "omo.task.output", data: { task_id: task.task_id, mode: "status" } });
		trace.child = child;
		expect(child).toMatchObject({ kind: "status", snapshot: {
			task_id: task.task_id, parent_session_id: before.sessionId, child_session_id: beforeChild.snapshot.child_session_id,
			status: "running", residency_state: "resident",
		} });
		if (mode === "fail") expect((await (await control("/__state", "GET")).json() as { summaryFailures: number }).summaryFailures).toBeGreaterThan(0);
		if (mode === "cancel") expect(outcome.aborted).toBe(true);
		await control("/__summary/normal");
		const continuedMark = h.events.length;
		const continued = h.waitForEvent("same-parent explicit continuation", (event) => {
			const message = event.message as { role?: string; content?: { text?: string }[] } | undefined;
			return active.events.indexOf(event) >= continuedMark && event.sessionId === sessionId && event.type === "message_end" &&
				message?.role === "assistant" && message.content?.some((part) => part.text === "CONTINUITY_PARENT_READY") === true;
		}, 90_000);
		await Promise.all([h.omo.command("prompt", { sessionId, message: "CONTINUITY_EXPLICIT_RETRY" }), continued]);
		const finished = h.waitForEvent("original child completion", (event) =>
			event.sessionId === sessionId && tasks(event).some((item) => item.task_id === task.task_id && item.status === "completed"), 90_000);
		await control(`/__control/release/${gate}`);
		await finished;
		expect((await (await control(`/__control/entered/${gate}`, "GET")).json() as { count: number }).count).toBe(1);
		expect(h.events.filter((event) => event.sessionId === sessionId && event.type === "tool_execution_start" && event.toolName === "task")).toHaveLength(1);
		expect(h.events.filter((event) => event.sessionId === sessionId &&
			(event.type === "session_closed" || event.type === "session_replaced"))).toHaveLength(0);
		console.log("NATIVE_OWNERSHIP", JSON.stringify({ mode, nativeSessionId: before.sessionId, goalId: before.goal.goal.id, taskId: task.task_id, compaction: outcome }));
	} finally {
		if (h) {
			try {
				await fetch(`${h.fakeModelUrl}/__control/release/${gate}`, { method: "POST", signal: AbortSignal.timeout(5000) });
				await fetch(`${h.fakeModelUrl}/__control/release/summary`, { method: "POST", signal: AbortSignal.timeout(5000) });
				if (process.env.ZGW_TEST_EVIDENCE_DIR) {
					mkdirSync(process.env.ZGW_TEST_EVIDENCE_DIR, { recursive: true });
					writeFileSync(join(process.env.ZGW_TEST_EVIDENCE_DIR, `ownership-${mode}.json`), JSON.stringify({ ...trace, events: h.events }, null, 2));
				}
			} finally { await h.stop(); }
		}
	}
}, 240_000);

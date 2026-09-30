import { expect, test } from "bun:test";
import { join } from "node:path";
import { startHarness, type Harness } from "./harness.ts";

type Snapshot = {
	readonly sessionId: string;
	readonly sessionPath: string;
	readonly goal: { readonly goal: { readonly id: string; readonly status: string } };
	readonly branch: {
		readonly type: string;
		readonly customType?: string;
		readonly data?: { readonly phases?: unknown };
	}[];
};

type ChildSnapshot = {
	readonly kind: string;
	readonly snapshot: {
		readonly task_id: string;
		readonly parent_session_id: string;
		readonly child_session_id: string;
		readonly status: string;
		readonly residency_state: string;
	};
};

function todo(snapshot: Snapshot): unknown {
	return snapshot.branch.filter((entry) => entry.customType === "senpi.todo-state").at(-1)?.data?.phases;
}

test("native goal todo and child remain owned by the same parent through automatic compaction", async () => {
	let h: Harness | undefined;
	const gate = `child_${crypto.randomUUID().replaceAll("-", "")}`;
	try {
		h = await startHarness({
			modelFixture: new URL("../fixtures/continuity-model.ts", import.meta.url).pathname,
			extensions: [new URL("../fixtures/continuity-probe.ts", import.meta.url).pathname],
			onEvent(event) {
				if (
					event.type === "extension_ui_request" &&
					event.method === "select" &&
					Array.isArray(event.options) &&
					event.options.includes("Allow once")
				) {
					h?.omo.send({
						type: "extension_ui_response",
						sessionId: event.sessionId,
						id: event.id,
						value: "Allow once",
					});
				}
			},
		});
		const active = h;
		const control = (path: string, method = "POST") =>
			fetch(`${active.fakeModelUrl}${path}`, {
				method,
				signal: AbortSignal.timeout(90_000),
			});
		await control(`/__control/hold/${gate}`);
		const opened = await active.omo.command<{ sessionId: string }>("open_session", {
			sessionPath: join(active.sessionDir, "native-ownership.jsonl"),
			cwd: active.workDir,
			kind: "interactive",
			retain_on_disconnect: true,
			auto_title: false,
			context: { zgw_role: "main", zgw_conv: "main" },
			permissionPreset: "read-only",
		});
		const sessionId = opened.sessionId;
		const mark = active.events.length;
		const setupIdle = active
			.waitForEvent(
				"fixture setup final",
				(event) => {
					const message = event.message as
						| { role?: string; content?: { text?: string }[] }
						| undefined;
					return (
						event.sessionId === sessionId &&
						active.events.indexOf(event) >= mark &&
						event.type === "message_end" &&
						message?.role === "assistant" &&
						message.content?.some((part) => part.text === "CONTINUITY_PARENT_READY") === true
					);
				},
				90_000,
			)
			.then((final) =>
				active.waitForEvent(
					"fixture setup idle",
					(event) =>
						event.sessionId === sessionId &&
						event.type === "agent_idle" &&
						active.events.indexOf(event) > active.events.indexOf(final),
					90_000,
				),
			);
		const childEntered = control(`/__control/entered/${gate}`, "GET");
		await Promise.all([
			active.omo.command("prompt", { sessionId, message: `CONTINUITY_SETUP ${gate}` }),
			setupIdle,
			childEntered,
		]);
		const setupEntries = await active.omo.command<{
			entries: {
				message?: {
					role?: string;
					toolName?: string;
					details?: { task_id?: string };
				};
			}[];
		}>("get_entries", { sessionId });
		const taskId = setupEntries.entries
			.filter(
				(entry) =>
					entry.message?.role === "toolResult" &&
					entry.message.toolName === "task",
			)
			.at(-1)?.message?.details?.task_id;
		if (!taskId) throw new TypeError("fixture child task id missing");
		await active.omo.command("prompt", { sessionId, message: "/goal pause" });
		const before = await active.omo.command<Snapshot>("extension_request", {
			sessionId,
			name: "zgw.contract.continuity_state",
		});
		expect(before.goal.goal.status).toBe("paused");
		expect(todo(before)).toBeDefined();
		const readiness = await active.omo.command<{ status: string; reason: string }>(
			"extension_request",
			{ sessionId, name: "zgw.continuity_readiness" },
		);
		expect(readiness).toMatchObject({ status: "unknown", reason: "native_wake_ownership" });
		const beforeChild = await active.omo.command<ChildSnapshot>("extension_request", {
			sessionId,
			name: "omo.task.output",
			data: { task_id: taskId, mode: "status" },
		});
		const veto = await active.omo.command<{ cancelled: boolean; reason?: string }>(
			"check_reload_veto",
			{ sessionId },
		);
		expect(veto.cancelled).toBe(true);
		expect(veto.reason).toMatch(/running/i);
		const refusedReload = await active.omo.command<{ cancelled: boolean; reason?: string }>(
			"reload",
			{ sessionId },
		);
		expect(refusedReload).toEqual(veto);
		const afterRefusal = await active.omo.command<Snapshot>("extension_request", {
			sessionId,
			name: "zgw.contract.continuity_state",
		});
		expect(afterRefusal).toEqual(before);
		const childAfterRefusal = await active.omo.command<ChildSnapshot>("extension_request", {
			sessionId,
			name: "omo.task.output",
			data: { task_id: taskId, mode: "status" },
		});
		expect(childAfterRefusal).toMatchObject({
			kind: "status",
			snapshot: {
				task_id: taskId,
				parent_session_id: before.sessionId,
				child_session_id: beforeChild.snapshot.child_session_id,
				status: "running",
				residency_state: "resident",
			},
		});
		for (let index = 0; index < 20; index++) {
			await active.omo.command("append_user_message", {
				sessionId,
				content: `fixture-${index}\n${"x".repeat(30_000)}`,
			});
		}
		const compactMark = active.events.length;
		const compacted = active.waitForEvent(
			"owned compaction terminal",
			(event) =>
				event.sessionId === sessionId &&
				event.type === "compaction_end" &&
				active.events.indexOf(event) >= compactMark,
			90_000,
		);
		await Promise.all([
			active.omo.command("prompt", { sessionId, message: "CONTINUITY_EXPLICIT_RETRY" }),
			compacted,
		]);
		await active.waitForEvent(
			"compaction owning turn idle",
			(event) =>
				event.sessionId === sessionId &&
				event.type === "agent_idle" &&
				active.events.indexOf(event) >= compactMark,
			90_000,
		);
		const after = await active.omo.command<Snapshot>("extension_request", {
			sessionId,
			name: "zgw.contract.continuity_state",
		});
		expect(after.sessionId).toBe(before.sessionId);
		expect(after.sessionPath).toBe(before.sessionPath);
		expect(after.goal.goal).toEqual(before.goal.goal);
		expect(todo(after)).toEqual(todo(before));
		const child = await active.omo.command<ChildSnapshot>("extension_request", {
			sessionId,
			name: "omo.task.output",
			data: { task_id: taskId, mode: "status" },
		});
		expect(child).toMatchObject({
			kind: "status",
			snapshot: {
				task_id: taskId,
				parent_session_id: before.sessionId,
				child_session_id: beforeChild.snapshot.child_session_id,
				status: "running",
				residency_state: "resident",
			},
		});
		expect(
			active.events.filter(
				(event) =>
					event.sessionId === sessionId &&
					(event.type === "session_closed" || event.type === "session_replaced"),
			),
		).toHaveLength(0);
		await control(`/__control/release/${gate}`);
		expect(
			(await (await control(`/__control/entered/${gate}`, "GET")).json()) as { count: number },
		).toMatchObject({ count: 1 });
	} finally {
		if (h) {
			await fetch(`${h.fakeModelUrl}/__control/release/${gate}`, {
				method: "POST",
				signal: AbortSignal.timeout(5000),
			}).catch(() => {});
			await h.stop();
		}
	}
}, 240_000);

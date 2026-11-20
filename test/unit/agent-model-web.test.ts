import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { A, B, Y, GUARDS, main, scoped, wire } from "./agent-model-web.guards.ts";

const APP = readFileSync(join(import.meta.dir, "../../web/app.js"), "utf8");
for (const guard of GUARDS) test(`guard: ${guard.name}`, () => guard.run(APP));

test("A08 a long designation has separate visible status and actual mismatch", async () => {
	// Given a long existing dedicated value and an actual model A.
	const rig = wire(APP);
	const name = "synthetic-model-with-a-long-name-that-must-not-hide-designated-status";
	const dedicated = { ...B, id: name, name };
	// When its scoped response renders.
	await rig.read({ ...scoped("agent-a"), dedicated });
	// Then the designation is outside the name-bearing native option, with actual state separate.
	const selected = rig.select.options.find(option => option.value === `provider-b/${name}`);
	expect(selected?.textContent).toBe(name);
	expect(rig.designated.hidden).toBe(false);
	expect(JSON.parse(rig.designated.textContent)).toEqual({ key: "model.designatedStatus" });
	expect(rig.pending.hidden).toBe(false);
	expect(rig.pending.textContent).toContain(A.name);
});

test("A08 not-started designation does not claim an actual model", async () => {
	// Given an unopened designated agent.
	const rig = wire(APP);
	// When it is read without creating a session.
	await rig.read({ ...scoped("agent-a"), current: null, pending: null, sessionActive: false });
	// Then the status is not-started rather than current.
	expect(JSON.parse(rig.pending.textContent)).toEqual({ key: "model.notStarted" });
	expect(rig.select.value).toBe("provider-b/model-x");
	expect(rig.requests.map(r => r.url)).toEqual(["/api/model?conv=agent-a"]);
});

test("A09 a conversation change immediately invalidates cached model state", async () => {
	// Given a designated selection and an in-flight navigation refresh.
	const rig = wire(APP); await rig.read(scoped("agent-a"));
	// When the real navigation entry point moves to an agent.
	rig.header.selectConversation("agent-b");
	// Then the old model cannot be changed or repainted during loading.
	expect(rig.requests[1]?.url).toBe("/api/model?conv=agent-b");
	expect(rig.select.disabled).toBe(true);
	expect(rig.designated.hidden).toBe(true);
	(await rig.requestAt(1)).answer(scoped("agent-b"));
});

test("A09 a stale PUT success cannot paint a newly selected agent", async () => {
	// Given a main PUT while another conversation becomes current.
	const rig = wire(APP, "main"); await rig.read(main);
	const changed = rig.change("provider-b/model-x");
	rig.state.current = "agent-b"; await rig.read({ ...scoped("agent-b"), dedicated: Y });
	// When the old main PUT answers.
	(await rig.requestAt(1)).answer({ ...main, current: B }); await changed;
	// Then the current designated selection remains untouched.
	expect(rig.select.value).toBe("provider-a/model-y"); expect(rig.select.disabled).toBe(true);
});

test("A09 a stale PUT error cannot read or repaint the new conversation", async () => {
	// Given an old main request and a new dedicated agent.
	const rig = wire(APP, "main"); await rig.read(main);
	const changed = rig.change("provider-b/model-x");
	rig.state.current = "agent-b"; await rig.read(scoped("agent-b"));
	// When the old request fails.
	(await rig.requestAt(1)).answer({ error: "auth_rejected" }, 503); await changed;
	// Then no late recovery GET is issued.
	expect(rig.requests.length).toBe(3); expect(rig.select.value).toBe("provider-b/model-x");
});

test("A11 pending displays actual current rather than the requested target", async () => {
	// Given a main request held until compaction.
	const rig = wire(APP, "main");
	// When the pending response is received.
	await rig.read({ ...main, pending: Y });
	// Then the selected value is actual A while the pending target is separate.
	expect(rig.select.value).toBe("provider-a/model-x");
	expect(JSON.parse(rig.pending.textContent)).toEqual({ key: "model.pending", args: { name: Y.name } });
});

test("A11 a failed scoped GET cannot enable cached global changes", async () => {
	// Given a ready global model.
	const rig = wire(APP, "main"); await rig.read(main);
	// When its refresh fails.
	const failed = rig.header.loadModels();
	(await rig.requestAt(1)).answer({ error: "model_state_unavailable" }, 503); await failed;
	// Then even a programmatic change sends no PUT.
	const changed = rig.change("provider-b/model-x");
	rig.requests[2]?.answer(main); await changed;
	expect(rig.select.disabled).toBe(true); expect(rig.requests.length).toBe(2);
});

for (const type of ["agent.applied", "session.rotated", "turn.completed"]) {
	test(`A10 the real ${type} event refreshes only the current scope`, async () => {
		// Given a selected agent and another agent's event.
		const rig = wire(APP); await rig.read(scoped("agent-a"));
		rig.header.onServerEvent({ type, conv: "agent-b", data: {} });
		expect(rig.requests.length).toBe(1);
		// When this conversation's actual event arrives.
		rig.header.onServerEvent({ type, conv: "agent-a", data: {} });
		// Then a scoped read is made, not a main repaint.
		expect(rig.requests[1]?.url).toBe("/api/model?conv=agent-a");
		(await rig.requestAt(1)).answer(scoped("agent-a"));
	});
}

test("A10 reconnect snapshot refreshes the selected conversation", async () => {
	// Given the same selected agent after reconnect.
	const rig = wire(APP);
	// When the actual state.snapshot entry point receives readiness and conversations.
	rig.header.onServerEvent({ type: "state.snapshot", conv: "*", data: { omo: "ready", conversations: rig.state.conversations, approvals: [] } });
	// Then every resulting model read is scoped to that agent.
	expect(rig.requests.length).toBeGreaterThan(0);
	expect(rig.requests.every(r => r.url === "/api/model?conv=agent-a")).toBe(true);
	for (const request of rig.requests) request.answer(scoped("agent-a"));
});

test("C21-q1 a conversation-scoped source keeps the picker usable without a designation", async () => {
	// Given an agent whose designation was cleared while its session stays on B.
	const rig = wire(APP);
	// When the conversation-scoped state renders.
	await rig.read({ ...scoped("agent-a", "conversation"), current: B });
	// Then the picker is enabled on the actual model and no designation is shown.
	expect([rig.select.disabled, rig.select.value, rig.designated.hidden]).toEqual([false, "provider-b/model-x", true]);
});

test("C21-q2 an unopened conversation choice stays selected", async () => {
	// Given a conversation whose own choice waits for its next session.
	const rig = wire(APP);
	// When it is read before any session opens.
	await rig.read({ ...scoped("agent-a", "conversation"), current: null, pending: null, sessionActive: false, choice: B });
	// Then the choice is the selected value and the status still says not started.
	expect(rig.select.value).toBe("provider-b/model-x");
	expect(JSON.parse(rig.pending.textContent)).toEqual({ key: "model.notStarted" });
});

test("C21-I3 agent.updated leaves main alone", () => {
	// Given main on screen.
	const rig = wire(APP, "main");
	// When an agent definition update arrives.
	rig.header.onServerEvent({ type: "agent.updated", conv: "*", data: {} });
	// Then main's global header is not reread.
	expect(rig.requests.length).toBe(0);
});

test("C21-I4 a second stale answer shows the failure without a third read", async () => {
	// Given a read whose retry is stale again.
	const rig = wire(APP), loaded = rig.header.loadModels();
	(await rig.requestAt(0)).answer({ error: "stale_model_state" }, 503);
	// When the single retry also fails.
	(await rig.requestAt(1)).answer({ error: "stale_model_state" }, 503); await loaded;
	// Then the failure is shown and the picker stays locked.
	expect(rig.requests.length).toBe(2);
	expect(rig.select.disabled).toBe(true);
	expect(JSON.parse(rig.pending.textContent).key).toBe("model.loadFailed");
});

test("C21-I6 a conversation hidden from this port shows a locked unconfirmed state", async () => {
	// Given the enrolled app port, which answers private conversations with 404.
	const rig = wire(APP), loaded = rig.header.loadModels();
	// When the scoped read is refused.
	(await rig.requestAt(0)).answer({ error: "unknown_conversation" }, 404); await loaded;
	// Then the header is locked as unconfirmed instead of reporting a load failure.
	expect(rig.select.disabled).toBe(true);
	expect(JSON.parse(rig.pending.textContent)).toEqual({ key: "model.unknown" });
});

test("A12 main events still apply their original unscoped payload", async () => {
	// Given main selected after a dedicated agent, and the original event shape.
	const rig = wire(APP); await rig.read(scoped("agent-a"));
	rig.state.current = "main";
	// When the main event arrives.
	rig.header.onServerEvent({ type: "model.changed", conv: "*", data: { ...main, current: Y } });
	// Then the payload applies directly without another request.
	expect(rig.select.value).toBe("provider-a/model-y"); expect(rig.requests.length).toBe(1);
	expect(rig.designated.hidden).toBe(true);
});

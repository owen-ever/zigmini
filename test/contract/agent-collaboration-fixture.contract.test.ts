import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { startCollaborationRig } from "../fixtures/agent-collaboration-rig.ts";

const manifest: unknown = JSON.parse(readFileSync(new URL("../../.omo/evidence/agent-collaboration-292/task-1/baseline.json", import.meta.url), "utf8"));

test("T1 happy: hello ready, create201 and real registered list execute drain on shutdown", async () => {
	// Given the exact accepted baseline and an isolated real HTTP/WS gateway.
	const rig = await startCollaborationRig(manifest);
	try {
		expect(rig.ready.type === "state.snapshot" || rig.ready.type === "omo.status").toBe(true);
		// When an agent is created and the existing production registered execute lists it.
		const agent = await rig.create();
		const result = await rig.call({ actor: { role: "main", convId: "main" },
			tool: "zgw_agent_list", args: {}, key: "t1-list" });
		// Then authenticated HTTP returns the created agent's real conversation.
		expect(result).toMatchObject({ details: [{ name: "Collaboration fixture", description: "T1 isolated agent", link: `/#conv=${agent.convId}` }] });
		const applied = rig.waitEvent("agent.applied", agent.convId);
		const opened = rig.rpc.wait("open_session");
		expect((await rig.api(`/api/commands?conv=${agent.convId}`)).status).toBe(200);
		await opened;
		expect((await applied).data).toMatchObject({ sha: agent.definitionSha });
		expect(rig.rpc.calls.find(call => call.type === "open_session")).toMatchObject({
			provider: "fake", modelId: "fake-1", context: { zgw_agent: agent.id, zgw_conv: agent.convId, zgw_role: "agent" },
		});
		console.log("T1_FRAMES", JSON.stringify({ ready: rig.ready, create: { status: 201, ...agent },
			open: rig.rpc.calls.find(call => call.type === "open_session"), applied: await applied, registeredExecute: result }, rig.redact));
	} finally { await rig.stop(); }
	expect(rig.cleanup).toMatchObject({ gatewayExited: true, toolProcessesExited: true, socketsClosed: true, listenersClosed: true, rootTrashed: true });
	expect(existsSync(rig.home)).toBe(false);
	console.log("T1_CLEANUP", JSON.stringify(rig.cleanup));
}, 30_000);

test("T1 rejection: explicit open refusal reaches the gateway error and all resources stop", async () => {
	// Given an existing agent session and a wire-level engine that explicitly rejects its next open.
	const rig = await startCollaborationRig(manifest);
	try {
		const agent = await rig.create();
		expect((await rig.api(`/api/commands?conv=${agent.convId}`)).status).toBe(200);
		rig.rpc.rejectOpen();
		const rotated = rig.waitEvent("session.rotated", agent.convId);
		const failed = rig.waitEvent("error", agent.convId);
		// When the real web transport rotates and requests immediate opening.
		rig.web.socket.send(JSON.stringify({ type: "conversation.rotate", conv: agent.convId, open: true }));
		await rotated;
		// Then the gateway emits its actual stable failure rather than fabricated collaboration success.
		expect((await failed).data).toEqual({ message: "agent_open_failed" });
		console.log("T1_REJECT", JSON.stringify({ rotated: await rotated, error: await failed,
			openAttempts: rig.rpc.calls.filter(call => call.type === "open_session") }, rig.redact));
	} finally { await rig.stop(); }
	expect(rig.cleanup).toMatchObject({ gatewayExited: true, toolProcessesExited: true, socketsClosed: true, listenersClosed: true, rootTrashed: true });
	console.log("T1_CLEANUP", JSON.stringify(rig.cleanup));
}, 30_000);

test("T1 cleanup: a socket cleanup error still drains the gateway and rejects teardown", async () => {
	// Given an owned socket whose close reports a failure after actually closing.
	const rig = await startCollaborationRig(manifest);
	const close = rig.web.close.bind(rig.web);
	rig.web.close = async () => { await close(); throw new TypeError("fixture_close_rejected"); };
	// When teardown runs, then later phases still execute and the error is not hidden.
	await expect(rig.stop()).rejects.toBeInstanceOf(AggregateError);
	expect(rig.cleanup).toMatchObject({ gatewayExited: true, toolProcessesExited: true, socketsClosed: true, listenersClosed: true, rootTrashed: true });
	console.log("T1_CLEANUP_REJECTION", JSON.stringify(rig.cleanup));
}, 30_000);

import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { OmoClient, type OmoEvent, type OmoStatus } from "../../src/omo/client.ts";
import { NativeLifecycleLog, type NativeLifecycleRecord } from "../../src/omo/lifecycle.ts";
import { within } from "../contract/harness.ts";

test("native parking is recorded before dispatch without extra RPC or payload leakage", async () => {
	const commands: string[] = [];
	const records: unknown[] = [];
	const delivered: OmoEvent[] = [];
	const countsAtDispatch: number[] = [];
	const ready = Promise.withResolvers<void>();
	const closed = Promise.withResolvers<void>();
	const frames = [
		{ type: "session_parked", sessionId: "rpc-1", sessionPath: "/fixture/main.jsonl", secret: "never-log-this" },
		{ type: "session_parked", sessionId: "rpc-2", sessionPath: "/fixture/private-worker.jsonl" },
		{ type: "session_closed", sessionId: "rpc-3", reason: "handoff_parked" },
		{ type: "session_parked", sessionId: "rpc-4", sessionPath: { secret: "never-log-this" } },
	];
	const dispatched = Promise.withResolvers<void>();
	const rpc = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		fetch(req, server) { return server.upgrade(req) ? undefined : new Response(null, { status: 400 }); },
		websocket: {
			message(ws, raw) {
				const command = JSON.parse(String(raw));
				commands.push(command.type);
				let data: unknown = {};
				switch (command.type) {
					case "zgw_transport_info": data = { epoch: "bridge-one", previousFailure: null }; break;
					case "get_protocol_info": data = { mode: "multi", instanceId: "native-one", generation: 7 }; break;
					case "barrier":
						for (const frame of frames) ws.send(JSON.stringify(frame));
						break;
				}
				ws.send(JSON.stringify({ type: "response", id: command.id, success: true, data }));
			},
		},
	});
	const handlers = {
		onLifecycle(record: unknown) { records.push(record); },
		onEvent(event: OmoEvent) {
			countsAtDispatch.push(records.length);
			delivered.push(event);
			if (delivered.length === frames.length) dispatched.resolve();
		},
		onStatus(status: OmoStatus) {
			if (status === "ready") ready.resolve();
			if (status === "disconnected") closed.resolve();
		},
	};
	const client = new OmoClient(`ws://127.0.0.1:${rpc.port}`, "fixture-token", handlers, "fixture-requester");
	try {
		client.start();
		await within(ready.promise, "fixture handshake", 2_000);
		await client.command("barrier");
		await within(dispatched.promise, "native dispatch", 2_000);
		expect(delivered).toEqual(frames);
		expect(countsAtDispatch).toEqual([3, 4, 4, 5]);
		expect(records).toMatchObject([
			{ event: "connecting", seq: 1, connectionGeneration: 1 },
			{ event: "ready", seq: 2, bridgeEpoch: "bridge-one", nativeInstanceId: "native-one", nativeGeneration: 7 },
			{ event: "session_parked", seq: 3, sessionId: "rpc-1",
				sessionPathSha256: createHash("sha256").update("/fixture/main.jsonl").digest("hex") },
			{ event: "session_parked", seq: 4, sessionId: "rpc-2" },
			{ event: "observation_invalid", seq: 5 },
		]);
		expect(JSON.stringify(records)).not.toContain("never-log-this");
		expect(JSON.stringify(records)).not.toContain("/fixture/");
		expect(JSON.stringify(records)).not.toContain("fixture-token");
		expect(JSON.stringify(records)).not.toContain("fixture-requester");
		expect(commands).toEqual(["zgw_transport_info", "get_protocol_info", "set_client_info", "barrier"]);
	} finally {
		client.stop();
		try { await within(closed.promise, "fixture disconnect", 2_000); }
		finally { rpc.stop(true); }
	}
	expect(records.at(-1)).toMatchObject({ event: "disconnected", seq: 6 });
});

test("a new connection cannot reuse the previous native source identity", () => {
	const records: NativeLifecycleRecord[] = [];
	const log = new NativeLifecycleLog((value) => records.push(value));
	log.status("connecting");
	log.transport({ epoch: "bridge-one" });
	log.protocol({ instanceId: "native-one", generation: 7 });
	log.status("ready");
	log.status("disconnected");

	log.status("connecting");
	log.received({ type: "session_parked", sessionId: "rpc-1", sessionPath: "/fixture/same-path" });

	expect(records.at(-1)).toMatchObject({
		event: "observation_invalid", connectionGeneration: 2, seq: 5,
		bridgeEpoch: null, nativeInstanceId: null, nativeGeneration: null,
	});
	log.transport({ epoch: "bridge-two" });
	log.protocol({ instanceId: "native-two", generation: 8 });
	log.status("ready");
	log.received({ type: "session_parked", sessionId: "rpc-1", sessionPath: "/fixture/same-path" });
	expect(records.at(-1)).toMatchObject({
		event: "session_parked", connectionGeneration: 2, seq: 7,
		gatewayId: records[0]?.gatewayId, bridgeEpoch: "bridge-two", nativeInstanceId: "native-two", nativeGeneration: 8,
	});
});

test("incomplete source or requester continuity loss cannot claim observation readiness", () => {
	for (const generation of [-1, 0.5, "7", Number.MAX_SAFE_INTEGER + 1]) {
		const records: NativeLifecycleRecord[] = [];
		const log = new NativeLifecycleLog((value) => records.push(value));
		log.status("connecting");
		log.transport({ epoch: "bridge-one" });
		log.protocol({ instanceId: "native-one", generation });
		log.status("ready");
		expect(records.at(-1)).toMatchObject({ event: "observation_invalid", nativeGeneration: null });
	}
	const records: NativeLifecycleRecord[] = [];
	const log = new NativeLifecycleLog((value) => records.push(value));
	log.status("connecting");
	log.transport({ epoch: "bridge-one" });
	log.protocol({ instanceId: "native-one", generation: 7 });
	log.status("ready", true);
	expect(records.at(-1)?.event).toBe("observation_invalid");
});

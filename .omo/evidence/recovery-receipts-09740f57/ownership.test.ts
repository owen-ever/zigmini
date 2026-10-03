import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { compareStageOne } from "./stage-one-compare.ts";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
function fixture() {
	const durable = "123e4567-e89b-42d3-a456-426614174000", path = "/fixture/main.jsonl";
	const native = {
		protocol: { instanceId: "native-one", generation: 0, engineVersion: "2026.9.27" },
		pair: { bridge: 10, native: 11, bridgeIdentity: "10 original-start", nativeIdentity: "11 original-start" },
	};
	const database = { path: "/fixture/gateway.sqlite", dev: 1, ino: 42 };
	const conversations = [{ id: "main", path, userSeq: 0, pendingUsers: [], turn: null, works: [], commands: [] }];
	const before = { version: 1, capturedAtMs: 1000,
		frozen: { coverage: { paths: [path] }, native, packages: { legacy: hash("legacy") },
			startup: { bridge: hash("bridge") }, accounts: [], protected: { settings: hash("settings") },
			controls: { model: "retained", thinking: "high" }, unfinished: { tasks: [] } },
		ledger: { conversations, sha256: hash(JSON.stringify(conversations)) },
		sessions: [{ durable, path, routingId: "rpc-1", attachments: 1, goal: null,
			history: Buffer.from(JSON.stringify({ type: "session", id: durable }) + "\n").toString("base64") }],
	};
	const after = structuredClone(before);
	after.capturedAtMs = 1500;
	const session = after.sessions[0];
	if (!session) throw new TypeError("missing fixture session");
	session.attachments = 2;
	const common = { v: 1, gatewayId: "new-gateway", pid: 20, connectionGeneration: 1,
		requester: { state: "identified", uuidSha256: hash("requester") },
		bridgeEpoch: "retained-epoch", nativeInstanceId: "native-one", nativeGeneration: 0,
		transport: { previousFailure: { state: "null", sha256: null } }, reason: null, failureSha256: null };
	const requested = { requestedPathSha256: hash(path), requestedDurableId: null,
		attached: null, returnedPathSha256: null, returnedRoutingId: null, returnedDurableId: null };
	const proof = { version: 1, oldGatewaySource: "d6f7ed9d734dcbd46026c34ba7d0c0d0a69cde00",
		oldGateway: { pid: 12, executionIdentity: "process:12:original-start",
			readyAt: 900, healthStatus: 200, health: { ok: true, omo: "ready" }, database },
		newGateway: { pid: 20, executionIdentity: "process:20:replacement-start" },
		backup: { oldGatewayPid: 12, stoppedAt: 1050, completedAt: 1100, path: "/fixture/cold.sqlite",
			sha256: hash("completed cold database"), requesterSha256: hash("requester"),
			sourceExecutionIdentity: "process:12:original-start", sourceDatabase: { ...database } },
		beforeIdentity: structuredClone(native), afterIdentity: structuredClone(native),
		sessions: [{ durable, path, routingId: "rpc-1", before: 1, after: 2 }],
		receipts: [
			{ ...common, seq: 1, at: 1200, event: "handshake", outcome: "acknowledged", requestId: null, open: null },
			{ ...common, seq: 2, at: 1300, event: "open_session", outcome: "requested", requestId: "request-1", open: requested },
			{ ...common, seq: 3, at: 1400, event: "open_session", outcome: "acknowledged", requestId: "request-1",
				open: { ...requested, attached: true, returnedPathSha256: hash(path), returnedRoutingId: "rpc-1", returnedDurableId: durable } },
		],
	};
	return { before, after, proof };
}
type Fixture = ReturnType<typeof fixture>;
function terminal(f: Fixture) {
	const value = f.proof.receipts[2];
	if (!value || value.open === null) throw new TypeError("missing fixture ACK");
	return value;
}

test("only a bound same-requester receipt chain accepts raw refs1->2", () => {
	const { before, after, proof } = fixture();
	expect(() => compareStageOne(before, after)).toThrow("session_identity_controls_attachments");
	expect(compareStageOne(before, after, proof)).toEqual({
		status: "VERIFIED", sessions: 1, referenceAcceptance: "same-requester-recovery",
	});
	expect(before.sessions[0]?.attachments).toBe(1);
	expect(after.sessions[0]?.attachments).toBe(2);
});

test("distinct container executions may both report PID1 without normalizing refs", () => {
	const f = fixture();
	f.proof.oldGateway.pid = f.proof.backup.oldGatewayPid = f.proof.newGateway.pid = 1;
	f.proof.oldGateway.executionIdentity = f.proof.backup.sourceExecutionIdentity = "container:old-id:old-start";
	f.proof.newGateway.executionIdentity = "container:new-id:new-start";
	for (const receipt of f.proof.receipts) receipt.pid = 1;
	expect(compareStageOne(f.before, f.after, f.proof).referenceAcceptance).toBe("same-requester-recovery");
});

const mutations: readonly [string, (f: Fixture) => void][] = [
	["different requester", f => { f.proof.backup.requesterSha256 = hash("different requester"); }],
	["unknown old ready state", f => { f.proof.oldGateway.health.omo = "disconnected"; }],
	["wrong old source", f => { f.proof.oldGatewaySource = "unverified-source"; }],
	["same execution pretending to restart", f => { f.proof.newGateway.executionIdentity = f.proof.oldGateway.executionIdentity; }],
	["different backup execution", f => { f.proof.backup.sourceExecutionIdentity = "process:99:other-start"; }],
	["wrong cold database", f => { f.proof.backup.sourceDatabase.ino++; }],
	["missing backup bytes", f => { f.proof.backup.sha256 = ""; }],
	["backup before stop", f => { f.proof.backup.completedAt = 1040; }],
	["native generation changed", f => { f.proof.afterIdentity.protocol.generation++; }],
	["native instance changed", f => { f.proof.afterIdentity.protocol.instanceId = "new-native"; }],
	["native process start changed", f => { f.proof.afterIdentity.pair.nativeIdentity = "11 replacement-start"; }],
	["different native snapshot than receipt proof", f => {
		f.before.frozen.native.protocol.instanceId = "different-native";
		f.after.frozen.native.protocol.instanceId = "different-native";
	}],
	["unknown previous failure", f => { terminal(f).transport = { previousFailure: { state: "missing", sha256: null } }; }],
	["failed previous Link", f => { terminal(f).transport = { previousFailure: { state: "value", sha256: null } }; }],
	["stale epoch ACK", f => { terminal(f).bridgeEpoch = "old-epoch"; }],
	["stale connection ACK", f => { terminal(f).connectionGeneration++; }],
	["failed ACK", f => { terminal(f).outcome = "failed"; }],
	["ambiguous ACK", f => { terminal(f).outcome = "invalid"; }],
	["unmatched ACK", f => { terminal(f).requestId = "unknown-request"; }],
	["missing ACK", f => { f.proof.receipts.pop(); }],
	["duplicate ACK", f => { f.proof.receipts.push(structuredClone(terminal(f))); }],
	["unexpected ref count", f => { const s = f.after.sessions[0]; if (s) s.attachments = 3; }],
	["proof itself claims refs3", f => { const s = f.proof.sessions[0]; if (s) s.after = 3; }],
	["different snapshot routing handle", f => { const s = f.after.sessions[0]; if (s) s.routingId = "rpc-2"; }],
	["old receipt outside capture", f => { f.before.capturedAtMs = 1150; }],
	["late ACK outside capture", f => { terminal(f).at = 1600; }],
	["lost accepted input coverage", f => { f.after.ledger.conversations = []; f.after.ledger.sha256 = hash("[]"); }],
	["settings drift", f => { f.after.frozen.protected.settings = hash("changed"); }],
	["changed effective control", f => { f.after.frozen.controls.thinking = "low"; }],
	["rewritten history", f => { const s = f.after.sessions[0]; if (s) s.history = Buffer.from("{}\n").toString("base64"); }],
];
for (const [name, mutate] of mutations) {
	test(`ownership supplement HOLDs on ${name}`, () => {
		const f = fixture();
		mutate(f);
		expect(() => compareStageOne(f.before, f.after, f.proof)).toThrow();
	});
}

import { expect, test } from "bun:test";
import type { ServerWebSocket } from "bun";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bindingDigest, enginePolicyDigest, type EngineBinding, type EnginePolicy } from "../../src/agent/tool-delivery.ts";
import { BASE } from "../unit/agent-api.guards.ts";
import { connectSocket, freePort, startQuestionGateway, stopQuestionGateway, within, type GatewayProcess, type SocketClient } from "./question-notifications.harness.ts";

// Agent isolation todo 25 (QA-T25-H/F/A): the owner API separates the stored policy, the mode and legacy baseline, the grants, the
// catalog state of every tool, the live sessions' policy ACK and the applied skills. A real gateway process talks to a wire-level
// engine that answers the two-step policy boundary (install, then activate) the way permission-system/dispatch.js does; no model runs.

type Frame = Record<string, unknown>;
type Json = Record<string, unknown>;

interface Application {
	readonly policyRevision: number;
	readonly state: string;
	readonly appliedRevision: number | null;
	readonly sessions: readonly { readonly convId: string; readonly state: string; readonly revision: number | null }[];
}

const AUTHORITY = "agent_tool_authority_binding";
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

/** The engine side: answers opens, binds and the two-step policy boundary; each behaviour can be switched by the test. */
function startEngine() {
	const peers = new Set<ServerWebSocket<undefined>>();
	const frames: Frame[] = [];
	const waiters: { readonly match: (frame: Frame) => boolean; readonly resolve: (frame: Frame) => void }[] = [];
	const mode = {
		install: "ack" as "ack" | "other_binding" | "other_digest",
		activate: "ack" as "ack" | "hold" | "fail",
		readiness: "answer" as "answer" | "hold",
		skillsFail: false,
		skills: { ready: true, appliedSha: null as string | null, manifest: "m".repeat(64), fingerprint: "f".repeat(64), prompt: null,
			skills: [] as { name: string; state: string }[] },
	};
	let held = Promise.withResolvers<void>();
	const durable = new Map<string, string>();
	let opened = 0;
	const answer = (ws: ServerWebSocket<undefined>, frame: Frame, data: unknown, error?: string): void => {
		ws.send(JSON.stringify(error === undefined
			? { type: "response", id: frame.id, command: frame.type, success: true, data }
			: { type: "response", id: frame.id, command: frame.type, success: false, error }));
	};
	const server = Bun.serve<undefined>({
		hostname: "127.0.0.1", port: 0,
		fetch(req, srv) { return srv.upgrade(req) ? undefined : new Response(null, { status: 400 }); },
		websocket: {
			open(ws) { peers.add(ws); },
			close(ws) { peers.delete(ws); },
			async message(ws, raw) {
				const frame: Frame = JSON.parse(String(raw));
				frames.push(frame);
				for (const waiter of waiters.splice(0)) {
					if (waiter.match(frame)) waiter.resolve(frame);
					else waiters.push(waiter);
				}
				if (typeof frame.id !== "string" || typeof frame.type !== "string") return;
				switch (frame.type) {
					case "zgw_transport_info": return answer(ws, frame, { previousFailure: null });
					case "get_protocol_info": return answer(ws, frame, { mode: "multi", capabilities: [AUTHORITY] });
					case "open_session": {
						const path = String(frame.sessionPath);
						if (typeof frame.durableSessionId === "string") durable.set(path, frame.durableSessionId);
						return answer(ws, frame, { sessionId: `rpc-${++opened}`, state: { isStreaming: false, autoCompactionEnabled: true, pendingQuestions: [],
							sessionId: durable.get(path) ?? `durable-${opened}` } });
					}
					case "zgw.agent_tool_policy": {
						const policy = frame.policy as EnginePolicy;
						const binding = mode.install === "other_binding" ? sha("another open") : bindingDigest(frame.binding as EngineBinding);
						const digest = mode.install === "other_digest" ? sha("other content") : enginePolicyDigest(policy);
						return answer(ws, frame, { revision: policy.revision, digest, binding, phase: "installed" });
					}
					case "zgw.agent_tool_activate": {
						if (mode.activate === "hold") await held.promise;
						if (mode.activate === "fail") return answer(ws, frame, null, "fixture_activate_refused");
						return answer(ws, frame, { phase: "active", revision: frame.revision, digest: frame.digest, binding: bindingDigest(frame.binding as EngineBinding) });
					}
					case "extension_request":
						if (frame.name === "zgw.agent_skills") return mode.skillsFail ? answer(ws, frame, null, "fixture_skills_failed") : answer(ws, frame, mode.skills);
						// A rotation asks for continuity readiness first; held, the rotation stays in progress. Answered not_ready, it ends without a new file.
						if (frame.name === "zgw.continuity_readiness" || frame.name === "zgw.continuity_readiness_forced") {
							if (mode.readiness === "hold") await held.promise;
							return answer(ws, frame, { version: 1, status: "not_ready", reason: "fixture_refuses_rotation" });
						}
						if (frame.name === "zgw.agent_warnings") return answer(ws, frame, { warnings: [] });
						return answer(ws, frame, {});
					case "get_commands": return answer(ws, frame, { commands: [] });
					case "get_entries": return answer(ws, frame, { entries: [], leafId: null });
					case "list_sessions": return answer(ws, frame, { sessions: [] });
					default: return answer(ws, frame, {});
				}
			},
		},
	});
	return {
		url: `ws://127.0.0.1:${server.port}`, mode, frames,
		/** Resolves on the next frame that matches; subscribe before the action that sends it. */
		next(label: string, match: (frame: Frame) => boolean): Promise<Frame> {
			const seen = Promise.withResolvers<Frame>();
			waiters.push({ match, resolve: seen.resolve });
			return within(seen.promise, label);
		},
		release() { held.resolve(); held = Promise.withResolvers<void>(); },
		stop() { held.resolve(); server.stop(true); },
	};
}

const exposed = (revision: number) => (frame: Frame) => frame.type === "extension_request" && frame.name === "zgw.agent_tool_tools" &&
	(frame.data as { revision?: unknown } | undefined)?.revision === revision;
const policyFrame = (revision: number) => (frame: Frame) => frame.type === "zgw.agent_tool_policy" && (frame.policy as { revision?: unknown }).revision === revision;
const activateFrame = (revision: number) => (frame: Frame) => frame.type === "zgw.agent_tool_activate" && frame.revision === revision;

async function world(run: (w: {
	readonly engine: ReturnType<typeof startEngine>;
	readonly gateway: GatewayProcess;
	readonly socket: SocketClient;
	create(source?: string): Promise<{ id: string; convId: string; definitionSha: string }>;
	open(convId: string): Promise<void>;
	list(agentId: string, query?: string, headers?: Record<string, string>): Promise<Json & { application?: Application; policy: Json }>;
	catalog(agentId: string): Promise<Json & { all?: Json[] }>;
	owner(path: string, body: unknown): Promise<{ status: number; body: Json }>;
	web(path: string): Promise<{ status: number; body: Json }>;
}) => Promise<void>): Promise<void> {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-agent-tool-application-")));
	const port = freePort(), lan = freePort();
	const base = `http://127.0.0.1:${port}`;
	const engine = startEngine();
	let gateway: GatewayProcess | null = null;
	let socket: SocketClient | null = null;
	try {
		gateway = await startQuestionGateway(home, port, lan, engine.url, { agentsOpen: true });
		socket = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		socket.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "test" } }));
		await socket.wait("native ready", (event) =>
			(event.type === "state.snapshot" && typeof event.data === "object" && event.data !== null && "omo" in event.data && event.data.omo === "ready") ||
			(event.type === "omo.status" && typeof event.data === "object" && event.data !== null && "status" in event.data && event.data.status === "ready"));
		const issued = await fetch(`${base}/api/agent-tool-client`, { method: "POST", headers: { origin: base, "x-zigmini-agent-tool-client": "1" }, signal: AbortSignal.timeout(5000) });
		expect(issued.status).toBe(200);
		const auth = { origin: base, cookie: (issued.headers.get("set-cookie") ?? "").split(";")[0] ?? "", "x-zigmini-agent-tool-client": "1",
			"x-zigmini-page-nonce": String(((await issued.json()) as { pageNonce?: string }).pageNonce), "x-zigmini-features": "agent-tool-permissions-v1" };
		const web = async (path: string, init: RequestInit = {}) => {
			const response = await fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(5000) });
			return { status: response.status, body: (await response.json()) as Json };
		};
		const owner = (path: string, body?: unknown, headers: Record<string, string> = {}) => web(path, body === undefined ? { headers: { ...auth, ...headers } }
			: { method: "POST", headers: { ...auth, ...headers, "content-type": "application/json" }, body: JSON.stringify(body) });
		const live = socket;
		await run({
			engine, gateway, socket: live,
			async create(source = BASE) {
				const created = await web("/api/agents", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ source }) });
				expect(created.status).toBe(201);
				return created.body as { id: string; convId: string; definitionSha: string };
			},
			async open(convId) {
				const opened = await web(`/api/commands?conv=${encodeURIComponent(convId)}`);
				if (opened.status !== 200) console.error(gateway!.output().slice(-4000));
				expect(opened).toMatchObject({ status: 200 });
			},
			async list(agentId, query = "", headers = {}) {
				const listed = await owner(`/api/agents/${agentId}/tool-permissions${query}`, undefined, headers);
				expect(listed.status).toBe(200);
				return listed.body as Json & { application?: Application; policy: Json };
			},
			async catalog(agentId) {
				const listed = await owner(`/api/agents/${agentId}/tool-permissions/catalog`);
				expect(listed.status).toBe(200);
				return listed.body;
			},
			owner: (path, body) => owner(path, body),
			web: (path) => web(path),
		});
	} finally {
		try {
			await socket?.close();
			await stopQuestionGateway(gateway);
		} finally {
			engine.stop();
			rmSync(home, { recursive: true, force: true });
		}
		expect(existsSync(home)).toBe(false);
	}
}

test("QA-T25-H: zero grants, an allow waiting for the activate ACK, applied, then a revoke; saved and applied skills differ", async () => {
	await world(async (w) => {
		// Given a new agent with two saved skills and no open session.
		const agent = await w.create(BASE.replace("---\nRole", "skills:\n  - alpha\n  - beta\n---\nRole"));
		const fresh = await w.list(agent.id);
		expect([fresh.mode, fresh.baseline, (fresh.items as unknown[]).length]).toEqual(["managed", [], 0]);
		const start = fresh.policy.policyRevision as number;
		expect(fresh.application).toEqual({ policyRevision: start, state: "no_session", appliedRevision: null, sessions: [] });
		// When its session opens, the engine installs and activates the zero-grant policy.
		w.engine.mode.skills.skills = [{ name: "alpha", state: "ready" }];
		const zeroExposed = w.engine.next("zero-grant exposure", exposed(start));
		await w.open(agent.convId);
		await zeroExposed;
		const zero = await w.list(agent.id);
		expect(zero.application).toEqual({ policyRevision: start, state: "applied", appliedRevision: start, sessions: [{ convId: agent.convId, state: "applied", revision: start }] });
		// When the owner adds read while the engine holds the activate, the list says the sessions have not applied it.
		w.engine.mode.activate = "hold";
		const activating = w.engine.next("held activate", activateFrame(start + 1));
		const added = await w.owner(`/api/agents/${agent.id}/tool-permissions/grant`, { operationId: crypto.randomUUID(), toolName: "read", operations: ["read", "list"] });
		expect([added.status, added.body.policyRevision]).toEqual([200, start + 1]);
		await activating;
		const waiting = await w.list(agent.id);
		expect(waiting.application).toEqual({ policyRevision: start + 1, state: "pending", appliedRevision: null,
			sessions: [{ convId: agent.convId, state: "installed", revision: start + 1 }] });
		expect(waiting.policy.appliedRevision).toBeNull();
		// When the engine activates it, the list says applied.
		const appliedExposed = w.engine.next("grant exposure", exposed(start + 1));
		w.engine.release();
		await appliedExposed;
		const applied = await w.list(agent.id);
		expect([applied.application?.state, applied.application?.appliedRevision, applied.policy.appliedRevision]).toEqual(["applied", start + 1, start + 1]);
		const grant = (applied.items as { id: string; revision: number }[])[0]!;
		// When the owner revokes it, the next revision is applied the same way.
		w.engine.mode.activate = "ack";
		const revokedExposed = w.engine.next("revoke exposure", exposed(start + 2));
		const revoked = await w.owner(`/api/agents/${agent.id}/tool-permissions/${grant.id}/revoke`, { operationId: crypto.randomUUID(), expectedRevision: grant.revision });
		expect(revoked.status).toBe(200);
		await revokedExposed;
		const after = await w.list(agent.id);
		expect([after.application?.state, after.application?.appliedRevision, (after.items as unknown[]).length]).toEqual(["applied", start + 2, 0]);
		// The catalog shows every catalogued tool with its state; the saved and the applied skills are separate values.
		const all = (await w.catalog(agent.id)).all as { toolName: string; sourceKind: string; state: string; granted: string[] }[];
		const state = (name: string) => all.find((row) => row.toolName === name && row.sourceKind !== "mcp")?.state;
		expect(["read", "bash", "thread_bind", "zgw_work_report", "zgw_tool_catalog"].map(state)).toEqual(["addable", "not_offered", "unsupported", "blocked", "baseline"]);
		const detail = await w.web(`/api/agents/${agent.id}`);
		expect((detail.body.fields as { skills: string[] }).skills).toEqual(["alpha", "beta"]);
		const runtime = await w.web(`/api/agents/${agent.id}/runtime`);
		expect(runtime.status).toBe(200);
		expect(runtime.body).toMatchObject({ convId: agent.convId, definitionSha: agent.definitionSha, session: "open",
			skills: { state: "applied", manifest: "m".repeat(64), items: [{ name: "alpha", state: "ready" }], menu: ["alpha"] } });
	});
}, 60_000);

test("QA-T25-F: a failed activate and another open's ACK never show applied", async () => {
	await world(async (w) => {
		const agent = await w.create();
		const start = (await w.list(agent.id)).policy.policyRevision as number;
		// Given an opened session whose activate fails.
		w.engine.mode.activate = "fail";
		const failing = w.engine.next("failed activate", activateFrame(start));
		await w.open(agent.convId);
		await failing;
		const failed = await w.list(agent.id);
		expect(failed.application).toEqual({ policyRevision: start, state: "pending", appliedRevision: null, sessions: [{ convId: agent.convId, state: "installed", revision: start }] });
		// When the engine answers the next policy with another open's binding, nothing is recorded or activated.
		w.engine.mode.install = "other_binding";
		w.engine.mode.activate = "ack";
		const other = w.engine.next("other-binding policy", policyFrame(start + 1));
		const added = await w.owner(`/api/agents/${agent.id}/tool-permissions/grant`, { operationId: crypto.randomUUID(), toolName: "read", operations: ["read", "list"] });
		expect(added.status).toBe(200);
		await other;
		const stale = await w.list(agent.id);
		expect([stale.application?.state, stale.application?.appliedRevision, stale.policy.appliedRevision]).toEqual(["pending", null, null]);
		expect(w.engine.frames.some(activateFrame(start + 1))).toBe(false);
	});
}, 60_000);

test("QA-T25-A: YAML web and skills, a forged ACK digest and forged client values make no grant and no applied state", async () => {
	await world(async (w) => {
		// Given an agent whose file asks for web and a skill.
		const agent = await w.create(BASE.replace("---\nRole", "tools:\n  web: true\nskills:\n  - alpha\n---\nRole"));
		const listed = await w.list(agent.id);
		expect([listed.mode, listed.baseline, (listed.items as unknown[]).length]).toEqual(["managed", [], 0]);
		const all = (await w.catalog(agent.id)).all as { toolName: string; granted: string[] }[];
		expect(all.filter((row) => row.granted.length > 0)).toEqual([]);
		// When the engine names other content for this revision, the session is not applied, and its definition is.
		w.engine.mode.install = "other_digest";
		const forged = w.engine.next("forged digest policy", policyFrame(listed.policy.policyRevision as number));
		await w.open(agent.convId);
		await forged;
		const summary = await w.web(`/api/agents/${agent.id}`);
		expect(summary.body.stale).toBe(false);
		// Client values in the query or headers are not read.
		const asked = await w.list(agent.id, `?appliedRevision=${String(listed.policy.policyRevision)}&state=applied`, { "x-zigmini-applied-revision": "0" });
		expect([asked.application?.state, asked.application?.appliedRevision, asked.policy.appliedRevision]).toEqual(["pending", null, null]);
		expect(asked.application?.sessions).toEqual([{ convId: agent.convId, state: "pending", revision: null }]);
		expect(w.engine.frames.some((frame) => frame.type === "zgw.agent_tool_activate")).toBe(false);
	});
}, 60_000);

test("QA-T25-H/F: /runtime reports the open session's skill report: applied with its SHA, not_ready, unknown for a failed report", async () => {
	await world(async (w) => {
		// Given an agent with an open session whose engine reports its applied definition SHA and manifest.
		const agent = await w.create(BASE.replace("---\nRole", "skills:\n  - alpha\n---\nRole"));
		expect(await w.web(`/api/agents/${agent.id}/runtime`)).toMatchObject({ status: 200, body: { session: "none", skills: null } });
		w.engine.mode.skills = { ...w.engine.mode.skills, ready: true, appliedSha: agent.definitionSha, skills: [{ name: "alpha", state: "ready" }] };
		await w.open(agent.convId);
		const applied = await w.web(`/api/agents/${agent.id}/runtime`);
		expect(applied.body).toEqual({ convId: agent.convId, definitionSha: agent.definitionSha, recordedSha: agent.definitionSha, session: "open",
			skills: { state: "applied", appliedSha: agent.definitionSha, manifest: "m".repeat(64), items: [{ name: "alpha", state: "ready" }], menu: ["alpha"] } });
		// When the session has not bound its manifest yet, nothing is listed as applied.
		w.engine.mode.skills = { ...w.engine.mode.skills, ready: false };
		expect((await w.web(`/api/agents/${agent.id}/runtime`)).body.skills).toEqual({ state: "not_ready", appliedSha: null, manifest: null, items: [], menu: [] });
		// When the report request fails, the state is unknown, never the saved list.
		w.engine.mode.skillsFail = true;
		expect((await w.web(`/api/agents/${agent.id}/runtime`)).body).toMatchObject({ session: "open", skills: { state: "unknown", appliedSha: null, manifest: null, items: [], menu: [] } });
	});
}, 60_000);

test("QA-T25-F: during a wire-level rotation the application is pending and /runtime has no open session; after it, applied again", async () => {
	await world(async (w) => {
		// Given an opened agent session with its zero-grant policy applied.
		const agent = await w.create();
		const start = (await w.list(agent.id)).policy.policyRevision as number;
		const zero = w.engine.next("zero exposure", exposed(start));
		await w.open(agent.convId);
		await zero;
		expect((await w.list(agent.id)).application?.state).toBe("applied");
		expect((await w.web(`/api/agents/${agent.id}/runtime`)).body.session).toBe("open");
		// When a rotation starts and the engine holds its continuity readiness.
		w.engine.mode.readiness = "hold";
		const readiness = w.engine.next("held readiness", (frame) => frame.type === "extension_request" && String(frame.name).startsWith("zgw.continuity_readiness"));
		const from = w.socket.events.length;
		w.socket.socket.send(JSON.stringify({ type: "conversation.rotate", conv: agent.convId }));
		await readiness;
		await w.socket.wait("transition active", (event) => event.type === "session.transition" && (event.data as Json)?.active === true, from);
		// Then the list shows no applied state and /runtime no open session.
		const during = await w.list(agent.id);
		expect(during.application).toEqual({ policyRevision: start, state: "pending", appliedRevision: null, sessions: [{ convId: agent.convId, state: "pending", revision: null }] });
		expect(during.policy.appliedRevision).toBeNull();
		expect((await w.web(`/api/agents/${agent.id}/runtime`)).body).toMatchObject({ session: "none", skills: null });
		// When the engine refuses the rotation, the open session stays and its policy is applied again.
		const ended = w.socket.wait("transition ended", (event) => event.type === "session.transition" && (event.data as Json)?.active === false, from);
		w.engine.mode.readiness = "answer";
		w.engine.release();
		await ended;
		expect((await w.list(agent.id)).application?.state).toBe("applied");
		expect((await w.web(`/api/agents/${agent.id}/runtime`)).body.session).toBe("open");
	});
}, 60_000);

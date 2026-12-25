/**
 * Agent isolation todo 28: the Android tool card's grant lookup against the gateway's real permission routes.
 *
 *   bun test/fixtures/agent-tool-grant-pages-live.ts <evidence-dir> [-- <command...>]
 *
 * - A real Store in an owned temp folder, the real DecisionService and the real owner routes (agentToolHttp behind the app-port
 *   device gate appPortGate, as src/main.ts agentToolOwnerHttp wires them), served on 127.0.0.1 at a free port. No production
 *   home, port, DB, engine or model is used.
 * - Every grant is made through the real POST /api/decisions/:id/answer route with an approved device credential, on tool
 *   requests the ledger recorded (Store.createAgentToolRequest, the call /internal/agent-tools/request makes).
 * - agent-a holds 51 active grants (50 per page): first a grant of `read` from another registration (same name, other digest),
 *   then 49 fillers, then the target grant, made after every other one so it is the 51st (the only item of page 2).
 *   agent-b holds 51 grants so it has a cursor of its own.
 * - Control routes under /fixture/: state, reset (a new world), deny-device (the device permission ends), audit (every
 *   request since the last reset: method, path, cursor, status), reuse (a card whose allow the gateway answered with an
 *   existing grant; with advance=1 the agent is restored in between, as src/agent/api.ts does on a trash restore).
 * - With a command: runs it with ZGW_TEST_CONTROL=http://host.docker.internal:<port> (the Android Gradle container reaches the
 *   host's loopback there), then stops the server and removes the temp folder on every exit. Without one: self checks only.
 */
import type { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { deviceRevision } from "../../src/attachments/service.ts";
import { AgentToolClients, agentToolHttp, agentToolRoute, type AgentToolRequestContext } from "../../src/agent/tool-permissions.ts";
import { DecisionService } from "../../src/decisions.ts";
import { APP_DEVICE_NAME, hashSecret, newDeviceCredentials } from "../../src/devices.ts";
import { appPortGate } from "../../src/enroll.ts";
import { Store } from "../../src/store.ts";
import { openIsolatedEmptyStore } from "./isolated-empty-store.ts";
import { removeOwnedTemp } from "./owned-temp.ts";
import { storeDeviceStatus } from "./device-status.ts";

const FIXTURE = "tool-grant-pages";
const AGENT = "agent-a";
const OTHER_AGENT = "agent-b";
const KEY = { sourceKind: "builtin", ownerId: "omo", originalName: "read", registrationDigest: "d".repeat(64) } as const;
const OTHER_REGISTRATION = { ...KEY, registrationDigest: "e".repeat(64) } as const;
const FILLERS = 49;
const APP_HEADERS = { "user-agent": "zigmini-android/fixture", "x-zigmini-features": "agent-tool-permissions-v1" } as const;

type Audit = { method: string; path: string; cursor: string | null; status: number };
type Made = { decisionId: string; grantId: string };

const scrub = (text: string) => text.replaceAll(homedir(), "~");

/** Waits until the clock has passed `after`, so the next row's created_at sorts after it (the list orders by created_at, id). */
function nextMillisecond(after: string): void {
	while (new Date().toISOString() <= after) continue;
}

class World {
	readonly store: Store;
	readonly service: DecisionService;
	readonly clients: AgentToolClients;
	readonly contexts = new WeakMap<Request, AgentToolRequestContext>();
	readonly credential: string;
	readonly deviceId: string;
	readonly audit: Audit[] = [];
	target: Made | null = null;
	other: Made | null = null;
	readonly fillers: string[] = [];
	private call = 0;

	constructor(dir: string) {
		this.store = openIsolatedEmptyStore(Store, dir);
		this.store.createConversation("main", "main");
		this.store.setThread("main", "/sessions/main.jsonl");
		for (const agent of [AGENT, OTHER_AGENT]) this.store.createConversation(`${agent}-conv`, "agent");
		const cred = newDeviceCredentials();
		this.store.addDevice({ id: cred.id, name: APP_DEVICE_NAME, model: null, secretHash: hashSecret(cred.secret), code: cred.code, encrypted: false, replaces: null, now: Date.now() });
		this.deviceId = cred.id;
		this.credential = `${cred.id}.${cred.secret}`;
		this.clients = new AgentToolClients({
			webOrigins: ["http://127.0.0.1:1"], generation: crypto.randomUUID(),
			currentDevice: (id) => this.store.getDevice(id), deviceRevision,
		});
		this.service = new DecisionService(this.store, {
			liveBinding: () => undefined, sendLive: () => true, dispatchWork: async () => {}, dispatchMain: async () => {}, reconcile: async () => {},
		}, () => {}, { onError: (error) => { console.error(error); } });
		this.service.useToolPrincipal((req) => this.clients.principal(req, this.contexts.get(req) ?? { trusted: false, device: null }));
	}

	async handle(req: Request): Promise<Response> {
		const url = new URL(req.url);
		const gate = appPortGate(this.store, req.headers, false);
		if ("error" in gate) return Response.json({ error: gate.error }, { status: gate.status });
		const ctx = { trusted: false, device: gate.device };
		if (agentToolRoute(url.pathname)) {
			return agentToolHttp(req, ctx, { ledger: this.store.toolPermissions, clients: this.clients, changed: () => this.service.refresh() });
		}
		if (url.pathname.startsWith("/api/decisions/")) {
			this.contexts.set(req, ctx);
			return this.service.handleHttp(req);
		}
		return Response.json({ error: "not_found" }, { status: 404 });
	}

	private async allow(base: string, agentId: string, toolKey: typeof KEY | typeof OTHER_REGISTRATION, folder: string) {
		const call = ++this.call;
		const req = this.store.createAgentToolRequest({
			agentId, convId: `${agentId}-conv`, originInputSeq: 1, originKind: "user", durableSessionId: `durable-${agentId}`,
			logicalCallId: `call-${call}`, sourceToolCallId: `tc-${call}`, toolKey, operation: "read",
			args: { path: `${folder}/a.md` }, scope: { paths: [`${folder}/`] },
		});
		const res = await fetch(`${base}/api/decisions/${req.decisionId}/answer`, {
			method: "POST",
			headers: { ...APP_HEADERS, authorization: `Bearer ${this.credential}`, "content-type": "application/json" },
			body: JSON.stringify({
				expectedRevision: this.store.getDecision(req.decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
				response: { toolGrant: { choice: "allow", proposalDigest: req.proposalDigest } },
			}),
		});
		if (res.status !== 200) throw new Error(`answer_failed:${res.status}:${await res.text()}`);
		return req;
	}

	async grant(base: string, agentId: string, toolKey: typeof KEY | typeof OTHER_REGISTRATION, folder: string): Promise<Made> {
		const req = await this.allow(base, agentId, toolKey, folder);
		const grant = this.store.toolPermissions.list(agentId, null);
		const all = [...grant.items];
		let cursor = grant.nextCursor;
		while (cursor) {
			const page = this.store.toolPermissions.list(agentId, cursor);
			all.push(...page.items);
			cursor = page.nextCursor;
		}
		const made = all.find((g) => g.originDecisionId === req.decisionId);
		if (!made) throw new Error(`grant_missing:${req.decisionId}`);
		return { decisionId: req.decisionId, grantId: made.id };
	}

	async prepare(base: string): Promise<void> {
		this.other = await this.grant(base, AGENT, OTHER_REGISTRATION, "other");
		nextMillisecond(new Date().toISOString());
		for (let i = 0; i < FILLERS; i++) this.fillers.push((await this.grant(base, AGENT, KEY, `filler-${i}`)).grantId);
		nextMillisecond(new Date().toISOString());
		this.target = await this.grant(base, AGENT, KEY, "target");
		for (let i = 0; i < 51; i++) await this.grant(base, OTHER_AGENT, KEY, `b-${i}`);
		this.audit.length = 0;
	}

	/**
	 * A card the gateway answered by reusing a grant (same agent, ToolKey and scope). Without `restore`: grant A, then card C
	 * reuses A. With `restore`: grant A at lifecycle 1, the agent restored (lifecycle 2, the call src/agent/api.ts makes),
	 * grant B, then card C reuses B while A stays listed as active and first. `reused` is the grant the gateway used for C.
	 */
	async reuse(base: string, folder: string, restore: boolean) {
		const first = await this.grant(base, AGENT, KEY, folder);
		if (restore) this.store.advanceAgentLifecycle(AGENT, this.store.ensureAgentLifecycle(AGENT));
		nextMillisecond(new Date().toISOString());
		const second = restore ? await this.grant(base, AGENT, KEY, folder) : null;
		nextMillisecond(new Date().toISOString());
		const card = await this.allow(base, AGENT, KEY, folder);
		const db = (this.store as unknown as { db: Database }).db;
		const reused = db.query<{ grant_id: string }, [string]>("SELECT grant_id FROM agent_tool_invocations WHERE request_id = ?").get(card.id)?.grant_id;
		if (!reused || reused !== (second ?? first).grantId) throw new Error(`reuse_unexpected:${reused ?? "none"}`);
		this.audit.length = 0;
		return { first, second, card: { decisionId: card.decisionId, reused } };
	}

	state(port: number) {
		const page = (agentId: string) => {
			const first = this.store.toolPermissions.list(agentId, null);
			const second = first.nextCursor ? this.store.toolPermissions.list(agentId, first.nextCursor) : null;
			return { first: first.items.map((g) => g.id), second: second?.items.map((g) => g.id) ?? [], policyRevision: first.policy.policyRevision,
				states: Object.fromEntries([...first.items, ...(second?.items ?? [])].map((g) => [g.id, g.state])) };
		};
		return { fixture: FIXTURE, port, credential: this.credential, agent: AGENT, otherAgent: OTHER_AGENT, target: this.target, other: this.other,
			fillers: this.fillers, pages: { [AGENT]: page(AGENT), [OTHER_AGENT]: page(OTHER_AGENT) } };
	}

	close(): void {
		this.service.stop();
		this.store.close();
	}
}

const evidence = resolve(process.argv[2] ?? ".omo/evidence/agent-isolation/8a5b5044/task-28/live");
const split = process.argv.indexOf("--");
const command = split < 0 ? [] : process.argv.slice(split + 1);
mkdirSync(evidence, { recursive: true });
const root = mkdtempSync(join(tmpdir(), "zgw-t28-grant-pages-"));
const log: unknown[] = [];
const current: { world: World | null } = { world: null };
let port = 0;

async function fresh(): Promise<World> {
	current.world?.close();
	const next = new World(mkdtempSync(join(root, "world-")));
	current.world = next;
	await next.prepare(`http://127.0.0.1:${port}`);
	return next;
}

const server = Bun.serve({
	hostname: "127.0.0.1", port: 0,
	async fetch(req) {
		const url = new URL(req.url);
		const w = current.world;
		if (url.pathname === "/fixture/reset" && req.method === "POST") return Response.json((await fresh()).state(port));
		if (!w) return Response.json({ error: "not_ready" }, { status: 503 });
		if (url.pathname === "/fixture/state") return Response.json(w.state(port));
		if (url.pathname === "/fixture/reuse" && req.method === "POST") {
			return Response.json(await w.reuse(`http://127.0.0.1:${port}`, url.searchParams.get("folder") ?? "reuse", url.searchParams.get("restore") === "1"));
		}
		if (url.pathname === "/fixture/audit") return Response.json(w.audit);
		if (url.pathname === "/fixture/deny-device" && req.method === "POST") return Response.json({ ok: storeDeviceStatus(w.store, w.deviceId, "denied") });
		const res = await w.handle(req);
		w.audit.push({ method: req.method, path: url.pathname, cursor: url.searchParams.get("cursor"), status: res.status });
		return res;
	},
});
port = server.port ?? 0;

let status = 0;
let child: Bun.Subprocess | null = null;
const stop = () => { if (child?.exitCode === null) child.kill("SIGTERM"); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
try {
	const w = await fresh();
	const s = w.state(port);
	const self = {
		agentAFirstPage: s.pages[AGENT].first.length, agentASecondPage: s.pages[AGENT].second,
		targetIsFiftyFirst: s.pages[AGENT].second.length === 1 && s.pages[AGENT].second[0] === w.target!.grantId,
		otherOnFirstPage: s.pages[AGENT].first[0] === w.other!.grantId,
		allActive: Object.values(s.pages[AGENT].states).every((state) => state === "active"),
		agentBTotal: s.pages[OTHER_AGENT].first.length + s.pages[OTHER_AGENT].second.length,
	};
	log.push({ at: new Date().toISOString(), self });
	console.log(`FIXTURE_SELF ${JSON.stringify(self)}`);
	if (!self.targetIsFiftyFirst || !self.otherOnFirstPage || !self.allActive || self.agentAFirstPage !== 50 || self.agentBTotal !== 51) {
		throw new Error("fixture_self_check_failed");
	}
	if (command.length > 0) {
		child = Bun.spawn(command, { stdio: ["ignore", "inherit", "inherit"],
			env: { ...process.env, ZGW_TEST_CONTROL: `http://host.docker.internal:${port}` } });
		status = await child.exited;
		log.push({ at: new Date().toISOString(), command: command.join(" "), status, lastAudit: current.world?.audit ?? [] });
	}
} catch (error) {
	status = 1;
	log.push({ at: new Date().toISOString(), error: String(error) });
	console.error(error);
} finally {
	server.stop(true);
	current.world?.close();
	removeOwnedTemp(root);
	log.push({ at: new Date().toISOString(), cleanup: { serverStopped: true, tempRemoved: true } });
	writeFileSync(join(evidence, `fixture-${Date.now()}.json`), `${scrub(JSON.stringify(log, null, 2))}\n`);
}
process.exit(status);

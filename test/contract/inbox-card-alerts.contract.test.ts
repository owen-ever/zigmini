import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConversationInfo, DecisionInfo, DecisionUpdatedData, Envelope } from "../../src/protocol.ts";
import { guardCard, proceedLabel, runGuardScan, scanCommand, withGuardAllow, withHeldCard } from "../../src/security/git-guard.ts";
import { Store } from "../../src/store.ts";
import { brokenCardPayload } from "../../src/work-broken-card.ts";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import {
	connectSocket, freePort, type GatewayProcess, QUESTION_ROOT, type SocketClient, startQuestionGateway, startQuestionRpc, stopQuestionGateway,
} from "./question-notifications.harness.ts";

// Bug 975: with "inbox alerts only", the phone rang for questions and for no other card. A real gateway process, its own home, a
// phone's notification connection and a real security check of a real repository; only the engine is replaced.

const APP = "zigmini-android/test (Android 16; Contract)";
/** Made here, so no address stands in the repository. */
const FOUND = ["alice", "@", "corp-mail", ".net"].join("");
const COMMAND = "curl -H 'x-key: do-not-show' https://example.com/deploy";

type Alert = { readonly id: string; readonly actionId: string; readonly title: string; readonly text: string };
const alertsOf = (client: SocketClient) => client.events.filter((event) => event.type === "question.notification").map((event) => event.data as Alert);
const actionIdOf = (card: DecisionInfo) => card.legacyActionId ?? card.id;

class Rig {
	readonly root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-card-alerts-")));
	readonly port = freePort();
	readonly lanPort = freePort();
	readonly rpc = startQuestionRpc();
	readonly clients: SocketClient[] = [];
	gateway: GatewayProcess | null = null;
	web!: SocketClient;
	snapshot!: Envelope;
	cookie = "";
	get base(): string { return `http://127.0.0.1:${this.port}`; }

	async start(seed: (store: Store) => void = () => {}): Promise<void> {
		mkdirSync(join(this.root, "data"), { recursive: true });
		writeFileSync(join(this.root, "language"), "ko");
		const store = new Store(join(this.root, "data"));
		try { seed(store); } finally { store.close(); }
		this.gateway = await startQuestionGateway(this.root, this.port, this.lanPort, this.rpc.url);
		this.cookie = `zgw_device=${(await enrollDevice(this.base, `http://127.0.0.1:${this.lanPort}`, this.root, APP)).credential}`;
		this.web = await this.connect(`ws://127.0.0.1:${this.port}/ws`);
		this.send(this.web, { type: "hello", data: { client: "web-dev", version: "0.1.0" } });
		this.snapshot = await this.web.wait("web snapshot", (event) => event.type === "state.snapshot");
		this.presence(false);
	}

	async connect(url: string, headers?: Record<string, string>): Promise<SocketClient> {
		const client = await connectSocket(url, headers);
		this.clients.push(client);
		return client;
	}

	send(client: SocketClient, message: unknown): void { client.socket.send(JSON.stringify(message)); }
	presence(visible: boolean): void { this.send(this.web, { type: "client.presence", data: { visible } }); }

	async phone(): Promise<SocketClient> {
		const phone = await this.connect(`ws://127.0.0.1:${this.lanPort}/ws?role=notify`, { "user-agent": APP, cookie: this.cookie });
		this.send(phone, { type: "hello", data: { client: "android", version: "test" } });
		return phone;
	}

	/** Everything the gateway sent this phone before now is in `phone.events` when it resolves. */
	async barrier(phone: SocketClient): Promise<void> {
		const response = await fetch(`${this.base}/api/notify`, { method: "POST", body: JSON.stringify({ title: "barrier" }), signal: AbortSignal.timeout(10_000) });
		const { sent } = await response.json() as { sent: { id: string } };
		await phone.wait("barrier", (event) => event.type === "reminder" && (event.data as { id: string }).id === sent.id);
		this.send(phone, { type: "reminder.ack", data: { id: sent.id } });
	}

	/**
	 * Opens main's session on the fake engine and returns its session file. With an open work of main the gateway opens it by itself as
	 * soon as the engine is ready. That can be before the web connects: the snapshot names the file then, and no event follows.
	 */
	async openMain(): Promise<string> {
		this.send(this.web, { type: "input.text", conv: "main", data: { text: "open the session" } });
		const opened = (this.snapshot.data as { conversations: ConversationInfo[] }).conversations.find(({ id }) => id === "main")?.threadId;
		if (opened) return opened;
		const thread = await this.web.wait("session thread", (event) => event.type === "conversation.thread");
		return (thread.data as { threadId: string }).threadId;
	}

	card(label: string, match: (card: DecisionInfo) => boolean): Promise<Envelope> {
		return this.web.wait(label, (event) => event.type === "decision.updated" && match((event.data as DecisionUpdatedData).decision));
	}
	raised(requestId: string): Promise<Envelope> {
		return this.card(`card ${requestId}`, (card) => card.sourceRequestId === requestId && card.status === "pending");
	}

	/** The inbox as the web and the app read it. */
	async inbox(): Promise<DecisionInfo[]> {
		const response = await fetch(`${this.base}/api/decisions?limit=200`, { signal: AbortSignal.timeout(10_000) });
		return (await response.json() as { decisions: DecisionInfo[] }).decisions;
	}

	async stop(): Promise<void> {
		for (const client of this.clients.reverse()) await client.close().catch(() => {});
		await stopQuestionGateway(this.gateway).catch(() => {});
		this.rpc.stop();
		if (!existsSync(this.root)) return;
		const cleanup = Bun.spawnSync(["python3", join(QUESTION_ROOT, "test/fixtures/owned-processes.py"), this.root, "--stop"]);
		if (cleanup.exitCode !== 0) throw new Error(`owned cleanup failed: ${cleanup.stderr.toString()}\n${this.gateway?.output() ?? ""}`);
		rmSync(this.root, { recursive: true, force: true });
	}
}

let rig: Rig | null = null;
afterEach(async () => {
	await rig?.stop();
	rig = null;
});

const CARD = (n: number) => `${1_800_000_000_000 + n}-00000000-0000-4000-8000-00000000000${n}.json`;

/** Checks a repository with staged addresses as the guard does, with the isolated gateway's own baseline, and raises main's card. */
async function raiseGuard(r: Rig, requestId: string, addresses: number, card: string, replaces: readonly string[] = []): Promise<void> {
	const repo = join(r.root, "work", "alerts-demo");
	mkdirSync(repo, { recursive: true });
	const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(?:ZGW|ZIGMINI|GIT)_/.test(key))), HOME: r.root, ZIGMINI_HOME: r.root, ZGW_PORT: String(r.port) };
	const git = (...args: string[]) => {
		const run = Bun.spawnSync(["git", "-C", repo, ...args], { env });
		if (run.exitCode !== 0) throw new Error(`git ${args[0]}: ${run.stderr.toString()}`);
	};
	if (!existsSync(join(repo, ".git"))) git("init", "-q");
	writeFileSync(join(repo, "contacts.txt"), Array.from({ length: addresses }, (_, n) => `${n} ${n === 0 ? "" : "b"}${FOUND}\n`).join(""));
	git("add", "contacts.txt");
	const outcome = await runGuardScan(scanCommand(QUESTION_ROOT, repo, ["--scope", "staged"]), { cwd: repo, env });
	if (outcome.kind !== "found") throw new Error(`the check found nothing: ${JSON.stringify(outcome)}`);
	const shown = guardCard({ key: `${"k".repeat(63)}${addresses}`, mode: "commit", repoName: "alerts-demo", outcome, at: Date.now(), sessionFile: null }, "ko");
	const held = { card, key: `${"k".repeat(63)}${addresses}`, mode: "commit" as const, repository: "alerts-demo", engine: false, proceed: proceedLabel("ko"), replaces };
	r.rpc.emitEvent({ type: "extension_ui_request", id: requestId, method: "select", title: withGuardAllow(withHeldCard(shown.title, held), shown.allow), options: [...shown.options], toolCallId: `call-${requestId}` });
	await r.raised(requestId);
}

test("bug 975: every inbox card that waits for an answer reaches the phone once, without the found values or the command", async () => {
	const r = rig = new Rig();
	await r.start((store) => {
		store.createConversation("agent-coach", "Coach");
		// Cards that were open before the update to this version: no event announces them any more.
		const work = store.createWork({ ownerConv: "main", title: "Weekly report", goal: "Report", cwd: r.root, sessionPath: join(r.root, "sessions", "zgw-work-broken.jsonl"),
			requestKey: "broken", sourceSessionPath: "/fixture", payload: { instructions: "report" } }).work;
		store.createWorkBrokenCard(work, 1, brokenCardPayload(work, 1, { state: "broken", reason: "fixture", since: Date.now(), note: "no signal" } as never));
		store.createAgentToolRequest({ agentId: "coach", convId: "agent-coach", originInputSeq: 1, originKind: "user", durableSessionId: "durable", logicalCallId: "call", sourceToolCallId: "call",
			toolKey: { sourceKind: "builtin", ownerId: "senpi", originalName: "web_search", registrationDigest: "digest" }, operation: "search", args: { query: COMMAND }, scope: null });
	});
	const phone = await r.phone();
	const session = await r.openMain();

	await raiseGuard(r, "guard-1", 2, CARD(1));
	const native = { sessionID: "engine", requestID: "permission-1", correlationId: "correlation-1" };
	r.rpc.emitEvent({ type: "extension_event", name: "zgw.native_permission_asked", data: { ...native, id: native.requestID } });
	r.rpc.emitEvent({ type: "extension_ui_request", id: "permission-1", method: "select", title: `Permission required: bash\n\nCommand: $ ${COMMAND}`,
		options: ["Allow once", "Allow always", "Deny"], nativePermission: native });
	await r.raised("permission-1");
	r.rpc.emitEvent({ type: "extension_ui_request", id: "confirm-1", method: "confirm", title: "Add MCP server?", message: `deploy: ${COMMAND}` });
	await r.raised("confirm-1");
	r.rpc.emitQuestion("question-1", "Storage", "Which database should this use?");
	await r.raised("question-1");
	const proposalKey = JSON.stringify([session, "proposal-1"]);
	const proposed = await fetch(`${r.base}/internal/work`, {
		method: "POST", headers: { authorization: `Bearer ${readFileSync(join(r.root, "secrets", "omo-ws-token"), "utf8")}`, "content-type": "application/json" }, signal: AbortSignal.timeout(10_000),
		body: JSON.stringify({ operation: "schedule_propose", requestKey: proposalKey, sourceSessionPath: session, payload: { action: "create",
			fields: { name: "Morning check", rule: { kind: "daily", time: "09:00" }, contentKind: "script", content: `${COMMAND}\n`, cwd: r.root } } }),
	});
	expect([proposed.status, await proposed.clone().text()]).toEqual([200, expect.stringContaining("decision_id")]);
	await r.raised(`schedule-proposal:${proposalKey}`);
	r.send(r.web, { type: "input.text", conv: "main", data: { text: `Write to ${FOUND}` } });
	await r.card("held message", (card) => (card.payload as { heldId?: string }).heldId !== undefined);
	await r.barrier(phone);

	const waiting = (await r.inbox()).filter((card) => card.status === "pending" && card.submissionId === null && card.bindingState !== "expired");
	const alerts = alertsOf(phone);
	expect(alerts.map((alert) => alert.actionId).sort()).toEqual(waiting.map(actionIdOf).sort());
	const shown = new Map(alerts.map((alert) => [waiting.find((card) => actionIdOf(card) === alert.actionId)!.sourceRequestId, `${alert.title}\n${alert.text}`]));
	console.log(`CARD_ALERTS ${JSON.stringify([...shown], null, 1)}`);
	expect(shown.get("guard-1")).toBe("Git 보안검사: 커밋 거부\n저장소: alerts-demo\n찾은 것: 이메일 주소 2건");
	expect(shown.get("permission-1")).toStartWith("권한 요청: bash\n");
	expect(shown.get("confirm-1")).toStartWith("Add MCP server?\n");
	expect(shown.get("question-1")).toBe("Storage\nStorage: Which database should this use?");
	expect(shown.get(`schedule-proposal:${proposalKey}`)).toBe("예약 작업으로 만들까요?\n이름: Morning check");
	expect([...shown.values()].filter((text) => text.includes("이메일 주소 1건"))).toHaveLength(1);
	expect([...shown.values()].filter((text) => text === "Broken work: Weekly report\n확인함에서 답해 주세요.")).toHaveLength(1);
	expect([...shown.values()].filter((text) => text.includes("Coach"))).toHaveLength(1);
	expect(JSON.stringify(alerts)).not.toContain(r.root);
	for (const text of shown.values()) for (const secret of [FOUND, "corp-mail", "do-not-show", "example.com", "contacts.txt"]) expect(text).not.toContain(secret);
}, 60_000);

test("bug 975: a newer security card takes the place of the older alert, and a settled or expired card reaches no phone", async () => {
	const r = rig = new Rig();
	await r.start((store) => {
		// Open for a long time and past its time limit: the asker went on without the answer.
		const old = store.createDecision({ ownerConv: "main", scope: "conv:main", sourceSessionPath: "/old.jsonl", sourceRequestId: "expired-1", legacyActionId: "conv:main::expired-1",
			method: "question", required: false, payload: { title: "Old", questions: [{ id: "a", question: "Old?", options: [{ label: "Yes" }] }] }, bindingState: "live", deadlineAt: Date.now() - 60_000 });
		store.setDecisionBinding(old.id, old.revision, { state: "expired", reason: "timeout" });
	});
	const phone = await r.phone();
	await r.openMain();
	await raiseGuard(r, "guard-1", 1, CARD(1));
	await raiseGuard(r, "guard-2", 3, CARD(2), [CARD(1)]);
	await r.barrier(phone);
	const alerts = alertsOf(phone);
	// The app shows an alert of the same id in place of the first one and does not ring again for it.
	expect(alerts.map((alert) => [alert.id, alert.actionId, alert.text])).toEqual([
		["question:conv:main::guard-1", "conv:main::guard-1", "저장소: alerts-demo\n찾은 것: 이메일 주소 1건"],
		["question:conv:main::guard-1", "conv:main::guard-2", "저장소: alerts-demo\n찾은 것: 이메일 주소 3건"],
	]);
	r.send(phone, { type: "question.notification.ack", data: { id: alerts[1]!.id } });
	await r.barrier(phone);
	await phone.close();

	// Raised and answered while the phone is away: nothing of it reaches the phone afterwards.
	r.rpc.emitEvent({ type: "extension_ui_request", id: "confirm-1", method: "confirm", title: "Go on?" });
	await r.raised("confirm-1");
	r.send(r.web, { type: "input.action", conv: "main", data: { actionId: "conv:main::confirm-1", confirmed: true } });
	await r.card("answered card", (card) => card.sourceRequestId === "confirm-1" && card.submissionId !== null);
	const back = await r.phone();
	await r.barrier(back);
	expect(alertsOf(back)).toEqual([]);

	// The web page is on screen: the card waits there and rings the phone only once the page is gone.
	r.presence(true);
	r.rpc.emitEvent({ type: "extension_ui_request", id: "confirm-2", method: "confirm", title: "Delete it?" });
	await r.raised("confirm-2");
	await r.barrier(back);
	expect(alertsOf(back)).toEqual([]);
	r.presence(false);
	await back.wait("alert after the page left", (event) => event.type === "question.notification");
	expect(alertsOf(back).map((alert) => alert.actionId)).toEqual(["conv:main::confirm-2"]);
}, 60_000);

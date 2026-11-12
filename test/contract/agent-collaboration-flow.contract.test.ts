import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { Hub } from "../../src/hub.ts";
import { Store } from "../../src/store.ts";
import { DecisionService } from "../../src/decisions.ts";
import { AgentFileStore } from "../../src/agent/files.ts";
import { mergeAgentDefinition } from "../../src/agent/definition.ts";
import { AgentCollaboration } from "../../src/agent/collaboration.ts";
import { AgentContentFiles } from "../../src/agent/file-core.ts";
import { startHarness } from "./harness.ts";

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

test("Q-06 a peer's required owner question holds only its request; the owner's inbox answer resumes it once and the result reaches the requester", async () => {
	// Given: real agents A and B (A may ask B), a real DecisionService on the Hub and its HTTP answer route.
	let hub: Hub | undefined, files: AgentFileStore | undefined, ingress: AgentCollaboration | undefined, service: DecisionService | undefined, token = "";
	const errors: unknown[] = [], eventWork = new Set<Promise<void>>();
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const path = new URL(request.url).pathname, id = path.match(/^\/internal\/agent\/([a-f0-9]{8})$/)?.[1];
		if (path === "/internal/agent-collaboration" && ingress) return ingress.handle(request, true);
		if (path.startsWith("/api/decisions/") && service) return service.handleHttp(request);
		return id && files && request.headers.get("authorization") === `Bearer ${token}` ?
			Response.json(mergeAgentDefinition(files.read(id), files.readDefaults())) : new Response(null, { status: 404 });
	} });
	const h = await startHarness({
		modelFixture: join(import.meta.dir, "../fixtures/agent-collaboration-flow-model.ts"), workUrl: server.url.origin,
		compactionSettings: { enabled: false, speculativeEnabled: false, idleCompactionEnabled: false },
		onEvent(event) {
			if (!hub) return;
			const work = hub.onEvent(event);
			eventWork.add(work);
			void work.catch(error => { errors.push(error); }).finally(() => eventWork.delete(work));
		},
		async cleanupRoot(root) {
			const child = Bun.spawn(["/usr/bin/trash", root], { stdout: "ignore", stderr: "pipe" });
			const [exit, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
			expect(exit, stderr).toBe(0);
		},
	}).catch(error => { server.stop(true); throw error; });
	const store = new Store(join(h.home, "flow-db"));
	try {
		files = new AgentFileStore({ ZIGMINI_HOME: h.home }); token = h.token;
		const local = new Hub(store, new DialogGate(60000), { name: "fake", transcribe: async () => "" }, {
			cwd: h.workDir, sessionDir: h.sessionDir, permissionPreset: "full-access", sttLanguage: "en", agents: files,
		}, () => {});
		hub = local;
		service = new DecisionService(store, {
			liveBinding: decision => local.decisionLiveBinding(decision), sendLive: decision => local.sendDecisionLive(decision),
			dispatchMain: input => local.dispatchDecisionMain(input), dispatchWork: async () => { throw new Error("unexpected_work_dispatch"); },
			dispatchCollaboration: conv => local.dispatchCollaboration(conv), reconcile: decision => local.reconcileDecisionMain(decision.ownerConv),
		}, () => {}, { onHistory: event => local.publishStored(event) });
		ingress = new AgentCollaboration({ hub: local, store, files }, token);
		const definition = (label: string, targets: readonly string[]) =>
			`---\nname: Flow ${label}\ndescription: Q06 fixture\nrules: {gateway: false, install: false}\ncollaboration:\n  targets: ${JSON.stringify(targets)}\n---\nFlow`;
		const b = files.create(definition("B", []));
		const a = files.create(definition("A", [b]));
		const convA = local.createConversation("A", a), convB = local.createConversation("B", b);
		expect((await fetch(`${h.fakeModelUrl}/__configure`, { method: "POST", body: JSON.stringify({ actors: [a, b] }) })).ok).toBe(true);
		local.attachOmo(h.omo); local.attachDecisions(service); await local.onOmoStatus("ready");
		// When: A asks B; B asks the owner a required question and its turn ends.
		const asked = h.waitForEvent("B's question was released and linked", () => {
			const [request] = store.listAgentRequests(convA.id).requests;
			return request?.state === "waiting_owner" && store.allDecisions(`conv:${convB.id}`).some(d => d.method === "question" && d.reason === "main_released");
		}, 120000);
		const diagnose = async (error: unknown) => {
			const observed: unknown = await (await fetch(`${h.fakeModelUrl}/__observations`)).json();
			console.log("Q06_FAILURE", JSON.stringify({ requests: store.listAgentRequests(convA.id).requests.map(r => r.state),
				decisions: store.allDecisions(`conv:${convB.id}`).map(d => ({ method: d.method, status: d.status, reason: d.reason, binding: d.bindingState })),
				blocked: [convA.id, convB.id].flatMap(c => store.eventsAfter(c, 0).filter(e => e.type.startsWith("agent.collaboration.")).map(e => [e.type, e.data])),
				model: observed, errors: errors.map(String) }).replaceAll(h.home, "<fixture>"));
			throw error;
		};
		await local.sendText(convA.id, "Q06_OWNER_START", { channel: "web", adapter: "q06-native" }, "owner");
		await asked.catch(diagnose);
		const [request] = store.listAgentRequests(convA.id).requests;
		const decision = store.allDecisions(`conv:${convB.id}`).find(d => d.method === "question")!;
		expect(decision.status).toBe("pending");
		expect(store.nextAgentInput(convB.id)).toBeNull();
		// Then (after the owner's real answer): B resumes once, submits its result, and A receives one reply.
		const finished = h.waitForEvent("A consumed the reply", () => store.getAgentRequest(request!.id)?.state === "completed" &&
			store.agentActivations(request!.id).some(activation => activation.direction === "reply" && activation.state === "consumed"), 120000);
		const info = service.get(decision.id);
		const questionId = (info.payload as { questions: { id: string }[] }).questions[0]!.id;
		const answered = await fetch(`${server.url.origin}/api/decisions/${decision.id}/answer`, { method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ expectedRevision: info.revision, submissionId: crypto.randomUUID(), mode: "resume",
				response: { answers: { [questionId]: { selected: ["Short"] } } } }) });
		expect(answered.status).toBe(200);
		await finished.catch(diagnose);
		await Promise.all([...eventWork]);
		expect(errors).toEqual([]);
		expect(store.getDecision(decision.id)?.status).toBe("delivered");
		const continuations = store.agentActivations(request!.id).filter(activation => activation.direction === "owner_answer");
		expect(continuations).toHaveLength(1);
		expect(store.pendingMainUsers(convB.id)).toHaveLength(0);
		expect(store.eventsAfter(convB.id, 0).filter(event => event.type === "message.user")).toHaveLength(0);
		const result = store.agentResult(store.getAgentRequest(request!.id)!.resultId!);
		const expected = Buffer.from("Q06 OWNER CHOSE Short\n");
		expect(result?.manifest[0]?.sha256).toBe(createHash("sha256").update(expected).digest("hex"));
		using core = new AgentContentFiles(files.root);
		expect(core.read([".collaboration", "artifacts", result!.manifest[0]!.sealedName]).equals(expected)).toBe(true);
		const observed: unknown = await (await fetch(`${h.fakeModelUrl}/__observations`)).json();
		const rows = record(observed) && Array.isArray(observed.requests) ? observed.requests.filter(record) : [];
		expect(rows.filter(row => row.phase === "answer" && row.ordinal === 0)).toHaveLength(1);
		expect(rows.filter(row => row.phase === "reply" && row.ordinal === 0)).toHaveLength(1);
	} finally {
		service?.stop();
		await hub?.onOmoStatus("disconnected");
		await Promise.allSettled([...eventWork]);
		hub = undefined;
		// Stop the engine first: a late native frame must never reach a closed Store and skip the owned cleanup.
		try { await h.stop(); } finally { server.stop(true); store.close(); }
	}
}, 240000);

import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { Hub } from "../../src/hub.ts";
import { Store } from "../../src/store.ts";
import { AgentFileStore } from "../../src/agent/files.ts";
import { mergeAgentDefinition } from "../../src/agent/definition.ts";
import { AgentCollaboration } from "../../src/agent/collaboration.ts";
import { AgentContentFiles } from "../../src/agent/file-core.ts";
import { startHarness } from "./harness.ts";

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

test("Q-08 an explicit result seals the listed output, commits after settle and wakes the requester once", async () => {
	// Given: real registered agents A and B; A may ask B; one owner input starts A.
	let hub: Hub | undefined, files: AgentFileStore | undefined, ingress: AgentCollaboration | undefined, token = "";
	const calls: { operation: unknown; status: number; response: unknown }[] = [], errors: unknown[] = [];
	const eventWork = new Set<Promise<void>>();
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const path = new URL(request.url).pathname, id = path.match(/^\/internal\/agent\/([a-f0-9]{8})$/)?.[1];
		if (path === "/internal/agent-collaboration" && ingress) {
			const envelope: unknown = await request.clone().json();
			const response = await ingress.handle(request, true);
			calls.push({ operation: record(envelope) ? envelope.operation : null, status: response.status, response: await response.clone().json() });
			return response;
		}
		return id && files && request.headers.get("authorization") === `Bearer ${token}` ?
			Response.json(mergeAgentDefinition(files.read(id), files.readDefaults())) : new Response(null, { status: 404 });
	} });
	const h = await startHarness({
		modelFixture: join(import.meta.dir, "../fixtures/agent-collaboration-results-model.ts"), workUrl: server.url.origin,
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
	const store = new Store(join(h.home, "results-db"));
	try {
		files = new AgentFileStore({ ZIGMINI_HOME: h.home }); token = h.token;
		hub = new Hub(store, new DialogGate(60000), { name: "fake", transcribe: async () => "" }, {
			cwd: h.workDir, sessionDir: h.sessionDir, permissionPreset: "full-access", sttLanguage: "en", agents: files,
		}, () => {});
		ingress = new AgentCollaboration({ hub, store, files }, token);
		const definition = (label: string, targets: readonly string[]) =>
			`---\nname: Result ${label}\ndescription: Q08 fixture\nrules: {gateway: false, install: false}\ncollaboration:\n  targets: ${JSON.stringify(targets)}\n---\nResult`;
		const b = files.create(definition("B", []));
		const a = files.create(definition("A", [b]));
		const convA = hub.createConversation("A", a), convB = hub.createConversation("B", b);
		const configured = await fetch(`${h.fakeModelUrl}/__configure`, { method: "POST", body: JSON.stringify({ actors: [a, b] }) });
		expect(configured.ok).toBe(true);
		hub.attachOmo(h.omo); await hub.onOmoStatus("ready");
		// When: A asks B; B writes outputs/report.md and submits an explicit result listing it.
		const replied = h.waitForEvent("A consumed the reply", () => store.listAgentRequests(convA.id).requests.some(r => r.state === "completed") &&
			store.eventsAfter(convA.id, 0).some(e => e.type === "main.input.consumed" && record(e.data) && record(e.data.source) &&
				record(e.data.source.input_ref) && e.data.source.input_ref.direction === "reply"), 120000);
		await hub.sendText(convA.id, "Q08_OWNER_START", { channel: "web", adapter: "q08-native" }, "owner");
		await replied;
		await Promise.all([...eventWork]);
		expect(errors).toEqual([]);
		// Then: one authoritative result whose sealed artifact has the exact written bytes, and one reply wake for A.
		const resultCall = calls.find(call => call.operation === "result");
		expect(resultCall?.status).toBe(202);
		const [request] = store.listAgentRequests(convA.id).requests;
		expect(request?.state).toBe("completed");
		const result = request?.resultId ? store.agentResult(request.resultId) : null;
		expect(result?.text).toBe("The report is ready.");
		expect(result?.manifest).toHaveLength(1);
		const artifact = result!.manifest[0]!;
		const expected = Buffer.from("Q08 REPORT BODY\n");
		expect(artifact.sha256).toBe(createHash("sha256").update(expected).digest("hex"));
		using core = new AgentContentFiles(files.root);
		expect(core.read([".collaboration", "artifacts", artifact.sealedName]).equals(expected)).toBe(true);
		expect(store.agentArtifactGrant(artifact.id, convA.id, request!.id)?.revoked).toBe(false);
		const replies = store.agentActivations(request!.id).filter(activation => activation.direction === "reply");
		expect(replies).toHaveLength(1);
		expect(replies[0]?.state).toBe("consumed");
		const observations: unknown = await (await fetch(`${h.fakeModelUrl}/__observations`)).json();
		expect(record(observations) && Array.isArray(observations.requests) &&
			observations.requests.filter(row => record(row) && row.actor === 0 && row.inputRef !== "owner" && row.ordinal === 0)).toHaveLength(1);
		expect(store.listAgentRequests(convB.id).requests.filter(r => r.requesterConv === convB.id)).toHaveLength(0);
	} finally {
		await hub?.onOmoStatus("disconnected");
		await Promise.allSettled([...eventWork]);
		hub = undefined;
		// Stop the engine first: a late native frame must never reach a closed Store and skip the owned cleanup.
		try { await h.stop(); } finally { server.stop(true); store.close(); }
	}
}, 180000);

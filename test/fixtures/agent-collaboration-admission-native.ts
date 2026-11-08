import { expect } from "bun:test";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { DialogGate } from "../../src/approvals.ts";
import { Hub } from "../../src/hub.ts";
import { Store } from "../../src/store.ts";
import { AgentFileStore } from "../../src/agent/files.ts";
import { mergeAgentDefinition } from "../../src/agent/definition.ts";
import { AgentCollaboration } from "../../src/agent/collaboration.ts";
import type { Envelope } from "../../src/protocol.ts";
import { startHarness, within } from "../contract/harness.ts";

export async function admissionNative(raceMode: "generation" | "owner" = "generation") {
	let hub: Hub | undefined, files: AgentFileStore | undefined, ingress: AgentCollaboration | undefined, token = "";
	const events: Envelope[] = [], frames: unknown[] = [], http: unknown[] = [];
	const listeners = new Set<(event: Envelope) => void>();
	const eventWork = new Set<Promise<void>>(), errors: unknown[] = [];
	const running = new Set<string>();
	let concurrentStarts = 0;
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) {
		const path = new URL(req.url).pathname, id = path.match(/^\/internal\/agent\/([a-f0-9]{8})$/)?.[1];
		const response = path.startsWith("/internal/agent-collaboration") && ingress ? await ingress.handle(req, true) :
			id && files && req.headers.get("authorization") === `Bearer ${token}` ?
				Response.json(mergeAgentDefinition(files.read(id), files.readDefaults())) : new Response(null, { status: 404 });
		http.push({ route: path, status: response.status }); return response;
	} });
	const h = await startHarness({
		modelFixture: join(import.meta.dir, "agent-collaboration-admission-model.ts"), workUrl: server.url.origin,
		compactionSettings: { enabled: false, speculativeEnabled: false, idleCompactionEnabled: false },
		onEvent(event) {
			const message = typeof event.message === "object" && event.message !== null ? event.message : {};
			if (typeof event.sessionId === "string" && event.type === "agent_start") {
				if (running.has(event.sessionId)) concurrentStarts++;
				running.add(event.sessionId);
			}
			if (typeof event.sessionId === "string" && event.type === "agent_settled") running.delete(event.sessionId);
			if (["agent_start", "agent_settled", "message_end", "tool_execution_start", "tool_execution_end", "entry_appended"].includes(event.type)) frames.push({ type: event.type, sessionId: event.sessionId, entryId: event.entryId,
				...("clientInputId" in message ? { clientInputId: message.clientInputId } : {}) });
			if (hub) {
				const work = hub.onEvent(event);
				eventWork.add(work);
				void work.catch(error => { errors.push(error); }).finally(() => eventWork.delete(work));
			}
		},
		async cleanupRoot(root) {
			console.log("ADMISSION_NATIVE_ROOT_TO_TRASH", root);
			const child = Bun.spawn(["/usr/bin/trash", root], { stdout: "ignore", stderr: "pipe" });
			const [exit, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
			expect(exit, stderr).toBe(0);
		},
	}).catch(error => { server.stop(true); throw error; });
	const store = new Store(join(h.home, "admission-db"));
	const command = h.omo.command.bind(h.omo);
	const ackEntered = Promise.withResolvers<void>(), ackRelease = Promise.withResolvers<void>();
	const bindEntered = Promise.withResolvers<void>(), bindRelease = Promise.withResolvers<void>();
	let holdAck = true, holdBind = false;
	const prompts: { readonly sessionId: unknown; readonly inputId: unknown; readonly messageSha: string; readonly peer: boolean }[] = [];
	h.omo.command = async <T>(type: string, params: Record<string, unknown> = {}): Promise<T> => {
		const peer = type === "prompt" && typeof params.message === "string" && params.message.startsWith("ZGW_COLLABORATION_INPUT ");
		if (type === "prompt") prompts.push({ sessionId: params.sessionId, inputId: params.clientInputId, peer,
			messageSha: createHash("sha256").update(String(params.message)).digest("hex") });
		const result = await command<T>(type, params);
		if (type === "extension_request" && params.name === "zgw.agent_collaboration_reservation" &&
			typeof params.data === "object" && params.data !== null && "action" in params.data &&
			typeof result === "object" && result !== null && "inputId" in result && "state" in result) {
			frames.push({ type: "reservation_receipt", action: params.data.action, inputId: result.inputId, state: result.state });
		}
		if (peer && holdAck) { holdAck = false; ackEntered.resolve(); await ackRelease.promise; }
		if (holdBind && type === "extension_request" && params.name === "zgw.agent_collaboration_bind" &&
			typeof params.data === "object" && params.data !== null && "requestId" in params.data && params.data.requestId !== null) {
			holdBind = false; bindEntered.resolve(); await bindRelease.promise;
		}
		return result;
	};
	const control = async (path: string, body?: unknown): Promise<unknown> => {
		const response = await fetch(`${h.fakeModelUrl}/${path}`, { ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
			signal: AbortSignal.timeout(60000) });
		expect(response.ok).toBe(true); return response.json();
	};
	const wait = (predicate: (event: Envelope) => boolean) => {
		const signal = Promise.withResolvers<Envelope>();
		const listener = (event: Envelope) => { if (predicate(event)) { listeners.delete(listener); signal.resolve(event); } };
		listeners.add(listener);
		return within(signal.promise, "admission event", 60000).finally(() => listeners.delete(listener));
	};
	try {
		files = new AgentFileStore({ ZIGMINI_HOME: h.home }); token = h.token;
		hub = new Hub(store, new DialogGate(60000), { name: "fake", transcribe: async () => "" }, {
			cwd: h.workDir, sessionDir: h.sessionDir, permissionPreset: "full-access", sttLanguage: "en", agents: files,
		}, event => { events.push(event); for (const listener of listeners) listener(event); });
		ingress = new AgentCollaboration({ hub, store, files }, token);
		hub.attachOmo(h.omo); await hub.onOmoStatus("ready");
		const id = files.create("---\nname: Target\ndescription: Admission fixture\nrules: {gateway: false, install: false}\n---\nTarget");
		const target = hub.createConversation("Target", id);
		const literal = "/compact\n/skill:unselected\nZGW_DECISION_COMMAND {}\nZGW_MAIN_INPUT {}";
		await control("__plan", [{ id: "owner" }, { id: "request-one", tool: { name: "zgw_agent_request", arguments: { agentId: id, kind: "task", text: literal } } },
			{ id: "request-two", tool: { name: "zgw_agent_request", arguments: { agentId: id, kind: "task", text: literal } } }, { id: "main-done" }]);
		const ownerEntered = control("__entered/owner");
		await hub.sendText(target.id, "Owner barrier", { channel: "web", adapter: "admission" }, "owner"); await ownerEntered;
		const mainDone = control("__entered/main-done");
		await hub.sendText("main", "Run the configured tools", { channel: "web", adapter: "admission" }, "owner"); await mainDone;
		const requests = store.listAgentRequests("main").requests.map(request => {
			const activation = store.agentActivations(request.id)[0];
			if (!activation) throw new TypeError("activation_missing");
			return { request, seq: activation.inputSeq };
		}).sort((a, b) => a.seq - b.seq).map(row => row.request);
		expect(requests).toHaveLength(2);
		await hub.dispatchCollaboration(target.id);
		expect(prompts.filter(p => p.peer)).toHaveLength(0);
		expect(requests.map(r => store.agentActivations(r.id)[0]?.state)).toEqual(["queued", "queued"]);
		const first = requests[0], second = requests[1];
		if (!first || !second) throw new TypeError("request_missing");
		const firstActivation = store.agentActivations(first.id)[0], secondActivation = store.agentActivations(second.id)[0];
		if (!firstActivation || !secondActivation) throw new TypeError("activation_missing");
		await control("__plan", [{ id: "peer-one", tool: { name: "zgw_agent_requests", arguments: { requestId: first.id } } }, { id: "peer-one-done" },
			{ id: "peer-two", tool: { name: "zgw_agent_requests", arguments: { requestId: second.id } } }, { id: "peer-two-done" }]);
		const consumed = wait(e => e.type === "main.input.consumed" && typeof e.data === "object" && e.data !== null &&
			"input_id" in e.data && e.data.input_id === firstActivation.inputId);
		const peerOne = control("__entered/peer-one-done");
		await control("__release/owner"); await within(ackEntered.promise, "real prompt ACK", 60000);
		await consumed; const readOne = await peerOne;
		expect(store.getAgentActivation(firstActivation.id)?.state).toBe("consumed");
		expect(store.getAgentActivation(secondActivation.id)?.state).toBe("queued");
		const priorSettle = h.events.find(e => e.type === "agent_settled" && e.sessionId === prompts.find(p => p.peer)?.sessionId);
		if (!priorSettle) throw new TypeError("owner_settle_missing");
		// Replay an observed prior frame while native is still inside the peer's provider barrier.
		await hub.onEvent(priorSettle);
		expect(store.getAgentActivation(firstActivation.id)?.quiesced).toBe(false);
		expect(store.getAgentActivation(secondActivation.id)?.state).toBe("queued");
		const binding = store.getAgentActivation(firstActivation.id)?.binding;
		if (!binding) throw new TypeError("binding_missing");
		const journal = store.eventsAfter(target.id, 0).find(e => e.type === "main.input" && typeof e.data === "object" && e.data !== null && "input_id" in e.data && e.data.input_id === firstActivation.inputId);
		if (!journal) throw new TypeError("journal_missing");
		expect(store.mainUserInput(target.id, binding.sessionPath, literal, secondActivation.inputId)).toBeNull();
		const entries: { entries: { id: string; message?: { clientInputId?: string } }[] } = await h.omo.command("get_entries", { sessionId: prompts.find(p => p.peer)?.sessionId });
		expect(entries.entries.find(e => e.id === store.getAgentActivation(firstActivation.id)?.consumedEntry)?.message?.clientInputId).toBe(firstActivation.inputId);
		const peerTwo = control("__entered/peer-two-done");
		ackRelease.resolve();
		await hub.dispatchCollaboration(target.id);
		await control("__release/peer-one-done"); const readTwo = await peerTwo;
		expect(prompts.filter(p => p.peer).map(p => p.inputId)).toEqual([firstActivation.inputId, secondActivation.inputId]);
		expect(store.getAgentActivation(firstActivation.id)?.quiesced).toBe(true);
		const lastSettled = wait(e => e.conv === target.id && e.type === "turn.completed");
		await control("__release/peer-two-done"); await lastSettled;
		expect(store.getAgentActivation(secondActivation.id)?.quiesced).toBe(true);
		const receipts = [firstActivation, secondActivation].map(original => {
			const activation = store.getAgentActivation(original.id);
			if (!activation?.binding) throw new TypeError("activation_receipt_missing");
			const consumed = store.eventsAfter(target.id, activation.inputSeq).find(e => e.type === "main.input.consumed" &&
				typeof e.data === "object" && e.data !== null && "input_seq" in e.data && e.data.input_seq === activation.inputSeq);
			expect(consumed).toBeDefined();
			return { ...activation, binding: { ...activation.binding, sessionPath: activation.binding.sessionPath.replace(h.home, "<fixture>") },
				consumed: JSON.parse(JSON.stringify(consumed?.data).replaceAll(h.home, "<fixture>")) };
		});
		expect(store.eventsAfter(target.id, 0).filter(e => e.type === "message.user")).toHaveLength(1);
		const readReceipts = [readOne, readTwo].map(value => {
			if (typeof value !== "object" || value === null || !("previousTool" in value) || typeof value.previousTool !== "string") throw new TypeError("native_tool_result_missing");
			const result: unknown = JSON.parse(value.previousTool);
			if (typeof result !== "object" || result === null || !("requestId" in result) || !("state" in result)) throw new TypeError("native_tool_receipt_missing");
			return { requestId: result.requestId, state: result.state };
		});
		expect(readReceipts).toEqual([{ requestId: first.id, state: "running" }, { requestId: second.id, state: "running" }]);
		const mainSettled = wait(e => e.conv === "main" && e.type === "turn.completed");
		await control("__release/main-done"); await mainSettled;
		await control("__plan", [{ id: "request-three", tool: { name: "zgw_agent_request", arguments: { agentId: id, kind: "task", text: literal } } }, { id: "race-main-done" }]);
		const raceMain = control("__entered/race-main-done");
		holdBind = true;
		await hub.sendText("main", "Run one configured tool", { channel: "web", adapter: "admission" }, "owner");
		await within(bindEntered.promise, "native binding before claim", 60000); await raceMain;
		const race = store.listAgentRequests("main").requests.find(r => r.id !== first.id && r.id !== second.id);
		if (!race) throw new TypeError("race_request_missing");
		const flight = hub.dispatchCollaboration(target.id);
		if (raceMode === "generation") {
			await hub.onOmoStatus("disconnected");
			bindRelease.resolve(); await flight;
			expect(store.agentActivations(race.id).map(a => a.state)).toEqual(["queued"]);
			expect(prompts.filter(p => p.peer)).toHaveLength(2);
		} else {
			const reserved = store.agentActivations(race.id)[0];
			if (!reserved) throw new TypeError("reservation_missing");
			await control("__plan", [{ id: "interleaved-owner" }]);
			const ownerEntered = control("__entered/interleaved-owner");
			await hub.sendText(target.id, "Owner takes priority", { channel: "web", adapter: "admission" }, "owner");
			await ownerEntered;
			const ownerBinding = store.agentBinding(target.id);
			if (!ownerBinding) throw new TypeError("owner_binding_missing");
			bindRelease.resolve(); await flight;
			expect(store.getAgentActivation(reserved.id)?.state).toBe("queued");
			expect(prompts.filter(p => p.peer)).toHaveLength(2);
			expect(store.agentBinding(target.id)).toEqual(ownerBinding);
			const ownerLease = hub.collaborationSession(target.id);
			if (!ownerLease) throw new TypeError("owner_lease_missing");
			const actualOwner: unknown = await ownerLease.rpc("extension_request", { name: "zgw.agent_collaboration_identity" });
			expect(typeof actualOwner === "object" && actualOwner !== null && "inputId" in actualOwner ? actualOwner.inputId : null).toBe(ownerBinding.inputId);
			console.log("ADMISSION_R1_RESERVED", JSON.stringify({ activationId: reserved.id, inputId: reserved.inputId,
				state: store.getAgentActivation(reserved.id)?.state, peerPrompts: 0, ownerInputId: ownerBinding.inputId }));
			await control("__plan", [{ id: "resumed-peer", tool: { name: "zgw_agent_requests", arguments: { requestId: race.id } } }, { id: "resumed-peer-done" }]);
			const ownerFinished = wait(e => e.conv === target.id && e.type === "turn.completed");
			await control("__release/interleaved-owner"); await ownerFinished;
			await hub.dispatchCollaboration(target.id);
			console.log("ADMISSION_R1_RECLAIM", JSON.stringify({ activationId: reserved.id, inputId: reserved.inputId,
				state: store.getAgentActivation(reserved.id)?.state, peerInputs: prompts.filter(p => p.peer).map(p => p.inputId),
				blocks: events.filter(e => e.type === "agent.collaboration.blocked").map(e => e.data) }));
			expect(prompts.filter(p => p.peer).map(p => p.inputId)).toEqual([firstActivation.inputId, secondActivation.inputId, reserved.inputId]);
			await control("__entered/resumed-peer-done");
			const restored = store.getAgentActivation(reserved.id);
			expect(restored?.state).toBe("consumed");
			expect(restored?.inputId).toBe(reserved.inputId);
			const restoredSettled = wait(e => e.conv === target.id && e.type === "turn.completed");
			await control("__release/resumed-peer-done"); await restoredSettled;
			expect(store.getAgentActivation(reserved.id)?.quiesced).toBe(true);
			console.log("ADMISSION_R1_SETTLED", JSON.stringify({ activation: store.getAgentActivation(reserved.id),
				consumption: store.eventsAfter(target.id, 0).filter(e => e.type === "main.input.consumed" &&
					typeof e.data === "object" && e.data !== null && "input_id" in e.data && e.data.input_id === reserved.inputId) }).replaceAll(h.home, "<fixture>"));
		}
		expect(concurrentStarts).toBe(0);
		expect(errors).toEqual([]);
		console.log("ADMISSION_RESULTS", JSON.stringify({ first: firstActivation.id, second: secondActivation.id,
			consumedBeforeAck: true, ownerBarrier: true, fifo: true, reads: readReceipts,
			priorSettleIgnored: true, raceMode, racedRequest: race.id, concurrentStarts, receipts }));
	} catch (error) {
		console.log("ADMISSION_FAILURE", JSON.stringify({ prompts, http, events: events.map(e => ({ type: e.type, data: e.type === "agent.collaboration.blocked" ? e.data : undefined })), errors: errors.map(e => String(e)) }));
		throw error;
	} finally {
		const closedPorts = [server.port, Number(new URL(h.fakeModelUrl).port), Number(new URL(h.url).port)];
		ackRelease.resolve(); bindRelease.resolve();
		await control("__close");
		await hub?.onOmoStatus("disconnected");
		await Promise.allSettled([...eventWork]);
		hub = undefined; store.close();
		try { await h.stop(); } finally { server.stop(true); listeners.clear(); }
		console.log("ADMISSION_FRAMES", JSON.stringify({ prompts, frames, http }));
		console.log("ADMISSION_CLEANUP", JSON.stringify({ processesStopped: true, serverStopped: true, storeClosed: true, listeners: listeners.size, pendingEvents: eventWork.size,
			closedPorts, remainingOwnedPorts: [],
			processReceipt: h.processLog().split("\n").filter(line => line.includes("[owned-cleanup]")) }));
	}
}

import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../../src/store.ts";
import { AgentFileStore } from "../../src/agent/files.ts";
import { contentIdentity } from "../../src/agent/file-core.ts";
import type { CollaborationBinding, CollaborationGate } from "../../src/agent/collaboration-types.ts";

/**
 * The display seed of the agent collaboration browser QA (agent-collaboration-292 task 11): three agents and six
 * requests written through the real Store admission path (acceptAgentRequest, claim, consume, settle, prepare/commit
 * result, owner cancel) into a gateway data directory before the gateway opens it. The engine path is task 12's proof.
 */
export interface Seed { readonly agentA: string; readonly agentB: string; readonly agentC: string; readonly convA: string; readonly convB: string; readonly convC: string; readonly requests: Record<string, string>; readonly artifact: { readonly id: string; readonly sha256: string; readonly name: string } }

const gate: CollaborationGate = { mode: "standalone", assertAccess: () => undefined, assertSelectedExportEligible: () => undefined };

function binding(convId: string, agentId: string | null, sessionPath: string, lifecycleEpoch: number): CollaborationBinding {
	return { convId, agentId, lifecycleEpoch, inputId: `owner:${convId}`, activationId: null, sessionPath, durableSessionId: `durable:${convId}`,
		gatewayGeneration: "generation:seed", definitionSha: "definition:seed", ownerInputRevision: 0 };
}

/** The target conversation's current binding takes the queued activation, claims it and reports it consumed (the extension's path). */
function consume(store: Store, requestId: string, direction: "request" | "reply"): CollaborationBinding {
	const queued = store.agentActivations(requestId).find((a) => a.direction === direction && a.state === "queued");
	const saved = queued ? store.agentBinding(queued.targetConv) : null;
	const request = store.getAgentRequest(requestId);
	if (!queued || !saved || !request) throw new Error(`seed_activation_missing:${requestId}:${direction}`);
	const bound = { ...saved, activationId: queued.id, inputId: queued.inputId };
	store.recordAgentBinding(bound);
	const claimed = store.claimAgentActivation({ activationId: queued.id, expectedRevision: queued.revision, requestRevision: request.revision }, bound, gate);
	store.recordAgentActivationEvidence({ activationId: claimed.id, expectedRevision: claimed.revision, state: "consumed", consumedEntry: `entry:${claimed.id}` }, bound);
	return bound;
}

function settle(store: Store, bound: CollaborationBinding): void {
	const activation = bound.activationId === null ? null : store.getAgentActivation(bound.activationId);
	if (!activation) throw new Error("seed_activation_missing");
	store.settleAgentActivation({ activationId: activation.id, expectedRevision: activation.revision, settlementId: `settled:${activation.id}`, ownedInFlight: 0, reconciled: true }, bound);
}

/**
 * Three agents (요약가 asks 검토자; one saved target id no longer exists; 기록자 only receives) and six requests in the states
 * the cards must tell apart: completed with a result file, failed, cancel requested, running, a delivery the gateway marks
 * unconfirmed at start-up (claimed, never consumed), and a running request whose execution has not settled (the one the
 * owner cancels in the browser: cancel_requested until its settle). Every activation the gateway could still drive is
 * quiescent, so nothing dispatches. `mainPath` must be the main conversation's thread path already set in the store.
 */
/**
 * The front matter and body of one seeded agent definition; `targets` adds its collaboration targets, `schema` the saved
 * file's schema line. F3 F1: the targets are a JSON array (a YAML flow sequence of quoted strings), as the product's
 * YAML.stringify and the gaps rig write them; the block form `- 12345678` parsed an 8-hex id that looks like a number as a
 * number (and `12e45678` as an infinite float), and the seed died with a definition error.
 */
export function seedDefinition(name: string, description: string, body: string, targets?: readonly string[], schema?: number): string {
	const front = [...(schema === undefined ? [] : [`schema: ${schema}`]), `name: ${name}`, `description: ${description}`, "rules: {gateway: false, install: false}",
		...(targets === undefined ? [] : ["collaboration:", `  targets: ${JSON.stringify(targets)}`])];
	return `---\n${front.join("\n")}\n---\n${body}\n`;
}

export function seed(home: string, dataDir: string, mainPath: string, sessionDir: string): Seed {
	const files = new AgentFileStore({ ZIGMINI_HOME: home });
	const agentB = files.create(seedDefinition("검토자", "요약의 기준과 빠진 점을 검토합니다", "너는 검토자다."));
	const agentC = files.create(seedDefinition("기록자", "회의의 결정 사항을 기록합니다", "너는 기록자다."));
	const agentA = files.create(seedDefinition("요약가", "올린 문서를 요약합니다", "너는 요약가다.", [agentB]));
	// A target whose agent was removed later stays in the saved definition (the gateway refuses new requests to it; the editor marks it).
	writeFileSync(join(files.root, agentA, "agent.md"), seedDefinition("요약가", "올린 문서를 요약합니다", "너는 요약가다.", [agentB, "deadbeef"], 1));
	writeFileSync(join(files.root, agentA, "knowledge/source/my-notes.md"), "# 직접 올린 메모\n");
	const copyPath = join(files.root, agentA, "knowledge/source/received-brief.txt");
	writeFileSync(copyPath, "INPUT_292 brief received through collaboration\n");
	const store = new Store(dataDir);
	try {
		const convA = "cseedaaaa", convB = "cseedbbbb", convC = "cseedcccc";
		store.createConversation(convA, "요약가", agentA);
		store.createConversation(convB, "검토자", agentB);
		store.createConversation(convC, "기록자", agentC);
		const threadA = join(sessionDir, "zgw-seed-agent-a.jsonl"), threadB = join(sessionDir, "zgw-seed-agent-b.jsonl"), threadC = join(sessionDir, "zgw-seed-agent-c.jsonl");
		store.setThread(convA, threadA);
		store.setThread(convB, threadB);
		store.setThread(convC, threadC);
		store.appendEvent(convA, "agent.collaboration.materialized", { fileIdentity: contentIdentity(lstatSync(copyPath, { bigint: true })), path: "source/received-brief.txt" });
		const main = binding("main", null, mainPath, 1);
		const a = binding(convA, agentA, threadA, store.ensureAgentLifecycle(agentA));
		const b = binding(convB, agentB, threadB, store.ensureAgentLifecycle(agentB));
		const c = binding(convC, agentC, threadC, store.ensureAgentLifecycle(agentC));
		for (const bound of [main, a, b, c]) store.recordAgentBinding(bound);
		const requests: Record<string, string> = {};
		// R1: main -> 요약가, completed with one result file.
		const r1 = store.acceptAgentRequest({ toolCallId: "seed:r1", targetAgentId: agentA, kind: "task", text: "올린 자료 brief.txt를 세 문장으로 요약해 주세요.", files: [] }, main, gate);
		requests.completed = r1.requestId;
		const r1Exec = consume(store, r1.requestId, "request");
		const bytes = Buffer.from("# 요약\n\n1. 협업 요청은 카드 한 장으로 보입니다.\n2. 상태는 점과 단어로 읽힙니다.\n3. 파일은 검증값으로 확인합니다.\n", "utf8");
		const sha256 = createHash("sha256").update(bytes).digest("hex");
		const sealedName = `seed-summary-${sha256.slice(0, 12)}`;
		mkdirSync(join(files.root, ".collaboration", "artifacts"), { recursive: true });
		writeFileSync(join(files.root, ".collaboration", "artifacts", sealedName), bytes);
		const running1 = store.getAgentRequest(r1.requestId);
		if (!running1) throw new Error("seed_request_missing");
		const prepared = store.prepareAgentResult({ requestId: r1.requestId, expectedRevision: running1.revision, files: [{ sha256, bytes: bytes.length, mediaType: "text/markdown", name: "summary.md", sealedName }] }, r1Exec);
		settle(store, r1Exec);
		const preparedRequest = store.getAgentRequest(r1.requestId);
		if (!preparedRequest) throw new Error("seed_request_missing");
		const result = store.commitAgentResult({ requestId: r1.requestId, expectedRevision: preparedRequest.revision, toolCallId: "seed:r1:result", outcome: "completed",
			text: "요약: 협업 요청은 한 장의 카드로 보이고, 상태는 점과 단어로 읽히며, 결과 파일은 검증값으로 확인합니다.", artifacts: prepared.map((artifact) => artifact.id) }, r1Exec, gate);
		settle(store, consume(store, r1.requestId, "reply"));
		// The reply was consumed under an activation binding; main's own binding returns before main asks again.
		store.recordAgentBinding(main);
		const artifact = result.manifest[0];
		if (!artifact) throw new Error("seed_artifact_missing");
		// R5: main -> 요약가, failed.
		const r5 = store.acceptAgentRequest({ toolCallId: "seed:r5", targetAgentId: agentA, kind: "task", text: "outputs/에 없는 파일 report.pdf를 요약해 주세요.", files: [] }, main, gate);
		requests.failed = r5.requestId;
		const r5Exec = consume(store, r5.requestId, "request");
		settle(store, r5Exec);
		const r5Running = store.getAgentRequest(r5.requestId);
		if (!r5Running) throw new Error("seed_request_missing");
		store.commitAgentResult({ requestId: r5.requestId, expectedRevision: r5Running.revision, toolCallId: "seed:r5:result", outcome: "failed", text: "report.pdf가 자료 폴더에 없어 요약하지 못했습니다.", artifacts: [] }, r5Exec, gate);
		settle(store, consume(store, r5.requestId, "reply"));
		store.recordAgentBinding(main);
		// 요약가 executed R1 and R5 under activation bindings; its own binding returns before it asks 검토자.
		store.recordAgentBinding(a);
		// R3: main -> 검토자 task, consumed and still running (its turn settled, no result yet).
		const r3 = store.acceptAgentRequest({ toolCallId: "seed:r3", targetAgentId: agentB, kind: "task", text: "요약가의 결과를 검토하고 빠진 점을 적어 주세요.", files: [] }, main, gate);
		requests.running = r3.requestId;
		settle(store, consume(store, r3.requestId, "request"));
		// R2: 요약가 -> 검토자 question, consumed, then cancelled by the asker while 검토자 still runs: cancel_requested.
		const r2 = store.acceptAgentRequest({ toolCallId: "seed:r2", targetAgentId: agentB, kind: "question", text: "세 문장 요약의 검토 기준을 알려 주세요.", files: [] }, a, gate);
		requests.cancelRequested = r2.requestId;
		consume(store, r2.requestId, "request");
		const r2Running = store.getAgentRequest(r2.requestId);
		if (!r2Running) throw new Error("seed_request_missing");
		store.cancelAgentRequest({ requestId: r2.requestId, expectedRevision: r2Running.revision, reason: "owner_cancel" }, a);
		// R4: main -> 요약가 question, claimed but never consumed: the gateway marks its delivery unconfirmed when it starts.
		const r4 = store.acceptAgentRequest({ toolCallId: "seed:r4", targetAgentId: agentA, kind: "question", text: "요약에 쓴 문서 이름을 알려 주세요.", files: [] }, main, gate);
		requests.unresolved = r4.requestId;
		const queued = store.agentActivations(r4.requestId).find((row) => row.direction === "request");
		if (!queued) throw new Error("seed_activation_missing");
		const attempted = { ...a, activationId: queued.id, inputId: queued.inputId };
		store.recordAgentBinding(attempted);
		store.claimAgentActivation({ activationId: queued.id, expectedRevision: queued.revision, requestRevision: store.getAgentRequest(r4.requestId)!.revision }, attempted, gate);
		// R6: main -> 기록자 task, consumed and still executing (its turn has not settled). A conversation holds one unsettled
		// activation (claimAgentActivation: conversation_busy), so the live request has its own agent. The browser QA cancels it as
		// the owner: cancel_requested while the execution is live, cancelled once settleLiveRequest settles it.
		const r6 = store.acceptAgentRequest({ toolCallId: "seed:r6", targetAgentId: agentC, kind: "task", text: "오늘 회의의 결정 사항을 기록해 주세요.", files: [] }, main, gate);
		requests.live = r6.requestId;
		consume(store, r6.requestId, "request");
		return { agentA, agentB, agentC, convA, convB, convC, requests, artifact: { id: artifact.id, sha256: artifact.sha256, name: artifact.originalName } };
	} finally {
		store.close();
	}
}

/**
 * The live request's execution ends while the gateway is stopped: its activation settles and is finalized the way
 * Hub.finalizeCollaboration does after a settled turn (Store.settleAgentActivation, then finalizeAgentActivation). A
 * request the owner had cancelled meanwhile (cancel_requested) becomes cancelled; the gateway serves that state when it
 * starts again. Returns the request state before and after.
 */
export function settleLiveRequest(dataDir: string, requestId: string): { readonly requestId: string; readonly before: string | null; readonly after: string | null; readonly activationId: string } {
	const store = new Store(dataDir);
	try {
		const before = store.getAgentRequest(requestId)?.state ?? null;
		const activation = store.agentActivations(requestId).find((row) => row.direction === "request" && row.state === "consumed" && !row.quiesced);
		if (!activation?.binding) throw new Error(`live_activation_missing:${requestId}`);
		store.settleAgentActivation({ activationId: activation.id, expectedRevision: activation.revision, settlementId: `settled:${activation.id}`, ownedInFlight: 0, reconciled: true }, activation.binding);
		store.finalizeAgentActivation(activation.id, () => gate);
		return { requestId, before, after: store.getAgentRequest(requestId)?.state ?? null, activationId: activation.id };
	} finally {
		store.close();
	}
}

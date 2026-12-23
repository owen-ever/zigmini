import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../../src/store.ts";
import { AgentFileStore } from "../../src/agent/files.ts";
import { collaborationDigest, type CollaborationBinding, type CollaborationGate } from "../../src/agent/collaboration-types.ts";
import { access, permissionOutcome } from "../../src/agent/tool-permissions.ts";
import type { ArtifactReviewSummary, ArtifactSecurityHold } from "../../src/security-allow.ts";
import { mixedPdf, rasterPdf } from "./collaboration-pdf.ts";

/**
 * The display seed of the artifact review hold browser QA (agent-collaboration-292 owner gap, hold UI): two agents, two
 * completed requests with a sealed PDF result each, and three pending holds written through the real Store path
 * (beginAgentArtifactRead, createArtifactSecurityHold, settleAgentArtifactReader, the reply activation's settle and
 * settleArtifactRead) into a gateway data directory before the gateway opens it. The summaries are the seed's (the scan
 * itself is proved by test/unit/agent-collaboration-read.guards.ts); the owner route, the resume and the decision view
 * the browser exercises are the gateway's own.
 */
export interface HoldSeed {
	readonly agentA: string;
	readonly agentB: string;
	readonly convA: string;
	readonly convB: string;
	readonly holds: { readonly allow: SeededHold; readonly deny: SeededHold; readonly outcomes: SeededHold };
}
export interface SeededHold { readonly id: string; readonly revision: number; readonly conv: string; readonly artifactId: string; readonly requestId: string }

/** The gateway's own authority gate (src/main.ts): grants record the 294 authority epoch the owner review later checks. */
const gate: CollaborationGate = { mode: "authority", access, permissionOutcome, assertAccess: () => undefined, assertSelectedExportEligible: () => undefined };
const OWNER = "owner";

function binding(convId: string, agentId: string | null, sessionPath: string, lifecycleEpoch: number, ownerInputRevision: number): CollaborationBinding {
	return { convId, agentId, lifecycleEpoch, inputId: `owner:${convId}`, activationId: null, sessionPath, durableSessionId: `durable:${convId}`,
		gatewayGeneration: "generation:seed", definitionSha: "definition:seed", ownerInputRevision };
}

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

/** A completed request from `from` to `targetAgentId` whose sealed result is `bytes` named `name`; the requester's reply activation is consumed. */
function completedResult(store: Store, files: AgentFileStore, from: CollaborationBinding, targetAgentId: string, toolCallId: string, text: string, name: string, bytes: Buffer) {
	const accepted = store.acceptAgentRequest({ toolCallId, targetAgentId, kind: from.agentId === null ? "task" : "question", text, files: [] }, from, gate);
	const exec = consume(store, accepted.requestId, "request");
	const sha256 = createHash("sha256").update(bytes).digest("hex");
	const sealedName = `seed-${toolCallId}-${sha256.slice(0, 12)}`;
	mkdirSync(join(files.root, ".collaboration", "artifacts"), { recursive: true });
	writeFileSync(join(files.root, ".collaboration", "artifacts", sealedName), bytes);
	const running = store.getAgentRequest(accepted.requestId);
	if (!running) throw new Error("seed_request_missing");
	const prepared = store.prepareAgentResult({ requestId: accepted.requestId, expectedRevision: running.revision, files: [{ sha256, bytes: bytes.length, mediaType: "application/pdf", name, sealedName }] }, exec);
	settle(store, exec);
	const preparing = store.getAgentRequest(accepted.requestId);
	if (!preparing) throw new Error("seed_request_missing");
	const result = store.commitAgentResult({ requestId: accepted.requestId, expectedRevision: preparing.revision, toolCallId: `${toolCallId}:result`, outcome: "completed",
		text: `${name} 준비했습니다.`, artifacts: prepared.map((artifact) => artifact.id) }, exec, gate);
	const artifact = result.manifest[0];
	if (!artifact) throw new Error("seed_artifact_missing");
	const reply = consume(store, accepted.requestId, "reply");
	return { requestId: accepted.requestId, artifact, reply };
}

/** A held read of `artifactId` by the reply activation `reader`: the real reader row, hold and decision, with the given summary. */
function hold(store: Store, reader: CollaborationBinding, input: { readonly requestId: string; readonly artifactId: string; readonly readOperationId: string;
	readonly view: "text" | "pages"; readonly range: { readonly start: number; readonly end: number }; readonly summary: ArtifactReviewSummary }): ArtifactSecurityHold {
	const activation = reader.activationId === null ? null : store.getAgentActivation(reader.activationId);
	if (!activation) throw new Error("seed_activation_missing");
	const row = store.beginAgentArtifactRead({ requestId: input.requestId, artifactId: input.artifactId, readOperationId: input.readOperationId }, reader, gate);
	const representation = { sha256: createHash("sha256").update(input.readOperationId).digest("hex"), revision: 1, view: input.view, range: input.range,
		coverageDigest: collaborationDigest({ seed: input.readOperationId }), scanRevision: "message-guard:0" };
	const readArguments = input.view === "pages" ? { requestId: input.requestId, artifactId: input.artifactId, view: "pages" as const, limit: 1, ...(input.range.start > 1 ? { cursor: `seed-page-${input.range.start}` } : {}) }
		: { requestId: input.requestId, artifactId: input.artifactId, view: "text" as const };
	const created = store.createArtifactSecurityHold({ readOperationId: row.readId, representation, originInputSeq: activation.inputSeq, ownerPrincipalRef: OWNER, readArguments, summary: input.summary }, reader, gate);
	store.settleAgentArtifactReader(row.readId, { helperStopped: true, leaseReleased: true });
	return created;
}

/** The reply activation's turn ends and settles, and every hold it parked records that exact settle (what the Hub does after agent_settled). */
function settleReads(store: Store, reader: CollaborationBinding, holds: readonly ArtifactSecurityHold[]): void {
	settle(store, reader);
	const activation = reader.activationId === null ? null : store.getAgentActivation(reader.activationId);
	if (!activation) throw new Error("seed_activation_missing");
	for (const parked of holds) store.settleArtifactRead(parked.id, { settlementId: `settled:${activation.id}`, ownedInFlight: 0, reconciled: true }, reader);
}

export function seedHolds(home: string, dataDir: string, mainPath: string, sessionDir: string): HoldSeed {
	const files = new AgentFileStore({ ZIGMINI_HOME: home });
	const agentB = files.create("---\nname: 검토자\ndescription: 요약의 기준과 빠진 점을 검토합니다\nrules: {gateway: false, install: false}\n---\n너는 검토자다.\n");
	const agentA = files.create(`---\nname: 요약가\ndescription: 올린 문서를 요약합니다\nrules: {gateway: false, install: false}\ncollaboration:\n  targets:\n    - ${agentB}\n---\n너는 요약가다.\n`);
	const store = new Store(dataDir);
	try {
		const convA = "choldaaaa", convB = "choldbbbb";
		store.createConversation(convA, "요약가", agentA);
		store.createConversation(convB, "검토자", agentB);
		const threadA = join(sessionDir, "zgw-seed-hold-agent-a.jsonl"), threadB = join(sessionDir, "zgw-seed-hold-agent-b.jsonl");
		store.setThread(convA, threadA);
		store.setThread(convB, threadB);
		const main = binding("main", null, mainPath, 1, store.lastSeq("main", "message.user"));
		const a = binding(convA, agentA, threadA, store.ensureAgentLifecycle(agentA), 0);
		const b = binding(convB, agentB, threadB, store.ensureAgentLifecycle(agentB), 0);
		for (const bound of [main, a, b]) store.recordAgentBinding(bound);
		// main -> 요약가: a two-page report; main's reply activation reads page 2 (a token and an address were found) and the text (a home path).
		const report = completedResult(store, files, main, agentA, "seed-hold-r1", "분기 보고서를 두 쪽으로 정리해 주세요.", "report.pdf", mixedPdf(["PAGE ONE", "PAGE TWO"]));
		const allow = hold(store, report.reply, { requestId: report.requestId, artifactId: report.artifact.id, readOperationId: "seed-hold-read-allow", view: "pages", range: { start: 2, end: 2 },
			summary: { findings: [{ kind: "token", count: 1 }, { kind: "email", count: 1 }], unscannedPages: [] } });
		const outcomes = hold(store, report.reply, { requestId: report.requestId, artifactId: report.artifact.id, readOperationId: "seed-hold-read-outcomes", view: "text", range: { start: 0, end: 120 },
			summary: { findings: [{ kind: "home-path", count: 1 }], unscannedPages: [] } });
		settleReads(store, report.reply, [allow, outcomes]);
		// 요약가 executed main's request under an activation binding; its own binding returns before it asks 검토자.
		store.recordAgentBinding(a);
		// 요약가 -> 검토자: a one-page scan without a text layer; 요약가's reply activation reads page 1, which no check could cover.
		const scan = completedResult(store, files, a, agentB, "seed-hold-r2", "스캔한 검토 의견서를 올려 주세요.", "scan.pdf", rasterPdf(1));
		const deny = hold(store, scan.reply, { requestId: scan.requestId, artifactId: scan.artifact.id, readOperationId: "seed-hold-read-deny", view: "pages", range: { start: 1, end: 1 },
			summary: { findings: [], unscannedPages: [1] } });
		settleReads(store, scan.reply, [deny]);
		const seeded = (parked: ArtifactSecurityHold, conv: string, artifactId: string, requestId: string): SeededHold => {
			const current = store.artifactSecurityHold(parked.id);
			if (!current) throw new Error("seed_hold_missing");
			return { id: current.id, revision: current.revision, conv, artifactId, requestId };
		};
		return { agentA, agentB, convA, convB, holds: {
			allow: seeded(allow, "main", report.artifact.id, report.requestId), outcomes: seeded(outcomes, "main", report.artifact.id, report.requestId),
			deny: seeded(deny, convA, scan.artifact.id, scan.requestId) } };
	} finally {
		store.close();
	}
}

/** What the store holds after the browser acted, read while the gateway is stopped: hold states, the resume inputs and dispatches per hold, and every release. */
export function inspectHolds(dataDir: string, seed: HoldSeed): Record<string, unknown> {
	const store = new Store(dataDir);
	try {
		const facts: Record<string, unknown> = {};
		for (const [name, seeded] of Object.entries(seed.holds)) {
			const current = store.artifactSecurityHold(seeded.id);
			const events = store.eventsAfter(seeded.conv, 0, -1);
			const data = (event: { data: unknown }) => (event.data ?? {}) as Record<string, unknown>;
			facts[name] = current === null ? null : {
				state: current.state, revision: current.revision, answered: current.answerSubmissionId !== null, choice: current.reviewReceipt?.choice ?? null,
				resumeState: current.continuation.state, resumeRequested: current.continuation.resumeSubmissionId !== null, released: current.continuation.releaseReceiptId !== null,
				resumeInputs: events.filter((e) => e.type === "agent.collaboration.input" && data(e).origin === "collaboration_artifact_read" && data(e).holdId === seeded.id).length,
				dispatches: events.filter((e) => e.type === "agent.collaboration.read.dispatch" && data(e).holdId === seeded.id).length,
				decisionStatus: store.getDecision(seeded.id)?.status ?? null,
			};
		}
		facts.releases = ["main", seed.convA, seed.convB].flatMap((conv) => store.eventsAfter(conv, 0, -1).filter((e) => e.type === "agent.collaboration.release")).length;
		return facts;
	} finally {
		store.close();
	}
}

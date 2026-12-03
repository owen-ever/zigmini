import { expect } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildEngineClone, engineDescription } from "./agent-tool-engine.ts";
import { gapsRig } from "./agent-collaboration-gaps-rig.ts";
import { removeOwnedTemp, testTrashEnv } from "./owned-temp.ts";
import { world as attachmentWorld, load as loadAttachments } from "./attachments/api/world.ts";
import { countExports } from "../unit/agent-isolation-t22.guards.ts";

/**
 * Todo 22 on the real engine, bridge and Hub (gaps rig, agent isolation candidate engine): zgw_agent_files stage of an attachment and of a
 * scoped artifact goes metadata preflight -> owner transfer authority -> the real 293 exporter -> an independent seal; the owner answers on
 * POST /api/agent-collaboration/transfers/:transferId. The observed values are printed as T22_ROW lines for the evidence.
 */
const WAIT_MS = 180_000;
const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" } as const;
const sha = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const definition = (actor: string, targets: readonly string[]) =>
	`---\nname: T22 ${actor}\ndescription: t22 contract\nrules: {gateway: false, install: false}\ncollaboration:\n  targets: ${JSON.stringify(targets)}\n---\nACTOR_MARK=${actor}\n`;
const files = (operation: string, args: Record<string, unknown>) => ({ name: "zgw_agent_files", arguments: { operation, ...args } });
type Rig = Awaited<ReturnType<typeof gapsRig>>;
type Attachments = ReturnType<typeof attachmentWorld>;

/** `guard`: the gateway message security check given to the Hub, as main.ts wires it (todo 23 F2 case). */
export async function t22World(hooks: { readonly guard?: NonNullable<Parameters<typeof gapsRig>[2]>["guard"] } = {}) {
	const temp = mkdtempSync(join(tmpdir(), "t22-engine-"));
	mkdirSync(join(temp, "tmp"));
	const modules = await loadAttachments(join(import.meta.dir, "../../src"));
	let a: Attachments | undefined;
	const exports: string[] = [];
	let rig: Rig;
	try {
		rig = await gapsRig("t22", undefined, {
			env: { TMPDIR: join(temp, "tmp"), ...testTrashEnv(join(temp, "trash")) },
			omoBin: join(buildEngineClone(temp), "node_modules/.bin/omo"), agentTools: true, ...(hooks.guard ? { guard: hooks.guard } : {}),
			documents: (store, home) => {
				mkdirSync(join(home, "t22-attachments"), { recursive: true });
				const made = attachmentWorld(modules, { store, root: join(home, "t22-attachments") });
				countExports(made.service, exports);
				a = made;
				return made.service;
			},
		});
	} catch (error) { removeOwnedTemp(temp); throw error; }
	if (!a) throw new Error("t22_attachments_missing");
	const att = a;
	console.log(`T22_ENGINE ${engineDescription()}`);
	const agents: Record<string, { id: string; conv: string }> = {};
	for (const [actor, targets] of [["B", []], ["A", ["B"]]] as const) {
		const id = rig.files.create(definition(actor, targets.map(t => agents[t]!.id)));
		rig.store.toolPermissions.startManaged(id);
		agents[actor] = { id, conv: rig.hub().createConversation(`T22 ${actor}`, id).id };
	}
	const grant = (actor: string, tool: string) => {
		const { id, conv } = agents[actor]!;
		const hello = rig.store.appendEvent(conv, "message.user", { text: `Q0T22_GRANT_${actor}` }).seq;
		const request = rig.store.createAgentToolRequest({ agentId: id, convId: conv, originInputSeq: hello, originKind: "user", durableSessionId: `t22-${actor}-${tool}`,
			logicalCallId: `agent-op:t22-${actor}-${tool}`, sourceToolCallId: `t22-${actor}-${tool}`, toolKey: { sourceKind: "builtin", ownerId: "engine", originalName: tool,
				registrationDigest: "d".repeat(64) }, operation: tool === "write" ? "write" : "read", args: null, scope: null });
		rig.store.answerAgentToolDecision(request.decisionId, { expectedRevision: rig.store.getDecision(request.decisionId)!.revision, submissionId: crypto.randomUUID(),
			mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
	};
	grant("B", "write");
	await rig.connect();
	const clean = (s: string) => s.replaceAll(rig.h.home, "<fixture>").replaceAll(process.env.HOME ?? "\0", "~");
	const record = (row: Record<string, unknown>) => console.log("T22_ROW", clean(JSON.stringify(row)));
	/** One owner turn of `actor` (optionally with attachments); returns the tool results its model saw, in step order. */
	async function turn(actor: string, text: string, attachments: readonly string[] = []): Promise<string[]> {
		const phase = text.split(" ")[0]!, conv = agents[actor]!.conv;
		const mine = async () => (await rig.observations()).filter(o => o.actor === actor && o.phase === phase);
		const before = (await mine()).length, fromEvents = rig.h.events.length, fromPrompts = rig.prompts.length;
		if (attachments.length) await rig.hub().sendDocuments({ convId: conv, text, src: { channel: "web", adapter: "t22-native" }, trust: "owner", images: [],
			referenceIds: undefined, attachments: [...attachments], submissionId: crypto.randomUUID(), principal: att.principal() });
		else await rig.owner(conv, text);
		await rig.waitUntil(`${actor} ${phase} prompt sent`, () => rig.prompts.length > fromPrompts, WAIT_MS);
		const session = rig.prompts[fromPrompts]!.sessionId;
		await rig.waitUntil(`${actor} ${phase} turn ended`, () => rig.store.mainTurn(conv) === null &&
			rig.h.events.slice(fromEvents).some(e => e.type === "agent_end" && e.sessionId === session), WAIT_MS);
		await rig.settle();
		return (await mine()).slice(before).flatMap(o => o.toolResults);
	}
	const select = async (actor: string, name: string, body: string, draftId: string = crypto.randomUUID()) => (await att.select(name, body, draftId, agents[actor]!.conv)).attachmentId;
	const answer = async (transferId: string, choice: "allow" | "deny", submissionId: string = crypto.randomUUID()) => {
		const stored = rig.store.agentStage(transferId);
		const decision = stored?.decisionId ? rig.store.getDecision(stored.decisionId) : null;
		expect(stored && decision).toBeTruthy();
		const response = await rig.ingress().handleOwner(new Request(`http://127.0.0.1/api/agent-collaboration/transfers/${encodeURIComponent(transferId)}`, { method: "POST",
			body: JSON.stringify({ choice, expectedRevision: decision!.revision, submissionId, scopeDigest: stored!.scopeDigest }) }), true);
		return { status: response.status, body: await response.json() as Record<string, unknown> };
	};
	const parse = (text: string | undefined): Record<string, unknown> => { try { return JSON.parse(text ?? "") as Record<string, unknown>; } catch { return { text: text ?? null }; } };
	const sealed = () => { const dir = join(rig.files.root, ".collaboration", "artifacts"); return existsSync(dir) ? readdirSync(dir) : []; };
	return {
		rig, a: att, agents, exports, turn, select, answer, parse, sealed, record, sha, files,
		knowledge: (actor: string) => join(rig.h.home, "agents", agents[actor]!.id, "knowledge"),
		readSealed: (sealedName: string) => readFileSync(join(rig.files.root, ".collaboration", "artifacts", sealedName)),
		write: (path: string, text: string) => { mkdirSync(join(path, ".."), { recursive: true }); writeFileSync(path, text); },
		remove: (path: string) => rmSync(path),
		async stop() { try { await rig.stop(); } finally { removeOwnedTemp(temp); } },
	};
}
export type T22World = Awaited<ReturnType<typeof t22World>>;

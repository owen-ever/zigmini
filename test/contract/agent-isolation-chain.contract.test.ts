import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AgentApi } from "../../src/agent/api.ts";
import type { OmoEvent } from "../../src/omo/client.ts";
import { buildEngineClone, engineDescription, SHIPPED_MANIFEST } from "../fixtures/agent-tool-engine.ts";
import { gapsRig } from "../fixtures/agent-collaboration-gaps-rig.ts";
import { contractEngineRoot } from "../fixtures/contract-engine.ts";
import { world as attachmentWorld, load as loadAttachments } from "../fixtures/attachments/api/world.ts";
import { removeOwnedTemp, testTrashEnv } from "../fixtures/owned-temp.ts";
import { FAKE_MODEL, FAKE_PROVIDER } from "./harness.ts";

// Plan agent-isolation-review-20261114 todo 30, QA-T30-H: ONE chained scenario on the real registration path. Two agents are created
// through the gateway's own POST /api/agents handler (src/agent/api.ts, as src/main.ts routes it) over the real engine built from the
// shipped deploy manifest (no candidate patches), the real bridge, Hub, DecisionService and collaboration ingress (gaps rig), and the
// 293 attachment service. In order, on agent A: a granted skill runs its package script in the skill workspace and a QuickJS cell
// imports the DAG SDK, whose node runs -> a native child writes A's output -> an owner attachment is staged to B with the owner's
// transfer allow, then A's peer request to B completes with a result output -> the owner stops a running turn, the session is closed
// and reopened -> the next turn reads the earlier bytes from the same workspace and completes A's final artifact. Scripted inference only.
setDefaultTimeout(900_000);
const WAIT_MS = 180_000;
const WORKER = "t30h-worker";
const SKILL = "t30h-skill";
const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" } as const;
const EMIT = "import { writeFileSync } from \"node:fs\";\nwriteFileSync(process.argv[2], \"T30H_EMIT_BYTES\\n\");\nprocess.exit(Number(process.argv[3] ?? 0));\n";
const SKILL_BODY = `---\nname: ${SKILL}\ndescription: t30h fixture skill\n---\nT30H-SKILL-BODY. Run [the emitter](scripts/emit.mjs).\n`;
const source = (actor: string, skills: readonly string[], targets: readonly string[]) =>
	`---\nname: T30H ${actor}\ndescription: t30 chained scenario\nrules: {gateway: false, install: false}\nskills: ${JSON.stringify(skills)}\n` +
	`collaboration:\n  targets: ${JSON.stringify(targets)}\n---\nACTOR_MARK=${actor}\n`;
const sha = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

let temp = "";
let rig: Awaited<ReturnType<typeof gapsRig>>;
let att: ReturnType<typeof attachmentWorld> | undefined;
const agents: Record<string, { id: string; conv: string }> = {};
const rows: Record<string, unknown>[] = [];
const clean = (text: string) => text.replaceAll(rig.h.home, "<fixture>").replaceAll(process.env.HOME ?? "\0", "~");
const knowledge = (actor: string) => join(rig.h.home, "agents", agents[actor]!.id, "knowledge");
const files = (root: string): string[] => existsSync(root) ? readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
	.map((e) => join(e.parentPath, e.name).slice(root.length + 1)).sort() : [];
const results = (seen: readonly { toolResults: readonly string[] }[]) => seen.map((row) => clean(row.toolResults.join(" ")));
function record(step: string, row: Record<string, unknown>): void {
	rows.push({ step, ...row });
	console.log("T30H_ROW", clean(JSON.stringify({ step, ...row })));
}

/** The owner allows the agent's tools once, as the todo 18/19 contracts grant (the Store's real card and answer). */
function grant(actor: string, tools: readonly (readonly [string, "builtin" | "extension"])[]): void {
	const { id, conv } = agents[actor]!;
	const hello = rig.store.appendEvent(conv, "message.user", { text: `Q0T30H_GRANT_${actor}` }).seq;
	for (const [tool, kind] of tools) {
		const request = rig.store.createAgentToolRequest({ agentId: id, convId: conv, originInputSeq: hello, originKind: "user", durableSessionId: `t30h-${actor}-${tool}`,
			logicalCallId: `agent-op:t30h-${actor}-${tool}`, sourceToolCallId: `t30h-${actor}-${tool}`,
			toolKey: kind === "builtin" ? { sourceKind: "builtin", ownerId: "engine", originalName: tool, registrationDigest: "d".repeat(64) }
				: { sourceKind: "extension", ownerId: "omo", originalName: tool, registrationDigest: "0".repeat(64) },
			operation: kind === "extension" ? "call" : tool === "task" || tool === "workflow" ? "control_owned" : tool === "read" ? "read" : tool === "write" ? "write" : "execute",
			args: null, scope: null });
		rig.store.answerAgentToolDecision(request.decisionId, { expectedRevision: rig.store.getDecision(request.decisionId)!.revision, submissionId: crypto.randomUUID(),
			mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
	}
}

/** One owner turn of `actor` (optionally with attachments): its scripted steps run and the Hub's turn closes. Returns the turn's observations. */
async function turn(actor: string, text: string, steps: number, attachments: readonly string[] = []) {
	const phase = text.split(" ")[0]!, conv = agents[actor]!.conv;
	const mine = async () => (await rig.observations()).filter((o) => o.actor === actor && o.phase === phase);
	const before = (await mine()).length, fromEvents = rig.h.events.length, fromPrompts = rig.prompts.length;
	if (attachments.length) await rig.hub().sendDocuments({ convId: conv, text, src: { channel: "web", adapter: "t30h-native" }, trust: "owner", images: [],
		referenceIds: undefined, attachments: [...attachments], submissionId: crypto.randomUUID(), principal: att!.principal() });
	else await rig.owner(conv, text);
	await rig.waitUntil(`${actor} ${phase} prompt sent`, () => rig.prompts.length > fromPrompts, WAIT_MS).catch((error: unknown) => {
		console.log("T30H_STALL", clean(JSON.stringify({ phase, activity: rig.hub().activity(conv), mainTurn: rig.store.mainTurn(conv),
			events: rig.store.eventsAfter(conv, 0, -1).map((e) => [e.type, JSON.stringify(e.data).slice(0, 300)]).slice(-15),
			frames: rig.h.events.slice(fromEvents).map((e) => e.type).slice(-30) })));
		throw error;
	});
	const session = rig.prompts[fromPrompts]!.sessionId;
	await rig.waitUntil(`${actor} ${phase} turn ended`, () => rig.store.mainTurn(conv) === null &&
		rig.h.events.slice(fromEvents).some((e) => e.type === "agent_end" && e.sessionId === session), WAIT_MS);
	await rig.settle();
	const seen = (await mine()).slice(before);
	// A DAG run's completion notice may wake the same turn once more after its last scripted step.
	if (seen.length < steps || seen.length > steps + 1) throw new Error(`t30h turn ${actor} ${phase}: ${seen.length} of ${steps} model requests; ${JSON.stringify(results(seen))}`);
	return seen;
}
async function skills(actor: string): Promise<{ workspace?: { runId?: string; path?: string; state?: string } } & Record<string, unknown>> {
	return await rig.native("extension_request", { sessionId: await rig.sessionId(agents[actor]!.conv), name: "zgw.agent_skills", data: {} });
}

beforeAll(async () => {
	temp = mkdtempSync(join(tmpdir(), "t30h-engine-"));
	mkdirSync(join(temp, "tmp"));
	const modules = await loadAttachments(join(import.meta.dir, "../../src"));
	// The deploy engine: the engine under test that check-omo built from the shipped manifest (revision 23), checked against that
	// manifest and cloned as it is; no test candidate patches.
	const deploy = contractEngineRoot();
	const engine = buildEngineClone(temp, deploy, undefined, null, SHIPPED_MANIFEST);
	rig = await gapsRig("t30h", undefined, {
		env: { TMPDIR: join(temp, "tmp"), ...testTrashEnv(join(temp, "trash")), SENPI_CODEMODE_FOREGROUND_SECONDS: "150" },
		omoBin: join(engine, "node_modules/.bin/omo"), agentTools: true,
		omoConfig: { categories: { [WORKER]: { model: `${FAKE_PROVIDER}/${FAKE_MODEL}` } }, task: { default_execution_mode: "in-process" } },
		agentFiles: { [`skills/${SKILL}/SKILL.md`]: SKILL_BODY, [`skills/${SKILL}/scripts/emit.mjs`]: EMIT },
		documents: (store, home) => {
			mkdirSync(join(home, "t30h-attachments"), { recursive: true });
			att = attachmentWorld(modules, { store, root: join(home, "t30h-attachments") });
			return att.service;
		},
	});
	console.log(`T30H_ENGINE ${engineDescription(deploy, SHIPPED_MANIFEST)} manifest=shipped`);
}, 900_000);

afterAll(async () => {
	console.log("T30H_EVIDENCE", rig ? clean(JSON.stringify(rows)) : "[]");
	try { await rig?.stop(); } finally { if (temp) removeOwnedTemp(temp); }
}, 300_000);

test("QA-T30-H: registered agent runs skill script + SDK -> native child -> attachment and peer request -> Stop and resume -> final artifact", async () => {
	// 1. Registration through the gateway's own handler: each new agent is managed with zero grants and gets its conversation.
	const api = new AgentApi(rig.files, rig.store, rig.hub());
	const register = async (actor: string, skillList: readonly string[], targets: readonly string[]) => {
		const response = await api.handle(new Request("http://127.0.0.1/api/agents", { method: "POST", body: JSON.stringify({ source: source(actor, skillList, targets) }) }), true);
		const body = await response.json() as { id?: string };
		expect(response.status).toBe(201);
		const id = String(body.id);
		const conv = rig.store.listConversations(false).find((row) => row.agentId === id)?.id;
		expect(conv).toBeTruthy();
		agents[actor] = { id, conv: conv! };
		return { status: response.status, grantsAtStart: rig.store.toolPermissions["grants"](id).length };
	};
	const b = await register("B", [], []);
	const a = await register("A", [SKILL, "ulw-research", "dag-library"], [agents.B!.id]);
	record("1 register", { a, b });
	expect(a.grantsAtStart).toBe(0);
	expect(b.grantsAtStart).toBe(0);
	grant("A", [["read", "builtin"], ["write", "builtin"], ["bash", "builtin"], ["eval", "builtin"], ["task", "builtin"], ["workflow", "builtin"],
		["zgw_agent_request", "extension"]]);
	grant("B", [["write", "builtin"]]);
	await rig.connect();

	// 2. Skill -> restricted package script in the skill workspace, and the DAG SDK in the same QuickJS cell (its node runs).
	const code = [
		`const r = await tool.bash({ command: "\\"$ZGW_SKILL_RUNTIME\\" \\"$ZGW_SKILL_PACKAGES/${SKILL}/scripts/emit.mjs\\" .omo/evidence/t30h-emit.txt 0; echo T30H_EMIT_EXIT=$?" });`,
		"const sdk = await import(`${env(\"OMO_DAG_SDK_ROOT\")}/sdk.js`);",
		`const run = await sdk.define({ key: "t30h", name: "t30h" }).node({ id: "collect", category: "${WORKER}", prompt: "T30H_NODE collect the fact" }).start();`,
		"const done = await run.done();",
		"print(\"T30H_SKILL \" + (JSON.stringify(done).match(/T30H_FACT_[A-Z]+/)?.[0] ?? \"none\") + \" \" + JSON.stringify(r).slice(0, 600));",
	].join("\n");
	await rig.script({
		"A:Q1T30H_SKILL": [{ name: "eval", arguments: { language: "js", summary: "t30h skill", code } }, { text: "A SKILL DONE" }],
		"*:T30H_NODE": [{ text: "T30H_FACT_ALPHA" }],
	});
	const skillTurn = results(await turn("A", "Q1T30H_SKILL use t30h-skill", 2));
	const first = await skills("A");
	const runId = first.workspace?.runId ?? "";
	const ws = join(knowledge("A"), "outputs", ".skill-workspaces", runId);
	const emitted = join(ws, ".omo", "evidence", "t30h-emit.txt");
	record("2 skill script + SDK", { runId: runId !== "", state: first.workspace?.state ?? null, result: skillTurn[1]?.slice(0, 900), workspaceFiles: files(ws) });
	expect(runId).toMatch(/^[a-f0-9-]{36}$/);
	expect(skillTurn[1]).toContain("T30H_SKILL T30H_FACT_ALPHA");
	expect(skillTurn[1]).toContain("T30H_EMIT_EXIT=0");
	expect(readFileSync(emitted, "utf8")).toBe("T30H_EMIT_BYTES\n");
	const emittedDigest = sha(readFileSync(emitted));

	// 3. Native child: the child's write reaches A's own outputs and its result reaches A's task call.
	await rig.script({
		"A:Q2T30H_CHILD": [{ name: "task", arguments: { category: WORKER, prompt: "T30H_CHILD write the file", run_in_background: false } },
			{ name: "read", arguments: { path: "outputs/t30h-child.md" } }, { text: "A CHILD DONE" }],
		"*:T30H_CHILD": [{ name: "write", arguments: { path: "outputs/t30h-child.md", content: "T30H_CHILD_BYTES" } }, { text: "T30H CHILD DONE" }],
	});
	const childTurn = results(await turn("A", "Q2T30H_CHILD", 3));
	const child = results((await rig.observations()).filter((o) => o.phase === "T30H_CHILD"));
	record("3 native child", { child, task: childTurn[1]?.slice(0, 400), read: childTurn[2]?.slice(0, 200) });
	expect(child.at(-1)).toContain("Successfully wrote");
	expect(childTurn[1]).toContain("T30H CHILD DONE");
	expect(childTurn[2]).toContain("T30H_CHILD_BYTES");
	expect(readFileSync(join(knowledge("A"), "outputs", "t30h-child.md"), "utf8")).toBe("T30H_CHILD_BYTES");

	// 4a. Attachment: the owner's attachment comes with A's turn; A stages it to B; the owner's transfer allow seals the exact bytes.
	const attachmentId = (await att!.select("t30h-attachment.txt", "T30H_ATTACHMENT_SENTINEL", crypto.randomUUID(), agents.A!.conv)).attachmentId;
	await rig.script({ "A:Q3T30H_STAGE": [{ name: "zgw_agent_files", arguments: { operation: "stage", agentId: agents.B!.id, attachmentId } }, { text: "A STAGED" }] });
	const stageTurn = results(await turn("A", "Q3T30H_STAGE", 2, [attachmentId]));
	const pending = JSON.parse(stageTurn[1] ?? "{}") as { transferId?: string };
	const stored = rig.store.agentStage(String(pending.transferId));
	const decision = stored?.decisionId ? rig.store.getDecision(stored.decisionId) : null;
	expect(stored && decision).toBeTruthy();
	const allow = await rig.ingress().handleOwner(new Request(`http://127.0.0.1/api/agent-collaboration/transfers/${encodeURIComponent(String(pending.transferId))}`,
		{ method: "POST", body: JSON.stringify({ choice: "allow", expectedRevision: decision!.revision, submissionId: crypto.randomUUID(), scopeDigest: stored!.scopeDigest }) }), true);
	const allowed = await allow.json() as { artifactId?: string };
	const artifact = rig.store.agentArtifact(String(allowed.artifactId));
	const sealed = artifact ? readFileSync(join(rig.files.root, ".collaboration", "artifacts", artifact.sealedName), "utf8") : null;
	record("4a attachment stage", { pending: Boolean(pending.transferId), allowStatus: allow.status, artifact: Boolean(artifact), sealedMatches: sealed === "T30H_ATTACHMENT_SENTINEL" });
	expect(allow.status).toBe(200);
	expect(sealed).toBe("T30H_ATTACHMENT_SENTINEL");

	// 4b. Collaboration: A asks B; B writes and returns a result output; A's reply turn receives the result manifest.
	await rig.script({
		"A:Q4T30H_ASK": [{ name: "zgw_agent_request", arguments: { agentId: agents.B!.id, kind: "question", text: "t30h write the answer" } }, { text: "A ASKED" }],
		"B:request": [{ name: "write", arguments: { path: "outputs/t30h-answer.md", content: "T30H_PEER_ANSWER" } },
			{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "t30h peer done", outputs: ["outputs/t30h-answer.md"] } },
			{ text: "B DONE" }],
		"A:reply": [{ text: "A GOT THE ANSWER" }],
	});
	const promptMark = rig.prompts.length;
	await turn("A", "Q4T30H_ASK", 2);
	const ask = rig.store.listAgentRequests(agents.A!.conv).requests.find((r) => r.requesterConv === agents.A!.conv);
	await rig.waitUntil("t30h request settled", () => ["completed", "failed", "interrupted", "cancelled", "version_conflict"]
		.includes(rig.store.getAgentRequest(ask?.id ?? "")?.state ?? ""), WAIT_MS);
	await rig.settle();
	// The peer's request output stays request-private: nothing of it reaches B's public outputs (checked before the request's outcome).
	const bPublicOutputs = files(join(knowledge("B"), "outputs"));
	expect(bPublicOutputs).toEqual([]);
	expect(rig.store.getAgentRequest(ask!.id)?.state).toBe("completed");
	const sessionA = await rig.sessionId(agents.A!.conv);
	await rig.waitUntil("t30h reply turn of A ended", () => rig.prompts.slice(promptMark).some((p) => p.collaboration && p.sessionId === sessionA) &&
		rig.store.mainTurn(agents.A!.conv) === null, WAIT_MS);
	await rig.settle();
	const reply = (await rig.observations()).find((o) => o.actor === "A" && o.phase === "reply")?.reply as { manifest?: { id: string }[] } | undefined;
	record("4b peer request", { state: rig.store.getAgentRequest(ask!.id)?.state, manifest: reply?.manifest?.length ?? 0, bPublicOutputs });
	expect(reply?.manifest?.length ?? 0).toBeGreaterThan(0);

	// 5. Stop and resume: the owner stops a running turn of A (its model request is held), the turn ends aborted; the session is closed
	// and the next owner message reopens it with the same skill workspace.
	await rig.script({ "A:Q5T30H_HOLD": [{ park: "t30h-hold" }] });
	const fromStop = rig.h.events.length;
	await rig.owner(agents.A!.conv, "Q5T30H_HOLD");
	await rig.parked("t30h-hold");
	await rig.hub().interrupt(agents.A!.conv);
	await rig.unpark("t30h-hold");
	const ended = () => rig.h.events.slice(fromStop).find((e) => e.type === "agent_end" && e.sessionId === sessionA) as (OmoEvent & { aborted?: boolean }) | undefined;
	await rig.waitUntil("t30h stopped turn ended", () => ended() !== undefined && rig.store.mainTurn(agents.A!.conv) === null, WAIT_MS);
	await rig.settle();
	const aborted = ended()?.aborted === true;
	await rig.native("close_session", { sessionId: sessionA });
	record("5 stop", { aborted });
	expect(aborted).toBe(true);

	// 6. Artifact completion: the reopened session reads the script's and the child's bytes and writes A's final artifact.
	await rig.script({ "A:Q6T30H_FINAL": [
		{ name: "read", arguments: { path: "$workspace/.omo/evidence/t30h-emit.txt" } },
		{ name: "read", arguments: { path: "outputs/t30h-child.md" } },
		{ name: "write", arguments: { path: "outputs/t30h-final.md", content: "T30H_FINAL emit+child+peer" } },
		{ text: "A FINAL DONE" }] });
	const finalTurn = results(await turn("A", "Q6T30H_FINAL", 4));
	const second = await skills("A");
	const finalPath = join(knowledge("A"), "outputs", "t30h-final.md");
	record("6 resume + final artifact", { sameSession: (await rig.sessionId(agents.A!.conv)) === sessionA, sameWorkspace: second.workspace?.runId === runId,
		state: second.workspace?.state ?? null, readEmit: finalTurn[1]?.includes("T30H_EMIT_BYTES") ?? false, readChild: finalTurn[2]?.includes("T30H_CHILD_BYTES") ?? false,
		final: existsSync(finalPath) ? readFileSync(finalPath, "utf8") : null, emitDigestSame: sha(readFileSync(emitted)) === emittedDigest,
		aPublicOutputs: files(join(knowledge("A"), "outputs")).filter((p) => !p.startsWith(".skill-workspaces")), errors: rig.errors.map(String) });
	expect(second.workspace?.runId).toBe(runId);
	expect(second.workspace?.state).toBe("bound");
	expect(finalTurn[1]).toContain("T30H_EMIT_BYTES");
	expect(finalTurn[2]).toContain("T30H_CHILD_BYTES");
	expect(readFileSync(finalPath, "utf8")).toBe("T30H_FINAL emit+child+peer");
	expect(sha(readFileSync(emitted))).toBe(emittedDigest);
	expect(files(join(knowledge("A"), "outputs")).filter((p) => !p.startsWith(".skill-workspaces"))).toEqual(["t30h-child.md", "t30h-final.md"]);

	// 7. Definition application by confirmed SHA (H-R03, RR-09): a save through PUT /api/agents/:id while A's session is open changes the
	// saved SHA only; /runtime keeps the SHA recorded at the open and the engine's applied SHA, the agent shows stale, and the owner's
	// grants (persisted controls) stay. The next open applies the saved SHA and the agent is current again.
	const get = async (path: string) => await (await api.handle(new Request(`http://127.0.0.1/api/agents/${agents.A!.id}${path}`), true)).json() as
		{ definitionSha?: string; recordedSha?: string | null; session?: string; skills?: { appliedSha?: string | null } | null; stale?: boolean };
	const grantsBefore = rig.store.toolPermissions["grants"](agents.A!.id).length;
	const before = await get("/runtime");
	const saved = await api.handle(new Request(`http://127.0.0.1/api/agents/${agents.A!.id}`, { method: "PUT",
		body: JSON.stringify({ source: source("A", [SKILL, "ulw-research", "dag-library"], [agents.B!.id]).replace("ACTOR_MARK=A", "ACTOR_MARK=A\nT30H revision 2") }) }), true);
	const open = await get("/runtime"), openDetail = await get("");
	const grantsAfterSave = rig.store.toolPermissions["grants"](agents.A!.id).length;
	await rig.native("close_session", { sessionId: await rig.sessionId(agents.A!.conv) });
	await rig.script({ "A:Q7T30H_APPLY": [{ text: "A APPLIED" }] });
	await turn("A", "Q7T30H_APPLY", 1);
	const reopened = await get("/runtime"), reopenedDetail = await get("");
	record("7 definition applied by confirmed SHA", { saveStatus: saved.status, before, open, openStale: openDetail.stale ?? null, reopened,
		reopenedStale: reopenedDetail.stale ?? null, grants: [grantsBefore, grantsAfterSave, rig.store.toolPermissions["grants"](agents.A!.id).length] });
	expect(before.session).toBe("open");
	expect([before.recordedSha, before.skills?.appliedSha]).toEqual([before.definitionSha, before.definitionSha]);
	expect(saved.status).toBe(200);
	expect(open.definitionSha).not.toBe(before.definitionSha);
	expect([open.recordedSha, open.skills?.appliedSha]).toEqual([before.definitionSha, before.definitionSha]);
	expect(openDetail.stale).toBe(true);
	expect([reopened.recordedSha, reopened.skills?.appliedSha]).toEqual([open.definitionSha, open.definitionSha]);
	expect(reopenedDetail.stale).toBe(false);
	expect(grantsAfterSave).toBe(grantsBefore);
	expect(rig.store.toolPermissions["grants"](agents.A!.id).length).toBe(grantsBefore);
	expect(rig.errors).toEqual([]);
});

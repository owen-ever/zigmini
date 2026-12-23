import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildEngineClone, engineDescription } from "../fixtures/agent-tool-engine.ts";
import { gapsRig } from "../fixtures/agent-collaboration-gaps-rig.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Plan agent-isolation-review-20261114 todo 17, attempt 2 (verifier finding F1): through the real Hub, bridge, DecisionService and collaboration
// ingress (test/fixtures/agent-collaboration-gaps-rig.ts with agentTools) over the candidate engine, only the owner's own message releases the
// owner's Stop of a registered agent. Order: the owner stops B; a scheduled prompt due then is refused; a peer agent's request reaches B; the next
// scheduled prompt is still refused; the owner writes to B; B's next scheduled prompt fires. Scripted inference only.

type Entry = { type?: string; customType?: string; data?: Record<string, unknown>; message?: { role?: string; content?: unknown } };
const textOf = (content: unknown) => typeof content === "string" ? content
	: Array.isArray(content) ? content.map((part) => (part as { text?: unknown }).text ?? "").join("\n") : "";
const entries = (file: string): Entry[] => existsSync(file)
	? readFileSync(file, "utf8").split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line) as Entry) : [];
const delivered = (file: string, token: string) => entries(file).filter((e) => e.type === "message" && e.message?.role === "user"
	&& textOf(e.message.content).startsWith("[Scheduled prompt ") && textOf(e.message.content).includes(token)).length;
const refused = (file: string, token: string, jobs: Map<string, string>) => entries(file).filter((e) => e.type === "custom" && e.customType === "agent-wake-refused"
	&& jobs.get(String(e.data?.id)) === token).map((e) => e.data?.reason);
const markers = (file: string, type: string) => entries(file).filter((e) => e.type === "custom" && e.customType === type).length;
/** The session's user inputs and wake markers in order (kind only; user input cut to 40 characters). */
const timeline = (file: string) => entries(file).flatMap((e) => e.type === "custom" && /^agent-wake-/.test(String(e.customType))
	? [`${e.customType}${e.customType === "agent-wake-refused" ? `:${String(e.data?.reason)}` : ""}`]
	: e.type === "message" && e.message?.role === "user" ? [`user:${textOf(e.message.content).slice(0, 40)}`] : []);
const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" } as const;
const WAIT_MS = 180_000;

test("T17-A owner stop through the Hub: a peer agent's request does not lift it; the owner's own message does", async () => {
	const temp = mkdtempSync(join(tmpdir(), "t17h-engine-"));
	const row: Record<string, unknown> = { case: "A owner stop through the Hub" };
	try {
		const rig = await gapsRig("t17h", undefined, { omoBin: join(buildEngineClone(temp), "node_modules/.bin/omo"), agentTools: true });
		row.engine = engineDescription();
		try {
			const b = rig.define("B", []), a = rig.define("A", [b]);
			rig.store.toolPermissions.startManaged(a);
			rig.store.toolPermissions.startManaged(b);
			const convA = rig.hub().createConversation("A", a);
			const convB = rig.hub().createConversation("B", b);
			const grant = (agentId: string, convId: string, hello: number, sourceKind: "builtin" | "extension", ownerId: string, name: string, operation: string) => {
				const request = rig.store.createAgentToolRequest({ agentId, convId, originInputSeq: hello, originKind: "user", durableSessionId: `t17h-${name}`,
					logicalCallId: `agent-op:t17h-${name}`, sourceToolCallId: `t17h-${name}`, toolKey: { sourceKind, ownerId, originalName: name,
						registrationDigest: (sourceKind === "builtin" ? "d" : "0").repeat(64) }, operation, args: null, scope: null });
				rig.store.answerAgentToolDecision(request.decisionId, { expectedRevision: rig.store.getDecision(request.decisionId)!.revision, submissionId: crypto.randomUUID(),
					mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
			};
			grant(a, convA.id, rig.store.appendEvent(convA.id, "message.user", { text: "Q0T17_A_HELLO" }).seq, "extension", "omo", "zgw_agent_request", "call");
			grant(b, convB.id, rig.store.appendEvent(convB.id, "message.user", { text: "Q0T17_B_HELLO" }).seq, "builtin", "engine", "schedule_prompt", "self");
			await rig.script({
				"B:Q1T17_SETUP": [
					{ name: "schedule_prompt", arguments: { action: "create", prompt: "t17h-stopped-wake", delaySeconds: 30 } },
					{ name: "schedule_prompt", arguments: { action: "create", prompt: "t17h-peer-wake", delaySeconds: 120 } },
					{ text: "SCHEDULED" }],
				"B:Q2T17_HOLD": [{ park: "t17hold" }],
				"A:Q3T17_ASK": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "question", text: "t17h ping" } }, { text: "ASKED B" }],
				"B:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "t17h pong" } }, { text: "B DONE" }],
				"A:reply": [{ text: "A GOT IT" }],
				"B:Q4T17_BACK": [{ name: "schedule_prompt", arguments: { action: "create", prompt: "t17h-owner-wake", delaySeconds: 2 } }, { text: "BACK" }],
			});
			await rig.connect();
			const fileB = () => String(rig.store.getConversation(convB.id)?.threadId ?? "");
			const jobs = new Map<string, string>();
			const jobIds = () => entries(fileB()).filter((e) => e.type === "message" && e.message?.role === "toolResult")
				.flatMap((e) => /(sch_[A-Za-z0-9_-]+)/.exec(textOf(e.message?.content))?.[1] ?? []);
			// The owner talks to B: B sets two scheduled prompts (in this order: due in 30 s, due in 120 s).
			await rig.owner(convB.id, "Q1T17_SETUP");
			await rig.waitUntil("B scheduled two prompts", () => jobIds().length >= 2, WAIT_MS);
			jobs.set(jobIds()[0]!, "t17h-stopped-wake");
			jobs.set(jobIds()[1]!, "t17h-peer-wake");
			// The owner starts a turn of B and presses Stop after the Hub handled its start: Hub.interrupt sends the abort only while the run is
			// running, which Hub.activity(conv).main reports (verifier F2).
			const sessionB = await rig.sessionId(convB.id);
			await rig.owner(convB.id, "Q2T17_HOLD");
			await rig.parked("t17hold");
			await rig.waitUntil("the Hub runs B's turn", () => rig.hub().activity(convB.id).main, WAIT_MS);
			await rig.hub().interrupt(convB.id);
			await rig.unpark("t17hold");
			await rig.waitUntil("B's stopped turn ended", () => rig.h.events.some((e) => e.type === "agent_end" && e.sessionId === sessionB
				&& (e as { aborted?: unknown }).aborted === true), WAIT_MS);
			row.stopMarkers = markers(fileB(), "agent-wake-stop");
			await rig.waitUntil("first prompt outcome", () => delivered(fileB(), "t17h-stopped-wake") > 0 || refused(fileB(), "t17h-stopped-wake", jobs).length > 0, WAIT_MS);
			row.stoppedWake = { delivered: delivered(fileB(), "t17h-stopped-wake"), refused: refused(fileB(), "t17h-stopped-wake", jobs) };
			// The peer: the owner talks to A (not to B); A asks B through the collaboration route. Operator decision q1 (one Stop state, todo 18):
			// while B's owner Stop stands the request waits queued, A is told why once, and B runs nothing for it.
			const promptsBefore = rig.prompts.length;
			await rig.owner(convA.id, "Q3T17_ASK");
			const ask = () => rig.store.listAgentRequests(convA.id).requests.find((r) => r.requesterConv === convA.id);
			const told = () => rig.store.eventsAfter(convA.id, 0, -1).filter((e) => e.type === "agent.collaboration.status" && e.data !== null && typeof e.data === "object"
				&& (e.data as { requestId?: unknown }).requestId === ask()?.id && (e.data as { reason?: unknown }).reason === "target_owner_stopped").length;
			await rig.waitUntil("A told its request waits for B's owner", () => ask() !== undefined && told() > 0, WAIT_MS);
			row.peerWhileStopped = { state: ask()?.state, told: told() };
			row.promptsToB = rig.prompts.slice(promptsBefore).filter((p) => p.sessionId === sessionB).map((p) => p.collaboration ? "collaboration" : "owner");
			row.releaseAfterPeer = markers(fileB(), "agent-wake-release");
			// The second scheduled prompt comes due after the peer's request; the owner has not written to B since the Stop.
			await rig.waitUntil("second prompt outcome", () => delivered(fileB(), "t17h-peer-wake") > 0 || refused(fileB(), "t17h-peer-wake", jobs).length > 0, 300_000);
			row.peerWake = { delivered: delivered(fileB(), "t17h-peer-wake"), refused: refused(fileB(), "t17h-peer-wake", jobs) };
			// The owner writes to B: the stop is released and B's next scheduled prompt fires.
			await rig.owner(convB.id, "Q4T17_BACK");
			await rig.waitUntil("B set its next prompt", () => jobIds().length >= 3, WAIT_MS);
			jobs.set(jobIds()[2]!, "t17h-owner-wake");
			await rig.waitUntil("owner prompt outcome", () => delivered(fileB(), "t17h-owner-wake") > 0 || refused(fileB(), "t17h-owner-wake", jobs).length > 0, WAIT_MS);
			row.ownerWake = { delivered: delivered(fileB(), "t17h-owner-wake"), refused: refused(fileB(), "t17h-owner-wake", jobs) };
			row.releaseAfterOwner = markers(fileB(), "agent-wake-release");
			// Then the waiting request runs once, after the owner's own turn.
			await rig.waitUntil("A's request to B completed after B's owner spoke", () => ask()?.state === "completed"
				&& rig.store.agentActivations(ask()!.id).every((x) => x.quiesced), WAIT_MS);
			row.promptsToBAfterOwner = rig.prompts.slice(promptsBefore).filter((p) => p.sessionId === sessionB).map((p) => p.collaboration ? "collaboration" : "owner");
			row.timeline = timeline(fileB());
			row.errors = rig.errors.map(String);
			await rig.settle();
		} finally {
			console.log("T17_HUB_EVIDENCE", JSON.stringify(row).replaceAll(rig.h.home, "<fixture>"));
			await rig.stop();
		}
		expect(row.stopMarkers).toBe(1);
		expect((row.stoppedWake as { refused: unknown[] }).refused).toEqual(["agent_wake_stopped_by_user"]);
		expect(row.peerWhileStopped).toEqual({ state: "queued", told: 1 });
		expect(row.promptsToB).toEqual([]);
		expect(row.promptsToBAfterOwner).toEqual(["owner", "collaboration"]);
		expect(row.releaseAfterPeer).toBe(0);
		expect(row.peerWake).toEqual({ delivered: 0, refused: ["agent_wake_stopped_by_user"] });
		expect(row.releaseAfterOwner).toBe(1);
		expect(row.ownerWake).toEqual({ delivered: 1, refused: [] });
	} finally {
		removeOwnedTemp(temp);
	}
}, 900_000);

const continuations = (file: string) => entries(file).filter((e) => (e.type === "custom_message" && e.customType === "goal-continuation")
	|| (e.type === "message" && e.message?.role === "custom" && (e.message as { customType?: string }).customType === "goal-continuation")).length;
const goalRefusals = (file: string) => entries(file).filter((e) => e.type === "custom" && e.customType === "agent-wake-refused" && e.data?.source === "goal").length;

test("T17-A owner /goal resume after a Stop through the Hub (attempt 3, F7): the owner's command releases the stop and the resumed goal continues", async () => {
	const temp = mkdtempSync(join(tmpdir(), "t17h7-engine-"));
	const row: Record<string, unknown> = { case: "A owner /goal resume after a Stop through the Hub" };
	try {
		const sent: { message: string; receipt: string | null }[] = [];
		const rig = await gapsRig("t17h7", async (command, forward) => {
			if (command.type === "prompt") sent.push({ message: typeof command.params.message === "string" ? command.params.message.slice(0, 20) : "",
				receipt: (command.params.originalInput as { origin?: unknown } | undefined)?.origin === undefined ? null : String((command.params.originalInput as { origin: unknown }).origin) });
			return forward();
		}, { omoBin: join(buildEngineClone(temp), "node_modules/.bin/omo"), agentTools: true });
		row.engine = engineDescription();
		try {
			const b = rig.define("B", []);
			rig.store.toolPermissions.startManaged(b);
			const convB = rig.hub().createConversation("B", b);
			const hello = rig.store.appendEvent(convB.id, "message.user", { text: "Q0T17_B7_HELLO" }).seq;
			for (const tool of ["create_goal", "update_goal", "get_goal"]) {
				const request = rig.store.createAgentToolRequest({ agentId: b, convId: convB.id, originInputSeq: hello, originKind: "user", durableSessionId: `t17h7-${tool}`,
					logicalCallId: `agent-op:t17h7-${tool}`, sourceToolCallId: `t17h7-${tool}`, toolKey: { sourceKind: "builtin", ownerId: "engine", originalName: tool,
						registrationDigest: "d".repeat(64) }, operation: "self", args: null, scope: null });
				rig.store.answerAgentToolDecision(request.decisionId, { expectedRevision: rig.store.getDecision(request.decisionId)!.revision, submissionId: crypto.randomUUID(),
					mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
			}
			// Goal continuations replay the latest owner script (the fake model keys on the last owner text), so each script carries spare replies.
			const texts = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => ({ text: `${prefix} ${i}` }));
			await rig.script({
				"B:Q1T17_GOAL": [{ name: "create_goal", arguments: { objective: "t17h7 goal" } }, ...texts("GOAL", 16)],
				"B:Q2T17_HOLD": [{ park: "t17h7hold" }, ...texts("HOLD", 16)],
			});
			await rig.connect();
			const fileB = () => String(rig.store.getConversation(convB.id)?.threadId ?? "");
			await rig.owner(convB.id, "Q1T17_GOAL");
			await rig.waitUntil("B made its goal", () => entries(fileB()).some((e) => e.type === "message" && e.message?.role === "toolResult" && textOf(e.message.content).includes("t17h7 goal")), WAIT_MS);
			const sessionB = await rig.sessionId(convB.id);
			await rig.settle();
			// The owner starts a turn of B and presses Stop while it runs (Hub.interrupt sends the abort only for a running run, verifier F2).
			await rig.owner(convB.id, "Q2T17_HOLD");
			await rig.parked("t17h7hold");
			await rig.waitUntil("the Hub runs B's turn", () => rig.hub().activity(convB.id).main, WAIT_MS);
			await rig.hub().interrupt(convB.id);
			await rig.unpark("t17h7hold");
			await rig.waitUntil("B's stopped turn ended", () => rig.h.events.some((e) => e.type === "agent_end" && e.sessionId === sessionB
				&& (e as { aborted?: unknown }).aborted === true), WAIT_MS);
			row.stopMarkers = markers(fileB(), "agent-wake-stop");
			const [ran, refusedBefore] = [continuations(fileB()), goalRefusals(fileB())];
			// The owner's /goal resume: the Hub sends it as a native command with the owner's receipt.
			await rig.owner(convB.id, "/goal resume");
			await rig.waitUntil("resume outcome", () => continuations(fileB()) > ran || goalRefusals(fileB()) > refusedBefore, WAIT_MS);
			row.outcome = continuations(fileB()) > ran ? "continued" : "refused";
			row.releases = markers(fileB(), "agent-wake-release");
			row.resumeReceipt = sent.find((s) => s.message.startsWith("/goal resume"))?.receipt ?? "not sent";
			row.timeline = timeline(fileB());
			row.errors = rig.errors.map(String);
			await rig.settle();
		} finally {
			console.log("T17_HUB_EVIDENCE", JSON.stringify(row).replaceAll(rig.h.home, "<fixture>"));
			await rig.stop();
		}
		expect(row.stopMarkers).toBe(1);
		expect(row.resumeReceipt).toBe("human");
		expect([row.outcome, row.releases]).toEqual(["continued", 1]);
	} finally {
		removeOwnedTemp(temp);
	}
}, 900_000);

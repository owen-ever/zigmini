import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildEngineClone, engineDescription } from "../fixtures/agent-tool-engine.ts";
import { gapsRig } from "../fixtures/agent-collaboration-gaps-rig.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Improvement 592 through the real Hub, bridge and candidate engine: an agent set two scheduled prompts before a release that locks
// agents. The gateway restarts with the lock on. The first prompt comes due and the engine starts the agent's turn by itself; the locked
// Hub stops that run, the engine records it as the agent's wake stop and refuses the second prompt. The scheduled prompts stay with the
// engine. After a release that opens agents again, the owner's own first message lifts the stop and the agent's next prompt fires.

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
const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" } as const;
const WAIT_MS = 180_000;

test("a locked gateway stops an agent's own scheduled wake, later wakes stay refused, and the owner's message after reopening resumes them", async () => {
	const temp = mkdtempSync(join(tmpdir(), "lockw-engine-"));
	const row: Record<string, unknown> = { case: "592 engine wake under the agent lock" };
	let locked = false;
	try {
		const rig = await gapsRig("lockw", undefined, { omoBin: join(buildEngineClone(temp), "node_modules/.bin/omo"), agentTools: true, agentsLocked: () => locked });
		row.engine = engineDescription();
		try {
			const b = rig.define("B", []);
			rig.store.toolPermissions.startManaged(b);
			const convB = rig.hub().createConversation("B", b);
			const hello = rig.store.appendEvent(convB.id, "message.user", { text: "Q0LOCKW_HELLO" }).seq;
			const request = rig.store.createAgentToolRequest({ agentId: b, convId: convB.id, originInputSeq: hello, originKind: "user", durableSessionId: "lockw-schedule",
				logicalCallId: "agent-op:lockw-schedule", sourceToolCallId: "lockw-schedule", toolKey: { sourceKind: "builtin", ownerId: "engine", originalName: "schedule_prompt",
					registrationDigest: "d".repeat(64) }, operation: "self", args: null, scope: null });
			rig.store.answerAgentToolDecision(request.decisionId, { expectedRevision: rig.store.getDecision(request.decisionId)!.revision, submissionId: crypto.randomUUID(),
				mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
			// A woken turn replays the latest owner script, so the setup script parks its next model call: the woken turn stays running.
			const texts = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => ({ text: `${prefix} ${i}` }));
			await rig.script({
				"B:Q1LOCKW_SETUP": [
					{ name: "schedule_prompt", arguments: { action: "create", prompt: "lockw-first-wake", delaySeconds: 20 } },
					{ name: "schedule_prompt", arguments: { action: "create", prompt: "lockw-second-wake", delaySeconds: 75 } },
					{ text: "SCHEDULED" }, { park: "lockw-woken" }, ...texts("SPARE", 8)],
				"B:Q2LOCKW_BACK": [{ name: "schedule_prompt", arguments: { action: "create", prompt: "lockw-reopened-wake", delaySeconds: 2 } }, { text: "BACK" }, ...texts("AFTER", 8)],
			});
			await rig.connect();
			const fileB = () => String(rig.store.getConversation(convB.id)?.threadId ?? "");
			const jobs = new Map<string, string>();
			const jobIds = () => entries(fileB()).filter((e) => e.type === "message" && e.message?.role === "toolResult")
				.flatMap((e) => /(sch_[A-Za-z0-9_-]+)/.exec(textOf(e.message?.content))?.[1] ?? []);
			// Given: before the lock, the owner talks to B and B schedules two prompts (due in 20 s and 75 s).
			await rig.owner(convB.id, "Q1LOCKW_SETUP");
			await rig.waitUntil("B scheduled two prompts", () => jobIds().length >= 2, WAIT_MS);
			jobs.set(jobIds()[0]!, "lockw-first-wake");
			jobs.set(jobIds()[1]!, "lockw-second-wake");
			await rig.settle();
			// When: a release with the agent lock comes up (the gateway restarts; the engine, its session and the schedules stay).
			locked = true;
			await rig.crash();
			rig.rebuild();
			await rig.connect();
			const sessionB = await rig.sessionId(convB.id);
			const promptsBefore = rig.prompts.length;
			// Then: the first prompt starts B's turn by itself and the locked gateway stops that run.
			await rig.waitUntil("first wake started B's turn", () => delivered(fileB(), "lockw-first-wake") > 0 || refused(fileB(), "lockw-first-wake", jobs).length > 0, WAIT_MS);
			await rig.waitUntil("the locked gateway stopped B's woken turn", () => rig.h.events.some((e) => e.type === "agent_end" && e.sessionId === sessionB
				&& (e as { aborted?: unknown }).aborted === true), 120_000);
			row.firstWake = { delivered: delivered(fileB(), "lockw-first-wake"), refused: refused(fileB(), "lockw-first-wake", jobs) };
			row.stopMarkers = markers(fileB(), "agent-wake-stop");
			// And the second prompt is refused by the engine's wake stop; the gateway sends B nothing while locked.
			await rig.waitUntil("second wake outcome", () => delivered(fileB(), "lockw-second-wake") > 0 || refused(fileB(), "lockw-second-wake", jobs).length > 0, 300_000);
			row.secondWake = { delivered: delivered(fileB(), "lockw-second-wake"), refused: refused(fileB(), "lockw-second-wake", jobs) };
			row.promptsWhileLocked = rig.prompts.slice(promptsBefore).filter((p) => p.sessionId === sessionB).length;
			await rig.settle();
			// When: a release that opens agents again; the owner's own first message lifts the stop and B's next prompt fires.
			locked = false;
			await rig.crash();
			rig.rebuild();
			await rig.connect();
			await rig.owner(convB.id, "Q2LOCKW_BACK");
			await rig.waitUntil("B set its next prompt", () => jobIds().length >= 3, WAIT_MS);
			jobs.set(jobIds()[2]!, "lockw-reopened-wake");
			await rig.waitUntil("reopened wake outcome", () => delivered(fileB(), "lockw-reopened-wake") > 0 || refused(fileB(), "lockw-reopened-wake", jobs).length > 0, WAIT_MS);
			row.reopenedWake = { delivered: delivered(fileB(), "lockw-reopened-wake"), refused: refused(fileB(), "lockw-reopened-wake", jobs) };
			row.releases = markers(fileB(), "agent-wake-release");
			row.errors = rig.errors.map(String);
			await rig.settle();
		} finally {
			console.log("AGENT_LOCK_WAKE_EVIDENCE", JSON.stringify(row).replaceAll(rig.h.home, "<fixture>"));
			await rig.stop();
		}
		expect(row.stopMarkers).toBe(1);
		expect(row.secondWake).toEqual({ delivered: 0, refused: ["agent_wake_stopped_by_user"] });
		expect(row.promptsWhileLocked).toBe(0);
		expect(row.releases).toBe(1);
		expect(row.reopenedWake).toEqual({ delivered: 1, refused: [] });
	} finally {
		removeOwnedTemp(temp);
	}
}, 900_000);

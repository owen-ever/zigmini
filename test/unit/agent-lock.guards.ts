import { deepStrictEqual, notStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guards of improvement 592 (src/agent/lock.ts): which routes, collaboration operations and conversation inputs
// the registered-agent lock refuses, and that everything else (main, the unlocked gateway, finishing rotations) is
// untouched. node:assert is used so a killed mutant does not fail the test; the modules come from load(src) so the
// mutation run can import them from a mutated copy of src/.

interface Modules {
	readonly lock: typeof import("../../src/agent/lock.ts");
	readonly collaboration: typeof import("../../src/agent/collaboration.ts");
	readonly files: typeof import("../../src/agent/files.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly hub: typeof import("../../src/hub.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
}

export async function load(src: string): Promise<Modules> {
	return {
		lock: await import(join(src, "agent/lock.ts")), collaboration: await import(join(src, "agent/collaboration.ts")),
		files: await import(join(src, "agent/files.ts")), store: await import(join(src, "store.ts")),
		hub: await import(join(src, "hub.ts")), approvals: await import(join(src, "approvals.ts")),
	};
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/lock.ts", anchor: "export const AGENT_FEATURE_LOCKED", lines: 1 },
	{ file: "src/agent/lock.ts", anchor: "export function openAgentFeatureForTests(" },
	{ file: "src/agent/lock.ts", anchor: "export function agentFeatureLocked(" },
	{ file: "src/agent/lock.ts", anchor: "export function agentRouteLocked(" },
	{ file: "src/agent/lock.ts", anchor: "export function collaborationLocked(" },
	{ file: "src/agent/lock.ts", anchor: "export function agentsLockedResponse(" },
	{ file: "src/hub.ts", anchor: "private refuseLockedAgent(" },
	{ file: "src/hub.ts", anchor: 'if (reason === "manual") this.refuseLockedAgent(convId);', lines: 1 },
	{ file: "src/hub.ts", anchor: "private engineStartedLockedAgentTurn(" },
	{ file: "src/agent/collaboration.ts", anchor: "if (this.host.agentsLocked && collaborationLocked(payload.operation))", lines: 1 },
];

const BASE = "---\nname: Interviewer\ndescription: Practice\n---\nRole\n";
const TOKEN = "agent-lock-guard-token";

type Fixture = {
	readonly home: string;
	readonly files: InstanceType<Modules["files"]["AgentFileStore"]>;
	readonly store: InstanceType<Modules["store"]["Store"]>;
	readonly hub: InstanceType<Modules["hub"]["Hub"]>;
	readonly agentId: string;
	readonly agentConv: string;
};

async function fixture(m: Modules, agentsLocked: boolean | undefined, run: (t: Fixture) => Promise<void>): Promise<void> {
	const home = mkdtempSync(join(tmpdir(), "zgw-agent-lock-"));
	const store = new m.store.Store(join(home, "data"));
	try {
		const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
			{ cwd: home, sessionDir: join(home, "sessions"), permissionPreset: "read-only", sttLanguage: "ko", ...(agentsLocked === undefined ? {} : { agentsLocked }) },
			() => {});
		const files = new m.files.AgentFileStore({ ZIGMINI_HOME: home });
		const agentId = files.create(BASE);
		const agentConv = hub.createConversation("Interviewer", agentId).id;
		await run({ home, files, store, hub, agentId, agentConv });
	} finally {
		store.close();
		rmSync(home, { recursive: true, force: true });
	}
}

async function outcome(call: () => Promise<unknown>): Promise<string> {
	try {
		await call();
		return "none";
	} catch (error) {
		return error instanceof Error ? error.message : String(error);
	}
}

function collaborationRequest(operation: string, payload: Record<string, unknown>): Request {
	return new Request("http://127.0.0.1/internal/agent-collaboration", {
		method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
		body: JSON.stringify({ operation, payload, sourceSessionPath: "/s.jsonl", toolCallId: "call-1", context: {} }),
	});
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the-shipped-lock-is-on-and-no-environment-value-opens-it", run(m) {
		strictEqual(m.lock.AGENT_FEATURE_LOCKED, true);
		const saved = process.env.ZGW_TEST_AGENT_FEATURE;
		process.env.ZGW_TEST_AGENT_FEATURE = "open";
		try {
			strictEqual(m.lock.agentFeatureLocked(), true);
		} finally {
			if (saved === undefined) delete process.env.ZGW_TEST_AGENT_FEATURE;
			else process.env.ZGW_TEST_AGENT_FEATURE = saved;
		}
	} },
	{ name: "the-locked-routes-are-the-agent-api-and-the-main-agent-list-only", run(m) {
		const routes: Record<string, boolean> = {
			"/api/agents": true, "/api/agents/": true, "/api/agents/abcd1234": true, "/api/agents/defaults": true, "/api/agents/drafts/x": true,
			"/internal/agent-list": true, "/internal/agent-history": false, "/internal/agent/abcd1234": false, "/api/agentsx": false,
			"/api/agent-collaboration/requests": false, "/internal/agent-collaboration": false, "/api/agent-tool-client": false, "/api/health": false,
		};
		deepStrictEqual(Object.fromEntries(Object.keys(routes).map((path) => [path, m.lock.agentRouteLocked(path)])), routes);
	} },
	{ name: "only-a-new-request-and-its-staged-file-are-locked-collaboration-operations", run(m) {
		const operations: Record<string, boolean> = { request: true, "files.stage": true, requests: false, cancel: false, result: false, "files.list": false, "files.read": false };
		deepStrictEqual(Object.fromEntries(Object.keys(operations).map((op) => [op, m.lock.collaborationLocked(op)])), operations);
	} },
	{ name: "the-refusal-is-http-423-with-the-agents-locked-code", async run(m) {
		const response = m.lock.agentsLockedResponse();
		strictEqual(response.status, 423);
		deepStrictEqual(await response.json(), { error: "agents_locked" });
		strictEqual(m.lock.AGENTS_LOCKED, "agents_locked");
	} },
	{ name: "a-locked-hub-refuses-messages-to-an-agent-conversation-and-stores-nothing", async run(m) {
		await fixture(m, true, async ({ hub, store, files, agentId, agentConv }) => {
			const definition = join(files.root, agentId, "agent.md");
			const before = readFileSync(definition, "utf8");
			strictEqual(await outcome(() => hub.sendText(agentConv, "hello", { client: "web" } as never, "owner", [], undefined, false, "bad")), "agents_locked");
			strictEqual(await outcome(() => hub.sendDocuments({ convId: agentConv, text: "hello", src: { client: "web" } as never, trust: "owner", images: [],
				referenceIds: undefined, attachments: [], submissionId: undefined, principal: null })), "agents_locked");
			deepStrictEqual(store.eventsAfter(agentConv, 0, -1).filter((event) => event.type === "message.user"), []);
			strictEqual(readFileSync(definition, "utf8"), before);
			strictEqual(store.listConversations(false).some((row) => row.id === agentConv && row.agentId === agentId), true);
		});
	} },
	{ name: "a-locked-hub-still-takes-main-messages-and-an-unlocked-hub-takes-agent-messages", async run(m) {
		await fixture(m, true, async ({ hub }) => {
			// The bad submission id is refused after the lock check: reaching it shows the lock let main through.
			strictEqual(await outcome(() => hub.sendText("main", "hello", { client: "web" } as never, "owner", [], undefined, false, "bad")), "held_conflict");
		});
		for (const locked of [false, undefined]) {
			await fixture(m, locked, async ({ hub, agentConv }) => {
				strictEqual(await outcome(() => hub.sendText(agentConv, "hello", { client: "web" } as never, "owner", [], undefined, false, "bad")), "held_conflict");
				strictEqual(await outcome(() => hub.sendDocuments({ convId: agentConv, text: "hello", src: { client: "web" } as never, trust: "owner", images: [],
					referenceIds: undefined, attachments: [], submissionId: undefined, principal: null })), "attachment_provider_invalid");
			});
		}
	} },
	{ name: "a-locked-hub-refuses-only-the-manual-new-session-of-an-agent", async run(m) {
		await fixture(m, true, async ({ hub, agentConv }) => {
			strictEqual(await outcome(() => hub.rotateSession(agentConv, "manual")), "agents_locked");
			// A finishing agent session keeps its automatic rotations; main keeps its manual one (both stop later: no engine).
			for (const reason of ["age", "size", "compactions"] as const) notStrictEqual(await outcome(() => hub.rotateSession(agentConv, reason)), "agents_locked", reason);
			strictEqual(await outcome(() => hub.rotateSession("main", "manual")), "session_ownership_unknown");
		});
		await fixture(m, false, async ({ hub, agentConv }) => {
			strictEqual(await outcome(() => hub.rotateSession(agentConv, "manual")), "session_ownership_unknown");
		});
	} },
	{ name: "only-a-locked-agent-turn-with-no-gateway-input-counts-as-the-engines-own-wake", async run(m) {
		const own = (hub: InstanceType<Modules["hub"]["Hub"]>, conv: string): boolean => hub["engineStartedLockedAgentTurn"](conv);
		await fixture(m, true, async ({ hub, store, agentConv }) => {
			strictEqual(own(hub, agentConv), true);
			strictEqual(own(hub, "main"), false);
			const admissions = hub["rt"](agentConv).promptAdmissions;
			const admission = () => {};
			admissions.add(admission);
			strictEqual(own(hub, agentConv), false);
			admissions.delete(admission);
			strictEqual(own(hub, agentConv), true);
			const message = store.appendEvent(agentConv, "message.user", { text: "waiting" }).seq;
			store.appendEvent(agentConv, "main.user.pending", { message_seq: message });
			strictEqual(store.pendingMainUsers(agentConv).length, 1);
			strictEqual(own(hub, agentConv), false);
		});
		for (const locked of [false, undefined]) await fixture(m, locked, async ({ hub, agentConv }) => strictEqual(own(hub, agentConv), false));
	} },
	{ name: "a-locked-collaboration-refuses-a-new-request-before-authentication-and-keeps-the-rest", async run(m) {
		for (const locked of [true, false]) {
			await fixture(m, undefined, async ({ hub, store, files, agentId }) => {
				const collaboration = new m.collaboration.AgentCollaboration({ hub, store, files, agentsLocked: locked }, TOKEN);
				const request = await collaboration.handle(collaborationRequest("request", { agentId, kind: "task", text: "do it", files: [] }), true);
				const list = await collaboration.handle(collaborationRequest("requests", {}), true);
				if (locked) {
					strictEqual(request.status, 423);
					deepStrictEqual(await request.json(), { error: "agents_locked" });
				} else {
					notStrictEqual(request.status, 423);
				}
				notStrictEqual(list.status, 423);
				deepStrictEqual(store.listAgentRequests(store.listConversations(false).find((row) => row.agentId === agentId)!.id).requests, []);
			});
		}
	} },
	// Last on purpose: it opens this lock module instance for the rest of the process, as the test gateway entry does.
	{ name: "the-test-entry-open-call-opens-the-lock-of-its-own-process", run(m) {
		strictEqual(m.lock.agentFeatureLocked(), true);
		m.lock.openAgentFeatureForTests();
		strictEqual(m.lock.agentFeatureLocked(), false);
	} },
];

import { deepStrictEqual, strictEqual, ok, rejects } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Envelope, ReplyNotification } from "../../src/protocol.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { MODEL_FIXTURES, startSessionRpc } from "../fixtures/agent-session.ts";
import { within } from "../contract/question-notifications.harness.ts";

interface Modules {
	readonly hub: typeof import("../../src/hub.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly files: typeof import("../../src/agent/files.ts");
	readonly api: typeof import("../../src/agent/api.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly client: typeof import("../../src/omo/client.ts");
	readonly notifications: typeof import("../../src/reply-notifications.ts");
	readonly transcript: typeof import("../../src/transcript.ts");
}

export async function load(src: string): Promise<Modules> {
	return {
		hub: await import(join(src, "hub.ts")), store: await import(join(src, "store.ts")),
		files: await import(join(src, "agent/files.ts")), api: await import(join(src, "agent/api.ts")),
		approvals: await import(join(src, "approvals.ts")), client: await import(join(src, "omo/client.ts")),
		notifications: await import(join(src, "reply-notifications.ts")), transcript: await import(join(src, "transcript.ts")),
	};
}

export const definition = (extra = "") => `---\nname: Coach\ndescription: Practice\n${extra}\n---\nROLE_FIXTURE\n`;
const source = { channel: "web", adapter: "fixture" } as const;
const answer = (id: string) => ({ id, type: "message", message: { role: "assistant", stopReason: "stop", content: "ANSWER_FIXTURE" } });

export async function fixture(m: Modules, run: (t: {
	readonly home: string; readonly hub: InstanceType<Modules["hub"]["Hub"]>;
	readonly store: InstanceType<Modules["store"]["Store"]>; readonly files: InstanceType<Modules["files"]["AgentFileStore"]>;
	readonly rpc: ReturnType<typeof startSessionRpc>; readonly events: Envelope[];
	readonly api: InstanceType<Modules["api"]["AgentApi"]>;
	readonly replies: InstanceType<Modules["notifications"]["ReplyNotifications"]>; readonly sent: ReplyNotification[];
}) => Promise<void>): Promise<void> {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-agent-session-")));
	const store = new m.store.Store(join(home, "data"));
	const files = new m.files.AgentFileStore({ ZIGMINI_HOME: home });
	const rpc = startSessionRpc();
	const events: Envelope[] = [];
	const sent: ReplyNotification[] = [];
	const replies = new m.notifications.ReplyNotifications<object>(store, (_peer, reply) => sent.push(reply));
	replies.connectDevice({}, "fixture-phone");
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: join(home, "work"), sessionDir: join(home, "sessions"), permissionPreset: "read-only", sttLanguage: "ko",
			agents: files, replies, transcript: new m.transcript.TranscriptLog(join(home, "transcripts"), "UTC") }, event => events.push(event));
	const ready = Promise.withResolvers<void>();
	const client = new m.client.OmoClient(rpc.url, "fixture", {
		onEvent: event => hub.onEvent(event),
		onStatus(status) {
			if (status === "ready") void hub.onOmoStatus(status).then(() => ready.resolve(), ready.reject);
		},
	});
	hub.attachOmo(client);
	client.start();
	try {
		await within(ready.promise, "agent RPC ready");
		await run({ home, store, files, rpc, hub, events, replies, sent, api: new m.api.AgentApi(files, store, hub) });
	} finally {
		client.stop();
		await hub.onOmoStatus("disconnected");
		rpc.stop();
		store.close();
		// Bug 469: removed here. A rename to retired-* waited for a caller's temp root to go, and test:all had none.
		removeOwnedTemp(home);
	}
	strictEqual(existsSync(home), false);
}

const detail = async (api: InstanceType<Modules["api"]["AgentApi"]>, id: string): Promise<{ definitionSha: string; appliedSha: string | null; stale: boolean; staleReason?: string }> =>
	(await api.handle(new Request(`http://fixture.invalid/api/agents/${id}`), true)).json();

/** Leave a persisted native session file where the opened conversation records it, as a real session would. */
function persistSession(t: { store: InstanceType<Modules["store"]["Store"]> }, conv: string): void {
	const path = t.store.getConversation(conv)?.threadId;
	if (!path) throw new TypeError("session_path_missing");
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, '{"type":"session"}\n');
}

const openedFor = (calls: readonly Record<string, unknown>[], conv: string) => calls.filter(c => c.type === "open_session" &&
	typeof c.context === "object" && c.context !== null && "zgw_conv" in c.context && c.context.zgw_conv === conv);

async function reconnect(t: { hub: InstanceType<Modules["hub"]["Hub"]> }, conv: string): Promise<void> {
	await t.hub.onOmoStatus("disconnected");
	await t.hub.onOmoStatus("ready");
	await t.hub.commands(conv);
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	// The entire agent block includes the post-RPC generation, session and rotation checks.
	{ file: "src/hub.ts", anchor: "if (agent) {" },
	{ file: "src/hub.ts", anchor: 'if (error instanceof AgentSessionError) return;', lines: 1 },
	{ file: "src/reply-notifications.ts", anchor: 'applied.seq > this.store.lastSeq(source.conv, "session.rotated")', lines: 2 },
	{ file: "src/reply-notifications.ts", anchor: 'const notification = this.settings().mode === "all-replies"', lines: 1 },
	{ file: "src/transcript.ts", anchor: 'if (type === "agent.applied")', lines: 3 },
	{ file: "src/hub.ts", anchor: "async openAgentSession(convId: string)", lines: 5 },
];

export const MODEL_GUARDS: readonly Guard<Modules>[] = [
	{ name: "model-read-cannot-return-a-retired-session-with-a-reused-native-handle", async run(m) {
		await fixture(m, async t => {
			// Given a pending state response on the source session and a reused native handle.
			const id = t.files.create(definition("model: { provider: provider-b, modelId: model-x }"));
			const conv = t.hub.createConversation("Rotating read", id);
			await t.hub.commands(conv.id);
			const pause = t.rpc.pauseNextState(conv.id);
			const read = t.hub.models(conv.id).then(value => value, error => error);
			try {
				await within(pause.entered, "source state read entered");
				// When retirement and replacement complete before the old state response.
				t.files.save(id, definition());
				await t.hub.rotateSession(conv.id, "manual");
				await t.hub.commands(conv.id);
				pause.release();
				// Then the old response is rejected even though the new RPC handle has the same spelling.
				const outcome = await within(read, "retired state response");
				ok(outcome instanceof Error && outcome.message === "stale_model_state");
				strictEqual((await t.hub.models(conv.id)).source, "global");
			} finally {
				pause.release();
				await within(read, "read cancellation cleanup");
			}
		});
	} },
	{ name: "model-global-change-targets-main-and-proven-global-only", async run(m) {
		await fixture(m, async t => {
			// Given distinct per-session state, including common and same-valued dedicated models.
			const globalId = t.files.create(definition()), global = t.hub.createConversation("Global", globalId);
			await t.hub.commands("main");
			await t.hub.commands(global.id);
			const ownId = t.files.create(definition("model: { provider: provider-b, modelId: model-x }"));
			const own = t.hub.createConversation("Own", ownId);
			await t.hub.commands(own.id);
			const sameId = t.files.create(definition("model: { provider: provider-a, modelId: model-x }"));
			const same = t.hub.createConversation("Same", sameId);
			await t.hub.commands(same.id);
			t.files.saveDefaults("---\nmodel: { provider: provider-b, modelId: model-x }\n---\n");
			const commonId = t.files.create(definition()), common = t.hub.createConversation("Common", commonId);
			await t.hub.commands(common.id);
			t.files.save(ownId, definition());
			t.files.saveDefaults("---\n---\n");
			// When the global model changes after the dedicated definition was cleared.
			await t.hub.setModel("provider-a", "model-y");
			// Then only proven-global sessions receive RPCs, and actual subsequent states agree.
			deepStrictEqual(t.rpc.calls.filter(c => c.name === "zgw.set_model").map(c => c.sessionId).sort(),
				["rpc-main", `rpc-${global.id}`].sort());
			for (const conv of ["main", global.id]) strictEqual(t.rpc.modelState(conv)?.model?.id, "model-y");
			for (const conv of [own.id, same.id, common.id]) strictEqual(t.rpc.modelState(conv)?.model?.id, "model-x");
			const info = await t.hub.models(same.id);
			deepStrictEqual([info.source, info.dedicated?.provider, info.current?.id], ["dedicated", "provider-a", "model-x"]);
		});
	} },
	{ name: "model-rotation-replaces-dedicated-provenance-only-at-new-open", async run(m) {
		await fixture(m, async t => {
			// Given a dedicated session whose definition is cleared while active.
			const id = t.files.create(definition("model: { provider: provider-b, modelId: model-x }"));
			const conv = t.hub.createConversation("Dedicated", id);
			await t.hub.commands(conv.id);
			t.files.save(id, definition());
			// When global changes and then the session rotates.
			await t.hub.setModel("provider-a", "model-y");
			strictEqual(t.rpc.modelState(conv.id)?.model?.provider, "provider-b");
			await t.hub.rotateSession(conv.id, "manual");
			await t.hub.commands(conv.id);
			// Then the replacement alone inherits global.
			const info = await t.hub.models(conv.id);
			deepStrictEqual([info.source, info.dedicated, info.current?.id], ["global", null, "model-y"]);
		});
	} },
	...(["global", "dedicated"] as const).map(origin => ({
		name: `model-reattach-preserves-${origin}-snapshot-after-opposite-definition-edit`,
		async run(m: Modules) {
			await fixture(m, async t => {
				// Given a known applied snapshot and a definition changed to the opposite source.
				const dedicated = "model: { provider: provider-b, modelId: model-x }";
				const id = t.files.create(definition(origin === "dedicated" ? dedicated : ""));
				const conv = t.hub.createConversation("Reconnect", id);
				await t.hub.commands(conv.id);
				t.files.save(id, definition(origin === "global" ? dedicated : ""));
				t.rpc.attach(true);
				// When the native session reattaches without applying the new definition.
				await reconnect(t, conv.id);
				await t.hub.setModel("provider-a", "model-y");
				// Then the session keeps its applied controls while the header follows the edited definition (command21 q1),
				// and a newly designated session no longer follows global changes (N4).
				strictEqual((await t.hub.models(conv.id)).source, origin === "global" ? "dedicated" : "conversation");
				deepStrictEqual([t.rpc.modelState(conv.id)?.model?.provider, t.rpc.modelState(conv.id)?.model?.id],
					[origin === "global" ? "provider-a" : "provider-b", "model-x"]);
			});
		},
	})),
	...(["absent", "mixed", "partial"] as const).map(snapshot => ({
		name: `model-unrecorded-${snapshot}-snapshot-without-a-definition-model-inherits-global`,
		async run(m: Modules) {
			await fixture(m, async t => {
				// Given a retained session whose current values happen to match global.
				const id = t.files.create(definition()), conv = t.hub.createConversation("Unknown", id);
				if (snapshot !== "absent") t.store.appendEvent(conv.id, "agent.applied",
					snapshot === "mixed" ? { model: null, mixed: true } : { model: { provider: "provider-a" } });
				t.rpc.attach(true);
				await t.hub.commands(conv.id);
				// When global changes for a session with no usable applied record and no definition model.
				await t.hub.setModel("provider-a", "model-y");
				// Then it is treated as globally inherited (command21 q3) and follows the change.
				const info = await t.hub.models(conv.id);
				deepStrictEqual([info.source, info.dedicated, info.current?.id], ["global", null, "model-y"]);
				strictEqual(t.rpc.calls.filter(c => c.name === "zgw.set_model" && c.sessionId === `rpc-${conv.id}`).length, 1);
			});
		},
	})),
	{ name: "model-cold-resume-with-a-new-designation-stays-out-of-global-changes", async run(m) {
		await fixture(m, async t => {
			// Given an inheriting session persisted on disk, then a definition edited to designate a model.
			const id = t.files.create(definition()), conv = t.hub.createConversation("Cold resume", id);
			await t.hub.commands(conv.id);
			persistSession(t, conv.id);
			t.files.save(id, definition("model: { provider: provider-b, modelId: model-x }"));
			// When the engine restarts, the file is reopened (not reattached) and global changes.
			await t.hub.onOmoStatus("disconnected");
			await t.hub.onOmoStatus("ready");
			await t.hub.commands(conv.id);
			await t.hub.setModel("provider-a", "model-y");
			// Then the reopened session keeps its file's model until a new session applies the definition,
			// but the new designation takes it out of global changes (N4).
			deepStrictEqual([t.rpc.modelState(conv.id)?.model?.provider, t.rpc.modelState(conv.id)?.model?.id], ["provider-a", "model-x"]);
			strictEqual((await t.hub.models(conv.id)).source, "dedicated");
		});
	} },
	{ name: "model-cold-resume-after-clearing-a-designation-keeps-the-file-model-out-of-global-changes", async run(m) {
		await fixture(m, async t => {
			// Given a dedicated session persisted on disk, then its definition edited to drop the designation.
			const id = t.files.create(definition("model: { provider: provider-b, modelId: model-x }"));
			const conv = t.hub.createConversation("Cold resume cleared", id);
			await t.hub.commands(conv.id);
			persistSession(t, conv.id);
			t.files.save(id, definition());
			// When the engine restarts, the file is reopened (not reattached) and global changes.
			await t.hub.onOmoStatus("disconnected");
			await t.hub.onOmoStatus("ready");
			await t.hub.commands(conv.id);
			await t.hub.setModel("provider-a", "model-y");
			// Then the reopened file keeps its recorded dedicated model until a new session applies the edited definition: the global
			// change does not reach it (the record of the reopened file decides, not the edited definition).
			deepStrictEqual([t.rpc.modelState(conv.id)?.model?.provider, t.rpc.modelState(conv.id)?.model?.id], ["provider-b", "model-x"]);
			strictEqual(t.rpc.calls.filter(c => c.name === "zgw.set_model" && c.sessionId === `rpc-${conv.id}`).length, 0);
		});
	} },
	{ name: "model-unrecorded-snapshot-with-a-definition-model-stays-out-of-global-changes", async run(m) {
		await fixture(m, async t => {
			// Given a retained session without an applied record whose definition now designates a model.
			const id = t.files.create(definition("model: { provider: provider-b, modelId: model-x }"));
			const conv = t.hub.createConversation("Unrecorded designated", id);
			t.rpc.attach(true);
			await t.hub.commands(conv.id);
			// When global changes.
			await t.hub.setModel("provider-a", "model-y");
			// Then the designation locks the header and the session receives no global switch.
			strictEqual((await t.hub.models(conv.id)).source, "dedicated");
			strictEqual(t.rpc.calls.filter(c => c.name === "zgw.set_model" && c.sessionId === `rpc-${conv.id}`).length, 0);
		});
	} },
	{ name: "model-unstarted-read-uses-merged-definition-without-opening-agent", async run(m) {
		await fixture(m, async t => {
			// Given a field-level model override inheriting its provider from defaults.
			t.files.saveDefaults("---\nmodel: { provider: provider-b, modelId: model-x }\n---\n");
			const id = t.files.create(definition("model: { modelId: model-y }"));
			const conv = t.hub.createConversation("Unstarted", id);
			// When only model discovery runs.
			const info = await t.hub.models(conv.id);
			// Then the planned pair is separate from actual state and no agent opens.
			deepStrictEqual([info.source, info.dedicated, info.current, info.pending, info.sessionActive],
				["dedicated", { provider: "provider-b", id: "model-y", name: "model-y" }, null, null, false]);
			strictEqual(t.rpc.calls.filter(c => c.type === "open_session" && typeof c.context === "object" && c.context !== null &&
				"zgw_conv" in c.context && c.context.zgw_conv === conv.id).length, 0);
		});
	} },
	{ name: "model-existing-file-without-a-record-follows-the-definition", async run(m) {
		await fixture(m, async t => {
			// Given an old session file without an applied record and a designating definition.
			const id = t.files.create(definition("model: { provider: provider-b, modelId: model-x }"));
			const conv = t.hub.createConversation("Old file", id);
			const path = join(t.home, "old.jsonl");
			writeFileSync(path, '{"type":"session","id":"old"}\n');
			t.store.setThread(conv.id, path);
			// When discovery observes the unopened persisted session.
			const info = await t.hub.models(conv.id);
			// Then the definition decides: designated stays locked (q4), and without a model it inherits global (q3).
			deepStrictEqual([info.source, info.dedicated?.provider, info.current, info.pending, info.sessionActive],
				["dedicated", "provider-b", null, null, false]);
			t.files.save(id, definition());
			strictEqual((await t.hub.models(conv.id)).source, "global");
			strictEqual(t.rpc.calls.filter(c => c.type === "open_session").length, 1, "main catalog session only");
		});
	} },
	{ name: "model-conversation-change-for-a-plain-or-missing-conversation-is-refused", async run(m) {
		await fixture(m, async t => {
			// Given a plain (non-agent) conversation, which keeps the earlier global behavior.
			const plain = t.hub.createConversation("Plain");
			const mark = t.rpc.calls.length;
			// When a conversation-scoped change targets it or an unknown conversation.
			await rejects(t.hub.setConversationModel(plain.id, "provider-a", "model-y"), /model_change_scope_unsupported/);
			await rejects(t.hub.setConversationModel("invalid-conv", "provider-a", "model-y"), /unknown_conversation/);
			// Then nothing reaches the engine or the saved global model.
			strictEqual(t.rpc.calls.length, mark);
			strictEqual(t.store.getSetting("omo.model"), null);
		});
	} },
	{ name: "model-conversation-options-and-choices-come-only-from-the-engine-catalog", async run(m) {
		await fixture(m, async t => {
			// Given an unstarted undesignated agent.
			const id = t.files.create(definition()), conv = t.hub.createConversation("Catalog", id);
			// When its options are read and a pair outside the engine catalog is chosen.
			const info = await t.hub.models(conv.id);
			await rejects(t.hub.setConversationModel(conv.id, "provider-c", "model-x"), /unknown_model/);
			// Then options are exactly the logged-in catalog and the refused pair is not remembered.
			deepStrictEqual(info.options, MODEL_FIXTURES);
			strictEqual((await t.hub.models(conv.id)).choice, null);
		});
	} },
	{ name: "model-active-state-distinguishes-pending-and-rejected-switch", async run(m) {
		await fixture(m, async t => {
			// Given an active inherited session that defers model changes.
			const id = t.files.create(definition()), conv = t.hub.createConversation("Pending", id);
			await t.hub.commands("main");
			await t.hub.commands(conv.id);
			t.rpc.switchMode(conv.id, "pending");
			// When a successful global PUT is held for this agent.
			await t.hub.setModel("provider-a", "model-y");
			const info = await t.hub.models(conv.id);
			// Then current and pending describe the selected session's real state.
			deepStrictEqual([info.current?.id, info.pending?.id, info.sessionActive], ["model-x", "model-y", true]);
			t.rpc.switchMode("main", "reject");
			await rejects(t.hub.setModel("provider-b", "model-x"), /auth_rejected/);
			strictEqual((await t.hub.models()).current?.id, "model-y", "a rejection is not a rollback");
			t.rpc.failState(conv.id);
			await rejects(t.hub.models(conv.id), /fixture_state_failed/);
		});
	} },
	{ name: "model-invalid-hidden-and-malformed-definition-reads-have-no-agent-rpc", async run(m) {
		await fixture(m, async t => {
			// Given hidden and malformed definitions.
			const id = t.files.create(definition()), conv = t.hub.createConversation("Hidden", id);
			t.store.setConversationHidden(conv.id, true);
			const badId = t.files.create(definition("model: { provider: provider-a }"));
			const bad = t.hub.createConversation("Malformed", badId);
			// When discovering forbidden or invalid conversations.
			await rejects(t.hub.models("invalid-conv"), /unknown_conversation/);
			await rejects(t.hub.models(conv.id), /unknown_conversation/);
			await rejects(t.hub.models(bad.id), /agent_definition_invalid/);
			// Then no definition is executed and nothing is saved.
			strictEqual(t.rpc.calls.filter(c => c.type === "open_session").length, 0);
			strictEqual(t.store.getSetting("omo.model"), null);
		});
	} },
];

/** Command21: operator decisions q1-q3 and audit items I1-I2, watched by the command21 mutation bundle. */
export const CONVERSATION_GUARDS: readonly Guard<Modules>[] = [
	{ name: "model-global-change-during-agent-open-reaches-the-opening-session", async run(m) {
		await fixture(m, async t => {
			// Given main open and an inheriting agent whose startup report is held mid-open.
			await t.hub.commands("main");
			const id = t.files.create(definition()), conv = t.hub.createConversation("Opening", id);
			const pause = t.rpc.pauseNextWarnings();
			const opening = t.hub.commands(conv.id).then(() => null, error => error);
			try {
				await within(pause.entered, "agent startup report requested");
				// When the global model changes before the open settles.
				await t.hub.setModel("provider-a", "model-y");
			} finally {
				pause.release();
			}
			strictEqual(await within(opening, "agent open settles"), null);
			// Then the inheriting session follows the saved global model (I1).
			strictEqual(t.rpc.modelState(conv.id)?.model?.id, "model-y");
		});
	} },
	{ name: "model-conversation-change-during-agent-open-reaches-the-opening-session", async run(m) {
		await fixture(m, async t => {
			// Given main open and an undesignated agent whose open request is still in flight.
			await t.hub.commands("main");
			const id = t.files.create(definition()), conv = t.hub.createConversation("Opening mine", id);
			const chosen = Promise.withResolvers<void>();
			t.rpc.duringOpen(async () => {
				// When the conversation's own choice is saved before the open answers.
				await t.hub.setConversationModel(conv.id, "provider-b", "model-x").then(() => chosen.resolve(), chosen.reject);
				return undefined;
			});
			await t.hub.commands(conv.id);
			await within(chosen.promise, "conversation choice saved during open");
			// Then the session that opened with the old default switches to the choice (I1).
			strictEqual(t.rpc.modelState(conv.id)?.model?.provider, "provider-b");
			strictEqual(t.rpc.modelState("main")?.model?.provider, "provider-a");
		});
	} },
	{ name: "model-restart-restores-recorded-origins-for-unopened-agent-reads", async run(m) {
		await fixture(m, async t => {
			// Given an inheriting agent and a dedicated agent whose definition was cleared while open, both persisted.
			const globalId = t.files.create(definition()), global = t.hub.createConversation("Inherited", globalId);
			const ownId = t.files.create(definition("model: { provider: provider-b, modelId: model-x }"));
			const own = t.hub.createConversation("Own", ownId);
			for (const conv of [global.id, own.id]) {
				await t.hub.commands(conv);
				persistSession(t, conv);
			}
			t.files.save(ownId, definition());
			// A recorded dedicated session whose file is gone reopens as a new file, so its definition decides.
			const goneId = t.files.create(definition("model: { provider: provider-b, modelId: model-x }"));
			const gone = t.hub.createConversation("Gone", goneId);
			await t.hub.commands(gone.id);
			t.files.save(goneId, definition());
			// When the engine restarts and nothing reopens them.
			await t.hub.onOmoStatus("disconnected");
			await t.hub.onOmoStatus("ready");
			const inherited = await t.hub.models(global.id), cleared = await t.hub.models(own.id);
			// Then each read follows its last applied record (I2), without opening either session.
			deepStrictEqual([inherited.source, inherited.sessionActive], ["global", false]);
			deepStrictEqual([cleared.source, cleared.dedicated, cleared.sessionActive], ["conversation", null, false]);
			strictEqual((await t.hub.models(gone.id)).source, "global");
			strictEqual(openedFor(t.rpc.calls, global.id).length + openedFor(t.rpc.calls, own.id).length, 2);
		});
	} },
	{ name: "model-conversation-change-applies-only-to-that-session-and-its-next-open", async run(m) {
		await fixture(m, async t => {
			// Given main and two undesignated agents with open sessions.
			await t.hub.commands("main");
			const aId = t.files.create(definition()), a = t.hub.createConversation("Mine", aId);
			const bId = t.files.create(definition()), b = t.hub.createConversation("Other", bId);
			await t.hub.commands(a.id);
			await t.hub.commands(b.id);
			const mark = t.rpc.calls.length;
			// When only conversation A's header picks provider B's model (q2).
			const info = await t.hub.setConversationModel(a.id, "provider-b", "model-x");
			// Then only A's session switches; the saved global model, main and B stay.
			deepStrictEqual(t.rpc.calls.slice(mark).filter(c => c.name === "zgw.set_model").map(c => c.sessionId), [`rpc-${a.id}`]);
			deepStrictEqual([info.source, info.current?.provider, info.choice?.provider], ["conversation", "provider-b", "provider-b"]);
			strictEqual(t.store.getSetting("omo.model"), null);
			for (const conv of ["main", b.id]) strictEqual(t.rpc.modelState(conv)?.model?.provider, "provider-a");
			// And a later global change, a new session and a restart keep A's own choice.
			await t.hub.setModel("provider-a", "model-y");
			strictEqual(t.rpc.modelState(a.id)?.model?.provider, "provider-b");
			strictEqual(t.rpc.modelState(b.id)?.model?.id, "model-y");
			await t.hub.rotateSession(a.id, "manual");
			await t.hub.commands(a.id);
			const reopened = openedFor(t.rpc.calls, a.id).at(-1);
			deepStrictEqual([reopened?.provider, reopened?.modelId], ["provider-b", "model-x"]);
			await t.hub.setModel("provider-a", "model-x");
			strictEqual(t.rpc.modelState(a.id)?.model?.provider, "provider-b", "a reopened conversation choice is not a global target");
			await t.hub.onOmoStatus("disconnected");
			await t.hub.onOmoStatus("ready");
			const restarted = await t.hub.models(a.id);
			deepStrictEqual([restarted.source, restarted.choice?.provider], ["conversation", "provider-b"]);
		});
	} },
	{ name: "model-conversation-change-is-refused-while-designated-and-allowed-after-clearing", async run(m) {
		await fixture(m, async t => {
			// Given main and an open agent whose definition designates a model.
			await t.hub.commands("main");
			const id = t.files.create(definition("model: { provider: provider-b, modelId: model-x }"));
			const conv = t.hub.createConversation("Designated", id);
			await t.hub.commands(conv.id);
			const mark = t.rpc.calls.length;
			// When its header asks for another model while designated (q1).
			await rejects(t.hub.setConversationModel(conv.id, "provider-a", "model-y"), /model_designated/);
			// Then nothing reaches the engine and no choice is remembered.
			strictEqual(t.rpc.calls.length, mark);
			strictEqual((await t.hub.models(conv.id)).choice, null);
			// When the designation is cleared, the same session becomes conversation-scoped.
			t.files.save(id, definition());
			strictEqual((await t.hub.models(conv.id)).source, "conversation");
			const info = await t.hub.setConversationModel(conv.id, "provider-a", "model-y");
			deepStrictEqual([info.source, info.current?.id], ["conversation", "model-y"]);
			strictEqual(t.rpc.modelState("main")?.model?.id, "model-x");
		});
	} },
];

/** Command25: N1, N2 and N4 fixes, watched by the command21-server mutation bundle. */
export const REOPEN_GUARDS: readonly Guard<Modules>[] = [
	...(["resumed", "attached"] as const).map(reopen => ({
		name: `model-choice-saved-while-unopened-applies-when-the-${reopen}-session-reopens`,
		async run(m: Modules) {
			await fixture(m, async t => {
				// Given an undesignated agent whose session runs the default model (a file on disk, or a retained native session), then a restart.
				const id = t.files.create(definition()), conv = t.hub.createConversation("Reopen choice", id);
				await t.hub.commands(conv.id);
				if (reopen === "resumed") persistSession(t, conv.id);
				else t.rpc.attach(true);
				await t.hub.onOmoStatus("disconnected");
				await t.hub.onOmoStatus("ready");
				// When the header picks a model before anything reopens the session, then the session reopens.
				await t.hub.setConversationModel(conv.id, "provider-b", "model-x");
				await t.hub.commands(conv.id);
				// Then the reopened session runs the choice (N1) and stays out of later global changes.
				strictEqual(t.rpc.modelState(conv.id)?.model?.provider, "provider-b");
				await t.hub.setModel("provider-a", "model-y");
				deepStrictEqual([(await t.hub.models(conv.id)).source, t.rpc.modelState(conv.id)?.model?.provider], ["conversation", "provider-b"]);
			});
		},
	})),
	{ name: "model-choice-saved-after-clearing-a-designation-applies-when-the-session-reopens", async run(m) {
		await fixture(m, async t => {
			// Given a persisted dedicated session whose designation was cleared, then a restart.
			const id = t.files.create(definition("model: { provider: provider-b, modelId: model-x }"));
			const conv = t.hub.createConversation("Cleared choice", id);
			await t.hub.commands(conv.id);
			persistSession(t, conv.id);
			t.files.save(id, definition());
			await t.hub.onOmoStatus("disconnected");
			await t.hub.onOmoStatus("ready");
			// When a choice is saved while unopened and the file reopens.
			await t.hub.setConversationModel(conv.id, "provider-a", "model-y");
			await t.hub.commands(conv.id);
			// Then the choice replaces the recorded dedicated model and global changes still skip it (N1).
			strictEqual(t.rpc.modelState(conv.id)?.model?.id, "model-y");
			await t.hub.setModel("provider-a", "model-x");
			strictEqual(t.rpc.modelState(conv.id)?.model?.id, "model-y");
		});
	} },
	{ name: "model-stale-choice-is-not-applied-when-a-designated-session-reopens", async run(m) {
		await fixture(m, async t => {
			// Given a choice saved while unopened, then a definition that designates a model.
			const id = t.files.create(definition()), conv = t.hub.createConversation("Stale choice", id);
			await t.hub.commands(conv.id);
			persistSession(t, conv.id);
			await t.hub.onOmoStatus("disconnected");
			await t.hub.onOmoStatus("ready");
			await t.hub.setConversationModel(conv.id, "provider-b", "model-x");
			t.files.save(id, definition("model: { provider: provider-a, modelId: model-y }"));
			// When the file reopens and global changes.
			await t.hub.commands(conv.id);
			await t.hub.setModel("provider-a", "model-y");
			// Then the designation wins: no stale choice and no global switch reach the session (q1, N4).
			deepStrictEqual([(await t.hub.models(conv.id)).source, t.rpc.modelState(conv.id)?.model?.provider, t.rpc.modelState(conv.id)?.model?.id],
				["dedicated", "provider-a", "model-x"]);
		});
	} },
	{ name: "model-designation-added-while-open-takes-the-session-out-of-global-changes", async run(m) {
		await fixture(m, async t => {
			// Given main and an open inheriting agent.
			await t.hub.commands("main");
			const id = t.files.create(definition()), conv = t.hub.createConversation("Newly designated", id);
			await t.hub.commands(conv.id);
			// When its definition starts designating a model and then global changes.
			t.files.save(id, definition("model: { provider: provider-b, modelId: model-x }"));
			await t.hub.setModel("provider-a", "model-y");
			// Then the header lock and the session agree: only main follows global (N4).
			deepStrictEqual([(await t.hub.models(conv.id)).source, t.rpc.modelState(conv.id)?.model?.id, t.rpc.modelState("main")?.model?.id],
				["dedicated", "model-x", "model-y"]);
			// And clearing the designation again leaves a session that no longer follows global, so it is conversation-scoped.
			t.files.save(id, definition());
			await t.hub.setModel("provider-b", "model-x");
			deepStrictEqual([(await t.hub.models(conv.id)).source, t.rpc.modelState(conv.id)?.model?.provider], ["conversation", "provider-a"]);
		});
	} },
	{ name: "model-open-session-read-survives-a-broken-definition", async run(m) {
		await fixture(m, async t => {
			// Given an open inheriting agent and an open dedicated agent.
			const plainId = t.files.create(definition()), plain = t.hub.createConversation("Broken plain", plainId);
			const ownId = t.files.create(definition("model: { provider: provider-b, modelId: model-x }"));
			const own = t.hub.createConversation("Broken own", ownId);
			for (const conv of [plain.id, own.id]) await t.hub.commands(conv);
			// When both definitions are broken by a hand edit.
			for (const id of [plainId, ownId]) t.files.save(id, definition("model: { provider: provider-a }"));
			const inherited = await t.hub.models(plain.id), dedicated = await t.hub.models(own.id);
			// Then each read falls back to the live session's origin instead of failing (N2).
			deepStrictEqual([inherited.source, inherited.dedicated, inherited.current?.id, inherited.sessionActive], ["global", null, "model-x", true]);
			deepStrictEqual([dedicated.source, dedicated.dedicated?.provider, dedicated.current?.provider], ["dedicated", "provider-b", "provider-b"]);
		});
	} },
];

export const LEGACY_GUARDS: readonly Guard<Modules>[] = [
	...([false, true] as const).map(failure => ({
		name: `late-definition-report-from-old-generation-cannot-clear-replacement-stale-${failure ? "failure" : "success"}`,
		async run(m: Modules) {
			await fixture(m, async t => {
				// Given A's warning RPC is outstanding when the transport generation changes.
				const a = definition("model: { provider: fake, modelId: fake-1 }\nthinking: low");
				const id = t.files.create(a), conv = t.hub.createConversation("Coach", id);
				const sha = (await detail(t.api, id)).definitionSha;
				t.rpc.duringOpen(() => sha);
				t.rpc.rejectWarnings(failure);
				const pause = t.rpc.pauseNextWarnings();
				const old = t.hub.commands(conv.id).then(() => null, error => error);
				try {
					await within(pause.entered, "old definition report requested");
					await t.hub.onOmoStatus("disconnected");
					await t.hub.onOmoStatus("ready");
					t.rpc.rejectWarnings(false);
					t.files.save(id, a.replace("thinking: low", "thinking: high"));
					// B opens with high thinking, then the extension reads saved A with low thinking.
					t.rpc.duringOpen(() => { t.files.save(id, a); return sha; });
					await t.hub.commands(conv.id);
					const replacement = t.store.lastSeq(conv.id, "agent.applied");
					const before = await detail(t.api, id);
					deepStrictEqual([before.stale, before.staleReason], [true, "unknown"]);
					const opens = t.rpc.calls.filter(call => call.type === "open_session");
					deepStrictEqual(opens.map(call => call.thinkingLevel), ["low", "high"]);
					const reports = t.rpc.calls.filter(call => call.name === "zgw.agent_warnings");
					strictEqual(reports[0]?.sessionId, reports[1]?.sessionId, "the native handle is deliberately reused across generations");
					// When A's obsolete success or rejection settles after the replacement report.
					pause.release();
					const outcome = await within(old, "obsolete definition report settled");
					// Then the replacement stays mixed; the old request cannot record or use the retired handle.
					const after = await detail(t.api, id);
					deepStrictEqual([after.appliedSha, after.stale, after.staleReason], [before.appliedSha, before.stale, before.staleReason]);
					strictEqual(t.store.lastSeq(conv.id, "agent.applied"), replacement);
					ok(outcome instanceof Error && outcome.message === "stale_open_session");
					strictEqual(t.rpc.calls.filter(call => call.type === "get_commands").length, 1);
				} finally {
					pause.release();
					await within(old, "old definition report cleanup");
				}
			});
		},
	})),
	...(["closed", "rotated", "rotation-record"] as const).map(boundary => ({
		name: `late-definition-report-is-dropped-after-${boundary}-without-generation-change`,
		async run(m: Modules) {
			await fixture(m, async t => {
				// Given an in-flight report whose runtime generation remains connected.
				const id = t.files.create(definition("thinking: low")), conv = t.hub.createConversation("Coach", id);
				t.rpc.duringOpen(async () => (await detail(t.api, id)).definitionSha);
				t.rpc.startupWarnings([{ code: "memory_over_cap", message: "OLD_WARNING_FIXTURE" }]);
				const pause = t.rpc.pauseNextWarnings();
				const old = t.hub.commands(conv.id).then(() => null, error => error);
				try {
					await within(pause.entered, "report requested before retirement");
					if (boundary === "closed") {
						await t.hub.onEvent({ type: "session_closed", sessionId: `rpc-${conv.id}` });
						strictEqual(t.hub.hasSession(conv.id), false);
					} else if (boundary === "rotated") {
						// Automatic retirement can interrupt an opening session; manual rotation is held.
						for (const requestId of ["late-report-1", "late-report-2"]) {
							await t.hub.onEvent({ type: "compaction_end", sessionId: `rpc-${conv.id}`, requestId,
								accepted: false, failure: { kind: "quota" } });
						}
						await t.rpc.wait("close_session");
						ok(t.store.lastSeq(conv.id, "session.rotated") > 0);
					} else {
						// Isolate the durable epoch guard even if the runtime handle is unchanged/reused.
						t.store.appendEvent(conv.id, "session.rotated", { reason: "manual" });
						strictEqual(t.hub.hasSession(conv.id), true);
					}
					const before = await detail(t.api, id);
					const mark = t.store.recentEvents(conv.id, 1).at(-1)?.seq ?? 0;
					// When the old report resolves after the lifecycle boundary.
					pause.release();
					const outcome = await within(old, "retired report settled");
					// Then no old snapshot, startup notice, or command crosses that boundary.
					const after = await detail(t.api, id);
					deepStrictEqual([after.appliedSha, after.stale, after.staleReason], [before.appliedSha, before.stale, before.staleReason]);
					deepStrictEqual(t.store.eventsAfter(conv.id, mark), []);
					ok(outcome instanceof Error && outcome.message === "stale_open_session");
					strictEqual(t.rpc.calls.filter(call => call.type === "get_commands").length, 0);
				} finally {
					pause.release();
					await within(old, "retired report cleanup");
				}
			});
		},
	})),
	...(["model", "thinking"] as const).map(change => ({
		name: `stale-3-${change}-save-during-open-cannot-claim-one-definition`,
		async run(m: Modules) {
			await fixture(m, async t => {
				// Given A supplies native creation controls, while the fake engine saves B during open_session.
				const a = definition("model: { provider: fake, modelId: fake-1 }\nthinking: low");
				const b = definition(`model: { provider: fake, modelId: ${change === "model" ? "fake-2" : "fake-1"} }\nthinking: ${change === "thinking" ? "high" : "low"}`);
				const id = t.files.create(a);
				const conv = t.hub.createConversation("Coach", id);
				t.rpc.duringOpen(async () => {
					t.files.save(id, b);
					return (await detail(t.api, id)).definitionSha;
				});
				// When the same open reads extension state after the save.
				await t.hub.commands(conv.id);
				// Then the RPC still has A's controls, but the combined session is unknown, never B.
				const open = t.rpc.calls.find(call => call.type === "open_session");
				strictEqual(open?.modelId, "fake-1");
				strictEqual(open?.thinkingLevel, "low");
				const applied = t.store.getEvent(t.store.lastSeq(conv.id, "agent.applied"))?.data;
				ok(typeof applied === "object" && applied !== null && "sha" in applied && "mixed" in applied);
				deepStrictEqual([applied.sha, applied.mixed], [null, true]);
				const state = await detail(t.api, id);
				deepStrictEqual([state.stale, state.staleReason, state.appliedSha], [true, "unknown", null]);
			});
		},
	})),
	{ name: "stale-4-5-new-conversation-and-unrecorded-live-attachment", async run(m) {
		await fixture(m, async t => {
			// Given no applied event, including an old event before the last rotation.
			const id = t.files.create(definition());
			const conv = t.hub.createConversation("Coach", id);
			t.store.appendEvent(conv.id, "agent.applied", { sha: "retired" });
			t.store.appendEvent(conv.id, "session.rotated", {});
			strictEqual((await detail(t.api, id)).stale, false);
			t.rpc.attach(true);
			t.rpc.duringOpen(async () => (await detail(t.api, id)).definitionSha);
			// When a live native session attaches without an applied record in this generation.
			await t.hub.commands(conv.id);
			// Then no new applied event is invented, and the live session is conservatively stale.
			const state = await detail(t.api, id);
			deepStrictEqual([state.stale, state.staleReason, state.appliedSha], [true, "unknown", null]);
			strictEqual(t.store.eventsAfter(conv.id, t.store.lastSeq(conv.id, "session.rotated")).some(e => e.type === "agent.applied"), false);
			t.files.save(id, definition("thinking: high"));
			strictEqual((await detail(t.api, id)).stale, true);
		});
	} },
	...([true, false] as const).flatMap(known => (["failure", "missing"] as const).map(response => ({
		name: `stale-6-7-reattach-${response}-keeps-${known ? "known" : "unknown"}-applied-record`,
		async run(m: Modules) {
			await fixture(m, async t => {
				// Given a running A or an unrecorded retained session, then a saved B.
				const id = t.files.create(definition("thinking: low"));
				const conv = t.hub.createConversation("Coach", id);
				if (known) await t.hub.commands(conv.id);
				const seq = t.store.lastSeq(conv.id, "agent.applied");
				t.files.save(id, definition("thinking: high"));
				t.rpc.attach(true);
				t.rpc.rejectWarnings(response === "failure");
				// When the extension cannot report its applied SHA.
				await reconnect(t, conv.id);
				// Then the previous record is untouched; commands still work.
				strictEqual(t.store.lastSeq(conv.id, "agent.applied"), seq);
				const state = await detail(t.api, id);
				strictEqual(state.stale, true);
				if (!known) deepStrictEqual([state.appliedSha, state.staleReason], [null, "unknown"]);
				ok(t.rpc.calls.some(call => call.type === "get_commands"));
			});
		},
	}))),
	{ name: "stale-8-fresh-open-with-rpc-failure-keeps-legacy-fallback", async run(m) {
		await fixture(m, async t => {
			// Given a new file and an old extension with no working warning RPC.
			const id = t.files.create(definition("model: { provider: fake, modelId: fake-1 }\nthinking: low"));
			const conv = t.hub.createConversation("Coach", id);
			t.rpc.rejectWarnings();
			// When opening, then the open-time definition remains the compatibility snapshot.
			await t.hub.commands(conv.id);
			const state = await detail(t.api, id);
			deepStrictEqual([state.appliedSha, state.stale], [state.definitionSha, false]);
		});
	} },
	{ name: "stale-9-reattach-same-sha-is-idempotent-and-different-sha-is-mixed", async run(m) {
		await fixture(m, async t => {
			const id = t.files.create(definition());
			const conv = t.hub.createConversation("Coach", id);
			t.rpc.duringOpen(async () => (await detail(t.api, id)).definitionSha);
			await t.hub.commands(conv.id);
			const before = t.store.lastSeq(conv.id, "agent.applied");
			t.rpc.attach(true);
			await reconnect(t, conv.id);
			strictEqual(t.store.lastSeq(conv.id, "agent.applied"), before);
			t.files.save(id, definition("thinking: high"));
			// When an attached extension reports a different definition.
			await reconnect(t, conv.id);
			// Then its original controls are unknown, so do not stamp the new SHA.
			const state = await detail(t.api, id);
			deepStrictEqual([state.stale, state.staleReason, state.appliedSha], [true, "unknown", null]);
			ok(t.store.lastSeq(conv.id, "agent.applied") > before);
			const applied = t.store.getEvent(t.store.lastSeq(conv.id, "agent.applied"))?.data;
			ok(typeof applied === "object" && applied !== null && "mixed" in applied);
			strictEqual(applied.mixed, true);
		});
	} },
	{ name: "reattach-mixed-snapshot-preserves-the-live-notification-policy", async run(m) {
		await fixture(m, async t => {
			for (const notify of [false, true]) {
				// Given a live policy opposite to the later saved definition.
				const id = t.files.create(definition(`notify: ${notify}`));
				const conv = t.hub.createConversation("Coach", id);
				t.rpc.attach(false);
				t.rpc.duringOpen(async () => (await detail(t.api, id)).definitionSha);
				await t.hub.commands(conv.id);
				t.files.save(id, definition(`notify: ${!notify}`));
				t.rpc.attach(true);
				// When a mismatching extension SHA is reported on attach.
				await reconnect(t, conv.id);
				// Then both the mixed marker and the original notification snapshot survive.
				const applied = t.store.getEvent(t.store.lastSeq(conv.id, "agent.applied"))?.data;
				ok(typeof applied === "object" && applied !== null && "notify" in applied && "mixed" in applied);
				deepStrictEqual([applied.notify, applied.mixed], [notify, true]);
			}
		});
	} },
	{ name: "reattach-reads-applied-sha-without-replaying-startup-warnings", async run(m) {
		await fixture(m, async t => {
			const id = t.files.create(definition()), conv = t.hub.createConversation("Coach", id);
			t.rpc.startupWarnings([{ code: "memory_over_cap", message: "WARNING_FIXTURE" }]);
			t.rpc.duringOpen(async () => (await detail(t.api, id)).definitionSha);
			await t.hub.commands(conv.id);
			strictEqual(t.events.filter(event => event.type === "notice").length, 1);
			t.rpc.attach(true);
			await reconnect(t, conv.id);
			strictEqual(t.rpc.calls.filter(call => call.name === "zgw.agent_warnings").length, 2);
			strictEqual(t.events.filter(event => event.type === "notice").length, 1);
		});
	} },
	...(["model", "thinking", "body", "same", "legacy", "malformed", "absent", "rpc-failure", "rpc-missing"] as const).map(change => ({
		name: `stale-11-12-resumed-session-compares-stored-controls-${change}`,
		async run(m: Modules) {
			await fixture(m, async t => {
				// Given a persisted A, with a known snapshot, an old-format record, or no current record.
				const a = definition("model: { provider: fake, modelId: fake-1 }\nthinking: low");
				const id = t.files.create(a);
				const conv = t.hub.createConversation("Coach", id);
				t.rpc.duringOpen(async () => (await detail(t.api, id)).definitionSha);
				await t.hub.commands(conv.id);
				const old = await detail(t.api, id);
				if (change === "legacy") t.store.appendEvent(conv.id, "agent.applied", { sha: old.definitionSha });
				if (change === "malformed") t.store.appendEvent(conv.id, "agent.applied", "invalid-fixture");
				if (change === "absent") t.store.appendEvent(conv.id, "session.rotated", {});
				const before = t.store.lastSeq(conv.id, "agent.applied");
				mkdirSync(join(t.home, "sessions"), { recursive: true });
				const sessionPath = t.store.getConversation(conv.id)?.threadId;
				ok(sessionPath);
				writeFileSync(sessionPath, JSON.stringify({ type: "session", id: "persisted-fixture" }) + "\n");
				if (change !== "same") t.files.save(id, change === "model"
					? definition("model: { provider: fake, modelId: fake-2 }\nthinking: low")
					: change === "thinking" ? definition("model: { provider: fake, modelId: fake-1 }\nthinking: high")
					: a + "\nBODY_B");
				if (change === "rpc-failure") t.rpc.rejectWarnings();
				if (change === "rpc-missing") t.rpc.duringOpen(() => undefined);
				// When a cold open resumes the same existing file, attached is false.
				await reconnect(t, conv.id);
				// Then only unchanged controls prove that the entire resumed session uses B.
				const state = await detail(t.api, id);
				const last = t.store.getEvent(t.store.lastSeq(conv.id, "agent.applied"))?.data;
				if (change === "body") {
					deepStrictEqual([state.stale, state.appliedSha], [false, state.definitionSha]);
					ok(typeof last === "object" && last !== null && "model" in last && "thinking" in last);
					deepStrictEqual([last.model, last.thinking], [{ provider: "fake", modelId: "fake-1" }, "low"]);
				} else if (change === "same" || change.startsWith("rpc-")) {
					strictEqual(t.store.lastSeq(conv.id, "agent.applied"), before);
					strictEqual(state.stale, change !== "same");
				} else {
					deepStrictEqual([state.stale, state.staleReason, state.appliedSha], [true, "unknown", null]);
					ok(typeof last === "object" && last !== null && "mixed" in last);
					strictEqual(last.mixed, true);
				}
			});
		},
	})),
	{ name: "stale-13-new-file-records-matching-extension-sha-and-controls", async run(m) {
		await fixture(m, async t => {
			const id = t.files.create(definition("model: { provider: fake, modelId: fake-2 }\nthinking: high"));
			const conv = t.hub.createConversation("Coach", id);
			t.rpc.duringOpen(async () => (await detail(t.api, id)).definitionSha);
			// When a never-created session opens with a matching extension snapshot.
			await t.hub.commands(conv.id);
			// Then its SHA and both controls are persisted for later resume decisions.
			const state = await detail(t.api, id);
			const data = t.store.getEvent(t.store.lastSeq(conv.id, "agent.applied"))?.data;
			ok(typeof data === "object" && data !== null && "model" in data && "thinking" in data && "sha" in data);
			deepStrictEqual([data.sha, data.model, data.thinking], [state.definitionSha, { provider: "fake", modelId: "fake-2" }, "high"]);
			strictEqual(state.stale, false);
		});
	} },
	...(["before-extension-read", "after-extension-read"] as const).map(timing => ({
		name: `resumed-definition-save-${timing}-uses-the-matching-snapshot`,
		async run(m: Modules) {
			await fixture(m, async t => {
				// Given a persisted session A; B changes only its body.
				const a = definition("model: { provider: fake, modelId: fake-1 }\nthinking: low");
				const id = t.files.create(a), conv = t.hub.createConversation("Coach", id);
				t.rpc.duringOpen(async () => (await detail(t.api, id)).definitionSha);
				await t.hub.commands(conv.id);
				mkdirSync(join(t.home, "sessions"), { recursive: true });
				const path = t.store.getConversation(conv.id)?.threadId;
				ok(path);
				writeFileSync(path, JSON.stringify({ type: "session", id: "persisted-fixture" }) + "\n");
				if (timing === "after-extension-read") t.files.save(id, a + "\nBODY_B");
				let extensionSha = "";
				t.rpc.duringOpen(async () => {
					if (timing === "before-extension-read") t.files.save(id, a + "\nBODY_B");
					extensionSha = (await detail(t.api, id)).definitionSha;
					if (timing === "after-extension-read") t.files.save(id, a.replace("fake-1", "fake-2") + "\nBODY_C");
					return extensionSha;
				});
				// When a save occurs before or after the extension's actual read during cold resume.
				await reconnect(t, conv.id);
				// Then B is proven against A's controls, never mistaken for a later C.
				const state = await detail(t.api, id);
				deepStrictEqual([state.appliedSha, state.stale, state.staleReason],
					[extensionSha, timing === "after-extension-read", undefined]);
			});
		},
	})),
	{ name: "merged-definition-controls-native-open-and-applied-transcript", async run(m) {
		await fixture(m, async t => {
			// Given package fallback differs from defaults and agent overrides.
			t.store.setSetting("omo.model", JSON.stringify({ provider: "fallback", modelId: "fallback-1" }));
			t.files.saveDefaults("---\nmodel: { provider: fake, modelId: fake-1 }\nthinking: low\n---\n");
			const id = t.files.create(definition("model: { modelId: fake-2 }\nthinking: high"));
			const conv = t.hub.createConversation("Coach", id);
			const before = await detail(t.api, id);
			// When the first message opens a session.
			await t.hub.sendText(conv.id, "INPUT_FIXTURE", source, "owner");
			// Then the actual RPC frame carries the merged configuration and its applied SHA.
			const opened = t.rpc.calls.find(call => call.type === "open_session");
			deepStrictEqual(opened?.context, { zgw_conv: conv.id, zgw_role: "agent", zgw_agent: id, zgw_memory_root: join(t.files.root, id, "memory") });
			strictEqual(opened?.cwd, join(t.files.root, id, "knowledge"));
			strictEqual(opened?.provider, "fake");
			strictEqual(opened?.modelId, "fake-2");
			strictEqual(opened?.thinkingLevel, "high");
			strictEqual(opened?.kind, "interactive");
			const applied = t.store.getEvent(t.store.lastSeq(conv.id, "agent.applied"));
			ok(applied);
			ok(typeof applied.data === "object" && applied.data !== null && "sha" in applied.data && "at" in applied.data);
			strictEqual(applied.data.sha, before.definitionSha);
			ok(Number.isFinite(Date.parse(String(applied.data.at))));
			const folder = join(t.home, "transcripts", conv.id);
			const records = readdirSync(folder).flatMap(file => readFileSync(join(folder, file), "utf8").trim().split("\n").map(line => JSON.parse(line)));
			const record = records.find(row => row.event === "agent.applied");
			deepStrictEqual(JSON.parse(record.text), { sha: applied.data.sha, at: applied.data.at });
			strictEqual(record.session, opened?.sessionPath);
			strictEqual((await detail(t.api, id)).stale, false);
		});
	} },
	{ name: "absent-model-and-thinking-preserve-main-fallback", async run(m) {
		await fixture(m, async t => {
			// Given the existing saved model, and an agent with no override.
			t.store.setSetting("omo.model", JSON.stringify({ provider: "fake", modelId: "fake-1" }));
			const id = t.files.create(definition("model: {}"));
			const conv = t.hub.createConversation("Coach", id);
			// When both sessions open.
			await t.hub.commands(conv.id);
			await t.hub.commands("main");
			// Then fallback applies to both and only the agent has an applied event.
			const opens = t.rpc.calls.filter(call => call.type === "open_session");
			for (const open of opens) {
				strictEqual(open.provider, "fake");
				strictEqual(open.modelId, "fake-1");
				strictEqual("thinkingLevel" in open, false);
			}
			deepStrictEqual(opens[1]?.context, { zgw_conv: "main", zgw_role: "main" });
			strictEqual(opens[1]?.cwd, join(t.home, "work"));
			strictEqual(t.store.lastSeq("main", "agent.applied"), 0);
		});
	} },
	{ name: "broken-definition-refuses-open-and-broadcasts-one-durable-error", async run(m) {
		await fixture(m, async t => {
			// Given invalid files, including model objects the general registry leaves incomplete.
			for (const invalid of ["broken", definition("tools: { bash: true }"),
				definition("model: { provider: fake }"), definition("model: { provider: '', modelId: fake-1 }")]) {
				const id = t.files.create(definition());
				const conv = t.hub.createConversation("Coach", id);
				writeFileSync(join(t.files.root, id, "agent.md"), invalid);
				// When sending input, then fail before any RPC open and persist the web error.
				await t.hub.sendText(conv.id, "INPUT_FIXTURE", source, "owner");
				const errors = t.events.filter(event => event.conv === conv.id && event.type === "error");
				strictEqual(errors.length, 1, `definition fixture ${JSON.stringify(invalid)}`);
				deepStrictEqual(errors[0]?.data, { kind: "agent-definition", message: "agent_definition_invalid" });
				strictEqual(t.store.lastSeq(conv.id, "error"), errors[0]?.seq);
				strictEqual(t.store.lastSeq(conv.id, "agent.applied"), 0);
			}
			strictEqual(t.rpc.calls.filter(call => call.type === "open_session").length, 0);
		});
	} },
	{ name: "missing-definition-on-recovery-never-falls-back-to-main", async run(m) {
		await fixture(m, async t => {
			// Given an accepted native user input and a definition deleted during disconnection.
			const id = t.files.create(definition());
			const conv = t.hub.createConversation("Coach", id);
			await t.hub.sendText(conv.id, "INPUT_FIXTURE", source, "owner");
			const prompt = t.rpc.calls.find(call => call.type === "prompt");
			t.hub.onEvent({ type: "message_end", sessionId: `rpc-${conv.id}`, message: { role: "user", content: prompt?.message, clientInputId: prompt?.clientInputId } });
			ok(t.store.mainTurn(conv.id));
			strictEqual(t.store.pendingMainUsers(conv.id).length, 0);
			await t.hub.onOmoStatus("disconnected");
			unlinkSync(join(t.files.root, id, "agent.md"));
			const mark = t.events.length;
			// When reconnect recovery tries the saved session path.
			await t.hub.onOmoStatus("ready");
			// Then no second open occurs and the conversation gets a persisted error.
			strictEqual(t.rpc.calls.filter(call => call.type === "open_session").length, 1);
			strictEqual(t.events.slice(mark).filter(event => event.conv === conv.id && event.type === "error").length, 1);
			strictEqual(t.store.pendingMainUsers(conv.id).length, 0);
		});
	} },
	{ name: "live-edit-and-reattach-preserve-applied-sha-without-model-switch", async run(m) {
		await fixture(m, async t => {
			// Given an open session whose definition is edited.
			const id = t.files.create(definition("model: { provider: fake, modelId: fake-1 }"));
			const conv = t.hub.createConversation("Coach", id);
			await t.hub.commands(conv.id);
			const seq = t.store.lastSeq(conv.id, "agent.applied");
			t.files.save(id, definition("model: { provider: fake, modelId: fake-2 }"));
			// When reading the live session and attaching to it after reconnect.
			await t.hub.commands(conv.id);
			strictEqual(t.rpc.calls.filter(call => call.type === "open_session").length, 1);
			await t.hub.onOmoStatus("disconnected");
			t.rpc.attach(true);
			await t.hub.onOmoStatus("ready");
			await t.hub.commands(conv.id);
			// Then edits remain stale; no applied event or model-change request claims otherwise.
			strictEqual(t.store.lastSeq(conv.id, "agent.applied"), seq);
			strictEqual((await detail(t.api, id)).stale, true);
			strictEqual(t.rpc.calls.some(call => call.type === "extension_request" && call.name === "zgw.set_model"), false);
		});
	} },
	{ name: "rotation-applies-latest-defaults-on-the-next-session", async run(m) {
		await fixture(m, async t => {
			// Given an idle session and changed defaults.
			const id = t.files.create(definition());
			const conv = t.hub.createConversation("Coach", id);
			await t.hub.commands(conv.id);
			t.files.saveDefaults("---\nmodel: { provider: fake, modelId: fake-2 }\nnotify: true\n---\n");
			strictEqual((await detail(t.api, id)).stale, true);
			// When rotating and then opening the replacement.
			await t.hub.rotateSession(conv.id, "manual");
			await t.hub.commands(conv.id);
			// Then two real opens carry different paths and the latest applied SHA clears stale.
			const opens = t.rpc.calls.filter(call => call.type === "open_session");
			strictEqual(opens.length, 2);
			ok(opens[0]?.sessionPath !== opens[1]?.sessionPath);
			strictEqual(opens[1]?.modelId, "fake-2");
			strictEqual((await detail(t.api, id)).stale, false);
			strictEqual(t.store.eventsAfter(conv.id, 0).filter(event => event.type === "agent.applied").length, 2);
		});
	} },
	{ name: "notifications-default-off-and-live-definition-edits-do-not-backfill", async run(m) {
		await fixture(m, async t => {
			// Given all-replies mode and a default-off agent.
			const id = t.files.create(definition());
			const conv = t.hub.createConversation("Coach", id);
			t.replies.setMode("all-replies");
			await t.hub.commands(conv.id);
			const sessionPath = t.store.getConversation(conv.id)?.threadId ?? "";
			const observe = (entryId: string) => t.replies.observe({ conv: conv.id, sessionPath, title: "Coach" }, [answer(entryId)], t.replies.revision());
			// When replies arrive before and after an edit, but before a new session.
			observe("old");
			t.files.save(id, definition("notify: true"));
			observe("edited");
			strictEqual(t.sent.length, 0);
			await t.hub.rotateSession(conv.id, "manual");
			await t.hub.commands(conv.id);
			const fresh = t.store.getConversation(conv.id)?.threadId ?? "";
			t.replies.observe({ conv: conv.id, sessionPath: fresh, title: "Coach" }, [answer("new")], t.replies.revision());
			// Then only the explicitly enabled new session delivers.
			strictEqual(t.sent.length, 1);
			strictEqual(t.sent[0]?.conv, conv.id);
		});
	} },
	{ name: "unapplied-or-pre-rotation-policy-never-enables-agent-notifications", async run(m) {
		await fixture(m, async t => {
			// Given an agent with no applied session policy.
			const conv = t.hub.createConversation("Coach", t.files.create(definition("notify: true")));
			t.replies.setMode("all-replies");
			const observe = (id: string) => t.replies.observe({ conv: conv.id, sessionPath: "/fixture/session.jsonl", title: "Coach" }, [answer(id)], t.replies.revision());
			// When absent, malformed, false and retired policies are observed.
			observe("absent");
			for (const notify of [undefined, false, "true"]) {
				t.store.appendEvent(conv.id, "agent.applied", { sha: "fixture", at: "2026-10-30T00:00:00.000Z", notify });
				observe(String(notify));
			}
			t.store.appendEvent(conv.id, "agent.applied", { notify: true });
			t.store.appendEvent(conv.id, "session.rotated", {});
			observe("retired");
			// Then agent replies stay off, while main still follows the global mode.
			strictEqual(t.sent.length, 0);
			t.replies.observe({ conv: "main", sessionPath: "/fixture/main.jsonl", title: "Main" }, [answer("main")], t.replies.revision());
			strictEqual(t.sent.length, 1);
			strictEqual(t.sent[0]?.conv, "main");
		});
	} },
	{ name: "failed-native-open-never-records-definition-as-applied", async run(m) {
		await fixture(m, async t => {
			// Given valid files but an engine refusing the open.
			const conv = t.hub.createConversation("Coach", t.files.create(definition()));
			t.rpc.rejectOpen();
			// When opening, then the native error propagates without an applied event.
			await rejects(t.hub.commands(conv.id), /fixture_open_failed/);
			strictEqual(t.store.lastSeq(conv.id, "agent.applied"), 0);
		});
	} },
	{ name: "open:true 회전 뒤 에이전트 세션 열기", async run(m) {
		await fixture(m, async t => {
			// Given an open agent session whose definition was edited after it opened.
			const id = t.files.create(definition("thinking: low"));
			const conv = t.hub.createConversation("Coach", id);
			await t.hub.commands(conv.id);
			t.files.save(id, definition("thinking: high"));
			const saved = await detail(t.api, id);
			strictEqual(saved.stale, true);
			const opens = () => t.rpc.calls.filter(call => call.type === "open_session");
			const prompts = () => t.rpc.calls.filter(call => call.type === "prompt").length;
			// When main asks first, then the agent rotates and asks for its next session at once.
			strictEqual(await t.hub.openAgentSession("main"), false);
			strictEqual(opens().length, 1, "main is never opened by an open request");
			await t.hub.rotateSession(conv.id, "manual");
			strictEqual(await t.hub.openAgentSession(conv.id), true);
			// Then exactly one new native open carries the edit, with no user message, and stale clears.
			strictEqual(opens().length, 2);
			strictEqual(opens()[1]?.thinkingLevel, "high");
			strictEqual(prompts(), 0);
			const applied = t.store.eventsAfter(conv.id, t.store.lastSeq(conv.id, "session.rotated")).filter(event => event.type === "agent.applied");
			strictEqual(applied.length, 1);
			strictEqual((applied[0]?.data as { sha?: unknown }).sha, saved.definitionSha);
			deepStrictEqual([(await detail(t.api, id)).stale, (await detail(t.api, id)).appliedSha], [false, saved.definitionSha]);
			// And a refused open after another rotation propagates without recording anything applied.
			t.rpc.rejectOpen();
			await t.hub.rotateSession(conv.id, "manual");
			await rejects(t.hub.openAgentSession(conv.id), /fixture_open_failed/);
			strictEqual(t.store.eventsAfter(conv.id, t.store.lastSeq(conv.id, "session.rotated")).some(event => event.type === "agent.applied"), false);
		});
	} },
];

/** Command27 (operator decision N5, option 가): delete removes the choice, and "follow global" drops it. */
export const FOLLOW_GLOBAL_GUARDS: readonly Guard<Modules>[] = [
	{ name: "model-conversation-choice-is-removed-when-the-agent-conversation-is-deleted", async run(m) {
		await fixture(m, async t => {
			// Given an agent conversation with its own saved model and a neighbour with one too.
			const id = t.files.create(definition()), conv = t.hub.createConversation("Deleted", id);
			const otherId = t.files.create(definition()), other = t.hub.createConversation("Kept", otherId);
			for (const target of [conv.id, other.id]) await t.hub.setConversationModel(target, "provider-b", "model-x");
			// When the first conversation is deleted.
			await t.hub.deleteAgentConversation(conv.id, () => "trash-entry");
			// Then only its stored choice is gone from storage (a restart reads the same store).
			deepStrictEqual([t.store.getSetting(`omo.model.conversation:${conv.id}`), (await t.hub.models(other.id)).choice?.provider],
				[null, "provider-b"]);
		});
	} },
	{ name: "model-follow-global-reverts-an-open-conversation-and-survives-restart", async run(m) {
		await fixture(m, async t => {
			// Given a saved global model and an open agent on its own choice.
			await t.hub.setModel("provider-a", "model-y");
			const id = t.files.create(definition()), conv = t.hub.createConversation("Revert", id);
			await t.hub.commands(conv.id);
			await t.hub.setConversationModel(conv.id, "provider-b", "model-x");
			// When the header picks "follow global".
			const info = await t.hub.clearConversationModel(conv.id);
			// Then the open session switches to global at once and follows later global changes.
			deepStrictEqual([info.source, info.choice, info.current?.id], ["global", null, "model-y"]);
			await t.hub.setModel("provider-b", "model-x");
			strictEqual(t.rpc.modelState(conv.id)?.model?.provider, "provider-b");
			// And a restart still reads it as global with no saved choice.
			await t.hub.onOmoStatus("disconnected");
			await t.hub.onOmoStatus("ready");
			const restarted = await t.hub.models(conv.id);
			deepStrictEqual([restarted.source, restarted.choice, t.store.getSetting(`omo.model.conversation:${conv.id}`)], ["global", null, null]);
		});
	} },
	{ name: "model-follow-global-while-unopened-applies-the-global-model-once-when-the-session-reopens", async run(m) {
		await fixture(m, async t => {
			// Given a persisted agent session left on its own choice, then a restart.
			await t.hub.setModel("provider-a", "model-y");
			const id = t.files.create(definition()), conv = t.hub.createConversation("Revert closed", id);
			await t.hub.commands(conv.id);
			await t.hub.setConversationModel(conv.id, "provider-b", "model-x");
			persistSession(t, conv.id);
			await t.hub.onOmoStatus("disconnected");
			await t.hub.onOmoStatus("ready");
			// When "follow global" is picked before the file reopens.
			await t.hub.clearConversationModel(conv.id);
			await t.hub.commands(conv.id);
			// Then the reopened session runs the global model once (F1), the revert marker is used up,
			// and the session follows the next global change.
			const reopened = await t.hub.models(conv.id);
			deepStrictEqual([reopened.source, reopened.choice, t.rpc.modelState(conv.id)?.model?.provider, t.rpc.modelState(conv.id)?.model?.id],
				["global", null, "provider-a", "model-y"]);
			strictEqual(t.store.getSetting(`omo.model.followGlobal:${conv.id}`), null);
			await t.hub.setModel("provider-a", "model-x");
			deepStrictEqual([t.rpc.modelState(conv.id)?.model?.provider, t.rpc.modelState(conv.id)?.model?.id], ["provider-a", "model-x"]);
		});
	} },
	{ name: "model-follow-global-while-unopened-survives-a-restart-and-reads-as-global", async run(m) {
		await fixture(m, async t => {
			// Given a persisted dedicated session whose designation was cleared and then got its own choice, after a restart.
			await t.hub.setModel("provider-a", "model-y");
			const id = t.files.create(definition("model: { provider: provider-b, modelId: model-x }"));
			const conv = t.hub.createConversation("Revert recorded", id);
			await t.hub.commands(conv.id);
			persistSession(t, conv.id);
			t.files.save(id, definition());
			await t.hub.onOmoStatus("disconnected");
			await t.hub.onOmoStatus("ready");
			await t.hub.setConversationModel(conv.id, "provider-a", "model-x");
			// When "follow global" is picked while closed and the gateway restarts before the file reopens.
			await t.hub.clearConversationModel(conv.id);
			await t.hub.onOmoStatus("disconnected");
			await t.hub.onOmoStatus("ready");
			const closed = await t.hub.models(conv.id);
			await t.hub.commands(conv.id);
			// Then the closed header already reads global (not the recorded dedicated origin) and the reopened session runs global.
			deepStrictEqual([closed.source, closed.sessionActive, (await t.hub.models(conv.id)).source], ["global", false, "global"]);
			deepStrictEqual([t.rpc.modelState(conv.id)?.model?.provider, t.rpc.modelState(conv.id)?.model?.id], ["provider-a", "model-y"]);
		});
	} },
	{ name: "model-reopened-inherited-session-without-a-revert-keeps-its-file-model", async run(m) {
		await fixture(m, async t => {
			// Given an inheriting agent left on the global model in its file, then a restart and a global change while closed.
			await t.hub.setModel("provider-b", "model-x");
			const id = t.files.create(definition()), conv = t.hub.createConversation("Inherited cold", id);
			await t.hub.commands(conv.id);
			persistSession(t, conv.id);
			await t.hub.onOmoStatus("disconnected");
			await t.hub.onOmoStatus("ready");
			await t.hub.setModel("provider-a", "model-y");
			// When the file reopens without any "follow global" pick.
			await t.hub.commands(conv.id);
			// Then the cold resume keeps its file model (the existing cold-resume contract).
			deepStrictEqual([t.rpc.modelState(conv.id)?.model?.provider, t.rpc.modelState(conv.id)?.model?.id], ["provider-b", "model-x"]);
		});
	} },
	{ name: "model-follow-global-during-agent-open-reaches-the-opening-session", async run(m) {
		await fixture(m, async t => {
			// Given a saved global model and an agent whose new session is created with its own choice.
			await t.hub.setModel("provider-a", "model-y");
			const id = t.files.create(definition()), conv = t.hub.createConversation("Revert opening", id);
			await t.hub.setConversationModel(conv.id, "provider-b", "model-x");
			const reverted = Promise.withResolvers<void>();
			t.rpc.duringOpen(async frame => {
				// When "follow global" is picked before that open answers.
				if (typeof frame.context === "object" && frame.context !== null && "zgw_conv" in frame.context && frame.context.zgw_conv === conv.id) {
					await t.hub.clearConversationModel(conv.id).then(() => reverted.resolve(), reverted.reject);
				}
				return undefined;
			});
			await t.hub.commands(conv.id);
			await within(reverted.promise, "follow global saved during open");
			// Then the session that opened on the old choice switches to global.
			deepStrictEqual([t.rpc.modelState(conv.id)?.model?.provider, t.rpc.modelState(conv.id)?.model?.id], ["provider-a", "model-y"]);
		});
	} },
	{ name: "model-follow-global-is-refused-while-a-session-rotates-and-keeps-the-choice", async run(m) {
		await fixture(m, async t => {
			// Given an undesignated agent conversation with its own choice, and its session in the middle of a rotation.
			const id = t.files.create(definition()), conv = t.hub.createConversation("Rotating follow", id);
			await t.hub.commands(conv.id);
			await t.hub.setConversationModel(conv.id, "provider-b", "model-x");
			const pause = t.rpc.pauseNextState(conv.id);
			const rotation = t.hub.rotateSession(conv.id, "manual").then(value => value, error => error);
			try {
				await within(pause.entered, "rotation state read entered");
				// When follow-global is asked while the rotation holds admission.
				// Then it is refused as a rotation conflict and the conversation's own choice stays.
				await rejects(t.hub.clearConversationModel(conv.id), /session_rotating/);
			} finally {
				pause.release();
				await within(rotation, "rotation finished");
			}
			await t.hub.commands(conv.id);
			strictEqual((await t.hub.models(conv.id)).source, "conversation");
		});
	} },
	{ name: "model-follow-global-is-refused-for-designated-plain-and-missing-conversations", async run(m) {
		await fixture(m, async t => {
			// Given a designated agent, a plain conversation and a missing id.
			const id = t.files.create(definition("model: { provider: provider-b, modelId: model-x }"));
			const designated = t.hub.createConversation("Locked", id), plain = t.hub.createConversation("Plain");
			const mark = t.rpc.calls.length;
			// When each asks to follow global.
			await rejects(t.hub.clearConversationModel(designated.id), /model_designated/);
			await rejects(t.hub.clearConversationModel(plain.id), /model_change_scope_unsupported/);
			await rejects(t.hub.clearConversationModel("invalid-conv"), /unknown_conversation/);
			// A hidden undesignated agent conversation (it still exists in the store) is not a visible conversation either, for
			// follow-global and for its own choice alike.
			const hidden = t.hub.createConversation("Hidden", t.files.create(definition()));
			t.store.setConversationHidden(hidden.id, true);
			await rejects(t.hub.clearConversationModel(hidden.id), /unknown_conversation/);
			await rejects(t.hub.setConversationModel(hidden.id, "provider-b", "model-x"), /unknown_conversation/);
			// Then nothing reaches the engine.
			strictEqual(t.rpc.calls.length, mark);
		});
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [...MODEL_GUARDS, ...CONVERSATION_GUARDS, ...REOPEN_GUARDS, ...FOLLOW_GLOBAL_GUARDS, ...LEGACY_GUARDS];

import { deepStrictEqual, strictEqual, ok, rejects } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Envelope, ReplyNotification } from "../../src/protocol.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { startSessionRpc } from "../fixtures/agent-session.ts";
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
		rmSync(home, { recursive: true, force: true });
	}
	strictEqual(existsSync(home), false);
}

const detail = async (api: InstanceType<Modules["api"]["AgentApi"]>, id: string): Promise<{ definitionSha: string; appliedSha: string | null; stale: boolean; staleReason?: string }> =>
	(await api.handle(new Request(`http://fixture.invalid/api/agents/${id}`), true)).json();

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

export const GUARDS: readonly Guard<Modules>[] = [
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
			deepStrictEqual(opened?.context, { zgw_conv: conv.id, zgw_role: "agent", zgw_agent: id });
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

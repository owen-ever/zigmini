import { deepStrictEqual, strictEqual, ok, rejects } from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Envelope, ReplyNotification } from "../../src/protocol.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { startSessionRpc } from "../fixtures/persona-session.ts";
import { within } from "../contract/question-notifications.harness.ts";

interface Modules {
	readonly hub: typeof import("../../src/hub.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly files: typeof import("../../src/persona/files.ts");
	readonly api: typeof import("../../src/persona/api.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly client: typeof import("../../src/omo/client.ts");
	readonly notifications: typeof import("../../src/reply-notifications.ts");
	readonly transcript: typeof import("../../src/transcript.ts");
}

export async function load(src: string): Promise<Modules> {
	return {
		hub: await import(join(src, "hub.ts")), store: await import(join(src, "store.ts")),
		files: await import(join(src, "persona/files.ts")), api: await import(join(src, "persona/api.ts")),
		approvals: await import(join(src, "approvals.ts")), client: await import(join(src, "omo/client.ts")),
		notifications: await import(join(src, "reply-notifications.ts")), transcript: await import(join(src, "transcript.ts")),
	};
}

export const definition = (extra = "") => `---\nname: Coach\ndescription: Practice\n${extra}\n---\nROLE_FIXTURE\n`;
const source = { channel: "web", adapter: "fixture" } as const;
const answer = (id: string) => ({ id, type: "message", message: { role: "assistant", stopReason: "stop", content: "ANSWER_FIXTURE" } });

export async function fixture(m: Modules, run: (t: {
	readonly home: string; readonly hub: InstanceType<Modules["hub"]["Hub"]>;
	readonly store: InstanceType<Modules["store"]["Store"]>; readonly files: InstanceType<Modules["files"]["PersonaFileStore"]>;
	readonly rpc: ReturnType<typeof startSessionRpc>; readonly events: Envelope[];
	readonly api: InstanceType<Modules["api"]["PersonaApi"]>;
	readonly replies: InstanceType<Modules["notifications"]["ReplyNotifications"]>; readonly sent: ReplyNotification[];
}) => Promise<void>): Promise<void> {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-persona-session-")));
	const store = new m.store.Store(join(home, "data"));
	const files = new m.files.PersonaFileStore({ ZIGMINI_HOME: home });
	const rpc = startSessionRpc();
	const events: Envelope[] = [];
	const sent: ReplyNotification[] = [];
	const replies = new m.notifications.ReplyNotifications<object>(store, (_peer, reply) => sent.push(reply));
	replies.connectDevice({}, "fixture-phone");
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: join(home, "work"), sessionDir: join(home, "sessions"), permissionPreset: "read-only", sttLanguage: "ko",
			personas: files, replies, transcript: new m.transcript.TranscriptLog(join(home, "transcripts"), "UTC") }, event => events.push(event));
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
		await within(ready.promise, "persona RPC ready");
		await run({ home, store, files, rpc, hub, events, replies, sent, api: new m.api.PersonaApi(files, store, hub) });
	} finally {
		client.stop();
		await hub.onOmoStatus("disconnected");
		rpc.stop();
		store.close();
		rmSync(home, { recursive: true, force: true });
	}
	strictEqual(existsSync(home), false);
}

const detail = async (api: InstanceType<Modules["api"]["PersonaApi"]>, id: string): Promise<{ definitionSha: string; stale: boolean }> =>
	(await api.handle(new Request(`http://fixture.invalid/api/personas/${id}`), true)).json();

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: 'if (persona && data.attached !== true)', lines: 3 },
	{ file: "src/hub.ts", anchor: 'if (error instanceof PersonaSessionError) return;', lines: 1 },
	{ file: "src/reply-notifications.ts", anchor: 'applied.seq > this.store.lastSeq(source.conv, "session.rotated")', lines: 2 },
	{ file: "src/reply-notifications.ts", anchor: 'const notification = this.settings().mode === "all-replies"', lines: 1 },
	{ file: "src/transcript.ts", anchor: 'if (type === "persona.applied")', lines: 3 },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "merged-definition-controls-native-open-and-applied-transcript", async run(m) {
		await fixture(m, async t => {
			// Given package fallback differs from defaults and persona overrides.
			t.store.setSetting("omo.model", JSON.stringify({ provider: "fallback", modelId: "fallback-1" }));
			t.files.saveDefaults("---\nmodel: { provider: fake, modelId: fake-1 }\nthinking: low\n---\n");
			const id = t.files.create(definition("model: { modelId: fake-2 }\nthinking: high"));
			const conv = t.hub.createConversation("Coach", id);
			const before = await detail(t.api, id);
			// When the first message opens a session.
			await t.hub.sendText(conv.id, "INPUT_FIXTURE", source, "owner");
			// Then the actual RPC frame carries the merged configuration and its applied SHA.
			const opened = t.rpc.calls.find(call => call.type === "open_session");
			deepStrictEqual(opened?.context, { zgw_conv: conv.id, zgw_role: "persona", zgw_persona: id });
			strictEqual(opened?.cwd, join(t.files.root, id, "knowledge"));
			strictEqual(opened?.provider, "fake");
			strictEqual(opened?.modelId, "fake-2");
			strictEqual(opened?.thinkingLevel, "high");
			strictEqual(opened?.kind, "interactive");
			const applied = t.store.getEvent(t.store.lastSeq(conv.id, "persona.applied"));
			ok(applied);
			ok(typeof applied.data === "object" && applied.data !== null && "sha" in applied.data && "at" in applied.data);
			strictEqual(applied.data.sha, before.definitionSha);
			ok(Number.isFinite(Date.parse(String(applied.data.at))));
			const folder = join(t.home, "transcripts", conv.id);
			const records = readdirSync(folder).flatMap(file => readFileSync(join(folder, file), "utf8").trim().split("\n").map(line => JSON.parse(line)));
			const record = records.find(row => row.event === "persona.applied");
			deepStrictEqual(JSON.parse(record.text), { sha: applied.data.sha, at: applied.data.at });
			strictEqual(record.session, opened?.sessionPath);
			strictEqual((await detail(t.api, id)).stale, false);
		});
	} },
	{ name: "absent-model-and-thinking-preserve-main-fallback", async run(m) {
		await fixture(m, async t => {
			// Given the existing saved model, and a persona with no override.
			t.store.setSetting("omo.model", JSON.stringify({ provider: "fake", modelId: "fake-1" }));
			const id = t.files.create(definition("model: {}"));
			const conv = t.hub.createConversation("Coach", id);
			// When both sessions open.
			await t.hub.commands(conv.id);
			await t.hub.commands("main");
			// Then fallback applies to both and only the persona has an applied event.
			const opens = t.rpc.calls.filter(call => call.type === "open_session");
			for (const open of opens) {
				strictEqual(open.provider, "fake");
				strictEqual(open.modelId, "fake-1");
				strictEqual("thinkingLevel" in open, false);
			}
			deepStrictEqual(opens[1]?.context, { zgw_conv: "main", zgw_role: "main" });
			strictEqual(opens[1]?.cwd, join(t.home, "work"));
			strictEqual(t.store.lastSeq("main", "persona.applied"), 0);
		});
	} },
	{ name: "broken-definition-refuses-open-and-broadcasts-one-durable-error", async run(m) {
		await fixture(m, async t => {
			// Given invalid files, including model objects the general registry leaves incomplete.
			for (const invalid of ["broken", definition("tools: { bash: true }"),
				definition("model: { provider: fake }"), definition("model: { provider: '', modelId: fake-1 }")]) {
				const id = t.files.create(definition());
				const conv = t.hub.createConversation("Coach", id);
				writeFileSync(join(t.files.root, id, "persona.md"), invalid);
				// When sending input, then fail before any RPC open and persist the web error.
				await t.hub.sendText(conv.id, "INPUT_FIXTURE", source, "owner");
				const errors = t.events.filter(event => event.conv === conv.id && event.type === "error");
				strictEqual(errors.length, 1, `definition fixture ${JSON.stringify(invalid)}`);
				deepStrictEqual(errors[0]?.data, { kind: "persona-definition", message: "persona_definition_invalid" });
				strictEqual(t.store.lastSeq(conv.id, "error"), errors[0]?.seq);
				strictEqual(t.store.lastSeq(conv.id, "persona.applied"), 0);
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
			unlinkSync(join(t.files.root, id, "persona.md"));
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
			const seq = t.store.lastSeq(conv.id, "persona.applied");
			t.files.save(id, definition("model: { provider: fake, modelId: fake-2 }"));
			// When reading the live session and attaching to it after reconnect.
			await t.hub.commands(conv.id);
			strictEqual(t.rpc.calls.filter(call => call.type === "open_session").length, 1);
			await t.hub.onOmoStatus("disconnected");
			t.rpc.attach(true);
			await t.hub.onOmoStatus("ready");
			await t.hub.commands(conv.id);
			// Then edits remain stale; no applied event or model-change request claims otherwise.
			strictEqual(t.store.lastSeq(conv.id, "persona.applied"), seq);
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
			strictEqual(t.store.eventsAfter(conv.id, 0).filter(event => event.type === "persona.applied").length, 2);
		});
	} },
	{ name: "notifications-default-off-and-live-definition-edits-do-not-backfill", async run(m) {
		await fixture(m, async t => {
			// Given all-replies mode and a default-off persona.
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
	{ name: "unapplied-or-pre-rotation-policy-never-enables-persona-notifications", async run(m) {
		await fixture(m, async t => {
			// Given a persona with no applied session policy.
			const conv = t.hub.createConversation("Coach", t.files.create(definition("notify: true")));
			t.replies.setMode("all-replies");
			const observe = (id: string) => t.replies.observe({ conv: conv.id, sessionPath: "/fixture/session.jsonl", title: "Coach" }, [answer(id)], t.replies.revision());
			// When absent, malformed, false and retired policies are observed.
			observe("absent");
			for (const notify of [undefined, false, "true"]) {
				t.store.appendEvent(conv.id, "persona.applied", { sha: "fixture", at: "2026-10-30T00:00:00.000Z", notify });
				observe(String(notify));
			}
			t.store.appendEvent(conv.id, "persona.applied", { notify: true });
			t.store.appendEvent(conv.id, "session.rotated", {});
			observe("retired");
			// Then persona replies stay off, while main still follows the global mode.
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
			strictEqual(t.store.lastSeq(conv.id, "persona.applied"), 0);
		});
	} },
];

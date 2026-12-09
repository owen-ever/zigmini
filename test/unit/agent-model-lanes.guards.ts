import { deepStrictEqual, rejects, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import { definition, fixture, load as loadSession } from "./agent-session.guards.ts";
import { request } from "./agent-api.guards.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export async function load(src: string) {
	return { session: await loadSession(src), web: await import(join(src, "../web/agents.js")),
		i18n: await import(join(src, "../web/i18n.js")), lanes: await import(join(src, "agent/model-lanes.ts")),
		display: await import(join(src, "../web/agent-model-lanes.js")), text: await import(join(src, "server-text.ts")) };
}
type Modules = Awaited<ReturnType<typeof load>>;
const blocked = "cursor-cli-oauth";
/** The Cursor API lane's provider id (pi-ai providers/cursor.js: api "cursor-agent"). */
const cursorApi = "cursor";
/**
 * D1-1: user providers (models.json) the engine registry lists with their connection kind (api). The first is the Cursor API lane under
 * another provider id; the others are lanes that return tool calls to the host and must keep working for agents.
 */
const RELAY = { provider: "relay-a", id: "relay-model", name: "Relay", api: "cursor-agent" };
const USER_MODELS = [RELAY, { provider: "relay-b", id: "devin-model", name: "Devin relay", api: "devin-agent" },
	{ provider: "relay-c", id: "sdk-model", name: "SDK relay", api: "claude-sdk-oauth" }, { provider: "relay-d", id: "plain-model", name: "Plain relay", api: "openai-completions" }];
const CODE = "agent_model_lane_unsupported";
const source = (provider: string) => definition(`model: { provider: ${provider}, modelId: fixture }`);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "T09 lane save and request errors explain the refusal in both UI languages", run(m) {
		const previous = m.i18n.getLanguage();
		try {
			for (const lang of ["en", "ko"]) {
				m.i18n.setLanguage(lang);
				const reason = m.i18n.t("agents.model.unavailableHelp");
				strictEqual(m.web.saveErrorLine({ code: CODE, status: 400 }), reason);
				strictEqual(m.web.errorLine({ error: CODE }, 400), reason);
			}
		} finally { m.i18n.setLanguage(previous); }
	} },
	{ name: "T09 lane policy and display agree for provider and API identities", run(m) {
		for (const rule of [m.lanes.agentModelLaneError, m.display.agentModelLaneError]) {
			for (const model of [undefined, null, "cursor", {}, { provider: "devin", api: "devin-agent" }]) strictEqual(rule(model), null);
			for (const model of [{ api: blocked }, { provider: blocked }, { provider: "alias", api: blocked }]) strictEqual(rule(model), CODE);
		}
	} },
	{ name: "T09 D-1: the Cursor API lane (provider cursor, api cursor-agent) is refused for agent saves, stored agents and the editor; main keeps it", async run(m) {
		// Cursor's server resolves connect_scm, update_todos and read_todos itself (pi-ai api/cursor-agent.js): no gateway check sees them.
		for (const rule of [m.lanes.agentModelLaneError, m.display.agentModelLaneError]) {
			for (const model of [{ provider: cursorApi }, { api: "cursor-agent" }, { provider: "alias", api: "cursor-agent" }, { provider: cursorApi, api: "cursor-agent" }]) strictEqual(rule(model), CODE);
			for (const model of [{ provider: "cursorish", api: "cursor-agentish" }, { provider: "devin", api: "devin-agent" }, { provider: "provider-a" }]) strictEqual(rule(model), null);
		}
		await fixture(m.session, async t => {
			const id = t.files.create(definition());
			t.hub.createConversation("Cursor API fixture", id);
			const before = t.files.read(id).source;
			for (const [path, method] of [["", "POST"], [`/${id}`, "PUT"], ["/defaults", "PUT"]] as const) {
				const saved = path === "/defaults" ? `---\nmodel: { provider: ${cursorApi}, modelId: fixture }\n---\n` : source(cursorApi);
				const response = await t.api.handle(request(path, method, { source: saved }), true);
				deepStrictEqual([response.status, (await response.json()).error], [400, CODE], path);
			}
			strictEqual(t.files.read(id).source, before);
			strictEqual(t.files.readDefaults(), undefined);
			// A record stored before this rule (or edited on disk) is kept and refused before the native open.
			const stored = t.files.create(source(cursorApi));
			const conv = t.hub.createConversation("Stored Cursor API", stored);
			const storedSource = t.files.read(stored).source;
			const opened = t.rpc.calls.filter(call => call.type === "open_session").length;
			await rejects(t.hub.commands(conv.id), new RegExp(CODE));
			strictEqual(t.rpc.calls.filter(call => call.type === "open_session").length, opened);
			strictEqual(t.files.read(stored).source, storedSource);
			const error = t.events.find(event => event.conv === conv.id && event.type === "error");
			strictEqual((error?.data as { code?: string } | undefined)?.code, CODE);
			// Main keeps the Cursor API lane.
			t.store.setSetting("omo.model", JSON.stringify({ provider: cursorApi, modelId: "fixture" }));
			await t.hub.commands("main");
			strictEqual(t.rpc.modelState("main")?.model?.provider, cursorApi);
		});
		const unavailable = { provider: cursorApi, id: "fixture", name: "Cursor API", agentUnavailable: CODE };
		const allowed = { provider: "provider-a", id: "fixture", name: "Checked" };
		const view = m.web.modelSelection({ value: { provider: cursorApi, modelId: "fixture" } }, [unavailable, allowed]);
		strictEqual(view.current?.kind, "unavailable");
		deepStrictEqual(view.groups.flatMap((group: { options: readonly { provider: string }[] }) => group.options.map(option => option.provider)), ["provider-a"]);
		// The editor's own rule disables the pair even when the option list does not mark it.
		strictEqual(m.web.modelSelection({ value: { provider: cursorApi, modelId: "fixture" } }, [{ provider: cursorApi, id: "fixture", name: "Cursor API" }, allowed]).current?.kind, "unavailable");
		strictEqual(typeof m.web.modelSelectValue([{ provider: cursorApi, id: "fixture", name: "Cursor API" }, allowed], `${cursorApi}/fixture`).error, "string");
	} },
	{ name: "T09 D1-1: the agent lane decision takes the pair's connection kind from the engine registry, then the shared classification", run(m) {
		const decide = m.lanes.agentModelLaneIn;
		const pair = (provider: string, modelId: string) => ({ provider, modelId });
		// The registry entry of the pair, else any entry of its provider (the API belongs to the provider), gives the connection kind.
		deepStrictEqual([decide(pair("relay-a", "relay-model"), USER_MODELS), decide(pair("relay-a", "other-model"), USER_MODELS),
			decide({ provider: "relay-a", id: "relay-model" }, USER_MODELS)], [CODE, CODE, CODE]);
		deepStrictEqual(USER_MODELS.slice(1).map((model) => decide(pair(model.provider, model.id), USER_MODELS)), [null, null, null]);
		// A model that carries its own API (an engine model record) is judged by it; the registry does not override it.
		deepStrictEqual([decide({ provider: "relay-x", id: "m", api: "cursor-agent" }, []), decide({ provider: "relay-a", id: "relay-model", api: "devin-agent" }, USER_MODELS),
			decide({ provider: "relay-x", id: "m", api: "cursor-cli-oauth" }, [])], [CODE, null, CODE]);
		// A model may set its own api inside a provider: the exact pair wins over the provider's other models; an api key without a value does not count.
		const mixed = [{ provider: "mixed", id: "a", api: "cursor-agent" }, { provider: "mixed", id: "b", api: "openai-completions" }, { provider: "other", id: "b", api: "cursor-agent" }];
		deepStrictEqual([decide(pair("mixed", "a"), mixed), decide(pair("mixed", "b"), mixed), decide(pair("mixed", "c"), mixed), decide({ provider: "relay-a", id: "relay-model", api: undefined }, USER_MODELS)],
			[CODE, null, CODE, CODE]);
		// Unlisted pairs and no model are judged by their ids, as before.
		deepStrictEqual([decide(pair("unlisted", "m"), USER_MODELS), decide(pair(cursorApi, "m"), []), decide(pair(blocked, "m"), USER_MODELS), decide(null, USER_MODELS),
			decide(undefined, USER_MODELS), decide(pair("provider-a", "model-x"), [...USER_MODELS, { provider: "provider-a", id: "model-x" }])], [null, CODE, CODE, null, null, null]);
	} },
	{ name: "T09 D1-1: a user provider on api cursor-agent is refused at every registered-agent point; main and other user lanes are unchanged", async run(m) {
		await fixture(m.session, async t => {
			t.rpc.addModels(...USER_MODELS);
			const relay = source(RELAY.provider).replace("modelId: fixture", `modelId: ${RELAY.id}`);
			// Display: the model list the editor and header read marks only the Cursor API lane unavailable for agents.
			const options = (await t.hub.models("main")).options;
			deepStrictEqual(USER_MODELS.map((model) => options.find((option: { provider: string }) => option.provider === model.provider)?.agentUnavailable ?? null), [CODE, null, null, null]);
			// Save: new, edit, defaults and preview are refused before any write.
			const id = t.files.create(definition());
			t.hub.createConversation("Relay fixture", id);
			const before = t.files.read(id).source;
			for (const [path, method] of [["", "POST"], [`/${id}`, "PUT"], ["/defaults", "PUT"]] as const) {
				const saved = path === "/defaults" ? `---\nmodel: { provider: ${RELAY.provider}, modelId: ${RELAY.id} }\n---\n` : relay;
				const response = await t.api.handle(request(path, method, { source: saved }), true);
				deepStrictEqual([response.status, (await response.json()).error], [400, CODE], path || "POST");
			}
			const preview = await (await t.api.handle(request("/preview", "POST", { source: relay }), true)).json();
			deepStrictEqual([preview.valid, preview.error], [false, CODE]);
			strictEqual(t.files.read(id).source, before);
			strictEqual(t.files.readDefaults(), undefined);
			// Start: a record stored before this rule (or edited on disk) is kept and refused before the native open.
			const stored = t.files.create(relay);
			const conv = t.hub.createConversation("Stored relay", stored);
			const storedSource = t.files.read(stored).source;
			await rejects(t.hub.commands(conv.id), new RegExp(CODE));
			strictEqual(t.rpc.calls.filter(call => call.type === "open_session" && JSON.stringify(call.context ?? {}).includes(conv.id)).length, 0);
			strictEqual(t.files.read(stored).source, storedSource);
			const error = t.events.find(event => event.conv === conv.id && event.type === "error");
			strictEqual((error?.data as { code?: string } | undefined)?.code, CODE);
			// Other user lanes keep working for agents (no blanket deny), and main keeps the Cursor API lane.
			for (const model of USER_MODELS.slice(1)) {
				const saved = await t.api.handle(request("", "POST", { source: source(model.provider).replace("modelId: fixture", `modelId: ${model.id}`) }), true);
				strictEqual(saved.status, 201, model.provider);
				const agent = await saved.json();
				await t.hub.commands(agent.convId);
				strictEqual(t.rpc.modelState(agent.convId)?.model?.provider, model.provider);
			}
			await t.hub.setModel(RELAY.provider, RELAY.id);
			strictEqual(t.rpc.modelState("main")?.model?.provider, RELAY.provider);
		});
	} },
	{ name: "T09 D1-1: with the global model on a Cursor API user provider, a following agent is refused before it opens (en/ko), and agent switches refuse it", async run(m) {
		const previous = m.text.serverLanguage();
		try {
			await fixture(m.session, async t => {
				t.rpc.addModels(...USER_MODELS);
				const open = t.hub.createConversation("Open follower", t.files.create(definition()));
				await t.hub.commands(open.id);
				const work = t.hub.createConversation("Work follower");
				await t.hub.commands(work.id);
				const before = t.rpc.modelState(open.id)?.model?.provider;
				// The operator moves the global model to the user provider: main and work follow; the open agent session is not switched.
				await t.hub.setModel(RELAY.provider, RELAY.id);
				deepStrictEqual([t.rpc.modelState("main")?.model?.provider, t.rpc.modelState(work.id)?.model?.provider, t.rpc.modelState(open.id)?.model?.provider],
					[RELAY.provider, RELAY.provider, before]);
				strictEqual(t.rpc.calls.filter(call => call.name === "zgw.set_model" && call.sessionId === `rpc-${open.id}`).length, 0);
				// The agent's own header switch and "follow global" both refuse the lane.
				await rejects(t.hub.setConversationModel(open.id, RELAY.provider, RELAY.id), new RegExp(CODE));
				await rejects(t.hub.clearConversationModel(open.id), new RegExp(CODE));
				// A following agent that is not open yet is refused before its session opens, with the plain message in the server language.
				for (const lang of ["en", "ko"] as const) {
					m.text.setServerLanguage(() => lang);
					const follower = t.hub.createConversation(`Follower ${lang}`, t.files.create(definition()));
					await rejects(t.hub.commands(follower.id), new RegExp(CODE));
					strictEqual(t.rpc.calls.filter(call => call.type === "open_session" && JSON.stringify(call.context ?? {}).includes(follower.id)).length, 0);
					const error = t.events.find(event => event.conv === follower.id && event.type === "error")?.data as { code?: string; message?: string } | undefined;
					deepStrictEqual([error?.code, error?.message], [CODE, `${RELAY.provider}/${RELAY.id}: ${m.lanes.agentModelLaneMessage()}`]);
				}
				// No blanket deny: a global switch to a plain user lane moves the open agent session too.
				await t.hub.setModel("relay-d", "plain-model");
				deepStrictEqual([t.rpc.modelState(work.id)?.model?.provider, t.rpc.modelState(open.id)?.model?.provider], ["relay-d", "relay-d"]);
			});
		} finally { m.text.setServerLanguage(() => previous); }
	} },
	{ name: "T09 D1-1: with no session open, the registry kept from the last read judges a stored agent by its api before anything opens", async run(m) {
		const kept = JSON.stringify(USER_MODELS.map(({ provider, id, api }) => ({ provider, id, api })));
		await fixture(m.session, async t => {
			t.rpc.addModels(...USER_MODELS);
			// What an earlier gateway run read from the engine (a restart keeps it); no session of this run is open.
			t.store.setSetting("omo.modelRegistry", kept);
			const relay = t.hub.createConversation("Stored relay", t.files.create(source(RELAY.provider).replace("modelId: fixture", `modelId: ${RELAY.id}`)));
			await rejects(t.hub.commands(relay.id), new RegExp(CODE));
			deepStrictEqual(["open_session", "get_available_models"].map((type) => t.rpc.calls.filter(call => call.type === type).length), [0, 0]);
			// A plain user lane opens from the same kept registry, and a read through the open session keeps it current.
			const plain = t.hub.createConversation("Plain relay", t.files.create(source("relay-d").replace("modelId: fixture", "modelId: plain-model")));
			await t.hub.commands(plain.id);
			strictEqual(t.rpc.modelState(plain.id)?.model?.provider, "relay-d");
			t.store.setSetting("omo.modelRegistry", "[]");
			await t.hub.models("main");
			deepStrictEqual(JSON.parse(t.store.getSetting("omo.modelRegistry") ?? "[]").filter((entry: { api?: string }) => entry.api === "cursor-agent"), [{ provider: RELAY.provider, id: RELAY.id, api: RELAY.api }]);
			// A provider the engine lists only after that read (models.json edited), with an agent stored on disk naming it and no save or
			// switch in between: the agent's open reads the registry again through the open session first, so it is refused before opening.
			t.rpc.addModels({ provider: "relay-e", id: "late-model", name: "Late relay", api: "cursor-agent" });
			const late = t.hub.createConversation("Late relay", t.files.create(source("relay-e").replace("modelId: fixture", "modelId: late-model")));
			await rejects(t.hub.commands(late.id), new RegExp(CODE));
			strictEqual(t.rpc.calls.filter(call => call.type === "open_session" && JSON.stringify(call.context ?? {}).includes(late.id)).length, 0);
		});
	} },
	{ name: "T09 D1-1: an unreadable or wrongly shaped kept registry counts as none kept (ids decide, as on a fresh install) until the next live read rewrites it", async run(m) {
		const entry = { provider: RELAY.provider, id: RELAY.id, api: RELAY.api };
		const relaySource = source(RELAY.provider).replace("modelId: fixture", `modelId: ${RELAY.id}`);
		// A well-shaped kept registry (an entry may have no api) still refuses the stored relay before it opens.
		await fixture(m.session, async t => {
			t.store.setSetting("omo.modelRegistry", JSON.stringify([entry, { provider: "relay-d", id: "plain-model" }]));
			const relay = t.hub.createConversation("Kept relay", t.files.create(relaySource));
			await rejects(t.hub.commands(relay.id), new RegExp(CODE));
			strictEqual(t.rpc.calls.filter(call => call.type === "open_session" && JSON.stringify(call.context ?? {}).includes(relay.id)).length, 0);
		});
		// Each value lists the relay with its api too, so only counting the whole value as none kept lets the relay open by its ids.
		const kept = [`[${JSON.stringify(entry)}`, JSON.stringify(entry), JSON.stringify([entry, null]), JSON.stringify([entry, { provider: "relay-b", id: 1 }]),
			JSON.stringify([entry, { id: "devin-model" }]), JSON.stringify([entry, { provider: "relay-b", id: "devin-model", api: 7 }])];
		for (const text of kept) {
			await fixture(m.session, async t => {
				t.rpc.addModels(...USER_MODELS);
				t.store.setSetting("omo.modelRegistry", text);
				const opens = (convId: string) => t.rpc.calls.filter(call => call.type === "open_session" && JSON.stringify(call.context ?? {}).includes(convId)).length;
				// Save with a model while nothing is open: a plain user lane saves.
				const saved = await t.api.handle(request("", "POST", { source: source("relay-d").replace("modelId: fixture", "modelId: plain-model") }), true);
				// Start: the stored relay is judged by its ids, as on a fresh install, and opens (the engine refuses its governed send, D-1).
				const relay = t.hub.createConversation("Stored relay", t.files.create(relaySource));
				const started = await t.hub.commands(relay.id).then(() => "ok", (error: unknown) => error instanceof Error ? error.message : String(error));
				deepStrictEqual([saved.status, started, opens(relay.id)], [201, "ok", 1], text);
				// The next live read, through that open session, rewrites the kept value; a later relay agent is refused before it opens.
				const late = t.hub.createConversation("Later relay", t.files.create(relaySource));
				await rejects(t.hub.commands(late.id), new RegExp(CODE));
				strictEqual(opens(late.id), 0, text);
				deepStrictEqual(JSON.parse(t.store.getSetting("omo.modelRegistry") ?? "[]").find((stored: { provider: string }) => stored.provider === RELAY.provider), entry, text);
			});
		}
	} },
	{ name: "T09 D1-1: the registry is read once per agent open, never on later commands of an open agent, for work or main, or for a save without a model", async run(m) {
		await fixture(m.session, async t => {
			t.rpc.addModels(...USER_MODELS);
			await t.hub.models("main");
			const reads = () => t.rpc.calls.filter(call => call.type === "get_available_models").length;
			const counts = [reads()];
			const agent = t.hub.createConversation("Reader", t.files.create(definition()));
			await t.hub.commands(agent.id);
			counts.push(reads());
			await t.hub.commands(agent.id);
			counts.push(reads());
			const work = t.hub.createConversation("Work");
			await t.hub.commands(work.id);
			counts.push(reads());
			strictEqual((await t.api.handle(request("", "POST", { source: definition() }), true)).status, 201);
			counts.push(reads());
			const first = counts[0] ?? 0;
			deepStrictEqual(counts, [first, first + 1, first + 1, first + 1, first + 1]);
		});
	} },
	{ name: "T09 lane policy refuses agent model saves before changing stored records", async run(m) {
		await fixture(m.session, async t => {
			const id = t.files.create(definition());
			t.hub.createConversation("Lane fixture", id);
			const before = t.files.read(id).source;
			for (const [path, method] of [["", "POST"], [`/${id}`, "PUT"], ["/defaults", "PUT"]] as const) {
				const saved = path === "/defaults" ? `---\nmodel: { provider: ${blocked}, modelId: fixture }\n---\n` : source(blocked);
				const response = await t.api.handle(request(path, method, { source: saved }), true);
				strictEqual(response.status, 400);
				const body = await response.json();
				strictEqual(body.error, CODE, path);
			}
			strictEqual(t.files.read(id).source, before);
			strictEqual(t.files.readDefaults(), undefined);
		});
	} },
	{ name: "T09 lane policy refuses a stored agent before native open and preserves its model", async run(m) {
		await fixture(m.session, async t => {
			// Existing records can predate this policy or be edited on disk.
			const id = t.files.create(source(blocked));
			const conv = t.hub.createConversation("Stored lane", id);
			const before = t.files.read(id).source;
			const opened = t.rpc.calls.filter(call => call.type === "open_session").length;
			await rejects(t.hub.commands(conv.id), new RegExp(CODE));
			strictEqual(t.rpc.calls.filter(call => call.type === "open_session").length, opened);
			strictEqual(t.files.read(id).source, before);
			const error = t.events.find(event => event.conv === conv.id && event.type === "error");
			strictEqual(typeof error?.data, "object");
			if (!error?.data || typeof error.data !== "object" || !("code" in error.data)) throw new Error("lane_error_event_missing");
			strictEqual(error.data.code, CODE);
		});
	} },
	{ name: "T09 lane policy keeps other agent lanes and main session startup working", async run(m) {
		await fixture(m.session, async t => {
			const inherited = await t.api.handle(request("", "POST", { source: definition() }), true);
			strictEqual(inherited.status, 201);
			const inheritedAgent = await inherited.json();
			await t.hub.commands(inheritedAgent.convId);
			strictEqual(t.rpc.modelState(inheritedAgent.convId)?.model?.provider, "provider-a");
			for (const provider of ["provider-a", "devin", "anthropic-subscription"]) {
				const saved = await t.api.handle(request("", "POST", { source: source(provider) }), true);
				strictEqual(saved.status, 201);
				const agent = await saved.json();
				await t.hub.commands(agent.convId);
				strictEqual(t.rpc.modelState(agent.convId)?.model?.provider, provider);
			}
			t.store.setSetting("omo.model", JSON.stringify({ provider: blocked, modelId: "fixture" }));
			await t.hub.commands("main");
			strictEqual(t.rpc.modelState("main")?.model?.provider, blocked);
		});
	} },
	{ name: "T09 lane editor retains the blocked saved pair but offers only checkable models", async run(m) {
		const unavailable = { provider: blocked, id: "fixture", name: "External agent", agentUnavailable: CODE };
		const allowed = { provider: "provider-a", id: "fixture", name: "Checked" };
		const view = m.web.modelSelection({ value: { provider: blocked, modelId: "fixture" } }, [unavailable, allowed]);
		strictEqual(view.current?.kind, "unavailable");
		deepStrictEqual(view.groups.flatMap((group: { options: readonly { provider: string }[] }) => group.options.map(option => option.provider)), ["provider-a"]);
		strictEqual(view.disabled, false);
		strictEqual(typeof m.web.modelSelectValue([unavailable, allowed], `${blocked}/fixture`).error, "string");
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/agent-model-lanes.js", anchor: "export function agentModelLaneError(" },
	{ file: "src/agent/model-lanes.ts", anchor: "export function agentModelLaneError(" },
	{ file: "src/agent/model-lanes.ts", anchor: "export function agentModelLaneIn(" },
	{ file: "src/hub.ts", anchor: "\tasync agentModelLane(model: unknown)" },
	{ file: "src/hub.ts", anchor: "\tprivate registry(): readonly RegisteredModel[] {" },
	{ file: "src/hub.ts", anchor: "function keptModelRegistry(text: string | null)" },
	{ file: "src/hub.ts", anchor: "function isRegisteredModel(entry: unknown)" },
	{ file: "src/hub.ts", anchor: "\tprivate recordModelRegistry(models: readonly OmoModel[]): void {" },
	{ file: "src/hub.ts", anchor: "\tprivate async readModelRegistry(): Promise<void> {" },
	{ file: "src/hub.ts", anchor: "\t\tif (conv.agentId && agentModelLaneIn(model, this.registry()) !== null) {", lines: 1 },
	{ file: "src/hub.ts", anchor: "\t\tif (conv.agentId && !this.maintenanceId && !this.rt(conv.id).sessionId", lines: 1 },
	{ file: "src/hub.ts", anchor: "\t\t\tconst refusedForAgents = await this.agentModelLane(", lines: 1 },
	{ file: "src/hub.ts", anchor: "\t\t\t\tif (conv !== \"main\" && refusedForAgents && ", lines: 1 },
	{ file: "src/hub.ts", anchor: "\t\tthis.recordModelRegistry(available.models ?? []);", lines: 1 },
];

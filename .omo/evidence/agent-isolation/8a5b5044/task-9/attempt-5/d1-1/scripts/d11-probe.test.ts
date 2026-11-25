// D1-1 scratch probe (not part of the worktree): the outcome of every registered-agent point for one user provider on api cursor-agent.
import { test } from "bun:test";
import { join } from "node:path";
const WT = process.env.D11_WT!;
test("d1-1 outcomes", async () => {
	const { load: loadSession, fixture, definition } = await import(join(WT, "test/unit/agent-session.guards.ts"));
	const { request } = await import(join(WT, "test/unit/agent-api.guards.ts"));
	const text = await import(join(WT, "src/server-text.ts"));
	const m = await loadSession(join(WT, "src"));
	const RELAY = { provider: "relay-a", id: "relay-model", name: "Relay", api: "cursor-agent" };
	const OTHERS = [{ provider: "relay-b", id: "devin-model", name: "Devin relay", api: "devin-agent" }, { provider: "relay-c", id: "sdk-model", name: "SDK relay", api: "claude-sdk-oauth" },
		{ provider: "relay-d", id: "plain-model", name: "Plain relay", api: "openai-completions" }];
	const src = (p: string, id: string) => definition(`model: { provider: ${p}, modelId: ${id} }`);
	const out: Record<string, unknown> = {};
	const outcome = async (run: () => Promise<unknown>) => { try { const v = await run(); return v ?? "accepted"; } catch (e) { return "refused:" + String((e as Error).message).slice(0, 60); } };
	const status = async (r: Response) => { const b = await r.json(); return r.status + (b.error ? ":" + b.error : ""); };
	const opened = (t: any, conv: string) => t.rpc.calls.filter((c: any) => c.type === "open_session" && JSON.stringify(c.context ?? {}).includes(conv)).length;
	await fixture(m, async (t: any) => {
		t.rpc.addModels(RELAY, ...OTHERS);
		const options = (await t.hub.models("main")).options;
		out.display = Object.fromEntries([RELAY, ...OTHERS].map((x) => [x.provider, options.find((o: any) => o.provider === x.provider)?.agentUnavailable ?? "available"]));
		const id = t.files.create(definition()); t.hub.createConversation("Relay fixture", id);
		out.saveNew = await status(await t.api.handle(request("", "POST", { source: src(RELAY.provider, RELAY.id) }), true));
		out.saveEdit = await status(await t.api.handle(request("/" + id, "PUT", { source: src(RELAY.provider, RELAY.id) }), true));
		out.saveDefaults = await status(await t.api.handle(request("/defaults", "PUT", { source: `---\nmodel: { provider: ${RELAY.provider}, modelId: ${RELAY.id} }\n---\n` }), true));
		t.files.saveDefaults("---\n---\n");
		const pv = await (await t.api.handle(request("/preview", "POST", { source: src(RELAY.provider, RELAY.id) }), true)).json();
		out.preview = pv.valid ? "valid" : "invalid:" + pv.error;
		const stored = t.hub.createConversation("Stored relay", t.files.create(src(RELAY.provider, RELAY.id)));
		out.storedStart = await outcome(async () => { await t.hub.commands(stored.id); return "opened(" + opened(t, stored.id) + ")"; });
		out.otherLanes = {};
		for (const x of OTHERS) { const r = await t.api.handle(request("", "POST", { source: src(x.provider, x.id) }), true); const a = await r.json();
			(out.otherLanes as any)[x.provider] = r.status + "/" + await outcome(async () => { await t.hub.commands(a.convId); return t.rpc.modelState(a.convId)?.model?.provider; }); }
		const open = t.hub.createConversation("Open follower", t.files.create(definition())); await t.hub.commands(open.id);
		const before = t.rpc.modelState(open.id)?.model?.provider;
		out.globalSwitch = await outcome(async () => { await t.hub.setModel(RELAY.provider, RELAY.id); return { main: t.rpc.modelState("main")?.model?.provider, openAgentBefore: before, openAgentAfter: t.rpc.modelState(open.id)?.model?.provider }; });
		out.headerSwitch = await outcome(() => t.hub.setConversationModel(open.id, RELAY.provider, RELAY.id).then(() => "accepted"));
		out.followGlobal = await outcome(() => t.hub.clearConversationModel(open.id).then(() => "accepted"));
		out.followerStart = {};
		for (const lang of ["en", "ko"]) { text.setServerLanguage(() => lang); const f = t.hub.createConversation("Follower " + lang, t.files.create(definition()));
			const r = await outcome(async () => { await t.hub.commands(f.id); return "opened(" + opened(t, f.id) + ") on " + t.rpc.modelState(f.id)?.model?.provider; });
			const ev = t.events.find((e: any) => e.conv === f.id && e.type === "error")?.data; (out.followerStart as any)[lang] = { result: r, event: ev ?? null }; }
		text.setServerLanguage(() => "en");
	});
	console.log("D11_OUTCOMES " + JSON.stringify(out, null, 1));
}, 120000);

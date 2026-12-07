import { deepStrictEqual, strictEqual, ok } from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { definition as controlDefinition, isBlocked, promptEvent, promptOf, withAgent } from "../fixtures/agent-control.ts";
import { definition, fixture, load as loadSession } from "./agent-session.guards.ts";

export async function load(src: string, root: string) {
	const control: typeof import("../../host/omo-bridge/agent-control.ts") = await import(join(root, "host/omo-bridge/agent-control.ts"));
	return { session: await loadSession(src), control };
}
type Modules = Awaited<ReturnType<typeof load>>;

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "if (data.attached !== true) {", lines: 3 },
	{ file: "host/omo-bridge/agent-control.ts", anchor: "if (starting > 0) startupWarnings.push", lines: 1 },
	{ file: "host/omo-bridge/agent-control.ts", anchor: "if (fd === null) return false;", lines: 1 },
	{ file: "host/omo-bridge/agent-control.ts", anchor: "const claimLock = (): boolean =>", lines: 1 },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "new-agent-warning-and-sha-publish-once-not-on-main-or-reattach", async run(m) {
		await fixture(m.session, async t => {
			// Given a startup warning produced before the gateway owns the native session.
			t.rpc.startupWarnings([{ code: "memory_over_cap", message: "WARNING_FIXTURE" }]);
			const id = t.files.create(definition());
			const conv = t.hub.createConversation("Fixture", id);
			// When a new agent opens, attaches again, and then rotates into an edited definition.
			await t.hub.commands(conv.id);
			const applied = t.store.getEvent(t.store.lastSeq(conv.id, "agent.applied"));
			ok(applied);
			ok(typeof applied.data === "object" && applied.data !== null && "notify" in applied.data);
			strictEqual(applied.data.notify, false);
			deepStrictEqual(t.events.filter(event => event.type === "notice").map(event => event.data),
				[{ kind: "agent-warning", level: "warning", code: "memory_over_cap", message: "WARNING_FIXTURE" }]);
			await t.hub.commands("main");
			strictEqual(t.store.lastSeq("main", "agent.applied"), 0);
			await t.hub.onOmoStatus("disconnected");
			t.rpc.attach(true);
			await t.hub.onOmoStatus("ready");
			await t.hub.commands(conv.id);
			strictEqual(t.store.lastSeq(conv.id, "agent.applied"), applied.seq);
			strictEqual(t.events.filter(event => event.type === "notice").length, 1);
			t.files.save(id, definition("thinking: high\nnotify: true"));
			t.rpc.attach(false);
			await t.hub.rotateSession(conv.id, "manual");
			await t.hub.commands(conv.id);
			const fresh = t.store.getEvent(t.store.lastSeq(conv.id, "agent.applied"));
			ok(fresh && fresh.seq > applied.seq);
			ok(typeof fresh.data === "object" && fresh.data !== null && "notify" in fresh.data);
			strictEqual(fresh.data.notify, true);
			ok(JSON.stringify(fresh.data) !== JSON.stringify(applied.data));
			strictEqual(t.events.filter(event => event.type === "notice" &&
				typeof event.data === "object" && event.data !== null && "code" in event.data && event.data.code === "memory_over_cap").length, 2);
			strictEqual(t.rpc.calls.filter(call => call.type === "prompt").length, 0);
		});
	} },
	{ name: "startup-warning-snapshot-survives-open-but-clears-on-next-start", async run(m) {
		await withAgent(m.control, async f => {
			// Given oversized memory, with a warning emitted before session attachment.
			const warnings = f.api.rpcHandlers.get("zgw.agent_warnings");
			ok(warnings);
			const first = warnings();
			ok(typeof first === "object" && first !== null && "warnings" in first && Array.isArray(first.warnings));
			strictEqual(first.warnings.length, 1);
			strictEqual(first.warnings[0].code, "memory_over_cap");
			strictEqual(promptOf(await f.api.emit("before_agent_start", promptEvent())).includes("<agent-memory>"), false);
			// When memory is repaired and the session starts again, old warnings cannot leak forward.
			writeFileSync(join(f.knowledge, "MEMORY.md"), "12345");
			await f.api.emit("session_start");
			deepStrictEqual(warnings(), { warnings: [], appliedSha: controlDefinition("memory: { maxBytes: 5 }").sha });
			strictEqual(promptOf(await f.api.emit("before_agent_start", promptEvent())).includes("12345"), true);
		}, { extra: "memory: { maxBytes: 5 }", memory: "123456" });
	} },
	{ name: "lock-handover-denies-overlap-and-old-shutdown-cannot-release-new-owner", async run(m) {
		await withAgent(m.control, async f => {
			// Given two live sessions, only the original owns the writer lock.
			const next = await f.start("next");
			const path = join(f.knowledge, ".lock");
			const original = readFileSync(path, "utf8");
			strictEqual(isBlocked(await f.call(next, "write", { path: "notes/new", content: "NEXT" })), true);
			strictEqual(readFileSync(path, "utf8"), original);
			strictEqual(await f.call(f.api, "write", { path: "notes/new", content: "OLD" }), undefined);
			// When the original shuts down, the waiting writer claims the folder.
			await f.api.emit("session_shutdown");
			strictEqual(existsSync(path), false);
			strictEqual(await f.call(next, "write", { path: "notes/new", content: "NEXT" }), undefined);
			const replacement = readFileSync(path, "utf8");
			ok(replacement !== original);
			await f.api.emit("session_shutdown");
			strictEqual(readFileSync(path, "utf8"), replacement);
		});
	} },
	{ name: "fresh-session-replaces-role-memory-snapshots-while-live-turns-keep-original", async run(m) {
		await withAgent(m.control, async f => {
			// Given an open agent whose source files change between turns.
			const original = promptOf(await f.api.emit("before_agent_start", promptEvent()));
			f.settings.definition = controlDefinition("", "---\n{}\n---\nDEFAULTS_V2");
			writeFileSync(join(f.knowledge, "MEMORY.md"), "MEMORY_V2");
			// When another turn starts in the old session and then a replacement starts.
			strictEqual(promptOf(await f.api.emit("before_agent_start", promptEvent())), original);
			await f.api.emit("session_shutdown");
			const next = await f.start("replacement");
			const fresh = promptOf(await next.emit("before_agent_start", promptEvent()));
			ok(fresh.includes("DEFAULTS_V2") && fresh.includes("MEMORY_V2"));
			strictEqual(fresh.includes("MEMORY_FIXTURE"), false);
		});
	} },
];

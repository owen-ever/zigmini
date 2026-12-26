import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

/**
 * Engine patch omo-5.1.35-phantom-attach.patch: a successor host's owner-less reopen of a handoff-parked session counted
 * one attachment no connection could release, so the gateway's later close_session left the session open and the main
 * rotation threw session_retirement_unconfirmed (production 2026-10-20 13:02:11Z).
 */
export const PATCH = "host/omo-check/patches/omo-5.1.35-phantom-attach.patch";
export const FIXTURES = "test/fixtures/engine/phantom-attach";
export const ROUTER = "@code-yeongyu/senpi/dist/modes/rpc/session-command-router.js";

type Entry = { state: string; attachments: number; retainOnDisconnect: boolean; reservationKey?: string; detachedAt?: number };
type Model = {
	entry: Entry;
	draining: boolean;
	finalizations: Map<string, unknown>;
	detached: string[];
	releaseUnownedReopen(sessionId: string): boolean;
	claimClose(sessionId: string, options: { drainAttachments: boolean; detach?: boolean }): { finalizer: boolean };
};
type OpenCall = { command: unknown; owner: unknown; options: unknown };
export interface Modules {
	readonly model: (entry: Partial<Entry>, draining?: boolean) => Model;
	readonly reopen: (entry: object) => OpenCall;
	readonly callSite: (owner: string | undefined, options: object | undefined) => string[];
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a successor's parked reopen opens with no owner and no reply, and asks to release its unowned attachment", run: ({ reopen }) => {
		const call = reopen({ sessionPath: "/s/main.jsonl" });
		deepStrictEqual(call, { command: { replayed: "/s/main.jsonl" }, owner: undefined, options: { reply: false, defaults: false, releaseUnowned: true } });
	} },
	{ name: "the reopen's attachment is released as a detach: the retained entry stays open at zero attachments", run: ({ model }) => {
		const m = model({});
		strictEqual(m.releaseUnownedReopen("rpc-1"), true);
		deepStrictEqual([m.entry.state, m.entry.attachments, m.detached, m.finalizations.size], ["open", 0, ["/s/main.jsonl"], 0]);
		strictEqual(typeof m.entry.detachedAt, "number");
	} },
	{ name: "after the release, one close by the real owner ends the session whether it attached before or after", run: ({ model }) => {
		for (const ownerFirst of [true, false]) {
			const m = model({});
			if (ownerFirst) m.entry.attachments += 1;
			strictEqual(m.releaseUnownedReopen("rpc-1"), true);
			if (!ownerFirst) m.entry.attachments += 1;
			strictEqual(m.entry.attachments, 1);
			deepStrictEqual(m.claimClose("rpc-1", { drainAttachments: false }), { finalizer: true });
			strictEqual(m.entry.state, "closing");
		}
	} },
	{ name: "a draining host or a non-retained entry keeps the attachment", run: ({ model }) => {
		const draining = model({}, true);
		strictEqual(draining.releaseUnownedReopen("rpc-1"), false);
		deepStrictEqual([draining.entry.state, draining.entry.attachments], ["open", 1]);
		const plain = model({ retainOnDisconnect: false });
		strictEqual(plain.releaseUnownedReopen("rpc-1"), false);
		deepStrictEqual([plain.entry.state, plain.entry.attachments], ["open", 1]);
	} },
	{ name: "only an owner-less open that asks for it releases; a connection's open keeps its attachment", run: ({ callSite }) => {
		deepStrictEqual(callSite(undefined, { reply: false, defaults: false, releaseUnowned: true }), ["rpc-1"]);
		deepStrictEqual(callSite("conn-1", { releaseUnowned: true }), []);
		deepStrictEqual(callSite(undefined, { reply: false, defaults: false }), []);
		deepStrictEqual(callSite(undefined, undefined), []);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+        return this.open(parkedOpenCommand(entry), undefined, { reply: false, defaults: false, releaseUnowned: true });", lines: 1 },
	{ file: PATCH, anchor: "+    releaseUnownedReopen(sessionId) {" },
	{ file: PATCH, anchor: "+            if (owner === undefined && options?.releaseUnowned === true)", lines: 2 },
];

const method = (text: string, name: string): string => {
	const found = new RegExp(`\\n {4}${name}\\([^)]*\\) \\{\\n[\\s\\S]*?\\n {4}\\}\\n`).exec(text)?.[0];
	if (!found) throw new Error(`${name}_missing`);
	return found;
};

const teardown = async (fixtures: string) => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-phantom-attach-"));
	try {
		copyFileSync(join(fixtures, "session-teardown.js"), join(dir, "session-teardown.js"));
		writeFileSync(join(dir, "session-registry.js"), "export class RpcSessionRegistryError extends Error { constructor(code) { super(code); this.code = code; } }\n");
		return await import(join(dir, "session-teardown.js"));
	} finally {
		rmSync(dir, { recursive: true });
	}
};

/** Applies the repo's patch to the fixture copy of the router with the gateway's own patcher. */
export const load = async (src: string, root: string): Promise<Modules> => {
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts"));
	const fixtures = join(root, FIXTURES);
	const changes: Map<string, string> = applyPatch(readFileSync(join(root, PATCH), "utf8"), (path: string) => {
		if (path !== ROUTER) throw new Error(`unexpected_patch_path:${path}`);
		return readFileSync(join(fixtures, "session-command-router.js"), "utf8");
	});
	const text = changes.get(ROUTER) ?? "";
	const methods = ["reopenParked", "releaseUnownedReopen", "claimClose", "tryClaimClose"].map((name) => method(text, name)).join(",");
	const holder = new Function("parkedOpenCommand", `return {${methods}};`)((entry: { sessionPath: string }) => ({ replayed: entry.sessionPath }));
	const site = /await this\.releaseOwnedSession\(openedSession\.sessionId\);\n {12}\}\n([\s\S]*?)\n {12}const replyState =/.exec(text)?.[1];
	if (site === undefined) throw new Error("release_call_site_missing");
	const runSite = new Function("owner", "options", "openedSession", site);
	const { beginSessionClose } = await teardown(fixtures);
	return {
		model: (overrides, draining = false) => {
			const entry: Entry = { state: "open", attachments: 1, retainOnDisconnect: true, reservationKey: "/s/main.jsonl", ...overrides };
			const detached: string[] = [];
			const host = { get: (handle: string) => (handle === "rpc-1" ? entry : undefined), now: () => 1, markDetached: (key: string) => detached.push(key) };
			const m = Object.assign(Object.create(holder), {
				entry, draining, detached,
				finalizations: new Map<string, unknown>(),
				createFinalization: () => ({ promise: Promise.resolve() }),
				registry: {
					peek: (handle: string) => host.get(handle),
					beginClose: (handle: string, onRole: unknown, options: unknown) => beginSessionClose(host, handle, onRole, options),
				},
			});
			return m as Model;
		},
		reopen: (entry) => {
			let call: OpenCall | undefined;
			holder.reopenParked.call({ open: (command: unknown, owner: unknown, options: unknown) => { call = { command, owner, options }; } }, entry);
			if (!call) throw new Error("reopen_did_not_open");
			return call;
		},
		callSite: (owner, options) => {
			const released: string[] = [];
			runSite.call({ releaseUnownedReopen: (sessionId: string) => released.push(sessionId) }, owner, options, { sessionId: "rpc-1" });
			return released;
		},
	};
};

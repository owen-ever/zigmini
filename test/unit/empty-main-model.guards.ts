import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OmoRpc } from "../../src/omo/generations.ts";
import type { Guard } from "../fixtures/mutation.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { within } from "../contract/question-notifications.harness.ts";

type Modules = {
	hub: typeof import("../../src/hub.ts");
	approvals: typeof import("../../src/approvals.ts");
	store: typeof import("../../src/store.ts");
};
type OpenState = { messageCount: number; isStreaming: boolean; pendingModelSwitch?: { provider: string; id: string } };
const initial = { provider: "fixture-a", id: "shared", name: "A" };
const saved = { provider: "fixture-b", id: "shared", name: "B" };
const next = { provider: "fixture-b", id: "next", name: "C" };
const source = { channel: "web", adapter: "fixture" } as const;

async function fixture(modules: Modules, callback: (folder: {
	hub: InstanceType<Modules["hub"]["Hub"]>;
	select(model: typeof saved): void;
	pauseSwitch(): { entered: Promise<void>; release(): void };
	calls: string[];
}) => Promise<void>, options: {
	attached?: boolean; model?: typeof initial; state?: Partial<OpenState>;
} = {}) {
	const root = mkdtempSync(join(tmpdir(), "zgw-empty-main-"));
	const store = new modules.store.Store(root);
	const calls: string[] = [];
	const select = (model: typeof saved) => store.setSetting("omo.model", JSON.stringify({ provider: model.provider, modelId: model.id }));
	let model = options.model ?? initial;
	let switchGate: { entered: ReturnType<typeof Promise.withResolvers<void>>; permit: ReturnType<typeof Promise.withResolvers<void>> } | null = null;
	const path = join(root, "sessions", "zgw-main.jsonl");
	mkdirSync(join(root, "sessions"));
	writeFileSync(path, '{"type":"session"}\n');
	store.setThread("main", path);
	select(saved);
	const rpc: OmoRpc = {
		currentStatus: "ready", protocolInfo: null,
		async command<T>(type: string, args: Record<string, unknown> = {}): Promise<T> {
			const state = { sessionId: "durable", model, messageCount: 0, isStreaming: false, ...options.state };
			let response: unknown = {};
			if (type === "open_session") response = { sessionId: "handle", attached: options.attached ?? false, state };
			if (type === "get_state") response = state;
			if (type === "get_available_models") response = { models: [initial, saved, next] };
			if (type === "prompt") {
				calls.push(`prompt:${model.provider}/${model.id}`);
				response = { disposition: "started" };
			}
			if (type === "extension_request" && args.name === "zgw.set_model") {
				const target = [initial, saved, next].find(candidate => {
					const request = args.data;
					return typeof request === "object" && request !== null &&
						"provider" in request && "modelId" in request && request.provider === candidate.provider && request.modelId === candidate.id;
				});
				if (!target) throw new Error("fixture_model_target_unknown");
				calls.push(`switch:${target.provider}/${target.id}`);
				const gate = switchGate;
				if (gate) {
					switchGate = null;
					gate.entered.resolve();
					await gate.permit.promise;
				}
				model = target;
				response = { applied: true, current: { provider: target.provider, modelId: target.id }, pending: null };
			}
			return response as T;
		},
		send() {}, start() {}, stop() {}, async resumeUi() {},
	};
	const hub = new modules.hub.Hub(store, new modules.approvals.DialogGate(10_000),
		{ name: "fixture", transcribe: async () => "" },
		{ cwd: root, sessionDir: join(root, "sessions"), permissionPreset: "read-only", sttLanguage: "en" }, () => {});
	try {
		hub.attachOmo(rpc);
		await hub.onOmoStatus("ready");
		await callback({ hub, select, calls, pauseSwitch() {
			const gate = { entered: Promise.withResolvers<void>(), permit: Promise.withResolvers<void>() };
			switchGate = gate;
			return { entered: gate.entered.promise, release: () => gate.permit.resolve() };
		} });
	} finally {
		store.close();
		removeOwnedTemp(root);
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "cold empty open restores across providers before a concurrent first prompt", async run(m) {
		await fixture(m, async ({ hub, calls, pauseSwitch }) => {
			const gate = pauseSwitch();
			const opening = hub.models("main");
			let prompting: Promise<void> | undefined;
			try {
				await within(Promise.race([gate.entered, opening.then(() => { throw new Error("model_read_finished_before_restore"); })]), "entered restore");
				prompting = hub.sendText("main", "Synthetic user input", source, "owner").then(() => {});
				await new Promise<void>(resolve => setImmediate(resolve));
				deepStrictEqual(calls, ["switch:fixture-b/shared"]);
			} finally {
				gate.release();
				await within(Promise.allSettled([opening, prompting]), "released restore");
			}
			strictEqual((await opening).current?.provider, saved.provider);
			await prompting;
			deepStrictEqual(calls, ["switch:fixture-b/shared", "prompt:fixture-b/shared"]);
		});
	} },
	{ name: "a newer saved global selection wins during the cold-empty switch", async run(m) {
		await fixture(m, async ({ hub, select, calls, pauseSwitch }) => {
			const gate = pauseSwitch();
			const opening = hub.models("main");
			try {
				await within(Promise.race([gate.entered, opening.then(() => { throw new Error("model_read_finished_before_restore"); })]), "entered restore");
				// Store boundary of a simultaneous selection while the first model RPC is in flight.
				select(next);
			} finally {
				gate.release();
				await within(Promise.allSettled([opening]), "released restore");
			}
			strictEqual((await opening).current?.id, next.id);
			await hub.sendText("main", "Synthetic user input", source, "owner");
			deepStrictEqual(calls, ["switch:fixture-b/shared", "switch:fixture-b/next", "prompt:fixture-b/next"]);
		});
	} },
	{ name: "equal, nonempty, retained, streaming and pending opens never make a restore switch", async run(m) {
		for (const options of [
			{ model: saved }, { state: { messageCount: 2 } }, { attached: true }, { state: { isStreaming: true } },
			{ state: { pendingModelSwitch: next } },
		]) {
			await fixture(m, async ({ hub, calls }) => {
				strictEqual((await hub.models("main")).current?.provider, (options.model ?? initial).provider);
				deepStrictEqual(calls, []);
			}, options);
		}
	} },
];

export async function load(src: string): Promise<Modules> {
	return { hub: await import(join(src, "hub.ts")), approvals: await import(join(src, "approvals.ts")),
		store: await import(join(src, "store.ts")) };
}

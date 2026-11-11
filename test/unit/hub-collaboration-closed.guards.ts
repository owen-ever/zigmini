import { strictEqual } from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";

// A prompt that finishes after its engine disconnected runs its `finally` on a Hub whose Store the restart already
// closed (test/contract/agent-compaction.contract.test.ts "agent (f)"). The collaboration dispatchers it calls there
// must check the Hub's liveness before they read the Store. The modules are parameters so
// test/mutation/hub-collaboration-closed.test.ts can run these guards against a mutated copy of src/.

export async function load(src: string) {
	return {
		storage: await import(join(src, "store.ts")) as typeof import("../../src/store.ts"),
		hub: await import(join(src, "hub.ts")) as typeof import("../../src/hub.ts"),
		approvals: await import(join(src, "approvals.ts")) as typeof import("../../src/approvals.ts"),
		files: await import(join(src, "agent/files.ts")) as typeof import("../../src/agent/files.ts"),
		collaboration: await import(join(src, "agent/collaboration.ts")) as typeof import("../../src/agent/collaboration.ts"),
	};
}
type Modules = Awaited<ReturnType<typeof load>>;

/** A Hub with its collaboration lifecycle on a real Store, disconnected from its engine and then left with a closed Store. */
async function closedHub(m: Modules, body: (hub: InstanceType<Modules["hub"]["Hub"]>) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-hub-closed-"));
	const store = new m.storage.Store(join(dir, "gateway.sqlite"));
	try {
		const files = new m.files.AgentFileStore({ ZIGMINI_HOME: dir });
		const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60000), { name: "fake", transcribe: async () => "" },
			{ cwd: dir, sessionDir: join(dir, "sessions"), permissionPreset: "full-access", sttLanguage: "en", agents: files }, () => {});
		new m.collaboration.AgentCollaboration({ hub, store, files, owner: () => ({ ownerRef: "owner:fixture" }) }, "token");
		// The restart order: the engine disconnects the old Hub, then the old Store closes.
		await hub.onOmoStatus("disconnected");
		store.close();
		await body(hub);
	} finally {
		store.close();
		const trash = Bun.spawn(["/usr/bin/trash", dir], { stdout: "ignore", stderr: "pipe" });
		const [exit, stderr] = await Promise.all([trash.exited, new Response(trash.stderr).text()]);
		strictEqual(exit, 0, stderr);
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "CLOSED-1 a disconnected Hub's collaboration dispatch resolves without reading its closed Store", run: m => closedHub(m, async hub => {
		// When a late prompt continuation dispatches its conversation's next collaboration input.
		// Then nothing is dispatched and nothing throws (a closed Store throws RangeError on any read).
		strictEqual(await hub.dispatchCollaboration("main"), undefined);
	}) },
	{ name: "CLOSED-2 a disconnected Hub wakes no collaboration replies and does not read its closed Store", run: m => closedHub(m, async hub => {
		strictEqual(hub.wakeCollaborationReplies(), undefined);
	}) },
];

/** Hand-written source regressions each guard must kill; the mutation suite samples them with a fresh seed. */
export const CLOSED_MUTANTS: readonly { readonly id: string; readonly file: string; readonly anchor: string; readonly offset: number;
	readonly remove: string; readonly replace: string }[] = [
	{ id: "dispatch-reads-before-liveness", file: "src/hub.ts", anchor: "if (!lifecycle || !available()) return Promise.resolve();", offset: 0,
		remove: "!lifecycle || !available()", replace: "!lifecycle" },
	{ id: "dispatch-liveness-and", file: "src/hub.ts", anchor: "if (!lifecycle || !available()) return Promise.resolve();", offset: 0,
		remove: "!lifecycle || !available()", replace: "!lifecycle && !available()" },
	{ id: "dispatch-liveness-negation", file: "src/hub.ts", anchor: "if (!lifecycle || !available()) return Promise.resolve();", offset: 0,
		remove: "!available()", replace: "available()" },
	{ id: "wake-guard-removed", file: "src/hub.ts", anchor: "wakeCollaborationReplies(): void {", offset: 2,
		remove: 'if (this.omoStatus !== "ready") return;', replace: "void 0;" },
	{ id: "wake-guard-inverted", file: "src/hub.ts", anchor: "wakeCollaborationReplies(): void {", offset: 2,
		remove: 'this.omoStatus !== "ready"', replace: 'this.omoStatus === "ready"' },
];

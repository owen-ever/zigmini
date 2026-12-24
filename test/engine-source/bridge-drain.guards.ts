import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DRAIN_REQUEST_VARIABLE, drainRequestFile, requestDrain } from "../../src/engine/drain-request.ts";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// senpi 2026.12.23-4 ignores a SIGUSR1 that no drain request backs (senpi#7044), and only its own supervisor's request counted.
// The gateway's bridge runs the engine without that supervisor, so from the second update on the old engine would keep every
// session until the deadline ended it. The bridge-drain patch lets the engine read the request the bridge writes
// (src/engine/drain-request.ts). test/contract/generation-handoff.contract.test.ts holds the whole handoff between two engines.
const NAME = "bridge-drain";
const CHANNELS = "packages/coding-agent/src/modes/rpc/host-drain-channels.ts";
const PATCH = patchFile("senpi", NAME);

interface Host {
	readonly drain: () => void;
	readonly draining: () => boolean;
	readonly log: (message: string) => void;
	readonly endpoint: () => { readonly socket: string; readonly instanceId: string };
}
export interface Modules {
	readonly arm: (host: Host) => unknown;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	return { arm: (await importPlaced(source, [CHANNELS]))[CHANNELS]!.armHostDrainChannels as Modules["arm"], targets: source.targets };
}

/** What one SIGUSR1 does to a serving engine, and the name a command of its sessions would inherit. The listener the engine adds is called directly. */
async function signalled({ arm }: Modules, bridge: { readonly names: boolean; readonly asks: boolean }): Promise<{ readonly engine: string; readonly inherited: string | undefined }> {
	const folder = mkdtempSync(join(tmpdir(), "zgw-bridge-drain-"));
	const socket = join(folder, "rpc.sock"), file = drainRequestFile(socket);
	const before = process.listeners("SIGUSR1"), kept = process.env[DRAIN_REQUEST_VARIABLE];
	const added = () => process.listeners("SIGUSR1").filter((listener) => !before.includes(listener));
	try {
		delete process.env[DRAIN_REQUEST_VARIABLE];
		if (bridge.names) process.env[DRAIN_REQUEST_VARIABLE] = file;
		const { promise, resolve } = Promise.withResolvers<string>();
		arm({ drain: () => resolve("hands over"), draining: () => false, endpoint: () => ({ socket, instanceId: "engine-1" }),
			log: (message) => { if (message.startsWith("ignored SIGUSR1")) resolve("keeps serving"); } });
		const inherited = process.env[DRAIN_REQUEST_VARIABLE];
		if (bridge.asks) requestDrain(file);
		for (const listener of added()) listener("SIGUSR1");
		return { engine: await promise, inherited };
	} finally {
		for (const listener of added()) process.off("SIGUSR1", listener);
		delete process.env[DRAIN_REQUEST_VARIABLE];
		if (kept !== undefined) process.env[DRAIN_REQUEST_VARIABLE] = kept;
		rmSync(folder, { recursive: true, force: true });
	}
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "the bridge's drain request backs its signal, so the engine hands its sessions over", async run(m) {
		strictEqual((await signalled(m, { names: true, asks: true })).engine, "hands over");
	} },
	{ name: "a command of a session does not inherit the name of the request file", async run(m) {
		strictEqual((await signalled(m, { names: true, asks: true })).inherited, undefined);
	} },
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a signal without a request changes nothing", async run(m) {
		strictEqual((await signalled(m, { names: true, asks: false })).engine, "keeps serving");
	} },
	{ name: "a request in a file the bridge did not name changes nothing", async run(m) {
		strictEqual((await signalled(m, { names: false, asks: true })).engine, "keeps serving");
	} },
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes only the drain channels", run: ({ targets }) => deepStrictEqual(targets, [CHANNELS]) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+\tconst bridgeRequest = process.env.ZGW_DRAIN_REQUEST_FILE;", lines: 3 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "other-name", pattern: /= process\.env\.ZGW_DRAIN_REQUEST_FILE;/g, replace: () => "= process.env.ZGW_DRAIN_REQUEST;" },
	{ name: "name-inherited", pattern: /delete process\.env\.ZGW_DRAIN_REQUEST_FILE;/g, replace: () => "" },
	{ name: "request-not-read", pattern: /relays\.push\(bridgeRequest\)/g, replace: () => "relays.slice()" },
];

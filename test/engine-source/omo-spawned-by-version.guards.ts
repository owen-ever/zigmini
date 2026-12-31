import { deepStrictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile, SERIES } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 965: the spawned-by-version patch. The task tool reads from the engine's version name whether a child session can be given its
// ancestry (`spawnedBy`), and it could not read the name of an engine zigmini builds: the child's session then named no root session,
// and with task.allowedProviders set no child started. The guards take the name from src/engine/build-id.ts and the release from
// series.json, so another shape of the name or another reader in the next release fails here. They run the real open of a child on the
// engine host and the real launch of a child as its own process.
const NAME = "spawned-by-version";
const PATCH = patchFile("omo", NAME);
const SRC = "packages/senpi-task/src/runners";
const FILES = { reader: "engine-spawned-by.ts", host: "rpc-host/session-client-opening.ts", process: "rpc/spawn.ts" } as const;

type Fn = (...args: unknown[]) => unknown;
export interface Modules {
	readonly at: (file: keyof typeof FILES, name: string) => Fn;
	readonly targets: readonly string[];
	readonly tree: string;
	/** The version names of our engine: with a version of its own, and as the engines up to 5.1.188-zgw.1 had it. */
	readonly built: string;
	readonly builtBefore: string;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const modules = await importPlaced(source, Object.values(FILES).map((file) => `${SRC}/${file}`));
	const { engineVersions } = await import(join(src, "engine/build-id.ts")) as typeof import("../../src/engine/build-id.ts");
	const release = JSON.parse(readFileSync(join(root, SERIES), "utf8")) as { readonly omo: string; readonly senpi: string };
	return {
		targets: source.targets,
		tree: source.tree,
		built: engineVersions(release, { version: "0.0.6-beta", revision: 1 }).senpi,
		builtBefore: engineVersions(release, { revision: 1 }).senpi,
		at(file, name) {
			const value = modules[`${SRC}/${FILES[file]}`]?.[name];
			if (typeof value !== "function") throw new Error(`engine_source_export_missing:${name}`);
			return value as Fn;
		},
	};
}

const ANCESTRY = { parentSessionId: "parent", rootSessionId: "root", taskId: "st_child" };
const REFUSED = "refused";

/** What the reader says of an engine: [it takes the ancestry, it refuses a request outside task.allowedProviders]. */
const read = (m: Modules, version: string | undefined) => [m.at("reader", "engineAcceptsSpawnedBy")(version), m.at("reader", "engineRefusesProviderRequestsAt")(version)];

/** The ancestry a child gets that opens on a host with this engine version; `listed`: task.allowedProviders is set. */
async function onHost(m: Modules, engineVersion: string, listed = false): Promise<unknown> {
	let sent: { readonly spawnedBy?: unknown } | undefined;
	const client = { onEvent() {}, start: async () => {}, stop: async () => {}, openSession: async (wire: typeof sent) => { sent = wire; return { sessionId: "child" }; } };
	try {
		await m.at("host", "openHostSessionConnection")(
			{ spawnedBy: ANCESTRY, sessionPath: "/tmp/child.jsonl", cwd: "/tmp", kind: "worker", context: {}, retainOnDisconnect: true, autoTitle: false, ...(listed ? { requireSpawnedBy: true } : {}) },
			{ socketPath: "/tmp/host.sock", keyRoot: "/tmp", createClient: async () => client, socketAccepts: async () => true, onDisconnect() {}, onEvent() {}, bindClient: () => true,
				probeProtocolInfo: async () => ({ protocolVersion: 1, engineVersion,
					capabilities: ["multi_session", "extension_events", "session_context", "session_kind", "retry_fallback_profile"] }) });
	} catch {
		return REFUSED;
	}
	return sent?.spawnedBy;
}

/** The same for a child that is launched as a process of its own. */
function asProcess(m: Modules, engineVersion: string, listed = false): unknown {
	try {
		const { args } = m.at("process", "buildRpcSpawn")(
			{ task_id: "st_child", cwd: "/tmp", state_dir: "/tmp/state/st_child", prompt: "", parent_session_id: "parent", root_session_id: "root", ...(listed ? { requireAncestry: true } : {}) },
			{ isBunBinary: false, execPath: "bun", platform: "darwin", parentEnv: {}, resolveRpcEntry: () => "rpc-entry.js", resolveSenpiExecutable: () => null, engineVersion, onWarning() {} },
		) as { readonly args: readonly string[] };
		const at = args.indexOf("--spawned-by");
		return at < 0 ? undefined : JSON.parse(args[at + 1]!);
	} catch {
		return REFUSED;
	}
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "an engine zigmini builds is read as the release it is built from", run(m) {
		deepStrictEqual([read(m, m.built), read(m, m.builtBefore)], [[true, true], [true, true]]);
	} },
	{ name: "our name behind an older release claims nothing that release cannot do", run(m) {
		deepStrictEqual(["2026.10.24-3", "2026.10.24-4", "2026.12.16-8", "2026.12.16-9"].map((release) => read(m, `${release}.zigmini.0.0.6-beta`)),
			[[false, false], [true, false], [true, false], [true, true]]);
	} },
	{ name: "a child on the engine host gets its ancestry", async run(m) {
		deepStrictEqual(await onHost(m, m.built), ANCESTRY);
	} },
	{ name: "a child in a process of its own gets its ancestry", run(m) {
		deepStrictEqual(asProcess(m, m.built), ANCESTRY);
	} },
	{ name: "with task.allowedProviders set a child still starts, on the host and as a process", async run(m) {
		deepStrictEqual([await onHost(m, m.built, true), asProcess(m, m.built, true)], [ANCESTRY, ANCESTRY]);
	} },
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "upstream's own names are read as before", async run(m) {
		deepStrictEqual(["2026.10.24", "2026.10.24-3", "2026.10.24-4", "2026.10.100-1", "2026.12.16-8", "2026.12.16-9", "2026.12.23-4+1758000000.abc1234", "2026.9.18+1758000000.abc1234"].map((name) => read(m, name)),
			[[false, false], [false, false], [true, false], [true, false], [true, false], [true, true], [true, true], [false, false]]);
		deepStrictEqual([await onHost(m, "2026.12.23-4", true), asProcess(m, "2026.12.23-4", true)], [ANCESTRY, ANCESTRY]);
		deepStrictEqual([await onHost(m, "2026.10.24-3"), await onHost(m, "2026.10.24-3", true), asProcess(m, "2026.10.24-3"), asProcess(m, "2026.10.24-3", true)],
			[undefined, REFUSED, undefined, REFUSED]);
	} },
	{ name: "a name that does not start with a release is not trusted", run(m) {
		const names = ["dev-build", "", undefined, "5.1.188-zigmini.0.0.6-beta", "2026.12.23-4zigmini", "2026.12.23-4.", "2026.12.23-4-zigmini.0.0.6-beta", "2026.12.23.4"];
		deepStrictEqual(names.filter((name) => read(m, name).includes(true)), []);
	} },
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes only the reader", run: ({ targets }) => deepStrictEqual(targets, [`${SRC}/${FILES.reader}`]) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+const ENGINE_VERSION = ", lines: 1 },
	{ file: "src/engine/build-id.ts", anchor: "senpi: `${upstream.senpi.includes(", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "own-name-unread", pattern: /\(\?:\\\.\[0-9A-Za-z\.-\]\+\)\?/g, replace: () => "" },
	{ name: "own-name-required", pattern: /(?<=\[0-9A-Za-z\.-\]\+\))\?/g, replace: () => "" },
	{ name: "own-name-without-dash", pattern: /\[0-9A-Za-z\.-\]/g, replace: () => "[0-9A-Za-z.]" },
	{ name: "anything-behind", pattern: /\\\.\[0-9A-Za-z\.-\]\+/g, replace: () => ".*" },
	{ name: "counter-lost", pattern: /\(\?:-\(\\d\+\)/g, replace: () => "(?:-(?:\\d+)()" },
	{ name: "build-metadata-unread", pattern: /\(\?:\\\+\.\*\)\?/g, replace: () => "" },
	{ name: "own-name-behind-a-dash", pattern: /\}\.\$\{own\}/g, replace: () => "}-${own}" },
];

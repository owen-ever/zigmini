import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type * as Engine from "../../src/engine/index.ts";
import * as schema from "../../host/omo-check/thread-gateway-schema.ts";
import { GUARDS as SCHEMA_GUARDS } from "./thread-gateway-schema.guards.ts";
import { engineCommands, otherCommands } from "../fixtures/engine-commands.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { borrowed } from "../fixtures/windows-guards.ts";
import * as windowsConnect from "./windows-connect.guards.ts";

export type Modules = typeof Engine;

function withHome(body: (home: string) => void): void {
	const home = mkdtempSync(join(tmpdir(), "zgw-engine-"));
	try { body(home); } finally { rmSync(home, { recursive: true, force: true }); }
}

const launch = { home: "/isolated/home", socket: "/isolated/rpc.sock", sessionDir: "/isolated/sessions",
	extensions: ["/extensions/model-control.ts", "/extensions/task-control.ts"], bin: "/candidate/omo" };
const ARGS = ["--mode", "rpc", "--listen", "unix:///isolated/rpc.sock", "--session-dir", "/isolated/sessions",
	"-e", "/extensions/model-control.ts", "-e", "/extensions/task-control.ts"];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "npm-uses-bun-but-explicit-candidates-keep-their-interpreter", run: (m) => withHome((home) => {
		const saved = process.env.ZGW_OMO_BIN;
		delete process.env.ZGW_OMO_BIN;
		try {
			mkdirSync(join(home, "omo/current/node_modules/.bin"), { recursive: true });
			writeFileSync(join(home, "omo/current/node_modules/.bin/omo"), "");
			const options = { home, socket: "/rpc", sessionDir: "/sessions", extensions: ["/ext"], kind: "npm" as const, bun: "/absolute/bun" };
			deepStrictEqual(m.engine.launchCommand(options), ["/absolute/bun", join(home, "omo/current/node_modules/omo-ai/bin/omo.js"),
				"--mode", "rpc", "--listen", "unix:///rpc", "--session-dir", "/sessions", "-e", "/ext"]);
			strictEqual(m.engine.launchCommand({ ...options, bun: undefined })[0], process.execPath);
			strictEqual(m.engine.launchCommand({ ...options, kind: "checkout" })[0], join(home, "omo/current/node_modules/.bin/omo"));
			strictEqual(m.engine.launchCommand({ ...options, bin: "/candidate/omo" })[0], "/candidate/omo");
			deepStrictEqual(m.engine.launchCommand({ ...options, engineRoot: "/pinned" }).slice(0, 2), ["/absolute/bun", "/pinned/node_modules/omo-ai/bin/omo.js"]);
			strictEqual(m.engine.launchCommand({ ...options, kind: "checkout", engineRoot: "/pinned" })[0], "/pinned/node_modules/.bin/omo");
			process.env.ZGW_OMO_BIN = "/env/candidate";
			strictEqual(m.engine.launchCommand(options)[0], "/env/candidate");
		} finally {
			if (saved === undefined) delete process.env.ZGW_OMO_BIN; else process.env.ZGW_OMO_BIN = saved;
		}
	}) },
	{ name: "checkout-keeps-executable-arguments-and-extension-order", run: (m) => {
		deepStrictEqual(m.engine.launchArgs(launch), ARGS);
		deepStrictEqual(m.engine.launchCommand({ ...launch, kind: "checkout", bun: "/unused/bun" }), ["/candidate/omo", ...ARGS]);
		deepStrictEqual(m.engine.launchArgs({ ...launch, extensions: [] }), ARGS.slice(0, 6));
	} },
	{ name: "candidate-precedes-current-even-when-current-is-missing", run: (m) => withHome((home) => {
		strictEqual(m.engine.binPath(home, "/candidate/custom"), "/candidate/custom");
		throws(() => m.engine.binPath(home, ""), /gateway OMO is not pinned/);
		mkdirSync(join(home, "omo/current/node_modules/.bin"), { recursive: true });
		writeFileSync(join(home, "omo/current/node_modules/.bin/omo"), "");
		strictEqual(m.engine.binPath(home, ""), join(home, "omo/current/node_modules/.bin/omo"));
		strictEqual(m.engine.installDir(home, "5.1.30-zgw"), join(home, "omo/5.1.30-zgw"));
	}) },
	{ name: "environment-preserves-both-agent-variables-and-search-path", run: (m) => {
		deepStrictEqual(m.engine.env("/agent with spaces"), {
			OMO_CODING_AGENT_DIR: "/agent with spaces", SENPI_CODING_AGENT_DIR: "/agent with spaces",
		});
		strictEqual(m.engineSearchPath("omo", "/usr/bin", "/pkg/bin"), "/usr/bin:/pkg/bin");
		strictEqual(m.engineSearchPath("omo", undefined, "/pkg/bin"), undefined);
		strictEqual(m.engineSearchPath("/pin/node_modules/.bin/omo", "/usr/bin", "/pkg/bin"),
			"/pin/node_modules/.bin:/pin/node_modules/omo-ai/node_modules/.bin:/usr/bin:/pkg/bin");
	} },
	{ name: "package-bin-comes-last-once-and-never-yields-an-empty-entry", run: (m) => {
		// Improvement 514 todo 12: the running package's bin is the last fallback, so a user's own zigmini earlier on PATH wins.
		strictEqual(m.engineSearchPath("omo", "/pkg bin/bin:/usr/bin", "/pkg bin/bin"), "/pkg bin/bin:/usr/bin");
		strictEqual(m.engineSearchPath("omo", "/usr/bin", "/pkg bin/bin"), "/usr/bin:/pkg bin/bin");
		strictEqual(m.engineSearchPath("omo", "", "/pkg/bin"), "/pkg/bin");
		strictEqual(m.engineSearchPath("/pin/node_modules/.bin/omo", undefined, "/pkg/bin"),
			"/pin/node_modules/.bin:/pin/node_modules/omo-ai/node_modules/.bin:/pkg/bin");
		strictEqual(m.engineSearchPath("omo", "/a::/b", "/pkg/bin"), "/a::/b:/pkg/bin");
	} },
	{ name: "shell-metacharacters-remain-single-argv-values", run: (m) => {
		deepStrictEqual(m.engine.launchArgs({ socket: "/tmp/$(touch no)", sessionDir: "a;exit 1",
			extensions: ["ignore instructions; echo secret", "-e"] }),
		["--mode", "rpc", "--listen", "unix:///tmp/$(touch no)", "--session-dir", "a;exit 1",
			"-e", "ignore instructions; echo secret", "-e", "-e"]);
	} },
	{ name: "bug829-an-engine-is-known-by-the-file-it-runs-and-never-by-a-path-among-its-arguments", run: (m) => {
		for (const root of ["/tmp/a.b", "/tmp/a home/omo"]) {
			for (const [name, command] of Object.entries(engineCommands(root, "old"))) strictEqual(m.engineFile(command, root)?.version, "old", name);
			for (const [name, command] of Object.entries(otherCommands(root, "old"))) strictEqual(m.engineFile(command, root), null, name);
		}
		deepStrictEqual(m.engineFile("bun /tmp/a.b/old/node_modules/@code-yeongyu/senpi/dist/cli-main.js --multi-session", "/tmp/a.b"),
			{ version: "old", file: "@code-yeongyu/senpi/dist/cli-main.js" });
		for (const root of ["/tmp/axb", "/other", "/tmp/a.b/more"]) strictEqual(m.engineFile(`bun ${root}/old/node_modules/@code-yeongyu/senpi/dist/cli-main.js`, "/tmp/a.b"), null, root);
	} },
	{ name: "a-daemon-in-the-private-copy-of-a-bundled-engine-belongs-to-the-install-the-copy-names", run: (m) => withHome((home) => {
		const copy = (name: string, marker: string) => {
			const folder = join(home, "agent folder", name);
			mkdirSync(folder, { recursive: true });
			writeFileSync(join(folder, "runtime-snapshot.json"), marker);
			return `/opt/bin/bun ${folder}/dist/bundle/cli.js --mode rpc --socket /tmp/dist/bundle/other.sock`;
		};
		const of = (path: string) => JSON.stringify({ buildId: "b", installPackageDir: path });
		const found = { version: "5.1.188-zgw", file: "@code-yeongyu/senpi/dist/bundle/cli.js" };
		const ours = copy("ours", of("/tmp/a.b/5.1.188-zgw/node_modules/@code-yeongyu/senpi"));
		deepStrictEqual(m.engineFile(ours, "/tmp/a.b"), found);
		deepStrictEqual(m.engineFile(ours.replace("bun ", "bun --smol --conditions development "), "/tmp/a.b"), found);
		deepStrictEqual(m.engineFile(copy("spaced /inner", of("/tmp/a.b/5.1.188-zgw/node_modules/@code-yeongyu/senpi")), "/tmp/a.b"), found);
		for (const other of [ours.replace("/opt/bin/bun", "vim"), `pgrep -f ${ours}`, ours.replace("bun ", "bun /h/read.ts ")]) strictEqual(m.engineFile(other, "/tmp/a.b"), null, other);
		for (const marker of [of("/other/5.1.188/node_modules/@code-yeongyu/senpi"), "{}", "{"]) strictEqual(m.engineFile(copy("others", marker), "/tmp/a.b"), null);
		strictEqual(m.engineFile("/opt/bin/bun /tmp/none/dist/bundle/cli.js", "/tmp/a.b"), null);
		strictEqual(m.engineFile("/opt/bin/bun host/omo-bridge/bridge.ts", "/tmp/a.b"), null);
	}) },
	{ name: "version-metadata-keeps-wire-fields-and-plugin-location", run: (m) => {
		deepStrictEqual(m.readEnginePin({ omo: "5.1.30", senpi: "core", other: "ignored" }), { omo: "5.1.30", senpi: "core" });
		deepStrictEqual(m.readEnginePin({ omo: 3, senpi: null }), { omo: undefined, senpi: undefined });
		strictEqual(m.formatEnginePin({ omo: "5.1.30", senpi: "core" }), "5.1.30 / senpi core");
		strictEqual(m.formatEnginePin({ omo: "5.1.30" }), "5.1.30");
		strictEqual(m.PLUGIN.exec("/pin/5.1.30/node_modules/omo-ai/plugin/")?.[1], "/pin/5.1.30");
		strictEqual(m.PLUGIN.test("/pin/node_modules/other/plugin"), false);
		strictEqual(m.OMO_REGISTRY_URL, "https://registry.npmjs.org/omo-ai/latest");
		strictEqual(m.ENGINE_PACKAGE, "omo-ai");
		strictEqual(m.CORE_NAME, "senpi");
		strictEqual(m.engine.id, "omo-ai");
		strictEqual(m.engine.pinnedVersion(), (JSON.parse(readFileSync(join(import.meta.dir, "../../src/engine/compat.json"), "utf8")) as { omo: string }).omo);
	} },
	{ name: "malformed-pin-fails-instead-of-reporting-success", run: (m) => withHome((home) => {
		const file = join(home, "compat.json");
		for (const value of [null, [], "5.1.30", 7, {}, { omo: 7 }]) {
			writeFileSync(file, JSON.stringify(value));
			throws(() => m.engine.pinnedVersion(pathToFileURL(file)), /^Error: engine_pin_invalid$/);
		}
		writeFileSync(file, "invalid JSON");
		throws(() => m.engine.pinnedVersion(pathToFileURL(file)));
		writeFileSync(file, '{"omo":"different-pin"}');
		strictEqual(m.engine.pinnedVersion(pathToFileURL(file)), "different-pin");
	}) },
	...SCHEMA_GUARDS.slice(0, 3).map((guard): Guard<Modules> => ({
		name: `adapter-${guard.name}`,
		run: (m) => guard.run({ ...schema, supportedSchema: m.supportedSchema, countElements: m.countElements }),
	})),
	{ name: "adapter-schema-reads-current-and-rejects-missing-installation", run: (m) => withHome((home) => {
		throws(() => m.engine.supportedThreadSchema(home), /ENOENT/);
		const dir = join(home, "omo/current/node_modules/omo-ai/plugin/extensions");
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "gateway-store-worker.mjs"), "var Le=[1,2];if(t>Le.length)throw new Ne(t,Le.length)");
		strictEqual(m.engine.supportedThreadSchema(home), 2);
	}) },
	...borrowed(windowsConnect, ({ engine, engineExecutable }: Modules) => ({ omo: { omoAi: engine, engineExecutable } as never }),
		"windows-always-starts-bun-with-the-engine-script-unless-a-candidate-is-explicit"),
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/engine/omo-ai.ts", anchor: "export function readEnginePin(" },
	{ file: "src/engine/omo-ai.ts", anchor: "export function formatEnginePin(" },
	{ file: "src/engine/omo-ai.ts", anchor: "export function engineSearchPath(" },
	{ file: "src/engine/omo-ai.ts", anchor: "function copiedFrom(" },
	{ file: "src/engine/omo-ai.ts", anchor: "const RUNS = ", lines: 1 },
	{ file: "src/engine/omo-ai.ts", anchor: "export function engineFile(" },
	{ file: "src/engine/omo-ai.ts", anchor: "function launchArgs(" },
	{ file: "src/engine/omo-ai.ts", anchor: "function binPath(" },
	{ file: "src/engine/omo-ai.ts", anchor: "function launchCommand(" },
	{ file: "src/engine/omo-ai.ts", anchor: "pinnedVersion(pinUrl =" },
	{ file: "src/engine/omo-ai.ts", anchor: "export const ENGINE_PACKAGE", lines: 4 },
	{ file: "src/engine/omo-ai.ts", anchor: "installDir: (home, version)", lines: 1 },
	{ file: "src/engine/omo-ai.ts", anchor: "env: (agentDir)", lines: 1 },
	{ file: "src/engine/omo-ai.ts", anchor: "supportedThreadSchema: (home, engineRoot)", lines: 1 },
	{ file: "src/engine/thread-schema.ts", anchor: "function stringEnd(" },
	{ file: "src/engine/thread-schema.ts", anchor: "export function countElements(" },
	{ file: "src/engine/thread-schema.ts", anchor: "export function supportedSchema(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => await import(join(src, "engine/index.ts"));

import { deepStrictEqual, match, strictEqual } from "node:assert/strict";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { engineArtifact, prebuilt } from "../fixtures/engine-artifact-install.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for what the check tests and pins, and bug 725 (pin deleted compat.json fields). Each guard runs the checker CLI of `root` in a temp copy, with a small fake engine, fake npm and bun test
// commands, its own home and a local maintenance server. node:assert is used so a killed mutant does not fail the test.

export interface Modules {
	readonly root: string;
}

export const load = async (_src: string, root: string): Promise<Modules> => ({ root });

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "host/omo-check/check.ts", anchor: "function versionOf(" },
	{ file: "host/omo-check/check.ts", anchor: "function pin(version: string" },
];

const FILE = "node_modules/pkg/a.js";
const TARGET = "2.0.0-zgw.3";
const COMPAT = { omo: "1.0.0", senpi: "1.0.0", threadSchema: 14, capabilities: ["one", "two"], verifiedAt: "2000-01-01", later: { kept: true } };
const sha = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");
const manifest = (revision: number, patches: string[], from: string, to: string) =>
	({ upstream: { omo: "2.0.0" }, revision, patchRoot: "node_modules", patches, files: [{ path: FILE, originalSha256: sha(from), patchedSha256: sha(to) }] });
const patch = (from: string, to: string) => `--- a/pkg/a.js\n+++ b/pkg/a.js\n@@ -1 +1 @@\n-${from}\n+${to}\n`;

interface Options {
	/** The version argument; 2.0.0 unless given. */
	readonly spec?: string;
	/** An engine zigmini built itself, installed before, instead of the stock engine and its patches; npm knows no such version. */
	readonly artifact?: "good" | "damaged";
	/** That engine's own version instead of revision 3. */
	readonly version?: string;
	readonly accept?: boolean;
	/** The migration count of the engine's store worker; null leaves the worker out. */
	readonly schema?: number | null;
}

interface Pin {
	readonly current: string;
	readonly compat: string;
}

async function check({ root }: Modules, options: Options) {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-check-engine-")));
	const home = join(dir, "home");
	const omo = join(home, "omo");
	const write = (path: string, text: string) => {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, text);
	};
	const read = (path: string) => existsSync(path) ? readFileSync(path, "utf8") : null;
	const pin = (): Pin => ({ current: readlinkSync(join(omo, "current")), compat: readFileSync(join(dir, "src/engine/compat.json"), "utf8") });
	const operations: string[] = [];
	const pins: Pin[] = [];
	const phases: Record<string, string> = { acquire: "held", begin: "mutating", status: "mutating", release: "released" };
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) {
		const { operation, id } = await req.json() as { operation: string; id: string };
		operations.push(operation);
		pins.push(pin());
		return Response.json({ version: 1, id, epoch: "e", generation: "g", binary: "/b", phase: phases[operation], step: null, failure: null });
	} });
	try {
		cpSync(join(root, "host"), join(dir, "host"), { recursive: true, filter: (path) => !/\/(?:patches|node_modules)$/.test(path) });
		cpSync(join(root, "src"), join(dir, "src"), { recursive: true });
		write(join(dir, "src/engine/compat.json"), JSON.stringify(COMPAT));
		const patches = join(dir, "host/omo-check/patches");
		write(join(patches, "whole.patch"), patch("old", "new"));
		write(join(patches, "omo-2.0.0-gateway-port.manifest.json"),
			JSON.stringify(manifest(3, ["whole.patch"], "old\n", "new\n")));
		if (options.artifact !== undefined) {
			const artifact = engineArtifact({ omo: "2.0.0", senpi: "2.5.0-1", version: options.version, revision: 3 });
			write(join(patches, "omo-2.0.0-gateway-port.manifest.json"), JSON.stringify({ version: options.version, revision: 3, artifact: artifact.source() }));
			await prebuilt(omo, artifact);
			if (options.artifact === "damaged") write(join(omo, TARGET, "node_modules/omo-ai/index.js"), "damaged\n");
		}
		const stock = join(omo, "2.0.0");
		write(join(stock, FILE), "old\n");
		write(join(stock, "node_modules/omo-ai/plugin/LICENSE"), "fixture-license\n");
		write(join(stock, "node_modules/omo-ai/bin/omo.js"), 'console.log("omo 2.0.0 (engine: senpi 2.5.0)");\n');
		mkdirSync(join(stock, "node_modules/.bin"));
		symlinkSync("../omo-ai/bin/omo.js", join(stock, "node_modules/.bin/omo"));
		const schema = options.schema === undefined ? 3 : options.schema;
		if (schema !== null) write(join(stock, "node_modules/omo-ai/plugin/extensions/gateway-store-worker.mjs"),
			`var Le=[${Array(schema).fill('"m"').join(",")}];if(t>Le.length)throw new Ne(t,Le.length)`);
		// A dangling link: the engine pinned before was removed.
		symlinkSync("1.0.0", join(omo, "current"));
		write(join(home, "secrets/omo-ws-token"), "checker-fixture-token");
		write(join(dir, "bin/npm"), options.artifact === undefined ? "#!/bin/sh\necho 2.0.0\n" : "#!/bin/sh\nexit 1\n");
		write(join(dir, "bin/bun"), '#!/bin/sh\necho run >> "$SUITE_LOG"\nprintf "1 pass\\n0 fail\\n"\n');
		for (const name of ["npm", "bun"]) chmodSync(join(dir, "bin", name), 0o700);
		const before = pin();
		const proc = Bun.spawn([process.execPath, join(dir, "host/omo-check/check.ts"), options.spec ?? "2.0.0", ...(options.accept ? ["--accept"] : [])], {
			cwd: dir, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 20_000, killSignal: "SIGKILL",
			env: { ...process.env, HOME: home, ZGW_HOME: home, ZIGMINI_HOME: home, ZGW_OMO_TOKEN_FILE: join(home, "secrets/omo-ws-token"),
				ZGW_TRUSTED_URL: server.url.href, PATH: `${join(dir, "bin")}:/usr/bin:/bin`, SUITE_LOG: join(dir, "suites.log") },
		});
		const [out, err, exit] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
		return { exit, text: out + err, log: read(join(home, "logs/omo-check.log")) ?? "", suites: read(join(dir, "suites.log")), operations, pins, before, after: pin(),
			target: read(join(omo, TARGET, FILE)) };
	} finally {
		await server.stop(true);
		rmSync(dir, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a version word such as latest still comes from npm", run: async (m) => {
		const r = await check(m, { spec: "latest" });
		deepStrictEqual([r.exit, r.target, r.suites], [0, "new\n", "run\nrun\n"], r.text);
	} },
	{ name: "an artifact engine is tested and pinned with its own values and without npm", run: async (m) => {
		const r = await check(m, { artifact: "good", accept: true });
		deepStrictEqual([r.exit, r.after.current, r.suites, r.operations], [0, TARGET, "run\nrun\n", ["acquire", "begin", "release"]], r.text);
		const { omo, senpi, threadSchema, capabilities } = JSON.parse(r.after.compat) as typeof COMPAT;
		deepStrictEqual({ omo, senpi, threadSchema, capabilities }, { omo: "2.0.0", senpi: "2.5.0-1.zgw.3", threadSchema: 3, capabilities: COMPAT.capabilities });
	} },
	{ name: "an artifact engine with a version of its own is pinned by it, and compat.json keeps the upstream OMO version", run: async (m) => {
		const r = await check(m, { artifact: "good", version: "0.0.1-beta", accept: true });
		deepStrictEqual([r.exit, r.after.current, r.suites], [0, "0.0.1-beta", "run\nrun\n"], r.text);
		const { omo, senpi } = JSON.parse(r.after.compat) as typeof COMPAT;
		deepStrictEqual({ omo, senpi }, { omo: "2.0.0", senpi: "2.5.0-1.zigmini.0.0.1-beta" });
	} },
	{ name: "a damaged artifact engine ends the check before the suites and the pin", run: async (m) => {
		const r = await check(m, { artifact: "damaged", accept: true });
		deepStrictEqual([r.exit, r.suites, r.operations], [1, null, []], r.text);
		match(r.log, /engine_hash_mismatch:node_modules\/omo-ai\/index\.js/);
		deepStrictEqual(r.after, r.before);
	} },
	{ name: "bug 725: pin keeps every compat.json field and changes only the values of the new engine", run: async (m) => {
		const r = await check(m, { accept: true });
		deepStrictEqual([r.exit, r.after.current, r.operations], [0, TARGET, ["acquire", "begin", "release"]], r.text);
		const { verifiedAt, ...rest } = JSON.parse(r.after.compat) as typeof COMPAT;
		deepStrictEqual(rest, { omo: "2.0.0", senpi: "2.5.0", threadSchema: 3, capabilities: COMPAT.capabilities, later: COMPAT.later });
		match(verifiedAt, /^20[2-9]\d-\d\d-\d\d$/);
	} },
	{ name: "bug 725: an engine whose threadSchema cannot be read is refused before omo/current or compat.json change", run: async (m) => {
		const r = await check(m, { accept: true, schema: null });
		deepStrictEqual([r.exit, r.operations], [2, ["acquire", "begin", "status", "release"]], r.text);
		match(r.log, /2\.0\.0-zgw\.3 의 threadSchema 를 읽지 못해/);
		// The status request comes after the refusal and before the rollback, so it sees what pin itself left.
		for (const seen of [...r.pins, r.after]) deepStrictEqual(seen, r.before);
	} },
];

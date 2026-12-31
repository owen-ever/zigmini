import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { tarGz } from "../../src/engine/artifact.ts";
import { installArtifact } from "../../src/engine/artifact-install.ts";
import { candidateExecutable, relocateSymlinks } from "../../src/engine/install.ts";
import { engineArtifact } from "../fixtures/engine-artifact-install.ts";

// Bug 998 with the real `bun install`. On Windows Bun links the files of its cache into the engine; --backend hardlink does the same here.

const FILES = { "package.json": '{"name":"from-npm","version":"1.0.0"}\n', "index.js": "whole\n" };
const NPM = { "from-npm": { id: "from-npm@1.0.0", files: FILES } };

async function bun(args: readonly string[], cwd: string, env: Readonly<Record<string, string>>): Promise<string> {
	const child = Bun.spawn([process.execPath, ...args], { cwd, env: { ...process.env, ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: true });
	const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	if (code !== 0) throw new Error(`bun_failed:${code}: ${err}`);
	return out;
}

test("bug 998: damage in place reaches Bun's cache, and a repair and the next engine are whole all the same", async () => {
	const home = mkdtempSync(join(tmpdir(), "zgw-engine-real-bun-")), omoDir = join(home, "omo"), shared = join(home, "cache"), own = { HOME: home, USERPROFILE: home };
	const pack = Buffer.from(tarGz(new Map(Object.entries(FILES).map(([path, text]) => [`package/${path}`, Buffer.from(text)]))));
	const registry: Bun.Server<undefined> = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req): Response => {
		if (new URL(req.url).pathname.endsWith(".tgz")) return new Response(pack);
		return Response.json({ name: "from-npm", "dist-tags": { latest: "1.0.0" }, versions: { "1.0.0": { name: "from-npm", version: "1.0.0",
			dist: { tarball: `${registry.url.href}from-npm/-/from-npm-1.0.0.tgz`, integrity: `sha512-${new Bun.CryptoHasher("sha512").update(pack).digest("base64")}` } } } });
	} });
	/** The artifact with the lock file that Bun writes for it, as host/omo-check/source/build.ts does. */
	const built = async (version: string) => {
		const options = { version, npm: NPM, dependencies: { "from-npm": "1.0.0" } }, draft = join(home, `draft-${version}`);
		for (const [path, bytes] of engineArtifact(options).files) if (path !== "bun.lock") {
			mkdirSync(dirname(join(draft, path)), { recursive: true });
			writeFileSync(join(draft, path), bytes);
		}
		await bun(["install", "--lockfile-only", "--registry", registry.url.href], draft, { ...own, BUN_INSTALL_CACHE_DIR: join(home, "cache-of-the-build") });
		const artifact = engineArtifact({ ...options, lock: readFileSync(join(draft, "bun.lock"), "utf8") }), file = join(home, `${version}.tar.gz`);
		writeFileSync(file, artifact.bytes);
		return () => installArtifact({ version: "1.0.0", build: { version }, source: artifact.source(), omoDir, override: file, registry: registry.url.href }, {
			run: ([, ...args], cwd, _signal, env) => bun([...args, ...(args[0] === "install" ? ["--backend", "hardlink"] : [])], cwd, { ...own, BUN_INSTALL_CACHE_DIR: shared, ...env }),
			relocate: relocateSymlinks, executable: candidateExecutable, inUse: async () => false });
	};
	try {
		const install = await built("0.0.1-beta"), next = await built("0.0.2-beta"), file = (engine: string, path: string) => join(omoDir, engine, "node_modules", path);
		await install();
		for (const path of ["from-npm/index.js", "omo-ai/index.js"]) {
			rmSync(join(omoDir, "0.0.1-beta"), { recursive: true });
			rmSync(shared, { recursive: true });
			await install();
			const damaged = file("0.0.1-beta", path), whole = readFileSync(damaged, "utf8"), text = whole.replace(/\w/, "_");
			expect(statSync(damaged).nlink).toBe(2);
			writeFileSync(damaged, text);
			await install();
			expect(readFileSync(damaged, "utf8")).toBe(whole);
		}
		await next();
		// What the first engine damaged in the cache would come back here.
		rmSync(join(omoDir, "0.0.1-beta"), { recursive: true });
		rmSync(shared, { recursive: true });
		await install();
		writeFileSync(file("0.0.1-beta", "from-npm/index.js"), "whale\n");
		rmSync(join(omoDir, "0.0.2-beta"), { recursive: true });
		await next();
		expect(readFileSync(file("0.0.2-beta", "from-npm/index.js"), "utf8")).toBe("whole\n");
		expect(readdirSync(omoDir).sort()).toEqual(["0.0.1-beta", "0.0.2-beta"]);
	} finally {
		await registry.stop(true);
		rmSync(home, { recursive: true, force: true });
	}
}, 60_000);

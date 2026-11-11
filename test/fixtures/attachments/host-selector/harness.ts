import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { createServer } from "node:net";

export const root = resolve(import.meta.dir, "../../../..");
export const safe = (s: string) => s.replaceAll(homedir(), "~");
let buildRoot: string | undefined;
let binary: string | undefined;
export const owned: string[] = [];
export function temporary() {
	const path = realpathSync(mkdtempSync(join(tmpdir(), "host-selector-")));
	owned.push(path);
	console.log("SELECTOR_RESOURCE", safe(path));
	return path;
}
export async function command(args: readonly string[], input = "", env = process.env) {
	const child = Bun.spawn([...args], { cwd: root, env, stdin: new Blob([input]), stdout: "pipe", stderr: "pipe" });
	const timeout = setTimeout(() => child.kill("SIGKILL"), 90_000);
	try {
		const [exit, stdout, stderr] = await Promise.all([
			child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
		]);
		return { exit, stdout, stderr: safe(stderr) };
	} finally { clearTimeout(timeout); child.kill(); await child.exited; }
}
export async function build() {
	if (binary) return binary;
	assert.equal(process.platform, "darwin");
	buildRoot = temporary();
	const version = await command(["sw_vers", "-productVersion"]);
	assert.equal(version.exit, 0);
	const target = `arm64-apple-macosx${version.stdout.trim()}`;
	const candidate = join(buildRoot, "selector");
	const result = await command(["xcrun", "swiftc", "-warnings-as-errors", "-target", target,
		"-D", "HOST_SELECTOR_TESTING", "-module-cache-path", join(buildRoot, "cache"),
		join(root, "host/document-reader/Protocol.swift"),
		process.env.HOST_SELECTOR_SOURCE ?? join(root, "host/document-reader/HostSelector.swift"),
		join(root, "host/document-reader/main.swift"), "-o", candidate]);
	assert.equal(result.exit, 0, result.stderr);
	binary = candidate;
	console.log("SELECTOR_BUILD", JSON.stringify({ target, parserLinked: false, exit: result.exit }));
	return binary;
}
export function fixture() {
	const temp = temporary();
	const home = join(temp, "home");
	const computer = join(temp, "computer");
	const runtime = join(temp, "runtime");
	for (const path of [home, computer, runtime, join(home, "Downloads")]) mkdirSync(path, { mode: 0o700 });
	const env = { ...process.env, HOME: home, ZIGMINI_HOME: runtime, ZGW_HOME: runtime,
		HOST_SELECTOR_TEST_HOME: home, HOST_SELECTOR_TEST_COMPUTER: computer };
	return { temp, home, computer, runtime, env,
		file(name: string, bytes: string | Uint8Array = "inside-original") {
			const path = join(home, "Downloads", name); writeFileSync(path, bytes); return path;
		},
	};
}
export type World = ReturnType<typeof fixture>;
export async function invoke(w: World, request: unknown, extra: NodeJS.ProcessEnv = {}) {
	return command([await build()], JSON.stringify(request), { ...w.env, ...extra });
}
export const listRequest = (segments: string[] = [], rootName = "downloads") => ({
	version: 1, requestId: crypto.randomUUID(), operation: "selector.list", root: rootName, segments, showHidden: false,
});
export async function listed(w: World, segments: string[] = []) {
	const result = await invoke(w, listRequest(segments));
	assert.equal(result.exit, 0, result.stderr);
	return JSON.parse(result.stdout);
}
// Register the listener BEFORE launching the native operation. Native blocks on the
// same socket until the real rename/link/write is complete, never on a timed sleep.
export async function barrier(w: World, stage: string, action: () => void | Promise<void>) {
	const path = join(w.temp, `b-${crypto.randomUUID().slice(0, 8)}`);
	let hits = 0;
	let failure: unknown;
	const server = createServer(socket => {
		socket.once("data", async data => {
			try {
				assert.equal(data.toString().trim(), stage);
				hits++;
				await action();
				socket.end("go\n");
			} catch (error) { failure = error; socket.destroy(); }
		});
	});
	await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(path, resolve); });
	return {
		env: { HOST_SELECTOR_TEST_BARRIER: path, HOST_SELECTOR_TEST_STAGE: stage },
		async close() {
			await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
			if (failure) throw failure;
			assert.equal(hits, 1, "real subscribed boundary was not reached exactly once");
		},
	};
}
export function cleanup() {
	for (const path of owned.splice(0)) {
		assert(path.startsWith(realpathSync(tmpdir()) + "/") && basename(path).startsWith("host-selector-"));
		const destination = join(homedir(), ".Trash", basename(path));
		console.log("SELECTOR_TRASH", JSON.stringify({ source: safe(path), destination: safe(destination) }));
		renameSync(path, destination);
	}
	binary = undefined; buildRoot = undefined;
}

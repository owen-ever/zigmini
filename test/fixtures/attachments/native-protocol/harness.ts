import { mkdtempSync, realpathSync, renameSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

export const root = resolve(import.meta.dir, "../../../..");
let owned: string | undefined;
let executable: string | undefined;
const safe = (text: string) => text.replaceAll(homedir(), "~");

export async function runCommand(command: readonly string[], input = "") {
	const child = Bun.spawn([...command], {
		cwd: root, stdin: new Blob([input]), stdout: "pipe", stderr: "pipe",
		env: { ...process.env, ZIGMINI_HOME: owned, ZGW_HOME: owned, CLANG_MODULE_CACHE_PATH: owned },
	});
	const [stdout, stderr, exit] = await Promise.all([
		new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
	]);
	return { exit, stdout, stderr: safe(stderr) };
}

export async function build() {
	if (process.platform !== "darwin" || process.arch !== "arm64") throw new RangeError("native_mac_required");
	owned = realpathSync(mkdtempSync(join(tmpdir(), "attachment-protocol-")));
	console.log(`PROTOCOL_RESOURCE ${safe(owned)}`);
	executable = join(owned, "protocol-driver");
	const version = await runCommand(["sw_vers", "-productVersion"]);
	if (version.exit !== 0) throw new RangeError(version.stderr);
	const target = `arm64-apple-macosx${version.stdout.trim()}`;
	const source = process.env.NATIVE_PROTOCOL_SOURCE ?? join(root, "host/document-reader/Protocol.swift");
	const compiler = await runCommand(["xcrun", "swiftc", "-target", target, "-warnings-as-errors",
		"-module-cache-path", join(owned, "module-cache"), source,
		join(import.meta.dir, "Driver.swift"), "-o", executable]);
	console.log(`PROTOCOL_BUILD ${JSON.stringify({ target, exit: compiler.exit, source: safe(source) })}`);
	if (compiler.exit !== 0) throw new RangeError(compiler.stderr);
}

export function invoke(mode: string, option: string, input = "") {
	if (executable === undefined) throw new RangeError("driver_not_built");
	return runCommand([executable, mode, option], input);
}

export function nanos(seconds: string, fraction: number) {
	if (executable === undefined) throw new RangeError("driver_not_built");
	return runCommand([executable, "nanos", seconds, String(fraction)]);
}

export function cleanup() {
	if (owned === undefined) return;
	const exact = realpathSync(owned);
	if (!exact.startsWith(`${realpathSync(tmpdir())}/`) || !basename(exact).startsWith("attachment-protocol-")) {
		throw new RangeError("cleanup_ownership_mismatch");
	}
	const destination = join(homedir(), ".Trash", basename(exact));
	console.log(`PROTOCOL_CLEANUP ${JSON.stringify({ source: safe(exact), destination: safe(destination) })}`);
	renameSync(exact, destination);
	owned = undefined;
	executable = undefined;
}

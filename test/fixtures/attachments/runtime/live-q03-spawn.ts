import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { dirname, sep } from "node:path";
import { Q03BoundaryError } from "./live-q03-policy.ts";

interface LaunchOptions {
	readonly cwd: string;
	readonly env: Record<string, string | undefined>;
	readonly signal: AbortSignal;
}
type Launch = (command: string, args: string[], options: LaunchOptions) => unknown;

const nativeLaunch: Launch = (command, args, options) => {
	const child = spawn(command, args, { ...options, stdio: ["pipe", "pipe", "pipe"] });
	let stderrBytes = 0;
	child.stderr.on("data", (chunk: Buffer) => { stderrBytes += chunk.byteLength; });
	child.on("error", () => { console.error("Q03_SDK_SPAWN_ERROR"); });
	child.once("exit", (code, signal) => {
		if (code !== 0) console.error(`Q03_SDK_EXIT code=${code ?? "null"} signal=${signal ?? "none"} stderr_bytes=${stderrBytes}`);
	});
	return child;
};

function canonical(path: string): string {
	try { return realpathSync(path); }
	catch { throw new Q03BoundaryError("invalid_request"); }
}

export function createQ03Spawner(
	expectedBinary: string, allowedRoot: string, relay: string, protectedHome: string, launch: Launch = nativeLaunch,
) {
	const binary = canonical(expectedBinary);
	const root = canonical(allowedRoot);
	const home = canonical(protectedHome);
	if (root === home || root.startsWith(`${home}${sep}`) || home.startsWith(`${root}${sep}`)) {
		throw new Q03BoundaryError("invalid_request");
	}
	let url: URL;
	try { url = new URL(relay); }
	catch (error) {
		if (!(error instanceof TypeError)) throw error;
		throw new Q03BoundaryError("invalid_request");
	}
	const port = Number(url.port);
	if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !Number.isInteger(port) || port < 1 || port > 65535) {
		throw new Q03BoundaryError("invalid_request");
	}
	const system = [
		"/System/Library", "/usr/lib", "/usr/share/icu",
		"/Library/Developer/CommandLineTools/Library/Frameworks/Python3.framework",
		"/Library/Developer/CommandLineTools/usr/bin/python3", "/dev/null", "/dev/random", "/dev/urandom",
	];
	const parents = new Set<string>();
	for (const path of [root, binary, ...system]) {
		for (let parent = dirname(path); parent !== "/"; parent = dirname(parent)) parents.add(parent);
	}
	const metadata = [...parents].map((path) => `(literal ${JSON.stringify(path)})`).join("");
	const sandbox = `(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:${port}"))` +
		`(deny file-write*)(allow file-write* (subpath ${JSON.stringify(root)}))(allow file-write* (literal "/dev/null"))` +
		`(deny file-read*)(allow file-read* (literal "/"))(allow file-read* (subpath ${JSON.stringify(root)}))(allow file-read* (literal ${JSON.stringify(binary)}))` +
		`(allow file-read-metadata ${metadata})` +
		`(allow file-read* (subpath "/System/Library"))(allow file-read* (subpath "/usr/lib"))` +
		`(allow file-read* (subpath "/usr/share/icu"))` +
		`(allow file-read* (subpath "/Library/Developer/CommandLineTools/Library/Frameworks/Python3.framework"))` +
		`(allow file-read* (literal "/Library/Developer/CommandLineTools/usr/bin/python3"))` +
		`(allow file-read* (literal "/dev/null"))(allow file-read* (literal "/dev/random"))(allow file-read* (literal "/dev/urandom"))` +
		`(deny file-read* (subpath ${JSON.stringify(home)}))`;
	const withinRoot = (path: string) => {
		const value = canonical(path);
		return value === root || value.startsWith(`${root}${sep}`);
	};
	return (value: unknown): unknown => {
		if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Q03BoundaryError("invalid_request");
		const command: unknown = Reflect.get(value, "command");
		const args: unknown = Reflect.get(value, "args");
		const cwd: unknown = Reflect.get(value, "cwd");
		const inputEnv: unknown = Reflect.get(value, "env");
		const signal: unknown = Reflect.get(value, "signal");
		if (typeof command !== "string" || canonical(command) !== binary || !Array.isArray(args) ||
			!args.every((arg) => typeof arg === "string") || typeof cwd !== "string" || !withinRoot(cwd) ||
			inputEnv === null || typeof inputEnv !== "object" || Array.isArray(inputEnv) || !(signal instanceof AbortSignal)) {
			throw new Q03BoundaryError("invalid_request");
		}
		const entries = Object.entries(inputEnv);
		if (!entries.every(([, item]) => typeof item === "string" || item === undefined)) throw new Q03BoundaryError("invalid_request");
		const env: Record<string, string | undefined> = Object.fromEntries(entries);
		for (const key of Object.keys(env)) if (key.startsWith("ATTACHMENT_Q03_")) delete env[key];
		env.TMPDIR = root;
		env.CLAUDE_CODE_TMPDIR = root;
		env.CLAUDE_TMPDIR = root;
		if (typeof env.HOME !== "string" || !withinRoot(env.HOME) || env.ANTHROPIC_BASE_URL !== relay) {
			throw new Q03BoundaryError("invalid_request");
		}
		return launch("/usr/bin/sandbox-exec", ["-p", sandbox, binary, ...args], { cwd, env, signal });
	};
}

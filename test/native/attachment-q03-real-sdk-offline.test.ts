import { expect, test } from "bun:test";
import { ChildProcess, spawn as spawnChild } from "node:child_process";
import { once } from "node:events";
import { chmodSync, copyFileSync, mkdtempSync, realpathSync, renameSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createQ03Relay } from "../fixtures/attachments/runtime/live-q03-relay.ts";
import { restrictQ03Sdk } from "../fixtures/attachments/runtime/live-q03-sdk.ts";
import { createQ03Spawner } from "../fixtures/attachments/runtime/live-q03-spawn.ts";

function queryHandle(value: unknown): value is AsyncIterable<unknown> & { close(): void } {
	return value !== null && typeof value === "object" &&
		typeof Reflect.get(value, Symbol.asyncIterator) === "function" && typeof Reflect.get(value, "close") === "function";
}

test("Q03 actual SDK starts its sandboxed child against a synthetic local provider", async () => {
	const candidate = process.env.ATTACHMENT_Q03_ENGINE_ROOT;
	if (!candidate) throw new Error("candidate_engine_required");
	const core = realpathSync(join(candidate, "node_modules/@code-yeongyu/senpi/dist/core"));
	const sdk = await import(`${core}/extensions/builtin/anthropic-subscription/sdk-boundary.js`);
	const actualHome = homedir();
	const oldHome = process.env.HOME;
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "attachment-q03-real-sdk-")));
	const binary = join(temp, "claude");
	let forwarded = 0;
	const transport = async () => {
		forwarded += 1;
		const events = [
			["message_start", { type: "message_start", message: { id: "synthetic", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 0 } } }],
			["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
			["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "OFFLINE_ACK" } }],
			["content_block_stop", { type: "content_block_stop", index: 0 }],
			["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } }],
			["message_stop", { type: "message_stop" }],
		] as const;
		return new Response(events.map(([name, value]) => `event: ${name}\ndata: ${JSON.stringify(value)}\n\n`).join(""), {
			headers: { "content-type": "text/event-stream" },
		});
	};
	let relay: ReturnType<typeof createQ03Relay> | undefined;
	const children: ChildProcess[] = [];
	const controller = new AbortController();
	const deadline = setTimeout(() => controller.abort(), 60_000);
	let handle: (AsyncIterable<unknown> & { close(): void }) | undefined;
	try {
		copyFileSync(join(candidate, "node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude"), binary);
		chmodSync(binary, 0o755);
		process.env.HOME = temp;
		relay = createQ03Relay(transport, "synthetic");
		const launch = (command: string, args: string[], options: {
			cwd: string; env: Record<string, string | undefined>; signal: AbortSignal;
		}) => {
			const child = spawnChild(command, args, { ...options, stdio: ["pipe", "pipe", "pipe"] });
			let stderr = "";
			child.stderr.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-8192); });
			child.once("exit", (code) => {
				if (code === 0) return;
				const failedMkdir = /(?:EPERM|EACCES)[^\n]*mkdir\s+['"]([^'"]+)['"]/.exec(stderr)?.[1];
				const mkdirScope = failedMkdir === undefined ? "none" :
					failedMkdir === temp || failedMkdir.startsWith(`${temp}/`) ? "q03-root" :
					failedMkdir.startsWith(actualHome) ? "protected-home" :
					failedMkdir.startsWith("/private/var/folders/") ? "system-temp" :
					failedMkdir.startsWith("/private/tmp/") || failedMkdir.startsWith("/tmp/") ? "tmp-other" :
					failedMkdir.startsWith("/private/var/") || failedMkdir.startsWith("/var/") ? "var-other" :
					failedMkdir.startsWith("/Library/") ? "library" :
					failedMkdir.startsWith("/usr/") ? "usr" : failedMkdir.startsWith("/") ? "root-other" : "relative";
				const mkdirBase = failedMkdir && [".claude", ".cache", "logs", "projects", "tmp"].includes(basename(failedMkdir))
					? basename(failedMkdir) : "other";
				const mkdirClasses = failedMkdir === undefined ? [] : ["claude", "anthropic", "bun", "node", "mcp", "cache", "sdk"]
					.filter((value) => basename(failedMkdir).toLowerCase().includes(value));
				let safe = stderr.replaceAll(actualHome, "~").replace(/\/[^\s:'"]+/g, "<path>");
				for (const value of [process.env.USER, process.env.LOGNAME, "synthetic"]) {
					if (value) safe = safe.replaceAll(value, "<redacted>");
				}
				console.error("Q03_SDK_DIAGNOSTIC", JSON.stringify({ code, mkdirScope, mkdirBase, mkdirClasses, stderr: safe }));
			});
			return child;
		};
		const spawn = createQ03Spawner(binary, temp, relay.origin, actualHome, launch);
		const trackedSpawn = (value: unknown) => {
			const child = spawn(value);
			if (!(child instanceof ChildProcess)) throw new Error("child_process_required");
			children.push(child);
			return child;
		};
		await sdk.loadClaudeAgentSdk();
		const query = restrictQ03Sdk(sdk.getSdkBoundary().query, relay.origin, trackedSpawn);
		const result = query({
			prompt: "Reply with a short synthetic acknowledgement.",
			options: {
				cwd: temp, model: "claude-opus-5-5", pathToClaudeCodeExecutable: binary,
				maxTurns: 1, tools: [], allowedTools: [], settingSources: [], abortController: controller,
				env: { HOME: temp, TMPDIR: temp, PATH: "/usr/bin:/bin", CLAUDE_CODE_OAUTH_TOKEN: "synthetic" },
			},
		});
		if (!queryHandle(result)) throw new Error("sdk_query_handle_required");
		handle = result;
		let completed = false;
		try {
			for await (const message of result) {
				if (message !== null && typeof message === "object" && Reflect.get(message, "type") === "result") {
					completed = Reflect.get(message, "is_error") === false;
				}
			}
		} catch (error) {
			console.error("Q03_OFFLINE_DENIALS", JSON.stringify({ denied: relay.denied, route: relay.routeDetails }));
			throw new Error(error instanceof Error ? `offline_sdk_failed:${error.name}` : "offline_sdk_failed");
		}
		expect(completed).toBe(true);
		expect(forwarded).toBeGreaterThan(0);
		expect(relay.used).toBeLessThanOrEqual(3);
	} finally {
		clearTimeout(deadline);
		controller.abort();
		handle?.close();
		for (const child of children) {
			if (child.exitCode === null && child.signalCode === null) {
				const exited = once(child, "exit");
				child.kill("SIGKILL");
				await exited;
			}
		}
		relay?.close();
		if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome;
		renameSync(temp, join(actualHome, ".Trash", `${basename(temp)}-${Date.now()}`));
	}
}, 70_000);

import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { Subprocess } from "bun";

test("Q03 preload binds the real candidate inside a sandboxed child", async () => {
	const root = process.env.ATTACHMENT_Q03_ENGINE_ROOT;
	if (!root) throw new Error("candidate_engine_required");
	const core = realpathSync(join(root, "node_modules/@code-yeongyu/senpi/dist/core"));
	const actualHome = homedir();
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "attachment-q03-preload-")));
	const authPath = join(temp, "synthetic-auth.json");
	const now = Date.now();
	writeFileSync(authPath, JSON.stringify({ "anthropic-subscription": {
		type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed",
		expires: 4_102_444_800_000,
		accounts: [{ name: "one", access: "synthetic-access", refresh: "synthetic-refresh", expires: now + 3_600_000 }],
	} }));
	const preload = new URL("../fixtures/attachments/runtime/live-q03-preload.ts", import.meta.url).pathname;
	const program = `
		const core = process.env.ATTACHMENT_Q03_CORE;
		const { AuthStorage } = await import(core + "/auth-storage.js");
		const lane = await import(core + "/extensions/builtin/anthropic-subscription/auth-lane-boundary.js");
		const sdk = await import(core + "/extensions/builtin/anthropic-subscription/sdk-boundary.js");
		const { ModelRuntime } = await import(core + "/model-runtime.js");
		const store = AuthStorage.create();
		let refused = false;
		try { sdk.getSdkBoundary().query({ prompt: "", options: { model: "wrong" } }); }
		catch { refused = true; }
		let runtimeRefused = false;
		try { ModelRuntime.prototype.stream.call({}, { provider: "openai", id: "other" }, {}); }
		catch (error) { runtimeRefused = error?.code === "invalid_request"; }
		if (store.getStoragePath() !== undefined || lane.activeBoundary.createStore() !== store ||
			store.listSlots("anthropic-subscription").length !== 1 || !refused || !runtimeRefused) throw new Error("binding_mismatch");
		console.log("Q03_PRELOAD_OK");
	`;
	const profile = '(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:*"))';
	let child: Subprocess<"ignore", "pipe", "pipe"> | undefined;
	try {
		child = Bun.spawn(["/usr/bin/sandbox-exec", "-p", profile, process.execPath, "--preload", preload, "-e", program], {
			stdin: "ignore", stdout: "pipe", stderr: "pipe",
			env: {
				HOME: temp, TMPDIR: temp, PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8",
				ATTACHMENT_Q03_AUTH_PATH: authPath, ATTACHMENT_Q03_CORE: core,
				ATTACHMENT_Q03_RELAY_ORIGIN: "http://127.0.0.1:43210/00000000-0000-4000-8000-000000000001",
				ATTACHMENT_Q03_CLAUDE_BIN: join(root, "node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude"),
				ATTACHMENT_Q03_HOST_ROOT: temp,
				ATTACHMENT_Q03_PROTECTED_HOME: actualHome,
			},
			signal: AbortSignal.timeout(20_000),
		});
		const [exit, output, error] = await Promise.all([
			child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
		]);
		expect({ exit, output, error }).toEqual({ exit: 0, output: "Q03_PRELOAD_OK\n", error: "" });
	} finally {
		if (child && child.exitCode === null) {
			child.kill("SIGKILL");
			await child.exited;
		}
		renameSync(temp, join(actualHome, ".Trash", `${basename(temp)}-${Date.now()}`));
	}
}, 30_000);

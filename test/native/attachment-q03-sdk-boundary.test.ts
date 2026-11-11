import { expect, test } from "bun:test";
import { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, realpathSync, renameSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { installQ03Bindings } from "../fixtures/attachments/runtime/live-q03-bootstrap.ts";
import { createQ03Relay } from "../fixtures/attachments/runtime/live-q03-relay.ts";
import { createQ03Spawner } from "../fixtures/attachments/runtime/live-q03-spawn.ts";

test("Q03 candidate SDK boundary routes sandboxed child calls through a bounded local relay", async () => {
	const root = process.env.ATTACHMENT_Q03_ENGINE_ROOT;
	if (!root) throw new Error("candidate_engine_required");
	const core = realpathSync(join(root, "node_modules/@code-yeongyu/senpi/dist/core"));
	const { AuthStorage } = await import(`${core}/auth-storage.js`);
	const lane = await import(`${core}/extensions/builtin/anthropic-subscription/auth-lane.js`);
	const sdk = await import(`${core}/extensions/builtin/anthropic-subscription/sdk-boundary.js`);
	const home = homedir();
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "attachment-q03-sdk-")));
	const binary = realpathSync("/Library/Developer/CommandLineTools/usr/bin/python3");
	const relay = createQ03Relay(async () => new Response("LOCAL_OK"), "synthetic");
	const spawn = createQ03Spawner(binary, temp, relay.origin, home);
	const children: ChildProcess[] = [];
	const now = Date.now();
	const credential = {
		type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed",
		expires: 4_102_444_800_000,
		accounts: [{ name: "one", access: "synthetic-access", refresh: "synthetic-refresh", expires: now + 3_600_000 }],
	};
	const program = [
		"import json, os, urllib.request",
		"body=json.dumps({'model':'claude-opus-5-5','messages':[]}).encode()",
		"request=urllib.request.Request(os.environ['ANTHROPIC_BASE_URL']+'/v1/messages', data=body, headers={'Content-Type':'application/json','Authorization':' '.join(['Bearer','synthetic'])})",
		"print(urllib.request.urlopen(request, timeout=5).read().decode())",
	].join("\n");
	sdk.overrideSdkBoundary({
		query(input: { options: { env: Record<string, string>; spawnClaudeCodeProcess: (value: unknown) => unknown } }) {
			return input.options.spawnClaudeCodeProcess({
				command: binary, args: ["-c", program], cwd: temp, signal: AbortSignal.timeout(10_000),
				env: { HOME: temp, TMPDIR: temp, PATH: "/usr/bin:/bin", ...input.options.env },
			});
		},
	});
	let binding: ReturnType<typeof installQ03Bindings> | undefined;
	try {
		binding = installQ03Bindings(AuthStorage, lane, sdk, credential, relay.origin, now, spawn);
		for (let index = 0; index < 3; index++) {
			const started: unknown = sdk.getSdkBoundary().query({ prompt: "", options: { model: "claude-opus-5-5" } });
			if (!(started instanceof ChildProcess) || !started.stdout) throw new Error("child_process_required");
			children.push(started);
			const exited = once(started, "exit");
			const chunks: Buffer[] = [];
			for await (const chunk of started.stdout) chunks.push(Buffer.from(chunk));
			const [code] = await exited;
			expect(code).toBe(0);
			expect(Buffer.concat(chunks).toString("utf8").trim()).toBe("LOCAL_OK");
		}
		expect(relay.used).toBe(3);
		expect(() => sdk.getSdkBoundary().query({ prompt: "", options: { model: "claude-opus-5-5" } })).toThrow();
		expect(relay.used).toBe(3);
	} finally {
		for (const child of children) {
			if (child.exitCode === null) {
				const exited = once(child, "exit");
				child.kill("SIGKILL");
				await exited;
			}
		}
		if (binding) binding.restore(); else sdk.resetSdkBoundary();
		relay.close();
		renameSync(temp, join(home, ".Trash", `${basename(temp)}-${Date.now()}`));
	}
}, 60_000);

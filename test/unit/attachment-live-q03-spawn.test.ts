import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { createQ03Spawner } from "../fixtures/attachments/runtime/live-q03-spawn.ts";

const root = realpathSync(process.cwd());
const protectedHome = realpathSync("/tmp");
const binary = realpathSync(process.execPath);
const relay = "http://127.0.0.1:43210/00000000-0000-4000-8000-000000000001";
const signal = new AbortController().signal;
const input = { command: binary, args: ["--version"], cwd: root, env: { HOME: root, ANTHROPIC_BASE_URL: relay }, signal };

test("Q03 starts the approved SDK process under the network sandbox", () => {
	const calls: unknown[] = [];
	const spawn = createQ03Spawner(binary, root, relay, protectedHome, (command, args, options) => {
		calls.push({ command, args, options });
		return "started";
	});
	expect(spawn({ ...input, env: { ...input.env, ATTACHMENT_Q03_AUTH_PATH: "synthetic-private-path",
		TMPDIR: "/synthetic-outside", CLAUDE_CODE_TMPDIR: "/synthetic-outside", CLAUDE_TMPDIR: "/synthetic-outside" } })).toBe("started");
	expect(calls).toHaveLength(1);
	expect(calls[0]).toMatchObject({
		command: "/usr/bin/sandbox-exec",
		args: ["-p", expect.stringContaining('remote ip "localhost:43210"'), binary, "--version"],
		options: { cwd: root, env: { ...input.env, TMPDIR: root, CLAUDE_CODE_TMPDIR: root, CLAUDE_TMPDIR: root }, signal },
	});
});

test("Q03 refuses a different executable, directory or relay before spawn", () => {
	let calls = 0;
	const spawn = createQ03Spawner(binary, root, relay, protectedHome, () => { calls += 1; });
	for (const changed of [
		{ command: "/usr/bin/true" },
		{ cwd: "/" },
		{ env: { HOME: "/", ANTHROPIC_BASE_URL: relay } },
		{ env: { HOME: root, ANTHROPIC_BASE_URL: "https://example.test" } },
	]) expect(() => spawn({ ...input, ...changed })).toThrow();
	expect(() => createQ03Spawner(binary, root, relay, root, () => {})).toThrow();
	expect(calls).toBe(0);
});

import { afterAll, expect, test } from "bun:test";
import * as execution from "../../host/omo-bridge/agent-execution.ts";
import { GUARD_TEMPS, GUARDS } from "./agent-tool-execution.guards.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

afterAll(() => {
	for (const dir of GUARD_TEMPS.splice(0)) removeOwnedTemp(dir);
});

for (const guard of GUARDS) test(guard.name, () => guard.run(execution));

test("runRestricted spawns sandbox-exec through the given handle with only the constant environment", async () => {
	const seen: { argv: readonly string[]; cwd: string; env: Record<string, string> }[] = [];
	const result = await execution.runRestricted({
		root: "/private/tmp/zgw-root", shell: "bash", script: "echo 42",
		spawn: (argv, options) => {
			seen.push({ argv, cwd: options.cwd, env: options.env });
			return { stdout: new Response("42\n").body!, stderr: new Response("").body!, exited: Promise.resolve(0), kill: () => {} };
		},
	});
	expect(result).toEqual({ exitCode: 0, stdout: "42\n", stderr: "", timedOut: false });
	expect(seen[0]?.argv[0]).toBe("/usr/bin/sandbox-exec");
	expect(seen[0]?.cwd).toBe("/private/tmp/zgw-root");
	expect(seen[0]?.env).toEqual(execution.sandboxEnv("/private/tmp/zgw-root"));
});

test("runRestricted kills the handle when the time limit passes", async () => {
	const exited = Promise.withResolvers<number>();
	let killed = 0;
	const result = await execution.runRestricted({
		root: "/private/tmp/zgw-root", shell: "bash", script: "x", timeoutMs: 1,
		spawn: () => ({ stdout: new Response("").body!, stderr: new Response("").body!, exited: exited.promise,
			kill: () => { killed++; exited.resolve(137); } }),
	});
	expect(killed).toBe(1);
	expect(result.timedOut).toBe(true);
	expect(result.exitCode).toBe(137);
});

test("runAgentEval reports a missing engine instead of falling back to a host kernel", async () => {
	await expect(execution.runAgentEval({ code: "1", engineRoot: "/nonexistent/zgw-engine", toolNames: () => [],
		executeTool: async () => { throw new Error("unreachable"); }, authorize: () => ({ decision: "allow" }) })).rejects.toThrow(/agent_eval_engine_missing/);
});

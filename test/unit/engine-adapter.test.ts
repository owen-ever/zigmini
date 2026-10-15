import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import * as engine from "../../src/engine/index.ts";
import { GUARDS } from "./engine-adapter.guards.ts";

for (const guard of GUARDS) test(`engine adapter guard: ${guard.name}`, () => guard.run(engine));

test("npm engine command executes JavaScript without Node on PATH", async () => {
	const home = mkdtempSync(join(tmpdir(), "zgw-engine-bun-"));
	const saved = process.env.ZGW_OMO_BIN;
	delete process.env.ZGW_OMO_BIN;
	try {
		const entry = join(home, "omo/current/node_modules/omo-ai/bin/omo.js");
		mkdirSync(join(home, "omo/current/node_modules/.bin"), { recursive: true });
		mkdirSync(join(entry, ".."), { recursive: true });
		writeFileSync(join(home, "omo/current/node_modules/.bin/omo"), "#!/usr/bin/env node\nthrow new Error('wrong interpreter');");
		writeFileSync(entry, "#!/usr/bin/env node\nconsole.log(JSON.stringify(process.argv.slice(2)));\n");
		const command = engine.engine.launchCommand({ home, kind: "npm", socket: "/socket with spaces",
			sessionDir: "/sessions", extensions: ["/model", "/task"] });
		const child = Bun.spawn(command, { env: { PATH: "/usr/bin:/bin", ZGW_HEAVY_SLOTS: "off" }, stdout: "pipe", stderr: "pipe" });
		const [code, out, error] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
		expect(code).toBe(0);
		expect(error).toBe("");
		expect(JSON.parse(out)).toEqual(["--mode", "rpc", "--listen", "unix:///socket with spaces",
			"--session-dir", "/sessions", "-e", "/model", "-e", "/task"]);
	} finally {
		if (saved === undefined) delete process.env.ZGW_OMO_BIN; else process.env.ZGW_OMO_BIN = saved;
		rmSync(home, { recursive: true, force: true });
	}
});

for (const [body, passes] of [
	["echo 'omo 5.1.30 (engine: senpi 2026.10.11)'", true],
	["echo 'success'; exit 0", false],
	["echo 'omo 5.1.30 (engine: senpi 2026.10.11)'; exit 9", false],
] as const) test(`engine smoke checks exit status and version protocol: ${body}`, async () => {
	const home = mkdtempSync(join(tmpdir(), "zgw-engine-smoke-"));
	try {
		const bin = join(home, "omo/current/node_modules/.bin/omo");
		mkdirSync(join(bin, ".."), { recursive: true });
		writeFileSync(bin, `#!/bin/sh\n${body}\n`);
		chmodSync(bin, 0o700);
		if (passes) await expect(engine.engine.smoke(home)).resolves.toBeUndefined();
		else await expect(engine.engine.smoke(home)).rejects.toThrow("engine_smoke_failed");
	} finally { rmSync(home, { recursive: true, force: true }); }
});

import { strictEqual } from "node:assert/strict";
import { chmodSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { engine } from "../../src/engine/index.ts";
import { captureBridge } from "./engine-adapter-qa.ts";

const root = join(import.meta.dir, "../..");

export async function checkoutParityQa(home: string, baseline: string) {
	const copy = join(home, "checkout-parity");
	cpSync(join(root, "src"), join(copy, "src"), { recursive: true });
	cpSync(join(root, "host/omo-bridge"), join(copy, "host/omo-bridge"), { recursive: true });
	const git = Bun.spawn(["git", "-C", root, "show", `${baseline}:host/omo-bridge/bridge.ts`], { stdout: "pipe", stderr: "pipe" });
	const original = await new Response(git.stdout).text();
	strictEqual(await git.exited, 0);
	const script = join(copy, "host/omo-bridge/bridge.ts");
	writeFileSync(script, original);
	const before = await captureBridge(home, copy);
	writeFileSync(script, readFileSync(join(root, "host/omo-bridge/bridge.ts")));
	const after = await captureBridge(home, copy);
	strictEqual(JSON.stringify(after), JSON.stringify(before));
	return { byteIdentical: true, before, after };
}

export async function failureAndDockerQa(home: string) {
	const copy = join(home, "boundary-failure");
	mkdirSync(join(copy, "test/unit"), { recursive: true });
	cpSync(join(root, "src"), join(copy, "src"), { recursive: true });
	cpSync(join(root, "test/unit/engine-boundary.test.ts"), join(copy, "test/unit/engine-boundary.test.ts"));
	const hub = join(copy, "src/hub.ts");
	writeFileSync(hub, `import "omo-ai";\n${readFileSync(hub, "utf8")}`);
	const child = Bun.spawn([process.execPath, "test", join(copy, "test/unit/engine-boundary.test.ts")], {
		env: { ...process.env, ZGW_HEAVY_SLOTS: "off" }, stdout: "pipe", stderr: "pipe",
	});
	const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
	strictEqual(code, 1);
	strictEqual(`${stdout}${stderr}`.includes("src/hub.ts"), true);
	const docker = join(home, "docker-surface");
	cpSync(join(root, "src"), join(docker, "src"), { recursive: true });
	cpSync(join(root, "package.json"), join(docker, "package.json"));
	const gateway = Bun.spawn([process.execPath, "-e",
		`import {createVersionReport} from "./src/version.ts"; const report=createVersionReport({omoStatus:()=>"disconnected",protocolInfo:()=>null,latest:{get:async()=>({version:"5.1.30"})}});console.log(await report());`], {
		cwd: docker, env: { ...process.env, ZGW_HEAVY_SLOTS: "off" }, stdout: "pipe", stderr: "pipe",
	});
	const [dockerCode, report, error] = await Promise.all([gateway.exited, new Response(gateway.stdout).text(), new Response(gateway.stderr).text()]);
	strictEqual(dockerCode, 0, error);
	strictEqual(report.includes("5.1.30"), true);
	return { failure: { code, output: stdout + stderr }, docker: { code: dockerCode, output: report, hostAbsent: true, testAbsent: true } };
}

export async function hungSmokeQa(home: string) {
	const smokeHome = join(home, "hung-smoke");
	const bin = join(smokeHome, "omo/current/node_modules/.bin/omo");
	mkdirSync(join(bin, ".."), { recursive: true });
	writeFileSync(bin, "#!/bin/sh\nexec /bin/sleep 30\n");
	chmodSync(bin, 0o700);
	const started = performance.now();
	let result = "";
	try { await engine.smoke(smokeHome); }
	catch (error) { result = error instanceof Error ? error.message : String(error); }
	strictEqual(result.startsWith("engine_smoke_failed:"), true);
	return { rejected: true, elapsedMs: Math.round(performance.now() - started), result };
}

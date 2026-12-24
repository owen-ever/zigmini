import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as installer from "../../src/engine/install.ts";
import * as patch from "../../src/engine/apply-patch.ts";
import { installFixture } from "../fixtures/engine-install.ts";
import { GUARDS } from "./engine-install.guards.ts";
import { engineHostSource } from "../fixtures/engine-install-host.ts";

for (const guard of GUARDS) test(`engine installer guard: ${guard.name}`, () => guard.run({ ...installer, ...patch }));

test("cached stock reports the exact pinned version through Bun", async () => {
	const f = installFixture();
	try { expect(await installer.installStock("1.0.0", f.omo)).toEqual({ omo: "1.0.0", senpi: "1.0.0" }); }
	finally { f.clean(); }
});

for (const output of ["success", "omo 9.9.9 (engine: senpi 1.0.0)"]) test(`stock rejects misleading version output: ${output}`, async () => {
	const f = installFixture();
	try {
		writeFileSync(join(f.stock, "node_modules/omo-ai/bin/omo.js"), `console.log(${JSON.stringify(output)});\n`);
		await expect(installer.installStock("1.0.0", f.omo)).rejects.toThrow("engine_version_mismatch");
	} finally { f.clean(); }
});

test("a registry failure leaves no stock install or partial folder", async () => {
	const f = installFixture();
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("", { status: 404 }) });
	try {
		await expect(installer.installStock("2.0.0", f.omo, server.url.href)).rejects.toThrow("engine_command_failed");
		expect(readdirSync(f.omo)).toEqual(["1.0.0"]);
	} finally { await server.stop(true); f.clean(); }
});

test("bug 723: a version the registry does not have fails with the registry's answer and without its credentials", async () => {
	const f = installFixture();
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("", { status: 404 }) });
	const password = ["pa", "ss", "w0rd"].join("");
	try {
		const error = await installer.installStock("2.0.0", f.omo, `http://someone:${password}@127.0.0.1:${server.port}/`).then(() => null, (reason: Error) => reason.message);
		expect(error).toMatch(/^engine_command_failed:1: .*404/);
		expect(error).not.toContain(password);
	} finally { await server.stop(true); f.clean(); }
});

test("failed smoke leaves current unchanged and removes its temporary resources", async () => {
	const f = installFixture();
	try {
		mkdirSync(join(f.home, "omo/current"));
		writeFileSync(join(f.home, "omo/current/marker"), "old");
		await expect(installer.installEngine({ home: f.home, version: "1.0.0", patchDir: f.patches, acceptLicense: true, smoke: { timeoutMs: 1000 } })).rejects.toThrow("engine_smoke_exit");
		expect(readFileSync(join(f.home, "omo/current/marker"), "utf8")).toBe("old");
		expect(readdirSync(f.omo).filter((name) => name.startsWith(".smoke-"))).toEqual([]);
	} finally { f.clean(); }
});

test("malformed manifests reject a path outside the patch root", () => {
	const f = installFixture();
	try {
		f.manifest.files[0]!.path = "elsewhere/file";
		writeFileSync(f.manifestPath, JSON.stringify(f.manifest));
		expect(() => installer.buildPatched("1.0.0", f.omo, f.patches)).toThrow("engine_manifest_invalid");
		expect(existsSync(f.candidate)).toBe(false);
	} finally { f.clean(); }
});

test("a successful handshake, session and extension probe atomically pin the candidate", async () => {
	const f = installFixture();
	try {
		writeFileSync(join(f.stock, "node_modules/omo-ai/bin/omo.js"), engineHostSource());
		symlinkSync("previous", join(f.omo, "current"));
		expect(await installer.installEngine({ home: f.home, version: "1.0.0", patchDir: f.patches, acceptLicense: true })).toBe("1.0.0-zgw");
		expect(readlinkSync(join(f.omo, "current"))).toBe("1.0.0-zgw");
		expect(readdirSync(f.omo).filter((name) => name.startsWith("."))).toEqual([]);
	} finally { f.clean(); }
});

test("an absent extension tool prevents pinning even when the host reports ready", async () => {
	const f = installFixture();
	try {
		writeFileSync(join(f.stock, "node_modules/omo-ai/bin/omo.js"), engineHostSource([]));
		symlinkSync("previous", join(f.omo, "current"));
		await expect(installer.installEngine({ home: f.home, version: "1.0.0", patchDir: f.patches, acceptLicense: true })).rejects.toThrow("engine_smoke_extension_missing");
		expect(readlinkSync(join(f.omo, "current"))).toBe("previous");
		expect(readdirSync(f.omo).filter((name) => name.startsWith(".smoke-"))).toEqual([]);
	} finally { f.clean(); }
});

test("a hung smoke process reaches its bound and is reaped", async () => {
	const f = installFixture();
	try {
		writeFileSync(join(f.stock, "node_modules/omo-ai/bin/omo.js"), 'import { createServer } from "node:net"; createServer().listen(0, "127.0.0.1");\n');
		await expect(installer.smokeEngine(f.home, f.stock, { timeoutMs: 100 })).rejects.toThrow("engine_smoke_timeout");
		expect(readdirSync(f.omo).filter((name) => name.startsWith(".smoke-"))).toEqual([]);
	} finally { f.clean(); }
});

test("Bun-only env -i builds patches and reads a cached stock version without git node or npm", async () => {
	const f = installFixture();
	const bin = join(f.home, "bun-only");
	try {
		mkdirSync(bin);
		symlinkSync(process.execPath, join(bin, "bun"));
		const source = `import {buildPatched,installStock,candidateExecutable} from ${JSON.stringify(new URL("../../src/engine/install.ts", import.meta.url).pathname)};
const versions=await installStock("1.0.0",${JSON.stringify(f.omo)});
const target=buildPatched("1.0.0",${JSON.stringify(f.omo)},${JSON.stringify(f.patches)});
console.log(JSON.stringify({versions,target,executable:candidateExecutable(${JSON.stringify(f.candidate)})}));`;
		const proc = Bun.spawn([
			"/usr/bin/env", "-i", `HOME=${f.home}`, `ZIGMINI_HOME=${f.home}`, `ZGW_HOME=${f.home}`,
			`BUN_INSTALL=${f.home}-bun`, "ZGW_HEAVY_SLOTS=off", `PATH=${bin}`, "/bin/sh", "-c",
			'for tool in git node npm; do if command -v "$tool"; then exit 90; fi; done; exec bun -e "$1"',
			"isolated-installer", source,
		], { cwd: f.home, stdout: "pipe", stderr: "pipe", signal: AbortSignal.timeout(10_000) });
		const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
		expect(code).toBe(0);
		expect(err).toBe("");
		expect(JSON.parse(out)).toMatchObject({ versions: { omo: "1.0.0", senpi: "1.0.0" }, target: "1.0.0-zgw" });
	} finally { f.clean(); }
});

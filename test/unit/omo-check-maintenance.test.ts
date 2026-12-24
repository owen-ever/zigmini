import { expect, test } from "bun:test";
import {
	chmodSync,
	copyFileSync,
	cpSync,
	existsSync,
	readdirSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readlinkSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BridgeMaintenance } from "../../host/omo-bridge/maintenance.ts";
import { MaintenanceError, record } from "../../src/maintenance.ts";

const COMPAT = `${JSON.stringify({ omo: "1.0.0", senpi: "1.0.0", threadSchema: 14, capabilities: ["one"], verifiedAt: "2000-01-01" })}\n`;

type Scenario =
	| "accept"
	| "nightly"
	| "old"
	| "malformed"
	| "wrong_owner"
	| "unauthorized"
	| "active"
	| "begin_failure"
	| "rollback"
	| "release_lost"
	| "suite_fail"
	| "suite_pass";

async function within<T>(promise: Promise<T>, label: string, timeoutMs: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			promise,
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new Error(`${label} did not complete within ${timeoutMs}ms`)), timeoutMs);
			}),
		]);
	} finally {
		if (timer) clearTimeout(timer);
	}
}

function checkReports(dir: string): Record<string, unknown>[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir).filter((name) => name.endsWith(".json")).map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")) as Record<string, unknown>);
}

async function runChecker(scenario: Scenario) {
	const root = new URL("../..", import.meta.url).pathname;
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-maintenance-checker-")));
	const home = join(dir, "home");
	const current = join(home, "omo/current");
	const compat = join(dir, "src/engine/compat.json");
	const bin = (version: string) => join(home, "omo", version, "node_modules/.bin/omo");
	for (const path of [
		"host/omo-check",
		"src",
		"src/engine",
		"fake-bin",
		"home/secrets",
		"home/omo/0.0.1",
	]) {
		mkdirSync(join(dir, path), { recursive: true });
	}
	copyFileSync(join(root, "host/omo-check/check.ts"), join(dir, "host/omo-check/check.ts"));
	copyFileSync(join(root, "host/heavy-slot.ts"), join(dir, "host/heavy-slot.ts"));
	copyFileSync(join(root, "host/omo-check/suite-result.ts"), join(dir, "host/omo-check/suite-result.ts"));
	copyFileSync(join(root, "host/omo-check/failure-context.ts"), join(dir, "host/omo-check/failure-context.ts"));
	copyFileSync(join(root, "host/omo-check/thread-gateway-schema.ts"), join(dir, "host/omo-check/thread-gateway-schema.ts"));
	copyFileSync(join(root, "src/maintenance.ts"), join(dir, "src/maintenance.ts"));
	mkdirSync(join(dir, "src/runtime"), { recursive: true });
	copyFileSync(join(root, "src/runtime/paths.ts"), join(dir, "src/runtime/paths.ts"));
	cpSync(join(root, "src"), join(dir, "src"), { recursive: true });
	writeFileSync(compat, COMPAT);
	writeFileSync(join(home, "secrets/omo-ws-token"), "checker-fixture-token");
	const executable = (path: string, body: string) => {
		writeFileSync(path, `#!/bin/sh\n${body}\n`);
		chmodSync(path, 0o700);
	};
	executable(join(dir, "fake-bin/npm"), 'test "$1" = view || exit 89; printf "2.0.0\\n"');
	executable(
		join(dir, "fake-bin/bun"),
		scenario === "suite_fail"
			? 'test "$1" = test || exit 90; printf "(fail) fake suite\\n 0 pass\\n 1 fail\\n"; exit 1'
			: 'test "$1" = test || exit 90; printf "1 pass\\n0 fail\\n"',
	);
	for (const version of ["1.0.0", "2.0.0"]) {
		mkdirSync(join(home, "omo", version, "node_modules/.bin"), { recursive: true });
		executable(bin(version), `printf "omo ${version} (engine: senpi 1.0.0)\\n"`);
		mkdirSync(join(home, "omo", version, "node_modules/omo-ai/bin"), { recursive: true });
		writeFileSync(join(home, "omo", version, "node_modules/omo-ai/bin/omo.js"), `console.log("omo ${version} (engine: senpi 1.0.0)");\n`);
		// Bug 725: pin reads threadSchema from the engine's store worker (two migrations here).
		mkdirSync(join(home, "omo", version, "node_modules/omo-ai/plugin/extensions"), { recursive: true });
		writeFileSync(join(home, "omo", version, "node_modules/omo-ai/plugin/extensions/gateway-store-worker.mjs"), "var Le=[1,2];if(t>Le.length)throw new Ne(t,Le.length)");
	}
	symlinkSync("1.0.0", current);
	const runtime = { generation: "before", binary: realpathSync(bin("1.0.0")) };
	let restarts = 0;
	const operations: string[] = [];
	const timers: number[] = [];
	const fence = new BridgeMaintenance(join(dir, "hold.json"), () => runtime, () => true, async () => {
		restarts += 1;
		if (scenario === "rollback" && restarts === 1) throw new Error("candidate_failed");
		runtime.generation = `restart-${restarts}`;
		runtime.binary = realpathSync(bin(readlinkSync(current)));
	});
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(req) {
			const path = new URL(req.url).pathname;
			if (path === "/timer") {
				timers.push(Number(await req.text()));
				return Response.json({ advanced: true });
			}
			if (path !== "/internal/maintenance") {
				return Response.json({ error: "unexpected_surface" }, { status: 500 });
			}
			const body: unknown = await req.json();
			if (!record(body)) return new Response("", { status: 400 });
			operations.push(String(body.operation));
			if (scenario === "old") return Response.json({ omo: "ready", busy: false }, { status: 404 });
			if (scenario === "malformed") return Response.json({ version: 1, phase: "held" });
			if (scenario === "wrong_owner") {
				return Response.json({
					version: 1,
					id: crypto.randomUUID(),
					epoch: "other",
					generation: "other",
					binary: "/other",
					phase: "held",
					step: null,
					failure: null,
				});
			}
			if (
				scenario === "unauthorized" ||
				req.headers.get("authorization") !== "Bearer checker-fixture-token"
			) {
				return new Response("", { status: 401 });
			}
			if (scenario === "active") {
				return Response.json({ error: "native_unfinished_goal" }, { status: 409 });
			}
			if (scenario === "begin_failure" && body.operation === "begin") {
				return Response.json({ error: "before_mutation_failure" }, { status: 503 });
			}
			try {
				let lease = await fence.handle(body);
				if (body.operation === "acquire") {
					lease = await fence.handle({ ...lease, operation: "authorize" });
				}
				if (scenario === "release_lost" && body.operation === "release") {
					return Response.json({ error: "reply_lost_after_release" }, { status: 503 });
				}
				return Response.json(lease);
			} catch (error) {
				return Response.json(
					{ error: error instanceof Error ? error.message : String(error) },
					{ status: error instanceof MaintenanceError ? error.status : 503 },
				);
			}
		},
	});
	writeFileSync(
		join(dir, "cli.ts"),
		`Date.prototype.toLocaleTimeString = () => "04:00:00";
Bun.sleep = async (ms) => { await fetch(${JSON.stringify(new URL("/timer", server.url).href)}, {method:"POST",body:String(ms)}); };
await (await import("./host/omo-check/check.ts")).main();
`,
	);
	const nightly = scenario === "nightly" || scenario === "rollback";
	const mode = scenario === "suite_fail" || scenario === "suite_pass" ? [] : [nightly ? "--nightly" : "--accept"];
	const proc = Bun.spawn([
		process.execPath,
		join(dir, "cli.ts"),
		"2.0.0",
		...mode,
	], {
		cwd: dir,
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
		env: {
			...process.env,
			HOME: home,
			ZGW_HOME: home,
			ZIGMINI_HOME: home,
			ZGW_OMO_TOKEN_FILE: join(home, "secrets/omo-ws-token"),
			ZGW_TRUSTED_URL: server.url.toString(),
			PATH: `${join(dir, "fake-bin")}:/usr/bin:/bin`,
		},
	});
	const output = new Response(proc.stdout).text();
	const errors = new Response(proc.stderr).text();
	try {
		const exit = await within(proc.exited, "checker CLI exit", 10_000);
		const text = (await output) + (await errors);
		return {
			exit,
			text,
			operations,
			restarts,
			timers,
			held: fence.held,
			pin: readlinkSync(current),
			compat: JSON.parse(readFileSync(compat, "utf8")) as { omo: string; threadSchema: number; capabilities: string[] },
			compatText: readFileSync(compat, "utf8"),
			oldPreserved: existsSync(join(home, "omo/0.0.1")),
			checks: checkReports(join(home, "omo/checks")),
		};
	} finally {
		if (proc.exitCode === null) {
			proc.kill("SIGKILL");
			await proc.exited;
		}
		await Promise.all([output, errors]);
		await server.stop(true);
		rmSync(dir, { recursive: true, force: true });
	}
}

test.each(["old", "malformed", "wrong_owner", "unauthorized", "active"] as const)(
	"checker CLI fails closed for %s even with fake passing suites",
	async (scenario) => {
		const result = await runChecker(scenario);
		expect(result.exit).toBe(2);
		expect(result.pin).toBe("1.0.0");
		expect(result.compat.omo).toBe("1.0.0");
		expect(result.operations).toEqual(["acquire"]);
		expect(result.restarts).toBe(0);
		expect(result.oldPreserved).toBe(true);
	},
);

test("explicit accept pins only inside a verified hold", async () => {
	const result = await runChecker("accept");
	expect(result.exit).toBe(0);
	expect(result.pin).toBe("2.0.0");
	expect(result.operations).toEqual(["acquire", "begin", "release"]);
	expect(result.held).toBe(false);
	expect(result.restarts).toBe(0);
});

test("nightly apply restarts and verifies before release", async () => {
	const result = await runChecker("nightly");
	expect(result.exit).toBe(0);
	expect(result.pin).toBe("2.0.0");
	expect(result.operations).toEqual(["acquire", "begin", "restart", "status", "release"]);
	expect(result.compat).toMatchObject({ omo: "2.0.0", threadSchema: 2, capabilities: ["one"] });
	expect(result.timers).toEqual([60_000]);
	expect(result.held).toBe(false);
	expect(result.restarts).toBe(1);
});

test("failure before mutation cancels without changing the pin", async () => {
	const result = await runChecker("begin_failure");
	expect(result.exit).toBe(2);
	expect(result.pin).toBe("1.0.0");
	expect(result.operations).toEqual(["acquire", "begin", "status", "cancel"]);
	expect(result.held).toBe(false);
});

test("failed candidate rolls back under the original fence", async () => {
	const result = await runChecker("rollback");
	expect(result.exit).toBe(2);
	expect(result.pin).toBe("1.0.0");
	expect(result.compatText).toBe(COMPAT);
	expect(result.operations).toEqual([
		"acquire",
		"begin",
		"restart",
		"status",
		"restart",
		"status",
		"release",
	]);
	expect(result.restarts).toBe(2);
	expect(result.held).toBe(false);
});

test("lost release reply never rolls back after admission may reopen", async () => {
	const result = await runChecker("release_lost");
	expect(result.exit).toBe(2);
	expect(result.pin).toBe("2.0.0");
	expect(result.operations).toEqual(["acquire", "begin", "release"]);
	expect(result.held).toBe(false);
});

test("a failing suite writes processes, slots and the capture time into the check JSON", async () => {
	const result = await runChecker("suite_fail");
	expect(result.exit).toBe(1);
	expect(result.checks).toHaveLength(1);
	const report = result.checks[0] as Record<string, unknown>;
	expect(report.passed).toBe(false);
	expect(Array.isArray(report.processes)).toBe(true);
	const slots = report.slots as Record<string, unknown>;
	expect(Object.keys(slots).sort()).toEqual(["bypassed", "dir", "held"]);
	expect(typeof slots.bypassed).toBe("boolean");
	expect(Array.isArray(slots.held)).toBe(true);
	const captured = Date.parse(String(report.failureCapturedAt));
	expect(Number.isNaN(captured)).toBe(false);
	expect(captured).toBeLessThanOrEqual(Date.parse(String(report.checkedAt)));
	expect((report.processes as { pid: number }[]).every((p) => Number.isInteger(p.pid))).toBe(true);
}, 30_000);

test("a passing check writes no processes, slots or capture time", async () => {
	const result = await runChecker("suite_pass");
	expect(result.exit).toBe(0);
	expect(result.checks).toHaveLength(1);
	const report = result.checks[0] as Record<string, unknown>;
	expect(report.passed).toBe(true);
	for (const key of ["processes", "slots", "failureCapturedAt"]) expect(key in report).toBe(false);
}, 30_000);

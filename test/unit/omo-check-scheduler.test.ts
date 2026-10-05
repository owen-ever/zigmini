import { expect, test } from "bun:test";
import {
	chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync,
	rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderSchedulerPlist } from "../../host/omo-check/scheduler.ts";

const CHECKED_AT = "2026-10-05T19:00:00.000Z";

async function within<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			promise,
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new Error("Scheduler subprocess timed out")), timeoutMs);
			}),
		]);
	} finally {
		if (timer) clearTimeout(timer);
	}
}

async function runScheduler(options: {
	readonly latest?: string;
	readonly npmExit?: number;
	readonly args?: readonly string[];
	readonly state?: unknown;
	readonly getStatus?: number;
	readonly postStatus?: number;
	readonly admission?: unknown;
	readonly customHome?: boolean;
} = {}) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-omo-scheduler-"));
	try {
		const home = join(dir, "home");
		const zgwHome = options.customHome ? join(dir, "custom-gateway") : join(home, ".zigmini-gateway");
		const bin = join(dir, "bin");
		const current = join(zgwHome, "omo", "current");
		const plist = join(home, "Library", "LaunchAgents", "com.zigmini.omo-check.plist");
		const npmLog = join(dir, "npm.log");
		const mutationLog = join(dir, "mutations.log");
		for (const path of [bin, join(zgwHome, "secrets"), join(zgwHome, "omo", "0.0.1"), join(home, "Library", "LaunchAgents")]) {
			mkdirSync(path, { recursive: true });
		}
		writeFileSync(join(zgwHome, "secrets", "omo-ws-token"), " fixture-token \n");
		symlinkSync("0.0.1", current);
		writeFileSync(plist, "disabled-service-fixture");
		writeFileSync(join(bin, "npm"), `#!/bin/sh
printf '%s\\n' "$*" >> "$NPM_LOG"
test "$#" = 3 && test "$1" = view && test "$2" = omo-ai@latest && test "$3" = version || exit 91
printf '%s\\n' "$NPM_VERSION"
exit "$NPM_EXIT"
`);
		chmodSync(join(bin, "npm"), 0o700);
		for (const name of ["bun", "omo", "launchctl"]) {
			writeFileSync(join(bin, name), '#!/bin/sh\nprintf "%s\\n" "$0 $*" >> "$MUTATION_LOG"\nexit 92\n');
			chmodSync(join(bin, name), 0o700);
		}
		const preload = join(dir, "clock.ts");
		writeFileSync(preload, `Date.prototype.toISOString = () => ${JSON.stringify(CHECKED_AT)};\n`);
		const requests: { method: string; path: string; auth: string | null; body: unknown }[] = [];
		const server = Bun.serve({
			hostname: "127.0.0.1",
			port: 0,
			async fetch(request) {
				const path = new URL(request.url).pathname;
				const body: unknown = request.method === "POST" ? await request.json() : null;
				requests.push({ method: request.method, path, auth: request.headers.get("authorization"), body });
				if (path !== "/internal/omo-check") return new Response("", { status: 404 });
				if (request.headers.get("authorization") !== "Bearer fixture-token") {
					return new Response("", { status: 401 });
				}
				if (request.method === "GET") {
					return Response.json(options.state ?? { lastAttemptedVersion: "5.1.19" }, { status: options.getStatus ?? 200 });
				}
				return Response.json(options.admission ?? {
					outcome: "started", version: options.latest ?? "5.1.20", workId: "fixture-work",
				}, { status: options.postStatus ?? 200 });
			},
		});
		try {
			const cli = new URL("../../host/omo-check/scheduler.ts", import.meta.url).pathname;
			const proc = Bun.spawn([process.execPath, "--preload", preload, cli, ...(options.args ?? [])], {
				cwd: dir,
				env: {
					HOME: home,
					...(options.customHome ? { ZGW_HOME: zgwHome } : {}),
					ZGW_TRUSTED_URL: server.url.toString(),
					PATH: `${bin}:/usr/bin:/bin`,
					NPM_LOG: npmLog,
					MUTATION_LOG: mutationLog,
					NPM_VERSION: options.latest ?? "5.1.20",
					NPM_EXIT: String(options.npmExit ?? 0),
				},
				stdin: "ignore",
				stdout: "pipe",
				stderr: "pipe",
			});
			// Drain both pipes before awaiting exit so output cannot block the child.
			const stdout = new Response(proc.stdout).text();
			const stderr = new Response(proc.stderr).text();
			try {
				const [exit, out, err] = await within(Promise.all([proc.exited, stdout, stderr]), 5_000);
				expect(readlinkSync(current)).toBe("0.0.1");
				expect(readFileSync(plist, "utf8")).toBe("disabled-service-fixture");
				expect(existsSync(mutationLog)).toBe(false);
				return {
					exit, out, err, requests,
					npmCalls: existsSync(npmLog) ? readFileSync(npmLog, "utf8").trim().split("\n") : [],
				};
			} finally {
				if (proc.exitCode === null) proc.kill();
				await within(Promise.all([proc.exited, stdout, stderr]), 5_000);
			}
		} finally {
			await server.stop(true);
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("skips admission when npm matches the server baseline, not production current", async () => {
	// Given a server baseline of 5.1.19 and a different production symlink.
	// When the real CLI queries the isolated npm executable.
	const result = await runScheduler({ latest: "5.1.19" });
	// Then no POST or service mutation occurs.
	expect(result.exit).toBe(0);
	expect(result.err).toBe("");
	expect(result.npmCalls).toEqual(["view omo-ai@latest version"]);
	expect(result.requests).toEqual([
		{ method: "GET", path: "/internal/omo-check", auth: "Bearer fixture-token", body: null },
	]);
	expect(JSON.parse(result.out)).toEqual({ outcome: "unchanged", version: "5.1.19" });
});

test("admits one pinned version and fixed timestamp when npm reports a change", async () => {
	// Given an isolated custom ZGW_HOME and a changed latest version.
	// When the CLI performs the scheduled check.
	const result = await runScheduler({ customHome: true });
	// Then exactly one lookup and one authenticated admission carry only the contract fields.
	expect(result.exit).toBe(0);
	expect(result.err).toBe("");
	expect(result.npmCalls).toEqual(["view omo-ai@latest version"]);
	expect(result.requests).toEqual([
		{ method: "GET", path: "/internal/omo-check", auth: "Bearer fixture-token", body: null },
		{ method: "POST", path: "/internal/omo-check", auth: "Bearer fixture-token", body: { version: "5.1.20", checkedAt: CHECKED_AT } },
	]);
	expect(JSON.parse(result.out)).toEqual({ outcome: "started", version: "5.1.20", workId: "fixture-work" });
});

test.each(["", "latest", "5.1.20\n5.1.21", '{"version":"5.1.20"}', "05.1.20", "5.1.20;launchctl"])(
	"does not admit malformed npm output %j",
	async (latest) => {
		// Given malformed lookup output; when the real CLI runs; then admission is absent.
		const result = await runScheduler({ latest });
		expect(result.exit).not.toBe(0);
		expect(result.npmCalls).toHaveLength(1);
		expect(result.requests.map((request) => request.method)).toEqual(["GET"]);
	},
);

test("does not admit npm output when the lookup process fails", async () => {
	// Given a nonzero npm exit with plausible output; when checked; then no POST occurs.
	const result = await runScheduler({ npmExit: 1 });
	expect(result.exit).not.toBe(0);
	expect(result.npmCalls).toHaveLength(1);
	expect(result.requests.map((request) => request.method)).toEqual(["GET"]);
});

test.each([
	{ postStatus: 503 },
	{ admission: { outcome: "started", version: "5.1.21", workId: "wrong-version" } },
	{ admission: { outcome: "started", version: "5.1.20" } },
])("exits nonzero without retry when admission fails: %j", async (options) => {
	// Given an error or ambiguous reply; when admitted; then there is only one POST attempt.
	const result = await runScheduler(options);
	expect(result.exit).not.toBe(0);
	expect(result.npmCalls).toHaveLength(1);
	expect(result.requests.map((request) => request.method)).toEqual(["GET", "POST"]);
});

test("accepts a server deduplicated admission without another POST", async () => {
	// Given concurrent admission deduplication; when checked; then unchanged is a successful result.
	const result = await runScheduler({ admission: { outcome: "unchanged", version: "5.1.20", workId: null } });
	expect(result.exit).toBe(0);
	expect(result.requests.map((request) => request.method)).toEqual(["GET", "POST"]);
	expect(JSON.parse(result.out)).toEqual({ outcome: "unchanged", version: "5.1.20", workId: null });
});

test.each([{ getStatus: 401 }, { state: { lastAttemptedVersion: 519 } }])(
	"fails closed when the trusted state is unavailable or malformed: %j",
	async (options) => {
		// Given invalid trusted state; when checked; then no npm lookup or POST occurs.
		const result = await runScheduler(options);
		expect(result.exit).not.toBe(0);
		expect(result.npmCalls).toEqual([]);
		expect(result.requests.map((request) => request.method)).toEqual(["GET"]);
	},
);

test.each(["--accept", "--nightly", "--install-nightly", "--help", "latest", "5.1.20"])(
	"rejects unsupported argument %s before any network, npm, or service action",
	async (arg) => {
		// Given an unsupported argument; when invoked; then all external actions are absent.
		const result = await runScheduler({ args: [arg] });
		expect(result.exit).not.toBe(0);
		expect(result.requests).toEqual([]);
		expect(result.npmCalls).toEqual([]);
	},
);

test("renders only the scheduler entry and 04:00 calendar without immediate startup", () => {
	// Given absolute installation paths; when rendered; then launchd receives the safe scheduler.
	const plist = renderSchedulerPlist({ bun: "/opt/homebrew/bin/bun", root: "/project", home: "/fixture", path: "/usr/bin:/bin" });
	expect(plist.match(/<key>ProgramArguments<\/key>\s*<array>(.*?)<\/array>/s)?.[1]).toBe(
		"<string>/opt/homebrew/bin/bun</string><string>/project/host/omo-check/scheduler.ts</string>",
	);
	expect(plist).toContain("<key>Label</key><string>com.zigmini.omo-check</string>");
	expect(plist).toContain("<key>WorkingDirectory</key><string>/project</string>");
	expect(plist).toContain("<key>PATH</key><string>/usr/bin:/bin</string>");
	expect(plist).toContain("<key>ZGW_HOME</key><string>/fixture/.zigmini-gateway</string>");
	expect(plist).toContain("<key>ZGW_TRUSTED_URL</key><string>http://127.0.0.1:8700</string>");
	expect(plist).toContain("<key>StartCalendarInterval</key><dict><key>Hour</key><integer>4</integer><key>Minute</key><integer>0</integer></dict>");
	expect(plist).not.toMatch(/RunAtLoad|KeepAlive|--accept|--nightly|check\.ts/);
});

test("escapes XML paths and refuses relative scheduler installation paths", () => {
	// Given XML metacharacters; when rendered; then values cannot introduce plist elements.
	const plist = renderSchedulerPlist({
		bun: "/bin/bun&", root: `/root/<"'>&`, home: "/home/&", path: "",
		trustedUrl: "http://127.0.0.1:8700/?a=1&b=2",
	});
	expect(plist).toContain("<string>/bin/bun&amp;</string>");
	expect(plist).toContain("/root/&lt;&quot;&apos;&gt;&amp;/host/omo-check/scheduler.ts");
	expect(plist).toContain("<string>/home/&amp;/.zigmini-gateway</string>");
	expect(plist).toContain("http://127.0.0.1:8700/?a=1&amp;b=2");
	expect(() => renderSchedulerPlist({ bun: "bun", root: "/project" })).toThrow();
	expect(() => renderSchedulerPlist({ bun: "/bin/bun", root: "project" })).toThrow();
});

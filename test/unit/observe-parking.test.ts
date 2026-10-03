import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = new URL("../..", import.meta.url).pathname;
const CLI = join(ROOT, "host/omo-check/observe-parking.ts");
const GATEWAY_ID = "123e4567-e89b-42d3-a456-426614174000";
const SESSION_IDS = ["main", "worker-1", "worker-2", "worker-3", "worker-4"] as const;
const HASHES = ["a", "b", "c", "d", "e"].map((value) => value.repeat(64));

type Receipt = {
	readonly status?: unknown;
	readonly t0?: unknown;
	readonly reason?: unknown;
	readonly missingSessionIds?: unknown;
	readonly observed?: unknown;
	readonly meaning?: unknown;
};

type Fixture = {
	readonly t0: number;
	readonly line: (overrides?: Readonly<Record<string, unknown>>) => string;
	readonly write: (text: string) => Promise<void>;
};

async function within<T>(promise: Promise<T>, label: string): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			promise,
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new Error(`${label} timed out`)), 5_000);
			}),
		]);
	} finally {
		if (timer) clearTimeout(timer);
	}
}

function plan() {
	return {
		gatewayId: GATEWAY_ID,
		pid: 4321,
		connectionGeneration: 7,
		bridgeEpoch: "bridge-one",
		nativeInstanceId: "native-one",
		nativeGeneration: 3,
		afterSeq: 10,
		timeoutMs: 2_000,
		sessions: SESSION_IDS.map((sessionId, index) => ({
			sessionId,
			sessionPathSha256: HASHES[index],
		})),
	};
}

async function runObserver(
	stimulate: (fixture: Fixture) => Promise<void>,
	planValue: unknown = plan(),
	closeInput = true,
): Promise<{ readonly exit: number; readonly lines: readonly string[]; readonly receipts: readonly Receipt[] }> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-observe-parking-"));
	const planPath = join(dir, "plan.json");
	writeFileSync(planPath, JSON.stringify(planValue), { mode: 0o600 });
	const proc = Bun.spawn([process.execPath, CLI, planPath], {
		cwd: ROOT,
		stdin: "pipe",
		stdout: "pipe",
		stderr: "pipe",
	});
	const lines: string[] = [];
	const ready = Promise.withResolvers<number>();
	const output = (async () => {
		const reader = proc.stdout.getReader();
		const decoder = new TextDecoder();
		let buffered = "";
		while (true) {
			const chunk = await reader.read();
			buffered += decoder.decode(chunk.value, { stream: !chunk.done });
			let newline = buffered.indexOf("\n");
			while (newline >= 0) {
				const line = buffered.slice(0, newline);
				buffered = buffered.slice(newline + 1);
				lines.push(line);
				const receipt: Receipt = JSON.parse(line);
				if (receipt.status === "READY" && typeof receipt.t0 === "number") ready.resolve(receipt.t0);
				newline = buffered.indexOf("\n");
			}
			if (chunk.done) break;
		}
		if (buffered) lines.push(buffered);
	})();
	const errors = new Response(proc.stderr).text();
	let inputEnded = false;
	try {
		const t0 = await within(ready.promise, "READY receipt");
		let nextSeq = 11;
		const line = (overrides: Readonly<Record<string, unknown>> = {}) => `zgw.native_lifecycle ${JSON.stringify({
			v: 1,
			gatewayId: GATEWAY_ID,
			pid: 4321,
			connectionGeneration: 7,
			seq: nextSeq++,
			at: Date.now(),
			event: "session_parked",
			bridgeEpoch: "bridge-one",
			nativeInstanceId: "native-one",
			nativeGeneration: 3,
			sessionId: "main",
			sessionPathSha256: HASHES[0],
			...overrides,
		})}\n`;
		const write = async (text: string) => {
			proc.stdin.write(text);
			await proc.stdin.flush();
		};
		await stimulate({ t0, line, write });
		if (closeInput) {
			await proc.stdin.end();
			inputEnded = true;
		}
		const exit = await within(proc.exited, "observer exit");
		await within(output, "stdout drain");
		expect(await errors).toBe("");
		const receipts = lines.map((line) => JSON.parse(line) as Receipt);
		return { exit, lines, receipts };
	} finally {
		if (!inputEnded) await proc.stdin.end();
		if (proc.exitCode === null) {
			proc.kill("SIGKILL");
			await proc.exited;
		}
		await Promise.allSettled([output, errors]);
		rmSync(dir, { recursive: true, force: true });
	}
}

test("VERIFIED follows READY after main and four worker parking records", async () => {
	const result = await runObserver(async ({ line, write }) => {
		await write("ordinary gateway text is ignored\n");
		for (const [index, sessionId] of SESSION_IDS.entries()) {
			const record = line({ sessionId, sessionPathSha256: HASHES[index] });
			const split = Math.floor(record.length / 2);
			await write(record.slice(0, split));
			await write(record.slice(split));
		}
	});
	expect(result.exit).toBe(0);
	expect(result.receipts).toHaveLength(2);
	expect(result.receipts[0]?.status).toBe("READY");
	expect(result.receipts[1]).toMatchObject({
		status: "VERIFIED",
		observed: SESSION_IDS.map((sessionId, index) => ({
			sessionId,
			sessionPathSha256: HASHES[index],
		})),
		meaning: "log_observation_only_not_maintenance_acceptance",
	});
});

test("EOF holds with every missing session", async () => {
	const result = await runObserver(async () => {});
	expect(result.exit).toBe(2);
	expect(result.receipts[1]).toMatchObject({
		status: "HOLD",
		reason: "eof",
		missingSessionIds: SESSION_IDS,
	});
});

test("the one-shot deadline holds when a live stream never supplies parks", async () => {
	const result = await runObserver(async () => {}, { ...plan(), timeoutMs: 50 }, false);
	expect(result.exit).toBe(2);
	expect(result.receipts).toHaveLength(2);
	expect(result.receipts[1]).toMatchObject({ status: "HOLD", reason: "timeout", missingSessionIds: SESSION_IDS });
});

test("stale records cannot satisfy an armed observation", async () => {
	const result = await runObserver(async ({ t0, line, write }) => {
		await write(line({ seq: 10, at: t0 - 1 }));
	});
	expect(result.receipts[1]).toMatchObject({
		status: "HOLD",
		reason: "stale_record",
		missingSessionIds: SESSION_IDS,
	});
});

test.each([
	["gateway generation", { connectionGeneration: 8 }, "gateway_generation_changed"],
	["native source", { nativeInstanceId: "native-two" }, "source_changed"],
	["sequence gap", { seq: 12 }, "sequence_gap"],
	["path drift", { sessionPathSha256: "f".repeat(64) }, "path_drift"],
	["disconnect", { event: "disconnected", sessionId: undefined, sessionPathSha256: undefined }, "disconnected"],
	["invalid observation", { event: "observation_invalid", sessionId: undefined,
		sessionPathSha256: undefined }, "observation_invalid"],
	["malformed gateway identity", { gatewayId: [GATEWAY_ID] }, "malformed_record"],
] as const)("%s produces one bounded HOLD receipt", async (_name, overrides, reason) => {
	const result = await runObserver(async ({ line, write }) => {
		await write(line(overrides));
	});
	expect(result.exit).toBe(2);
	expect(result.receipts).toHaveLength(2);
	expect(result.receipts[1]).toMatchObject({ status: "HOLD", reason });
	expect(result.lines.join("\n").length).toBeLessThan(2_048);
});

test("a duplicate expected park holds instead of double counting", async () => {
	const result = await runObserver(async ({ line, write }) => {
		await write(line());
		await write(line());
	});
	expect(result.receipts[1]).toMatchObject({
		status: "HOLD",
		reason: "duplicate_expected_park",
		missingSessionIds: ["worker-1", "worker-2", "worker-3", "worker-4"],
	});
});

test.each([
	["malformed_record", "zgw.native_lifecycle {not-json}\n"],
	["oversized_input", `private-sentinel-${"x".repeat(70_000)}`],
] as const)("%s input fails without echoing raw data", async (reason, input) => {
	const result = await runObserver(async ({ write }) => {
		await write(input);
	});
	expect(result.exit).toBe(2);
	expect(result.receipts).toHaveLength(2);
	expect(result.receipts[1]).toMatchObject({ status: "HOLD", reason });
	expect(result.lines.join("\n")).not.toContain("private-sentinel");
	expect(result.lines.join("\n").length).toBeLessThan(2_048);
});

test("duplicate plan identities are rejected before READY", async () => {
	const original = plan();
	const duplicate = {
		...original,
		sessions: original.sessions.map((session, index) => index === 1
			? { sessionId: "main", sessionPathSha256: "b".repeat(64) }
			: session),
	};
	const dir = mkdtempSync(join(tmpdir(), "zgw-observe-parking-plan-"));
	const planPath = join(dir, "plan.json");
	writeFileSync(planPath, JSON.stringify(duplicate), { mode: 0o600 });
	const proc = Bun.spawn([process.execPath, CLI, planPath], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	try {
		const [exit, stdout, stderr] = await Promise.all([
			within(proc.exited, "invalid plan exit"),
			new Response(proc.stdout).text(),
			new Response(proc.stderr).text(),
		]);
		expect(exit).toBe(2);
		expect(stderr).toBe("");
		expect(stdout.trim().split("\n")).toHaveLength(1);
		expect(JSON.parse(stdout)).toEqual({ status: "HOLD", reason: "plan_invalid", missingSessionIds: [] });
	} finally {
		if (proc.exitCode === null) {
			proc.kill("SIGKILL");
			await proc.exited;
		}
		rmSync(dir, { recursive: true, force: true });
	}
});

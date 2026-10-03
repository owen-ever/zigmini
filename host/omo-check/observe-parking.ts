#!/usr/bin/env bun
import { readFileSync } from "node:fs";
import { parsePlan, parseRecord, type Plan } from "./observe-parking-contract.ts";

const PREFIX = "zgw.native_lifecycle ";
const MAX_BUFFER_BYTES = 64 * 1024;

function bootHold(reason: "usage" | "plan_invalid"): void {
	console.log(JSON.stringify({ status: "HOLD", reason, missingSessionIds: [] }));
	process.exitCode = 2;
}

async function run(plan: Plan): Promise<void> {
	const expected = new Map(plan.sessions.map((session) => [session.sessionId, session.sessionPathSha256]));
	const observed = new Set<string>();
	let expectedSeq = plan.afterSeq + 1;
	let buffer = "";
	let terminal = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const done = Promise.withResolvers<void>();
	let t0 = 0;
	const missing = () => plan.sessions
		.filter((session) => !observed.has(session.sessionId))
		.map((session) => session.sessionId);
	const cleanup = () => {
		if (timer) clearTimeout(timer);
		process.stdin.off("data", onData);
		process.stdin.off("end", onEnd);
		process.stdin.off("close", onEnd);
		process.stdin.off("error", onError);
		process.stdin.pause();
		process.stdin.destroy();
	};
	const finish = (status: "VERIFIED" | "HOLD", reason?: string) => {
		if (terminal) return;
		terminal = true;
		cleanup();
		const receipt = status === "VERIFIED"
			? { status, t0, observed: plan.sessions,
				meaning: "log_observation_only_not_maintenance_acceptance" }
			: { status, t0, reason, missingSessionIds: missing() };
		console.log(JSON.stringify(receipt));
		process.exitCode = status === "VERIFIED" ? 0 : 2;
		done.resolve();
	};
	const inspect = (line: string) => {
		if (!line.startsWith(PREFIX)) return;
		if (Buffer.byteLength(line) > MAX_BUFFER_BYTES) {
			finish("HOLD", "oversized_input");
			return;
		}
		const parsed = parseRecord(line.slice(PREFIX.length));
		if (!parsed.ok) {
			finish("HOLD", "malformed_record");
			return;
		}
		const record = parsed.value;
		if (record.seq <= plan.afterSeq || record.at < t0) {
			finish("HOLD", "stale_record");
			return;
		}
		if (record.at > Date.now() + 1_000) {
			finish("HOLD", "invalid_timestamp");
			return;
		}
		if (record.seq !== expectedSeq) {
			finish("HOLD", "sequence_gap");
			return;
		}
		expectedSeq += 1;
		if (record.gatewayId !== plan.gatewayId || record.pid !== plan.pid ||
			record.connectionGeneration !== plan.connectionGeneration) {
			finish("HOLD", "gateway_generation_changed");
			return;
		}
		switch (record.event) {
			case "connecting":
			case "ready":
				finish("HOLD", "connection_changed");
				return;
			case "disconnected":
				finish("HOLD", "disconnected");
				return;
			case "observation_invalid":
				finish("HOLD", "observation_invalid");
				return;
			case "session_parked": {
				if (record.bridgeEpoch !== plan.bridgeEpoch ||
					record.nativeInstanceId !== plan.nativeInstanceId ||
					record.nativeGeneration !== plan.nativeGeneration) {
					finish("HOLD", "source_changed");
					return;
				}
				const hash = record.sessionId ? expected.get(record.sessionId) : undefined;
				if (!record.sessionId || !hash || !record.sessionPathSha256) {
					finish("HOLD", "unexpected_session");
					return;
				}
				if (hash !== record.sessionPathSha256) {
					finish("HOLD", "path_drift");
					return;
				}
				if (observed.has(record.sessionId)) {
					finish("HOLD", "duplicate_expected_park");
					return;
				}
				observed.add(record.sessionId);
				if (observed.size === expected.size) finish("VERIFIED");
				return;
			}
		}
	};
	function onData(chunk: string): void {
		if (terminal) return;
		buffer += chunk;
		if (Buffer.byteLength(buffer) > MAX_BUFFER_BYTES && !buffer.includes("\n")) {
			finish("HOLD", "oversized_input");
			return;
		}
		let newline = buffer.indexOf("\n");
		while (!terminal && newline >= 0) {
			const line = buffer.slice(0, newline).replace(/\r$/, "");
			buffer = buffer.slice(newline + 1);
			inspect(line);
			newline = buffer.indexOf("\n");
		}
	}
	function onEnd(): void {
		finish("HOLD", "eof");
	}
	function onError(): void {
		finish("HOLD", "stdin_error");
	}
	process.stdin.setEncoding("utf8");
	process.stdin.on("data", onData);
	process.stdin.once("end", onEnd);
	process.stdin.once("close", onEnd);
	process.stdin.once("error", onError);
	t0 = Date.now();
	timer = setTimeout(() => finish("HOLD", "timeout"), plan.timeoutMs);
	console.log(JSON.stringify({ status: "READY", t0 }));
	await done.promise;
}

if (import.meta.main) {
	const args = process.argv.slice(2);
	if (args.length !== 1) {
		bootHold("usage");
	} else {
		try {
			const parsed = parsePlan(JSON.parse(readFileSync(args[0] ?? "", "utf8")));
			if (!parsed.ok) bootHold("plan_invalid");
			else await run(parsed.value);
		} catch (error) { // no-excuse-ok: catch — the CLI boundary emits no arbitrary input or filesystem detail.
			if (!(error instanceof Error)) throw error;
			bootHold("plan_invalid");
		}
	}
}

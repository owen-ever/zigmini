#!/usr/bin/env bun
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { localRequest } from "../../src/local-request.ts";
import { servicePath } from "./check.ts";
import { OMO_CHECK_VERSION } from "../../src/omo-check-policy.ts";
import { gatewayUrl } from "../../src/runtime/gateway-url.ts";
import { runtimeHome, runtimePaths } from "../../src/runtime/paths.ts";

const execute = promisify(execFile);

/** Future installation artifact only. This function never writes or loads a service. */
export function renderSchedulerPlist(options: {
	readonly bun: string;
	readonly root: string;
	readonly home?: string;
	readonly zgwHome?: string;
	readonly path?: string;
	readonly trustedUrl?: string;
}): string {
	if (!isAbsolute(options.bun) || !isAbsolute(options.root)) {
		throw new Error("Scheduler bun and root paths must be absolute");
	}
	const home = options.home ?? homedir();
	const zgwHome = options.zgwHome ?? runtimeHome({ HOME: home });
	const xml = (value: string): string => value.replace(/[&<>"']/g, (character) => {
		switch (character) {
			case "&": return "&amp;";
			case "<": return "&lt;";
			case ">": return "&gt;";
			case '"': return "&quot;";
			default: return "&apos;";
		}
	});
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key><string>com.zigmini.omo-check</string>
	<key>ProgramArguments</key>
	<array><string>${xml(options.bun)}</string><string>${xml(join(options.root, "host", "omo-check", "scheduler.ts"))}</string></array>
	<key>WorkingDirectory</key><string>${xml(options.root)}</string>
	<key>EnvironmentVariables</key>
	<dict>
		<key>PATH</key><string>${xml(servicePath(options.path, home))}</string>
		<key>ZGW_HOME</key><string>${xml(zgwHome)}</string>
		<key>ZGW_TRUSTED_URL</key><string>${xml(options.trustedUrl ?? gatewayUrl({ HOME: home, ZGW_HOME: zgwHome }, () => true))}</string>
	</dict>
	<key>StartCalendarInterval</key><dict><key>Hour</key><integer>4</integer><key>Minute</key><integer>0</integer></dict>
	<key>StandardOutPath</key><string>${xml(join(zgwHome, "logs", "omo-check.launchd.log"))}</string>
	<key>StandardErrorPath</key><string>${xml(join(zgwHome, "logs", "omo-check.launchd.log"))}</string>
</dict>
</plist>
`;
}

/** Query once, then admit the pinned candidate to the gateway's durable workflow. */
export async function main(args: readonly string[] = Bun.argv.slice(2)): Promise<void> {
	if (args.length !== 0) throw new Error("OMO scheduler accepts no arguments");
	const token = readFileSync(runtimePaths().omoTokenFile, "utf8").trim();
	if (!token) throw new Error("OMO scheduler token is empty");
	const url = new URL("/internal/omo-check", process.env.ZGW_TRUSTED_URL ?? gatewayUrl());
	const headers = { authorization: `Bearer ${token}` };
	const stateResponse = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
	if (!stateResponse.ok) throw new Error(`OMO check state HTTP ${stateResponse.status}`);
	const state: unknown = await stateResponse.json();
	if (
		typeof state !== "object" || state === null ||
		!("lastAttemptedVersion" in state) || typeof state.lastAttemptedVersion !== "string" ||
		!OMO_CHECK_VERSION.test(state.lastAttemptedVersion)
	) {
		throw new Error("Malformed OMO check state");
	}
	const { stdout } = await execute("npm", ["view", "omo-ai@latest", "version"], {
		timeout: 60_000,
		maxBuffer: 64 * 1024, windowsHide: true,
	});
	const version = stdout.trim();
	if (!OMO_CHECK_VERSION.test(version)) throw new Error("Malformed npm OMO version");
	if (version === state.lastAttemptedVersion) {
		console.log(JSON.stringify({ outcome: "unchanged", version }));
		return;
	}
	const checkedAt = new Date().toISOString();
	// A failed or lost reply is ambiguous. Never retry this POST.
	const response = await localRequest(url, {
		method: "POST",
		headers: { ...headers, "content-type": "application/json" },
		body: JSON.stringify({ version, checkedAt }),
		signal: AbortSignal.timeout(30_000),
	});
	if (!response.ok) throw new Error(`OMO check admission HTTP ${response.status}`);
	const result: unknown = await response.json();
	if (
		typeof result !== "object" || result === null ||
		!("outcome" in result) || (result.outcome !== "started" && result.outcome !== "unchanged") ||
		!("version" in result) || result.version !== version ||
		!("workId" in result) || (result.workId !== null && typeof result.workId !== "string")
	) {
		throw new Error("Malformed OMO check admission");
	}
	console.log(JSON.stringify(result));
}

if (import.meta.main) {
	try {
		await main();
	} catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		process.exitCode = 1;
	}
}

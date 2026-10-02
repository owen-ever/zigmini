#!/usr/bin/env bun
import { lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { record } from "../../src/maintenance.ts";
import { canonical, digest, Hold, requireFact } from "../../.omo/evidence/session-continuity/maintenance-rollout/cutover.ts";
import { admission, connectNative, executeCutover, protectedHashes, saveReceipt, snapshots, type CutoverConfig } from "./account-cutover.ts";
import { assertOperator, command, discover, nativeLifecycle } from "./account-cutover-runtime.ts";

/** Same canonical package inventory used in the accepted package review. */
export function packageDigest(root: string): string {
	const entries: unknown[] = [];
	const real = realpathSync(root);
	function visit(relative: string) {
		const path = join(real, relative);
		const stat = lstatSync(path);
		if (stat.isDirectory()) {
			for (const name of readdirSync(path).sort()) visit(relative ? `${relative}/${name}` : name);
		} else if (stat.isSymbolicLink()) {
			requireFact(realpathSync(path).startsWith(`${real}/`), "package_external_link");
			entries.push({ path: relative, mode: stat.mode & 0o777, target: readlinkSync(path) });
		} else {
			requireFact(stat.isFile(), "package_special_file");
			entries.push({ path: relative, mode: stat.mode & 0o777, sha256: digest(readFileSync(path)) });
		}
	}
	visit("");
	return digest(JSON.stringify(entries));
}

export async function run(argv: readonly string[]): Promise<void> {
	const [mode, configPath, approved] = argv;
	requireFact((mode === "check" || mode === "plan" || mode === "execute") && configPath,
		"usage", "account-cutover-cli.ts check|plan|execute CONFIG [PLAN_SHA256]");
	const file = resolve(configPath);
	const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
	requireFact(record(raw), "config_invalid");
	const value = raw;
	function text(key: string): string {
		const item = value[key];
		requireFact(typeof item === "string" && item.length > 0, `config_${key}_missing`);
		return item;
	}
	requireFact(Array.isArray(value.protectedFiles) && value.protectedFiles.every((path) => typeof path === "string") &&
		record(value.env) && Object.values(value.env).every((item) => typeof item === "string") &&
		record(value.expectedFiles) && Object.values(value.expectedFiles).every((item) => typeof item === "string"),
		"config_files_invalid");
	const candidateRoot = text("candidateRoot");
	const config: CutoverConfig = {
		gateway: text("gateway"), bridge: text("bridge"), tokenFile: text("tokenFile"), sessionDir: text("sessionDir"),
		permissionPreset: text("permissionPreset"), protectedFiles: value.protectedFiles,
		candidate: join(candidateRoot, "node_modules/.bin/omo"),
	};
	const source = text("bridgeSource");
	const env = Object.fromEntries(Object.entries(value.env).map(([key, item]) => {
		requireFact(typeof item === "string", "config_environment_invalid"); return [key, item];
	}));
	requireFact(env.ZGW_OMO_BIN === config.candidate && env.OMO_RUNTIME === "node", "config_runtime_mismatch");
	const configDigest = digest(readFileSync(file));
	// Validate complete candidate plus source/service/primitives against explicit review pins.
	requireFact(packageDigest(candidateRoot) === text("candidateInventorySha256"), "candidate_inventory_changed");
	for (const [path, expected] of Object.entries(value.expectedFiles)) {
		requireFact(digest(readFileSync(path)) === expected, "reviewed_file_changed", path);
	}
	const pair = await discover(Number(new URL(config.bridge).port), text("socket"), text("node"));
	requireFact(pair.bridgeIdentity.includes(source), "startup_path_changed");
	requireFact((await command(["ps", "-p", String(pair.bridge), "-o", "ppid="])) === "1", "production_bridge_owner_changed");
	const snapshot = await admission(config);
	requireFact(snapshot.owner === null && snapshot.blocker === null, snapshot.blocker ?? "cutover_already_held");
	const client = await connectNative(config);
	let sessions;
	try { sessions = await snapshots(config, client, snapshot.ledger); }
	finally { client.stop(); }
	const plan = {
		version: 1, configDigest, pair, cutoff: snapshot.ledger.sha256,
		sessions, protected: protectedHashes(config), startupPathsPreserved: true,
		executable: resolve(import.meta.path), executableSha256: digest(readFileSync(import.meta.path)),
	};
	const review = digest(canonical(plan));
	if (mode !== "execute") {
		console.log(JSON.stringify({ status: "CHECKED_NOT_ARMED", review, plan }, null, 2));
		return;
	}
	requireFact(approved === review, "review_digest_mismatch");
	await assertOperator(text("operatorLabel"), resolve(import.meta.path), file, review);
	const output = text("output");
	// An existing run is never resumed, retried, or overwritten.
	mkdirSync(output, { mode: 0o700 });
	saveReceipt(output, "plan", { review, plan });
	const lifecycle = nativeLifecycle({
		pair, bun: text("bun"), bridgeSource: source, cwd: text("cwd"), env, output,
	});
	const verifyFiles = () => {
		requireFact(packageDigest(candidateRoot) === text("candidateInventorySha256"), "candidate_inventory_changed");
		for (const [path, expected] of Object.entries(value.expectedFiles ?? {})) {
			requireFact(digest(readFileSync(path)) === expected, "reviewed_file_changed", path);
		}
	};
	const receipt = await executeCutover(config, {
		async prepare() { verifyFiles(); await lifecycle.prepare(); },
		async replace() { verifyFiles(); await lifecycle.replace(); },
		stop: () => lifecycle.stop(),
	}, (stage, data) => {
		if (stage === "checked") {
			requireFact(record(data) && canonical(data.sessions) === canonical(plan.sessions) &&
				data.cutoff === plan.cutoff && data.protectedBefore === plan.protected, "review_snapshot_changed");
		}
		saveReceipt(output, stage, { stage, at: new Date().toISOString(), data: data ?? null });
	});
	console.log(JSON.stringify(receipt));
}

if (import.meta.main) {
	try { await run(process.argv.slice(2)); }
	catch (error) {
		if (!(error instanceof Error)) throw error;
		console.error(JSON.stringify({ status: "HOLD", reason: error.message,
			detail: error instanceof Hold ? error.detail : null, automaticRetry: false }));
		process.exitCode = 2;
	}
}

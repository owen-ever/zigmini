import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { record } from "../../../src/maintenance.ts";
import { ActualFixtureError } from "./actual_process.ts";

export const REPO = resolve(import.meta.dir, "../../..");

export function loadFixtureConfig(file: string) {
	const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
	if (!record(raw) || raw.schemaVersion !== 1 || !record(raw.hashes)) {
		throw new ActualFixtureError("invalid fixture configuration schema");
	}
	const value = raw;
	const hashes = raw.hashes;
	function text(key: string): string {
		const item = value[key];
		if (typeof item !== "string" || item.length === 0) {
			throw new ActualFixtureError(`missing fixture configuration: ${key}`);
		}
		return item;
	}
	function path(key: string): string {
		return resolve(dirname(file), text(key)
			.replace(/^\$\{HOME\}\//, `${homedir()}/`)
			.replace(/^\$\{REPO\}\//, `${REPO}/`));
	}
	function hash(key: string): string {
		const item = hashes[key];
		if (typeof item !== "string" || !/^[a-f0-9]{64}$/.test(item)) {
			throw new ActualFixtureError(`invalid fixture source hash: ${key}`);
		}
		return item;
	}
	const nativeRuntime = text("nativeRuntime");
	if (nativeRuntime !== "node" && nativeRuntime !== "bun") {
		throw new ActualFixtureError("fixture nativeRuntime must be node or bun");
	}
	const bun = path("bun");
	const node = path("node");
	const bunVersion = text("bunVersion");
	const nodeVersion = text("nodeVersion");
	const runtimes = {
		node: { path: node, version: nodeVersion },
		bun: { path: bun, version: bunVersion },
	} satisfies Record<typeof nativeRuntime, { readonly path: string; readonly version: string }>;
	return {
		bun, node, bunVersion, nodeVersion, nativeRuntime,
		nativeExecutable: runtimes[nativeRuntime].path,
		nativeVersion: runtimes[nativeRuntime].version,
		omo: path("omo"), omoVersion: text("omoVersion"),
		legacyBridge: path("legacyBridge"), legacyModelControl: path("legacyModelControl"),
		approvedBundle: path("approvedBundle"),
		replacementModelControl: path("replacementModelControl"),
		replacementContinuityControl: path("replacementContinuityControl"),
		hashes: {
			legacyBridge: hash("legacyBridge"), legacyModelControl: hash("legacyModelControl"),
			omo: hash("omo"), approvedBundle: hash("approvedBundle"),
			replacementModelControl: hash("replacementModelControl"),
			replacementContinuityControl: hash("replacementContinuityControl"),
		},
	};
}

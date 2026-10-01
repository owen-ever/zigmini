import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { ActualFixtureError, command, ownedProcesses } from "./actual_process.ts";
import { loadFixtureConfig } from "./fixture_config.ts";
import { registerFixture } from "./fixture_registry.ts";

export const ACTUAL = loadFixtureConfig(resolve(process.env.ZGW_CUTOVER_TEST_CONFIG ??
	new URL("./fixture.json", import.meta.url).pathname));

export const FIXTURE_PATH = `${dirname(ACTUAL.node)}:${dirname(ACTUAL.bun)}:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`;

export function verifyPins(): void {
	for (const [name, path] of [
		["legacyBridge", ACTUAL.legacyBridge], ["legacyModelControl", ACTUAL.legacyModelControl],
		["omo", ACTUAL.omo], ["approvedBundle", ACTUAL.approvedBundle],
		["replacementModelControl", ACTUAL.replacementModelControl],
		["replacementContinuityControl", ACTUAL.replacementContinuityControl],
	] as const) {
		if (createHash("sha256").update(readFileSync(path)).digest("hex") !== ACTUAL.hashes[name]) {
			throw new ActualFixtureError(`source pin changed: ${name}`);
		}
	}
	for (const [binary, expected] of [[ACTUAL.node, ACTUAL.nodeVersion], [ACTUAL.bun, ACTUAL.bunVersion]] as const) {
		if (command([binary, "--version"]).stdout.trim() !== expected) {
			throw new ActualFixtureError(`runtime binary changed: ${binary}`);
		}
	}
	const home = mkdtempSync(join(realpathSync("/tmp"), "zgw-actual-launchd-version-"));
	registerFixture(home, home);
	try {
		const version = command([ACTUAL.omo, "--version"], {
			env: { HOME: home, PATH: FIXTURE_PATH, OMO_RUNTIME: ACTUAL.nativeRuntime },
		}).stdout.trim();
		if (version !== ACTUAL.omoVersion) {
			throw new ActualFixtureError(`unexpected installed runtime: ${version}`);
		}
	} finally {
		if (ownedProcesses(home).length > 0) {
			throw new ActualFixtureError(`version probe left an owned process: ${home}`);
		}
		rmSync(home, { recursive: true, force: true });
	}
}

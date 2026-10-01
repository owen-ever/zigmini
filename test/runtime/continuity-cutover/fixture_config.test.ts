import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { record } from "../../../src/maintenance.ts";
import { loadFixtureConfig } from "./fixture_config.ts";
import { ActualFixtureError } from "./actual_process.ts";
import { env, TARGET } from "../../../.omo/evidence/session-continuity/maintenance-rollout/cutover.ts";

function withConfig(change: Readonly<Record<string, unknown>>, check: (file: string, root: string) => void): void {
	const original: unknown = JSON.parse(readFileSync(new URL("./fixture.json", import.meta.url), "utf8"));
	if (!record(original)) throw new ActualFixtureError("invalid checked-in fixture config");
	const root = mkdtempSync(join(tmpdir(), "continuity-config-"));
	const file = join(root, "fixture.json");
	try {
		writeFileSync(file, JSON.stringify({ ...original, ...change }));
		check(file, root);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

test("selects the configured native binary and resolves manifest-relative paths", () => {
	// Given / When
	withConfig({ nativeRuntime: "bun", bun: "./isolated-bun", bunVersion: "test-bun-version" }, (file, root) => {
		const config = loadFixtureConfig(file);
		// Then
		expect(config.nativeExecutable).toBe(join(root, "isolated-bun"));
		expect(config.nativeVersion).toBe("test-bun-version");
		expect(config.nativeRuntime).toBe("bun");
	});
});

test("rejects unsupported native runtimes before executing them", () => {
	// Given / When / Then
	withConfig({ nativeRuntime: "unsupported" }, (file) => {
		expect(() => loadFixtureConfig(file)).toThrow(ActualFixtureError);
	});
});

test("rejects incomplete source pins rather than blessing new source bytes", () => {
	// Given / When / Then
	withConfig({ hashes: {} }, (file) => {
		expect(() => loadFixtureConfig(file)).toThrow(ActualFixtureError);
	});
});

test("the default manifest matches the production cutover runtime selection", () => {
	const config = loadFixtureConfig(new URL("./fixture.json", import.meta.url).pathname);
	expect(config.nativeRuntime).toBe(env.OMO_RUNTIME);
	expect(config.node).toBe(TARGET.node);
	expect(config.nodeVersion).toBe(TARGET.nodeVersion);
	expect(config.bunVersion).toBe(TARGET.bunVersion);
	const selected = Bun.spawnSync(["/usr/bin/env", "node", "-p", "JSON.stringify([process.execPath, process.version])"], {
		env, stdout: "pipe", stderr: "pipe", timeout: 5_000,
	});
	expect(selected.exitCode).toBe(0);
	expect(JSON.parse(selected.stdout.toString())).toEqual([config.nativeExecutable, config.nativeVersion]);
});

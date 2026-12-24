import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { settingsRefusalFiles } from "../../src/settings-refusal.ts";
import { engineSourceFolder } from "../fixtures/engine-source-checkout.ts";

// Work 0d5f1d7d: the engine gives the settings refusal no code, error name or details field, so src/settings-refusal.ts reads
// its text. This test runs the engine's own guard (permission-system/settings-load-guard.ts) from the unmodified upstream
// checkout and fails when the engine changes the text the gateway reads, or the "Permission setup
// failed: " prefix both refusal paths put before it (index.ts:360, dispatch-policy.ts:30).
const PERMISSION = "packages/coding-agent/src/core/extensions/builtin/permission-system";

test("engine source: the settings refusal of the engine's own guard names each broken file for the gateway", async () => {
	const tree = join(engineSourceFolder(), "senpi");
	const guard = await import(join(tree, PERMISSION, "settings-load-guard.ts")) as { assertPermissionSettingsLoaded(manager: unknown): void };
	const syntax = await import(join(tree, "packages/coding-agent/src/core/settings-json-syntax-error.ts")) as {
		SettingsJsonSyntaxError: new (message: string, line: number, column: number) => Error;
	};
	const home = join(tmpdir(), "zgw-engine-home");
	const failures = [
		{ scope: "global", path: join(home, ".omo", "agent", "settings.json"), error: new syntax.SettingsJsonSyntaxError("Unexpected end of JSON input", 1, 47) },
		{ scope: "project", path: "/work/.senpi/settings.json", error: Object.assign(new Error("EACCES: permission denied, open"), { code: "EACCES" }) },
	];
	let thrown: unknown;
	try {
		guard.assertPermissionSettingsLoaded({ drainErrors: () => failures });
	} catch (error) {
		thrown = error;
	}
	expect(thrown).toBeInstanceOf(Error);
	for (const [file, line] of [["index.ts", "return { block: true, reason: `Permission setup failed: ${setupError}` };"],
		["dispatch-policy.ts", "throw new Error(`Permission setup failed: ${state.setupError}`);"]] as const) {
		expect(readFileSync(join(tree, PERMISSION, file), "utf8")).toContain(line);
	}
	const result = { content: [{ type: "text", text: `Permission setup failed: ${(thrown as Error).message}` }] };
	expect(settingsRefusalFiles(result, home)).toEqual(["~/.omo/agent/settings.json", "/work/.senpi/settings.json"]);
	expect(settingsRefusalFiles({ content: [{ type: "text", text: (thrown as Error).message }] }, home)).toEqual([]);
}, 30_000);

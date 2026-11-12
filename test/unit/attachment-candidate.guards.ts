import { expect } from "bun:test";
import { join } from "node:path";

type Module = typeof import("../fixtures/attachments/engine/candidate-paths.ts");
const sha = "a".repeat(64);

export const GUARDS: readonly { name: string; run: (module: Module) => Promise<void> | void }[] = [
	{ name: "default_cache_outside_repository", run: ({ candidateLocation }) => {
		const location = candidateLocation({}, "/tmp/t", sha);
		expect(location.candidateRoot).toBe(join("/tmp/t", "zgw-attachment-engine", sha));
		expect(location.engineRoot).toBe(join("/tmp/t", "zgw-attachment-engine", sha, "omo", "5.1.51-zgw.4"));
		expect(location.override).toBeUndefined();
	} },
	{ name: "explicit_cache", run: ({ candidateLocation }) => {
		expect(candidateLocation({ ATTACHMENT_ENGINE_CACHE: "/c" }, "/tmp/t", sha).candidateRoot).toBe(join("/c", sha));
	} },
	{ name: "explicit_engine_root", run: ({ candidateLocation }) => {
		const location = candidateLocation({ ATTACHMENT_ENGINE_ROOT: "/e" }, "/tmp/t", sha);
		expect(location.engineRoot).toBe("/e");
		expect(location.override).toBe("/e");
		expect(candidateLocation({ ATTACHMENT_ENGINE_ROOT: "" }, "/tmp/t", sha).override).toBeUndefined();
	} },
	{ name: "race_loser_reverifies", run: async ({ once }) => {
		let calls = 0;
		const value = await once(() => { calls += 1; if (calls === 1) throw new Error("rename_lost"); return "verified"; }, () => true);
		expect(value).toBe("verified");
		expect(calls).toBe(2);
	} },
	{ name: "real_failure_propagates", run: async ({ once }) => {
		let calls = 0;
		await expect(once(() => { calls += 1; throw new Error("registry_down"); }, () => false)).rejects.toThrow("registry_down");
		expect(calls).toBe(1);
	} },
	{ name: "bug323_sdk_executable_path", run: ({ sdkExecutable }) => {
		expect(sdkExecutable("/e", "darwin", "arm64")).toBe(join("/e", "node_modules", "@anthropic-ai", "claude-agent-sdk-darwin-arm64", "claude"));
	} },
	{ name: "bug323_engine_complete_needs_entry_and_sdk", run: ({ engineComplete }) => {
		const entry = join("/e", "node_modules", "omo-ai", "bin", "omo.js");
		const sdk = join("/e", "node_modules", "@anthropic-ai", "claude-agent-sdk-darwin-arm64", "claude");
		const has = (files: string[]) => (path: string) => files.includes(path);
		expect(engineComplete("/e", "darwin", "arm64", has([entry, sdk]))).toBe(true);
		expect(engineComplete("/e", "darwin", "arm64", has([entry]))).toBe(false);
		expect(engineComplete("/e", "darwin", "arm64", has([sdk]))).toBe(false);
		expect(engineComplete("/e", "linux", "x64", has([entry, sdk]))).toBe(false);
	} },
	{ name: "success_runs_once", run: async ({ once }) => {
		let calls = 0;
		expect(await once(() => { calls += 1; return 7; }, () => true)).toBe(7);
		expect(calls).toBe(1);
	} },
];

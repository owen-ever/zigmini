import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ActualPaths } from "./actual_environment.ts";

export function prepareAgent(paths: ActualPaths, providerUrl: string): void {
	const models = {
		providers: {
			fake: {
				baseUrl: `${providerUrl}/v1`,
				api: "openai-completions",
				apiKey: "fixture-only",
				models: [{ id: "fake-1", reasoning: true }],
			},
		},
	};
	writeFileSync(join(paths.agentDir, "models.json"), JSON.stringify(models));
	writeFileSync(join(paths.agentDir, "settings.json"), JSON.stringify({
		defaultProvider: "fake",
		defaultModel: "fake-1",
		permissionPreset: "read-only",
	}));
	writeFileSync(join(paths.agentDir, "auth.json"), JSON.stringify({
		fake: { type: "api_key", key: "fixture-only" },
	}));
	writeFileSync(paths.tokenFile, crypto.randomUUID().replaceAll("-", ""), { mode: 0o600 });
}

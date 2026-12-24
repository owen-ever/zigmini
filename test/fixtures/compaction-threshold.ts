import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildEngineClone } from "./agent-tool-engine.ts";
import { engineExports } from "./engine-exports.ts";

/** How many tokens of a `window` make the engine under test summarize. Only the rule's own chunk uses it, so it comes from a copy of the engine that exports it. */
export async function compactionThreshold(window: number): Promise<number> {
	const temp = mkdtempSync(join(tmpdir(), "zgw-threshold-"));
	try {
		const { computeEffectiveThreshold } = await engineExports(join(buildEngineClone(temp), "node_modules/@code-yeongyu/senpi/dist"), "computeEffectiveThreshold");
		return Math.ceil(window * computeEffectiveThreshold(window));
	} finally {
		rmSync(temp, { recursive: true, force: true });
	}
}

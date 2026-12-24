import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sourceSchema, workerSchema } from "../../src/engine/artifact.ts";
import { engineSourceFolder } from "../fixtures/engine-source-checkout.ts";

test("engine source: the store schema of the source and of its committed worker is the same", () => {
	const plugin = join(engineSourceFolder(), "omo/packages/omo-senpi");
	const schema = sourceSchema(readFileSync(join(plugin, "src/components/thread/gateway/schema.ts"), "utf8"));
	expect(schema).toBe(workerSchema(readFileSync(join(plugin, "plugin/extensions/gateway-store-worker.mjs"), "utf8")));
	expect(schema).toBe(22);
});

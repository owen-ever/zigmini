// Offline candidate build and registry verification. Never sends a model request.
import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { buildPatched, relocateSymlinks, smokeEngine } from "../../../src/engine/install.ts";
import { catalog } from "../../../test/unit/engine-5151-terra.guards.ts";

const [stock, home] = process.argv.slice(2);
if (!stock || !home || !home.startsWith("/tmp/terra-engine-")) throw new Error("terra_build_arguments");
const omo = join(home, "omo");
const copied = join(omo, "5.1.51");
mkdirSync(omo, { recursive: true });
if (!existsSync(copied)) {
	cpSync(stock, copied, { recursive: true, dereference: false, verbatimSymlinks: true });
	relocateSymlinks(copied, stock);
}
const build = buildPatched("5.1.51", omo);
strictEqual(build, "5.1.51-zgw.4");
const candidate = join(omo, build);
const load = (file: string) => import(pathToFileURL(join(candidate, "node_modules", file)).href);
// The imported registry uses only this isolated config and an in-memory test credential.
process.env.HOME = home;
process.env.ZGW_HOME = home;
process.env.ZIGMINI_HOME = home;
process.env.OMO_CODING_AGENT_DIR = join(home, "agent");
process.env.SENPI_CODING_AGENT_DIR = join(home, "agent");
const generated = await load("@earendil-works/pi-ai/dist/models.generated.js");
const model = generated.MODELS["chatgpt-subscription"]["gpt-6.1-terra"];
strictEqual(model.id, "gpt-6.1-terra");
strictEqual(model.name, "GPT-6.1 Terra");
strictEqual(model.contextWindow, 922000);
strictEqual(model.maxTokens, 128000);
strictEqual(model.thinkingLevelMap.off, null);
strictEqual(generated.MODELS["chatgpt-subscription"]["gpt-6.1-terra-fast"], undefined);
const { AuthStorage } = await load("@code-yeongyu/senpi/dist/core/auth-storage.js");
const { ModelRegistry } = await load("@code-yeongyu/senpi/dist/core/model-registry.js");
const registry = ModelRegistry.inMemory(AuthStorage.inMemory({
	"chatgpt-subscription": { type: "api_key", key: "test-key" },
}));
const available = registry.getAvailable().find((entry: { readonly provider: string; readonly id: string }) =>
	entry.provider === "chatgpt-subscription" && entry.id === "gpt-6.1-terra");
deepStrictEqual(available, model);
for (const file of ["chunk-ZAS4NBVK.js", "session-worker.js"]) {
	const values = catalog(readFileSync(join(candidate, "node_modules/@code-yeongyu/senpi/dist/bundle/chunks", file), "utf8"), file);
	deepStrictEqual(values["openai-codex-responses"]?.["chat:gpt-6.1-terra"], model);
}
console.log(JSON.stringify({ build, status: "passed", checks: ["71 file hash pairs", "generated catalog", "available registry",
	"shared bundle", "session worker", "Terra Fast absent"], modelCalls: 0 }));
await smokeEngine(home, candidate);
console.log(JSON.stringify({ build, status: "passed", check: "real engine RPC extension smoke", modelCalls: 0 }));

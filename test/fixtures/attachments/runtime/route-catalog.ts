// Runs inside the isolated launch only: every URL still points at the local scripted model.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [dir, route] = process.argv.slice(2);
if (!dir || (route !== "pages" && route !== "native-document")) throw new Error("usage: route-catalog <agent-dir> <pages|native-document>");
const current = JSON.parse(readFileSync(join(dir, "models.json"), "utf8")) as { providers: { fake: { baseUrl: string } } };
const baseUrl = current.providers.fake.baseUrl;
if (!baseUrl.startsWith("http://127.0.0.1:")) throw new Error("route_catalog_not_local");
const provider = route === "native-document" ? "openai" : "fixture-pages";
const api = route === "native-document" ? "openai-responses" : "openai-completions";
const model = { id: "fixture-vision", input: ["text", "image"], contextWindow: 200000, maxTokens: 4096, reasoning: true, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const second = route === "pages" ? { "fixture-pages-b": { baseUrl, api, apiKey: "isolated-fixture", models: [{ ...model, id: "fixture-vision-b" }] } } : {};
writeFileSync(join(dir, "models.json"), JSON.stringify({ providers: { [provider]: { baseUrl, api, apiKey: "isolated-fixture", models: [model] }, ...second } }));
const settings = JSON.parse(readFileSync(join(dir, "settings.json"), "utf8"));
writeFileSync(join(dir, "settings.json"), JSON.stringify({ ...settings, defaultProvider: provider, defaultModel: model.id, compaction: { model: `${provider}/${model.id}`, speculativeEnabled: false, idleCompactionEnabled: false, keepRecentTokens: 200 } }));
writeFileSync(join(dir, "auth.json"), JSON.stringify({ [provider]: { type: "api_key", key: "isolated-fixture" }, "fixture-pages-b": { type: "api_key", key: "isolated-fixture" } }));

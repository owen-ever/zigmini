import { deepStrictEqual } from "node:assert/strict";
import { join } from "node:path";
import { upstreamSource } from "../fixtures/engine-source.ts";
import type { Guard } from "../fixtures/mutation.ts";

// The chatgpt-terra patch of 5.1.51 added GPT-6.1 Terra to the ChatGPT subscription route. The engine lists it itself since 5.1.79,
// and the GPT-6.2 models since then, so nothing is ported. The guard holds the models the gateway's users pick on that route.
interface Model { readonly id: string; readonly name: string; readonly api: string; readonly baseUrl: string }
export interface Modules { readonly catalog: ReadonlyMap<string, Model> }

export async function load(): Promise<Modules> {
	const { getModels } = await import(join(upstreamSource("senpi").tree, "packages/ai/src/compat.ts")) as { getModels(provider: string): readonly Model[] };
	return { catalog: new Map(getModels("chatgpt-subscription").map((model) => [model.id, model])) };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a ChatGPT subscription offers GPT-6.1 Terra, GPT-6.2 Sol and GPT-6.2 Astra on its own route",
		run({ catalog }) {
			const route = { api: "openai-codex-responses", baseUrl: "https://chatgpt.com/backend-api" };
			for (const [id, name] of [["gpt-6.1-terra", "GPT-6.1 Terra"], ["gpt-6.2-sol", "GPT-6.2 Sol"], ["gpt-6.2-astra", "GPT-6.2 Astra"]] as const) {
				const { name: shown, api, baseUrl } = catalog.get(id) ?? { name: "missing", api: "", baseUrl: "" };
				deepStrictEqual({ name: shown, api, baseUrl }, { name, ...route }, id);
			}
		},
	},
];

import { deepStrictEqual, doesNotThrow, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile, upstreamSource } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 843: OpenAI ended gpt-5.3-codex-spark (2026-09-14) and gpt-5.5 (2026-10-14) for a ChatGPT sign-in; with an API key gpt-5.5 goes on.
// The engine joins the list it is built with and the server's, so a model that the server took out stayed on the screen. The guards run
// the engine's lists, its join and the requests of its web search. The other models are compared with the unmodified engine, not copied.
const NAME = "chatgpt-retired-models";
const CHATGPT = "chatgpt-subscription";
const RETIRED = ["gpt-5.5", "gpt-5.3-codex-spark"];
const WEBSEARCH = "packages/coding-agent/src/core/extensions/builtin/websearch/websearch";
const FILES = {
	lists: "packages/ai/src/compat.ts", provider: "packages/ai/src/providers/chatgpt-subscription.ts", data: "packages/ai/scripts/model-data.ts",
	server: "packages/coding-agent/src/core/remote-catalog-provider.ts", search: `${WEBSEARCH}/providers.ts`, login: `${WEBSEARCH}/session-login-entries.ts`,
} as const;

interface Model { readonly provider: string; readonly id: string; readonly api: string; readonly baseUrl: string }
interface Lists { getModels(provider: string): readonly Model[]; getProviders(): readonly string[] }
interface Provider {
	getModels(): readonly Model[];
	refreshModels(context: object): Promise<void>;
}
interface Entry { readonly id?: string; readonly provider: string; readonly apiKey?: string; readonly model?: string }
export interface Modules {
	readonly lists: Lists;
	readonly upstream: Lists;
	/** The ChatGPT provider as a session has it, with the server's list `stored` joined in. */
	readonly joined: (stored: readonly Model[]) => Promise<readonly Model[]>;
	/** The model a web search asks for. */
	readonly searchModel: (entry: Entry) => unknown;
	readonly signedIn: (entry: Entry, context: object) => Promise<Entry | undefined>;
	readonly checkData: () => void;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const placed = await importPlaced(source, Object.values(FILES));
	const from = <T>(file: keyof typeof FILES): T => placed[FILES[file]] as T;
	const { chatgptSubscriptionProvider } = from<{ chatgptSubscriptionProvider(): Provider }>("provider");
	const { withRemoteCatalog } = from<{ withRemoteCatalog(provider: Provider): Provider }>("server");
	const { buildSearchRequest } = from<{ buildSearchRequest(entry: Entry, request: object): { readonly body?: { readonly model?: unknown } } }>("search");
	const { resolveSessionLoginEntries } = from<{ resolveSessionLoginEntries(config: object, context: object, signal: undefined): Promise<{ readonly providers: readonly Entry[] }> }>("login");
	return {
		lists: from<Lists>("lists"),
		upstream: await import(join(upstreamSource("senpi").tree, FILES.lists)) as Lists,
		async joined(stored) {
			const provider = withRemoteCatalog(chatgptSubscriptionProvider());
			await provider.refreshModels({
				stored: { models: stored, checkedAt: 1, lastModified: 1 }, allowNetwork: false, signal: new AbortController().signal,
				publish: async ({ update }: { update?: () => void }) => { update?.(); return true; },
			});
			return provider.getModels();
		},
		searchModel: (entry) => buildSearchRequest(entry, { query: "zigmini", maxResults: 5 }).body?.model,
		signedIn: async (entry, context) => (await resolveSessionLoginEntries({ providers: [entry] }, context, undefined)).providers[0],
		checkData: () => from<{ validateGeneratedModelData(folder: string): void }>("data").validateGeneratedModelData(join(source.tree, "packages/ai")),
	};
}

const ids = (models: readonly Model[]) => models.map((model) => model.id);
const kept = (models: readonly Model[]) => models.filter((model) => !RETIRED.includes(model.id));

/** Fails on the engine without the patch. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a ChatGPT subscription does not offer a model that OpenAI ended, with the server's list joined in", async run({ joined, upstream }) {
		const onServer = kept(upstream.getModels(CHATGPT)).slice(0, 3), newer = { ...onServer[0]!, id: "gpt-of-tomorrow" };
		const shown = ids(await joined([...onServer, newer]));
		deepStrictEqual(shown.filter((id) => RETIRED.includes(id)), []);
		ok(shown.includes(newer.id), "the server's list is not joined in");
	} },
	{ name: "a web search with the ChatGPT sign-in of the computer asks a model that is there", async run({ lists, searchModel, signedIn }) {
		const claude = { provider: "anthropic", id: "claude-opus-5-6", api: "anthropic-messages", baseUrl: "https://api.anthropic.com" };
		const entry = await signedIn({ id: "listed", provider: CHATGPT }, {
			model: claude, modelRegistry: { getAvailable: () => lists.getModels(CHATGPT), getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "token" }) },
		});
		ok(entry, "the sign-in is not used");
		ok(ids(kept(lists.getModels(CHATGPT))).includes(String(searchModel(entry))), String(searchModel(entry)));
	} },
	{ name: "a web search with a ChatGPT token of its own and no model asks one that is there", run({ lists, searchModel }) {
		const model = String(searchModel({ provider: CHATGPT, apiKey: "token" }));
		ok(ids(kept(lists.getModels(CHATGPT))).includes(model), model);
	} },
];

const SAME_LISTS: readonly Guard<Modules>[] = [
	{ name: "every other model of the subscription is as upstream lists it", run({ lists, upstream }) {
		deepStrictEqual(kept(lists.getModels(CHATGPT)), kept(upstream.getModels(CHATGPT)));
	} },
	{ name: "every other provider keeps its list, OpenAI with an API key its gpt-5.5", run({ lists, upstream }) {
		deepStrictEqual(lists.getProviders(), upstream.getProviders());
		for (const provider of upstream.getProviders()) if (provider !== CHATGPT) deepStrictEqual(lists.getModels(provider), upstream.getModels(provider), provider);
		ok(ids(lists.getModels("openai")).includes("gpt-5.5"));
	} },
	{ name: "a web search asks the model its settings name", run({ searchModel }) {
		strictEqual(searchModel({ provider: CHATGPT, apiKey: "token", model: "gpt-6-luna" }), "gpt-6-luna");
	} },
];
/** Holds on both engines. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	...SAME_LISTS,
	{ name: "the lists agree with their checksums", run: ({ checkData }) => doesNotThrow(checkData) },
];
export const GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
/** Without the checksums: they would refuse every changed list and hide a guard that misses it. */
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...SAME_LISTS];

const line = (anchor: string): MutationRegion => ({ file: patchFile("senpi", NAME), anchor, lines: 1 });
export const MUTATION_REGIONS: readonly MutationRegion[] = [line('+{"openai-codex-responses":'), line("+\t\t\tmodel: config.model ??")];
const renamed = (name: string, from: string, to: string): MutationOperator =>
	({ name, pattern: new RegExp(`"chat:${from.replaceAll(".", "\\.")}":\\{"id":"${from.replaceAll(".", "\\.")}"`, "g"), replace: () => `"chat:${to}":{"id":"${to}"` });
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	renamed("gpt-5.5-back", "gpt-5.6-luna", "gpt-5.5"),
	renamed("spark-back", "gpt-5.6-luna-fast", "gpt-5.3-codex-spark"),
	renamed("another-one-gone", "gpt-6.2-sol", "gpt-6.2-gone"),
	{ name: "retired-search-model", pattern: /defaultModelPerProvider\["chatgpt-subscription"\]/g, replace: () => '"gpt-5.5"' },
	{ name: "search-model-of-another", pattern: /defaultModelPerProvider\["chatgpt-subscription"\]/g, replace: () => 'defaultModelPerProvider["anthropic"]' },
	{ name: "settings-ignored", pattern: /config\.model \?\? /g, replace: () => "" },
];

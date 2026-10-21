import { deepStrictEqual, rejects, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

export const PATCH = "host/omo-check/patches/omo-5.1.35-request-rules.patch";
export const FIXTURES = "test/fixtures/engine/request-rules";
const CORE = "@code-yeongyu/senpi/dist/core/";
const SUB = `${CORE}extensions/builtin/anthropic-subscription/`;
type StreamKind = "main" | "auxiliary" | undefined;
type Lane = "ambient" | "oauth-slots";
type QueryOptions = {
	systemPrompt: string;
	env: Record<string, string>;
	assembled?: boolean;
	mcpServers?: object;
	cache?: number;
	serial?: number;
};
type Metadata = { readonly model: object; readonly headers: object; readonly streamKind?: StreamKind };
type Hook = (payload: QueryOptions, model: object, request?: Metadata) => QueryOptions | undefined | Promise<QueryOptions | undefined>;
type StreamOptions = { readonly streamKind?: StreamKind; readonly headers?: object; readonly onPayload?: Hook };
type Scenario = {
	readonly lane: Lane;
	readonly resident?: boolean;
	readonly attempts?: number;
	readonly onPayload?: Hook;
};
export interface Modules {
	metadata(kind: StreamKind): Promise<Metadata>;
	run(scenario: Scenario): Promise<QueryOptions[]>;
}

export const GUARDS: readonly Guard<Modules>[] = [
	...(["main", "auxiliary", undefined] as const).map((kind) => ({
		name: `request metadata reaches the extension when streamKind is ${kind}`,
		run: async ({ metadata }: Modules) => {
			const event = await metadata(kind);
			deepStrictEqual(event, { model: { id: "synthetic-model" }, headers: { "x-test": "value" }, streamKind: kind });
		},
	})),
	...(["ambient", "oauth-slots"] as const).flatMap((lane) => [
		{ name: `${lane} awaits the final callback and uses its replacement`, run: async ({ run }: Modules) => {
			const replacement: QueryOptions = { systemPrompt: "override", env: { OWNER: "hook" } };
			let completed = false;
			const sent = await run({ lane, onPayload: async (payload, model, request) => {
				deepStrictEqual([payload.assembled, payload.mcpServers, payload.cache], [true, { synthetic: true }, 7]);
				deepStrictEqual(model, { id: "synthetic-model" });
				strictEqual(request?.streamKind, "main");
				strictEqual(payload.env.TEST_AUTH, undefined);
				await Promise.resolve();
				completed = true;
				return replacement;
			} });
			strictEqual(completed, true);
			strictEqual(sent[0], replacement);
			deepStrictEqual(sent[0]?.env, { TEST_AUTH: lane, OWNER: "hook" });
		} },
		{ name: `${lane} keeps in-place changes when the async callback returns undefined`, run: async ({ run }: Modules) => {
			const sent = await run({ lane, onPayload: async (payload) => {
				await Promise.resolve();
				payload.systemPrompt = "in-place";
				return undefined;
			} });
			deepStrictEqual([sent[0]?.systemPrompt, sent[0]?.assembled, sent[0]?.env], ["in-place", true, { TEST_AUTH: lane, OWNER: "engine" }]);
		} },
		{ name: `${lane} keeps assembled options when no payload callback exists`, run: async ({ run }: Modules) => {
			const sent = await run({ lane });
			deepStrictEqual([sent[0]?.systemPrompt, sent[0]?.cache, sent[0]?.env], ["base", 7, { TEST_AUTH: lane, OWNER: "engine" }]);
		} },
		{ name: `${lane} propagates callback rejection before dispatch`, run: async ({ run }: Modules) => {
			const failure = new Error("synthetic_callback_failure");
			await rejects(run({ lane, onPayload: async () => { throw failure; } }), (error) => error === failure);
		} },
		{ name: `${lane} resident admission receives newly transformed options on every attempt`, run: async ({ run }: Modules) => {
			let calls = 0;
			const sent = await run({ lane, resident: true, attempts: 2, onPayload: async (payload) => {
				strictEqual(payload.cache, undefined);
				await Promise.resolve();
				return { systemPrompt: `request-${++calls}`, env: { OWNER: "resident" }, serial: payload.serial };
			} });
			deepStrictEqual(sent.map((options) => [options.systemPrompt, options.serial, options.env]),
				[["request-1", 1, { TEST_AUTH: lane, OWNER: "resident" }], ["request-2", 2, { TEST_AUTH: lane, OWNER: "resident" }]]);
			strictEqual(calls, 2);
		} },
	]),
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+            streamKind: options.streamKind,", lines: 1 },
	{ file: PATCH, anchor: "+                        ...(request ?", lines: 1 },
	{ file: PATCH, anchor: "+                const replacement = await", lines: 1 },
	{ file: PATCH, anchor: "+                return replacement ===", lines: 1 },
	{ file: PATCH, anchor: '+            const options = await input.buildOptions("ambient");', lines: 1 },
	{ file: PATCH, anchor: "+            const options = await input.buildOptions(pool.lane);", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "await-removal", pattern: /\bawait /g, replace: () => "" },
	{ name: "stream-kind-removal", pattern: /streamKind: (?:options|request)\.streamKind/g, replace: () => "streamKind: undefined" },
	{ name: "callback-removal", pattern: /options\?\.onPayload\?\./g, replace: () => "options?.missingPayload?." },
];

interface Source {
	readonly path: string;
	readonly file: string;
	readonly line: number;
}

/** Only the original function/declaration windows are kept; padding preserves real patch offsets. */
export const load = async (src: string, root: string): Promise<Modules> => {
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts"));
	const fixtures = join(root, FIXTURES);
	const sources: Source[] = JSON.parse(readFileSync(join(fixtures, "sources.json"), "utf8"));
	const changes: Map<string, string> = applyPatch(readFileSync(join(root, PATCH), "utf8"), (path: string) => {
		const source = sources.find((item) => item.path === path);
		if (!source) throw new Error(`unexpected_request_rules_path:${path}`);
		return "\n".repeat(source.line - 1) + readFileSync(join(fixtures, source.file), "utf8");
	});
	const text = (path: string): string => {
		const value = changes.get(path);
		if (value === undefined) throw new Error(`request_rules_source_missing:${path}`);
		return value.trim();
	};
	const wrap: (options: StreamOptions, model: object) => StreamOptions = new Function(
		`${text(`${CORE}model-runtime.js`)}; return withPayloadRequestMetadata;`)();
	const runner = new Function("snapshotEventHandlers", `return {${text(`${CORE}extensions/runner.js`)}};`);
	const stream = text(`${SUB}stream.js`);
	const build = stream.slice(stream.indexOf("const buildOptions ="), stream.indexOf("const recordContinuity ="));
	const buildFactory = new Function("deps", `const { model, options, buildAnthropicSubscriptionQueryOptions, useResidentSession } = deps;
		const context = {}, providerSettings = {}, resolvedTools = { sdkTools: [] }, executable = "synthetic-cli";
		const mcpServers = { synthetic: true };
		const pinOneShotPromptCacheTtl = (payload) => { payload.cache = 7; return 7; };
		let oneShotCacheTtl;
		${build}
		return buildOptions;`);
	const laneFactory = new Function("deps", `const { managedPool, activeBoundary, mergeRequestAuthEnvironment,
		retryAtStandardWindowOnce, createAttemptMessages, recoverAuthBlockedSlots, runFailover, prepareSlot } = deps;
		const classifySdkError = () => ({}), markLongContextRefused = () => {}, sdkFailure = () => {}, visibleSdkMessage = () => false;
		const isGrantRejected = () => false;
		const ANTHROPIC_SUBSCRIPTION_PROVIDER_ID = "synthetic-provider";
		${text(`${SUB}auth-lane.js`).replace("export async function*", "async function*")}
		return queryWithAuthLane;`);
	const residentFactory = new Function("queryWithAuthLane", "createResidentAttempt", `
		const getSession = () => undefined, getBinding = () => undefined, getSdkBoundary = () => ({ query: undefined });
		${readFileSync(join(fixtures, "resident-route.js.txt"), "utf8")}
		return residentAuthLaneMessages;`);
	return {
		metadata: async (streamKind) => {
			let observed: Metadata | undefined;
			const holder = runner(() => [{ ext: { path: "synthetic-extension" }, handlers: [
				(event: Metadata) => { observed = { model: event.model, headers: event.headers, streamKind: event.streamKind }; },
			] }]);
			const model = { id: "synthetic-model" };
			const options = wrap({ streamKind, headers: { "x-test": "value" }, onPayload: (payload, _model, request) =>
				holder.emitBeforeProviderRequest.call({ createContext: () => ({}), emitError: (error: unknown) => { throw error; } }, payload, undefined, request) }, model);
			await options.onPayload?.({ systemPrompt: "", env: {} }, model);
			if (!observed) throw new Error("request_event_missing");
			return observed;
		},
		run: async (scenario) => {
			const model = { id: "synthetic-model" };
			const options = wrap({ streamKind: "main", onPayload: scenario.onPayload }, model);
			let serial = 0;
			const buildOptions = buildFactory({ model, options, useResidentSession: scenario.resident,
				buildAnthropicSubscriptionQueryOptions: () => ({ assembled: true, systemPrompt: "base", env: { OWNER: "engine" }, serial: ++serial }) });
			const sent: QueryOptions[] = [];
			const dispatch = async function* (auth: { options: QueryOptions }) { sent.push(auth.options); yield auth.options; };
			const repeat = async function* (attempt: () => Promise<AsyncIterable<QueryOptions>>) {
				for (let i = 0; i < (scenario.attempts ?? 1); i++) yield* await attempt();
			};
			const queryWithAuthLane = laneFactory({
				managedPool: async () => scenario.lane === "ambient" ? undefined : { lane: scenario.lane, accounts: [{ name: "synthetic-account" }] },
				activeBoundary: { env: () => ({ TEST_AUTH: "ambient" }), now: () => 0 },
				mergeRequestAuthEnvironment: (environment: object) => environment,
				retryAtStandardWindowOnce: repeat,
				recoverAuthBlockedSlots: async ({ accounts }: { accounts: object[] }) => accounts,
				runFailover: ({ runAttempt }: { runAttempt: (slot: object) => Promise<AsyncIterable<QueryOptions>> }) => repeat(() => runAttempt({ name: "synthetic-account" })),
				prepareSlot: async () => ({ env: { TEST_AUTH: "oauth-slots" }, credentialDigest: "synthetic-digest" }),
				createAttemptMessages: async (input: { createAttempt?: (auth: object) => AsyncIterable<QueryOptions> }, auth: { options: QueryOptions }) => {
					if (input.createAttempt) return input.createAttempt(auth);
					return dispatch(auth);
				},
			});
			const messages: AsyncIterable<QueryOptions> = scenario.resident
				? residentFactory(queryWithAuthLane, (_input: unknown, auth: { options: QueryOptions }) => dispatch(auth))({
					model, streamOptions: { sessionId: "synthetic-session" }, providerSettings: {}, buildOptions,
				})
				: queryWithAuthLane({ providerSettings: {}, buildOptions });
			for await (const _message of messages) { /* Consume the synthetic SDK boundary. */ }
			return sent;
		},
	};
};

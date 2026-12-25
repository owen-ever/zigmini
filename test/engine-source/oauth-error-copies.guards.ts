import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 801: the engine is bundled with a copy of its sign-in error classes in the chunk of every provider's sign-in flow. An error a
// flow threw was compared with `instanceof`, so a refused renewal was not known as one: the request failed instead of going on with
// the next account, and the dead refresh token stayed. The guards throw errors of a second copy, as the bundle does.
const NAME = "oauth-error-copies";
const FILES = {
	errors: "packages/ai/src/utils/oauth-refresh-error.ts", models: "packages/ai/src/utils/models-error.ts",
	refused: "packages/ai/src/auth/refused-refresh.ts", classify: "packages/coding-agent/src/core/credential-pool/classify.ts",
} as const;

interface Errors {
	readonly OAuthTokenEndpointError: new (message: string, status: number, facts?: { oauthError?: string; credentialRefused?: boolean }) => Error;
	readonly OAuthReauthorizationRequiredError: new (code: string, status: number) => Error;
	readonly OAuthClientConfigurationError: new (status: number) => Error;
}
export interface Modules {
	/** The classes the engine compares with, and those a sign-in flow throws. */
	readonly own: Errors;
	readonly copy: Errors;
	/** What the account pool does with a request whose token renewal failed with this error. */
	readonly outcome: (cause: unknown) => unknown;
	/** The refresh token that is stored after the provider answered a renewal with this error. */
	readonly storedAfter: (failure: unknown, stored?: string) => Promise<string>;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const placed = await importPlaced(source, Object.values(FILES));
	const from = <T>(file: keyof typeof FILES): T => placed[FILES[file]] as T;
	// A file that was given out before comes from another checkout, and so is a module of its own.
	const copy = (await importPlaced(source, [FILES.errors]))[FILES.errors] as unknown as Errors;
	const { ModelsError } = from<{ ModelsError: new (code: string, message: string, options: { cause: unknown }) => Error }>("models");
	const { classifyCredentialFailure } = from<{ classifyCredentialFailure(error: unknown): unknown }>("classify");
	const { forgetRefusedRefresh } = from<{ forgetRefusedRefresh(store: object, provider: string, slot: undefined, refused: object, view: (stored: object) => object, failure: unknown): Promise<void> }>("refused");
	return {
		own: from<Errors>("errors"),
		copy,
		outcome: (cause) => classifyCredentialFailure(new ModelsError("oauth", "OAuth refresh failed for a-provider", { cause })),
		storedAfter: async (failure, stored = "sent") => {
			let saved = { type: "oauth", access: "a", refresh: stored, expires: 1 };
			const store = { modify: async (_provider: string, change: (stored: object) => Promise<object | undefined>) => { saved = (await change(saved) ?? saved) as typeof saved; } };
			await forgetRefusedRefresh(store, "a-provider", undefined, { type: "oauth", access: "a", refresh: "sent", expires: 1 }, (value) => value, failure);
			return saved.refresh;
		},
	};
}

const REFUSED = { kind: "failover", block: { reason: "auth_error", refusedGrant: true } };

/** What fails on the engine with bug 801. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a renewal the provider refused goes on with the next account and marks this one as signed out",
		run: async ({ own, copy, outcome }) => {
			ok(own.OAuthTokenEndpointError !== copy.OAuthTokenEndpointError, "the guard has two copies of the class");
			deepStrictEqual(outcome(new copy.OAuthTokenEndpointError('token refresh failed (400): {"error":"invalid_grant"}', 400)), REFUSED);
			deepStrictEqual(outcome(new copy.OAuthReauthorizationRequiredError("refresh_token_reused", 401)), REFUSED);
			deepStrictEqual(outcome(new copy.OAuthTokenEndpointError("unauthorized", 401, { credentialRefused: true })), { kind: "failover", block: { reason: "auth_error" } });
		},
	},
	{
		name: "a token address that answered is no network fault, whatever its text says",
		run: async ({ copy, outcome }) => deepStrictEqual(outcome(new copy.OAuthTokenEndpointError("fetch failed: ECONNRESET", 418)), { kind: "fail_request" }),
	},
	{
		name: "a refresh token the provider refused for good is removed from the store",
		run: async ({ copy, storedAfter }) => strictEqual(await storedAfter(new copy.OAuthReauthorizationRequiredError("refresh_token_expired", 401)), ""),
	},
];

/** What the patch must leave as it is; these hold on the engine without it too. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "errors of the engine's own copy are known as before",
		run: async ({ own, outcome, storedAfter }) => {
			deepStrictEqual(outcome(new own.OAuthTokenEndpointError('failed: {"error":"invalid_grant"}', 400)), REFUSED);
			strictEqual(await storedAfter(new own.OAuthReauthorizationRequiredError("invalid_grant", 400)), "");
		},
	},
	{
		name: "a fault of the client, another answer, or no error of the token address is no refused sign-in, and the refresh token stays",
		run: async ({ own, copy, outcome, storedAfter }) => {
			for (const { OAuthTokenEndpointError, OAuthClientConfigurationError } of [own, copy]) for (const failure of [
				new OAuthClientConfigurationError(401), new OAuthTokenEndpointError("moved", 404), new Error("the sign-in was refused"), { status: 401 }, "refused", null, undefined,
			]) {
				deepStrictEqual(outcome(failure), { kind: "fail_request" }, String(failure));
				strictEqual(await storedAfter(failure), "sent", String(failure));
			}
		},
	},
	{
		name: "a sign-in that took the place of the refused one keeps its refresh token",
		run: async ({ own, copy, storedAfter }) => {
			for (const { OAuthReauthorizationRequiredError } of [own, copy]) strictEqual(await storedAfter(new OAuthReauthorizationRequiredError("invalid_grant", 400), "newer"), "newer");
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

const line = (anchor: string): MutationRegion => ({ file: patchFile("senpi", NAME), anchor, lines: 1 });
/** The code lines of the patch's added text that decide something. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	line('+	return typeof error === "object" && error !== null && Reflect.get(error, mark)'),
	line("+	return isMarked(error, TOKEN_ENDPOINT);"),
	line("+	return isMarked(error, REAUTHORIZATION_REQUIRED);"),
	line("+	readonly [TOKEN_ENDPOINT] = true;"),
	line("+	readonly [REAUTHORIZATION_REQUIRED] = true;"),
	line("+	if (!isOAuthReauthorizationRequiredError(failure)) return;"),
	line("+	if (!isOAuthTokenEndpointError(cause)) return undefined;"),
	line("+		if (isOAuthTokenEndpointError(error)) return false;"),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "marks-swapped", pattern: /isMarked\(error, (\w+)\)/g, replace: (match) => match.includes("TOKEN_ENDPOINT") ? "isMarked(error, REAUTHORIZATION_REQUIRED)" : "isMarked(error, TOKEN_ENDPOINT)" },
	{ name: "guard-removed", pattern: /if \(!?isOAuth\w+\(\w+\)\) return[^;]*;/g, replace: () => ";" },
];

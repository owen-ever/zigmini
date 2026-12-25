// Web onboarding todo 1: re-derives the login facts src/accounts/engine-methods.ts fixes from the engine the contract harness runs
// (test/fixtures/contract-engine.ts), and checks the fake sign-in gate and the `fakeAuth` credential drop of the harness.
// Guard names start with the mutation region they watch (methods:, gate:, paste:, env:), so test/mutation/accounts-rpc.test.ts
// can run one group per region.
import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contractEngineRoot, omoUnderTest } from "../fixtures/contract-engine.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

interface Modules {
	readonly methods: typeof import("../../src/accounts/engine-methods.ts");
	readonly fake: typeof import("../fixtures/fake-oauth-provider.ts");
	readonly harness: Pick<typeof import("../contract/harness.ts"), "withoutProviderCredentials">;
}

export async function load(src: string, root: string = join(src, "..")): Promise<Modules> {
	return {
		methods: await import(join(src, "accounts/engine-methods.ts")),
		fake: await import(join(root, "test/fixtures/fake-oauth-provider.ts")),
		harness: await import(join(root, "test/contract/harness.ts")),
	};
}

export const MUTATION_REGIONS: Readonly<Record<"methods" | "gate" | "paste" | "login" | "env", readonly MutationRegion[]>> = {
	methods: [{ file: "src/accounts/engine-methods.ts", anchor: "export function terminalOnly(" }],
	gate: [{ file: "test/fixtures/fake-oauth-provider.ts", anchor: "export function credentialLabel(" }],
	paste: [{ file: "test/fixtures/fake-oauth-provider.ts", anchor: "export function pastedCode(" }],
	login: [{ file: "test/fixtures/fake-oauth-provider.ts", anchor: "export async function fakeLogin(" }],
	env: [{ file: "test/contract/harness.ts", anchor: "export async function withoutProviderCredentials(" }],
};

const ENGINE = contractEngineRoot();
const SENPI = join(ENGINE, "node_modules/@code-yeongyu/senpi/dist");
const PI_AI = join(ENGINE, "node_modules/@earendil-works/pi-ai/dist");
const read = (path: string) => readFileSync(path, "utf8");
const OPTION = /\{\s*id:\s*"([^"]+)",\s*label:\s*"([^"]+)"\s*\}/g;

function between(text: string, start: string, end: string, label: string): string {
	const from = text.indexOf(start);
	const to = from < 0 ? -1 : text.indexOf(end, from + start.length);
	if (to < 0) throw new Error(`engine_fact_missing:${label}`);
	return text.slice(from, to);
}

function options(block: string): { id: string; label: string }[] {
	return [...block.matchAll(OPTION)].map((match) => ({ id: match[1] as string, label: match[2] as string }));
}

/**
 * Engine anthropic-subscription/oauth-login.ts: the login method select and the account name prompt of a later login. The engine
 * ships its own code only as minified chunks, so the chunk that holds both is looked up. More chunks hold the prompt alone, and the
 * folder lists them in no fixed order: their names change with every build of the engine.
 */
export function deriveClaude(): { methods: { id: string; label: string }[]; namePrefix: string } {
	const chunks = join(SENPI, "bundle/chunks"), methods = "ANTHROPIC_LOGIN_METHOD_PROMPT={";
	let missing = "claude_name_prompt";
	for (const name of readdirSync(chunks).filter((file) => file.endsWith(".js"))) {
		const text = read(join(chunks, name));
		const prefix = /`(Name for this account \(existing: )\$\{/.exec(text)?.[1];
		if (prefix === undefined) continue;
		if (text.includes(methods)) return { methods: options(between(text, methods, "]", "claude_methods")), namePrefix: prefix };
		missing = "claude_methods";
	}
	throw new Error(`engine_fact_missing:${missing}`);
}

/** Engine pi-ai providers/chatgpt-subscription.js route select, then auth/oauth/chatgpt-subscription.js legacy method select. */
export function deriveChatGpt(): { routes: { id: string; label: string }[]; methods: { id: string; label: string }[] } {
	const provider = read(join(PI_AI, "providers/chatgpt-subscription.js"));
	const routes = options(between(provider, 'message: "Sign in to ChatGPT Subscription:"', "]", "chatgpt_routes"));
	const flow = read(join(PI_AI, "auth/oauth/chatgpt-subscription.js"));
	const constants = new Map([...flow.matchAll(/const (CHATGPT_SUBSCRIPTION_\w+_LOGIN_METHOD) = "([^"]+)";/g)].map((m) => [m[1], m[2]]));
	const block = between(flow, 'message: "Select ChatGPT Subscription login method:"', "]", "chatgpt_methods");
	const methods = [...block.matchAll(/\{ id: (CHATGPT_SUBSCRIPTION_\w+_LOGIN_METHOD), label: "([^"]+)" \}/g)].map((match) => {
		const id = constants.get(match[1] as string);
		if (id === undefined) throw new Error(`engine_fact_missing:${match[1]}`);
		return { id, label: match[2] as string };
	});
	return { routes, methods };
}

/**
 * Engine pi-ai: providers whose every OAuth flow notifies `device_code` and never `auth_url`. load.js maps each flow loader to its
 * flow module (auth/oauth/<name>.js); each providers/<name>.js names its id and the loaders it uses.
 */
export function deriveDeviceCodeOnly(): string[] {
	const loaders = new Map([...read(join(PI_AI, "auth/oauth/load.js")).matchAll(/export const (load\w+OAuth) = [\s\S]*?importOAuthModule\("\.\/([\w-]+)\.ts"\)/g)]
		.map((match) => [match[1] as string, match[2] as string]));
	if (loaders.size === 0) throw new Error("engine_fact_missing:oauth_loaders");
	const deviceOnly = (flow: string) => {
		const text = read(join(PI_AI, "auth/oauth", `${flow}.js`));
		return text.includes('type: "device_code"') && !text.includes('type: "auth_url"');
	};
	const providers: string[] = [];
	for (const file of readdirSync(join(PI_AI, "providers")).filter((name) => name.endsWith(".js") && !name.endsWith(".models.js"))) {
		const text = read(join(PI_AI, "providers", file));
		const flows = [...new Set([...text.matchAll(/\b(load\w+OAuth)\b/g)].map((match) => loaders.get(match[1] as string)).filter((flow) => flow !== undefined))];
		if (flows.length === 0 || !flows.every(deviceOnly)) continue;
		const id = /createProvider\(\{\s*id: "([^"]+)"/.exec(text)?.[1];
		if (id === undefined) throw new Error(`engine_fact_missing:provider_id:${file}`);
		providers.push(id);
	}
	return providers.sort();
}

/** Engine pi-ai env-api-keys.js providerCredentialEnvNames: every credential variable the engine reads from its environment. */
async function engineCredentialNames(): Promise<string[]> {
	const keys = await import(join(PI_AI, "env-api-keys.js")) as { providerCredentialEnvNames(): string[] };
	return keys.providerCredentialEnvNames();
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "methods: Claude login methods and account name prompt equal the engine's", run: ({ methods }) => {
		const derived = deriveClaude();
		deepStrictEqual(derived.methods, Object.values(methods.CLAUDE_LOGIN_METHODS));
		strictEqual(derived.namePrefix, methods.CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX);
	} },
	{ name: "methods: ChatGPT routes and legacy login methods equal the engine's", run: ({ methods }) => {
		const derived = deriveChatGpt();
		deepStrictEqual(derived.routes, Object.values(methods.CHATGPT_ROUTES));
		deepStrictEqual(derived.methods, Object.values(methods.CHATGPT_LOGIN_METHODS));
	} },
	{ name: "methods: device-code-only providers equal the engine's flows", run: ({ methods }) => {
		deepStrictEqual(deriveDeviceCodeOnly(), [...methods.DEVICE_CODE_ONLY_PROVIDERS].sort());
	} },
	{ name: "methods: terminalOnly marks device-code logins and nothing else", run: ({ methods: m }) => {
		for (const provider of m.DEVICE_CODE_ONLY_PROVIDERS) strictEqual(m.terminalOnly(provider), true, provider);
		strictEqual(m.terminalOnly(m.CHATGPT_PROVIDER, m.CHATGPT_LOGIN_METHODS.deviceCode.label), true);
		strictEqual(m.terminalOnly(m.CHATGPT_PROVIDER, m.CHATGPT_LOGIN_METHODS.browser.label), false);
		strictEqual(m.terminalOnly(m.CHATGPT_PROVIDER, m.CHATGPT_ROUTES.siwc.label), false);
		strictEqual(m.terminalOnly(m.CHATGPT_PROVIDER), false);
		strictEqual(m.terminalOnly(m.CLAUDE_PROVIDER, m.CLAUDE_LOGIN_METHODS.copyCode.label), false);
		strictEqual(m.terminalOnly("github-copilot-enterprise", m.CHATGPT_LOGIN_METHODS.deviceCode.label), false);
		strictEqual(m.terminalOnly("zgw-fake-oauth"), false);
	} },
	{ name: "gate: the fake model gate accepts only the fake key and issued tokens", run: ({ fake }) => {
		strictEqual(fake.credentialLabel(`Bearer ${fake.FAKE_KEY}`), "key");
		strictEqual(fake.credentialLabel(`Bearer ${fake.FAKE_ACCESS_PREFIX}12`), "access-12");
		strictEqual(fake.credentialLabel(`Bearer ${fake.FAKE_ACCESS_PREFIX}12x`), null);
		strictEqual(fake.credentialLabel(`Bearer ${fake.FAKE_KEY}x`), null);
		strictEqual(fake.credentialLabel(fake.FAKE_KEY), null);
		strictEqual(fake.credentialLabel("Bearer senpi-verify-control-not-a-real-key"), null);
		strictEqual(fake.credentialLabel(null), null);
	} },
	{ name: "paste: a pasted code or redirect URL yields the code only for the login's state", run: ({ fake }) => {
		strictEqual(fake.pastedCode(`  ${fake.FAKE_CODE}\n`, "3"), fake.FAKE_CODE);
		strictEqual(fake.pastedCode(`${fake.FAKE_REDIRECT_URI}?code=${fake.FAKE_CODE}&state=3`, "3"), fake.FAKE_CODE);
		strictEqual(fake.pastedCode(`${fake.FAKE_REDIRECT_URI}?state=3`, "3"), "");
		let refused = "";
		try { fake.pastedCode(`${fake.FAKE_REDIRECT_URI}?code=${fake.FAKE_CODE}&state=4`, "3"); } catch (error) { refused = String(error); }
		strictEqual(refused, "Error: State mismatch");
	} },
	{ name: "login: the fake login asks url, progress, method and code, stores only the accepted code, then asks the Claude-shaped name", run: async ({ fake }) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-fake-login-"));
		const previous = process.env.ZGW_FAKE_AUTH_STATE;
		process.env.ZGW_FAKE_AUTH_STATE = join(dir, "state.json");
		try {
			const script = (method: string | undefined, code: string, name = "") => {
				const seen: string[] = [];
				const callbacks: import("../fixtures/fake-oauth-provider.ts").Callbacks = {
					onAuth: (info) => { seen.push(`url ${info.url}`); },
					onProgress: (message) => { seen.push(`progress ${message}`); },
					onSelect: async (prompt) => { seen.push(`select ${prompt.options.map((option) => option.id).join(",")}`); return method; },
					onPrompt: async (prompt) => {
						seen.push(`prompt ${prompt.type ?? "plain"} ${prompt.message.startsWith("Name for this account") ? "name" : "code"}`);
						return prompt.message.startsWith("Name for this account") ? name : code;
					},
				};
				return { seen, callbacks };
			};
			const refused = async (run: Promise<unknown>) => { try { await run; return ""; } catch (error) { return String(error); } };
			const cancelled = script(undefined, fake.FAKE_CODE);
			strictEqual(await refused(fake.fakeLogin(cancelled.callbacks)), "Error: Login cancelled");
			const wrong = script("manual", "wrong");
			strictEqual(await refused(fake.fakeLogin(wrong.callbacks)), "Error: The pasted code was not accepted");
			deepStrictEqual(wrong.seen, ["url https://example.com/fake-login?state=1", `progress ${fake.FAKE_PROGRESS}`, "select browser,manual", "prompt plain code"]);
			const first = script("manual", fake.FAKE_CODE);
			strictEqual((await fake.fakeLogin(first.callbacks)).access, `${fake.FAKE_ACCESS_PREFIX}1`);
			const second = script("browser", `${fake.FAKE_REDIRECT_URI}?code=${fake.FAKE_CODE}&state=2`, "default");
			strictEqual((await fake.fakeLogin(second.callbacks)).access, `${fake.FAKE_ACCESS_PREFIX}2`);
			deepStrictEqual(second.seen.slice(-2), ["prompt manual_code code", "prompt plain name"]);
			const third = script("manual", fake.FAKE_CODE, "");
			strictEqual((await fake.fakeLogin(third.callbacks)).access, `${fake.FAKE_ACCESS_PREFIX}3`);
			deepStrictEqual(JSON.parse(readFileSync(join(dir, "state.json"), "utf8")), { issued: 3, accounts: ["default", "account-2"] });
			strictEqual(fake.accountNamePrompt(["default"]).message.startsWith(deriveClaude().namePrefix), true);
		} finally {
			if (previous === undefined) delete process.env.ZGW_FAKE_AUTH_STATE; else process.env.ZGW_FAKE_AUTH_STATE = previous;
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "env: fakeAuth drops every engine credential variable and its numbered slots, nothing else", run: async ({ harness }) => {
		const names = await engineCredentialNames();
		strictEqual(names.includes("OPENAI_API_KEY") && names.includes("AWS_PROFILE"), true);
		const kept = { PATH: "/usr/bin:/bin", HOME: "/tmp/zgw-home", ZGW_KEEP: "1", OPENAI_API_KEY_HINT: "1" };
		const inherited = {
			...kept, ...Object.fromEntries(names.map((name) => [name, "zgw-env-credential"])),
			OPENAI_API_KEY_2: "zgw-env-credential", CLAUDE_CODE_OAUTH_TOKEN: "zgw-env-credential", CLAUDE_CODE_OAUTH_TOKEN_3: "zgw-env-credential",
		};
		deepStrictEqual(await harness.withoutProviderCredentials(inherited, omoUnderTest()), kept);
	} },
];

import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseConfigEnv } from "../../src/cli/launchd.ts";
import { SETUP_COOKIE, startOnboarding } from "../../src/cli/onboarding-server.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FAKE_AUTH_MODEL, FAKE_KEY, FAKE_KEY_PROVIDER } from "../fixtures/fake-oauth-provider.ts";
import { ROOT, SCRIPT_FILE } from "./fresh-install-check.guards.ts";

// Plan web-onboarding-login todo 11: the page path of scripts/fresh-install-check.ts (the release gate's "page" scenario). The guards
// take the script as a parameter so test/mutation/fresh-install-page.test.ts runs them against mutated copies of it.

export { ROOT, SCRIPT_FILE };
export interface Modules { readonly check: typeof import("../../scripts/fresh-install-check.ts") }

export const PAGE_MUTATION_REGIONS: readonly MutationRegion[] = [
	"export function authGatePort", "export function pageAgentFiles", "export function pageConfigEnv", "export function pageStartUrl",
	"export function setupCookie", "export function setupHeaders", "export async function openSetupPage", "export async function setupCall",
].map((anchor) => ({ file: SCRIPT_FILE, anchor }));

// Stand-ins built at run time, so no token-shaped literal or cookie header sits in the source (the Git security guard).
const TOKEN = "0a1b2c3d".repeat(8);
const pair = (value: string) => [SETUP_COOKIE, value].join("=");

function stub(answer: () => Response) {
	return Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: answer });
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "page-agent-folder-has-no-key-and-loads-the-fake-providers", run: ({ check }) => {
		const files = check.pageAgentFiles("/qa/work/fake-oauth-provider.ts", FAKE_KEY_PROVIDER, FAKE_AUTH_MODEL);
		deepStrictEqual(Object.keys(files).sort(), ["auth.json", "models.json", "settings.json"]);
		deepStrictEqual(JSON.parse(files["auth.json"]!), {});
		deepStrictEqual(JSON.parse(files["models.json"]!), { providers: {} });
		deepStrictEqual(JSON.parse(files["settings.json"]!), {
			defaultProvider: FAKE_KEY_PROVIDER, defaultModel: FAKE_AUTH_MODEL, disabledBuiltinExtensions: ["mcp"], extensions: ["/qa/work/fake-oauth-provider.ts"],
		});
		ok(Object.values(files).every((text) => !text.includes(FAKE_KEY) && text.endsWith("}\n")));
		// The stdin path keeps its pre-written fake key (scripts/fresh-install-check.ts fakeAgentFiles), so only the page path starts unready.
		ok(check.fakeAgentFiles(18645)["auth.json"]!.includes("api_key"));
	} },
	{ name: "page-config-env-keeps-services-in-the-run-folder-and-names-the-gate", run: ({ check }) => {
		const l = check.layout("20261210000000", "/qa");
		const gate = check.authGatePort(l);
		strictEqual(gate, 18646);
		ok(gate <= check.PORT_LIMIT && !check.PRODUCTION_PORTS.includes(gate) && !Object.values(l.ports).includes(gate));
		deepStrictEqual(parseConfigEnv(check.pageConfigEnv(l)), {
			HOME: l.home, ZGW_FAKE_AUTH_URL: "http://127.0.0.1:18646", ZGW_FAKE_AUTH_STATE: join(l.work, "fake-auth-state.json"),
		});
	} },
	{ name: "page-start-url-is-read-from-the-setup-output", run: ({ check }) => {
		const url = `http://127.0.0.1:51234/start?token=${TOKEN}`;
		strictEqual(check.pageStartUrl(`Agent folder: ~/.omo/agent\nOpening the setup page: ${url}\nnext line\n`), url);
		strictEqual(check.pageStartUrl(`${url}\nhttp://127.0.0.1:60000/start?token=ff\n`), url);
		strictEqual(check.pageStartUrl("Opening the gateway setup page: http://127.0.0.1:18640/setup\n"), null);
		strictEqual(check.pageStartUrl(`http://192.0.2.7:51234/start?token=${TOKEN}`), null);
		strictEqual(check.pageStartUrl(""), null);
	} },
	{ name: "setup-cookie-is-the-zgw_setup-pair-only", run: ({ check }) => {
		strictEqual(check.setupCookie("zgw_setup=ab12; Path=/; HttpOnly; SameSite=Strict"), "zgw_setup=ab12");
		strictEqual(check.setupCookie("zgw_setup=a; Path=/"), "zgw_setup=a");
		strictEqual(check.setupCookie("zgw_setup=; Path=/"), null);
		strictEqual(check.setupCookie("zgw_session=ab12; Path=/"), null);
		strictEqual(check.setupCookie(null), null);
	} },
	{ name: "the-page-client-passes-the-real-setup-page-owner-proof-to-the-end", run: async ({ check }) => {
		const box = mkdtempSync(join(tmpdir(), "zgw-page-client-"));
		const page = startOnboarding({
			home: join(box, "home"), lang: "en", consent: null, licenseNeeded: false, languageKnown: false, saveLanguage: () => {}, saveLicense: () => {}, licenseSummary: () => "", licenseText: () => "",
			install: async () => "installed", finish: async () => 0, webUrl: "http://127.0.0.1:18640/setup", randomToken: () => TOKEN,
			lock: { dir: box, pid: process.pid, alive: () => false },
		});
		try {
			if ("busy" in page) throw new Error("setup lock busy");
			const client = await check.openSetupPage(page.url);
			strictEqual(client.origin, `http://127.0.0.1:${page.port}`);
			deepStrictEqual(check.setupHeaders(client), {
				cookie: client.cookie, "x-zigmini-setup": "1", origin: client.origin, "sec-fetch-site": "same-origin", "content-type": "application/json",
			});
			const first = await check.setupCall(client, "/api/setup/state");
			deepStrictEqual([first.status, first.body?.step], [200, "language"]);
			deepStrictEqual((await check.setupCall(client, "/api/setup/language", { lang: "ko" })).body?.lang, "ko");
			strictEqual((await check.setupCall(client, "/api/setup/install", {})).status, 202);
			let step: unknown = null;
			for (let i = 0; i < 50 && step !== "start"; i++) step = (await check.setupCall(client, "/api/setup/state")).body?.step;
			strictEqual(step, "start");
			deepStrictEqual(await check.setupCall(client, "/api/setup/start", {}), { status: 200, body: { ok: true, code: 0, url: "http://127.0.0.1:18640/setup" } });
			await rejects(check.openSetupPage(page.url), /setup_token|HTTP 403/);
		} finally {
			if (!("busy" in page)) await page.close();
			rmSync(box, { recursive: true, force: true });
		}
	} },
	{ name: "the-token-exchange-needs-both-the-redirect-and-the-cookie", run: async ({ check }) => {
		const noCookie = stub(() => new Response(null, { status: 303, headers: { Location: "/" } }));
		const issued = `${pair("ab12")}; Path=/`;
		const noRedirect = stub(() => new Response("page", { headers: { "Set-Cookie": issued } }));
		const both = stub(() => new Response(null, { status: 303, headers: { Location: "/", "Set-Cookie": issued } }));
		try {
			await rejects(check.openSetupPage(`http://127.0.0.1:${noCookie.port}/start?token=${TOKEN}`), /HTTP 303/);
			await rejects(check.openSetupPage(`http://127.0.0.1:${noRedirect.port}/start?token=${TOKEN}`), /HTTP 200/);
			deepStrictEqual(await check.openSetupPage(`http://127.0.0.1:${both.port}/start?token=${TOKEN}`), { origin: `http://127.0.0.1:${both.port}`, cookie: pair("ab12") });
		} finally {
			for (const server of [noCookie, noRedirect, both]) server.stop(true);
		}
	} },
	{ name: "a-setup-call-keeps-only-json-object-answers", run: async ({ check }) => {
		const answers = ["42", '"text"', "null", "not json", '{"step":"start"}'];
		const server = stub(() => new Response(answers.shift() ?? "", { status: 409 }));
		try {
			const page = { origin: `http://127.0.0.1:${server.port}`, cookie: pair("a") };
			const bodies = [];
			for (let i = 0; i < 5; i++) bodies.push(await check.setupCall(page, "/api/setup/state"));
			deepStrictEqual(bodies, [null, null, null, null, { step: "start" }].map((body) => ({ status: 409, body })));
		} finally {
			server.stop(true);
		}
	} },
	{ name: "release-gate-runs-the-stdin-page-and-update-scenarios", run: ({ check }) => {
		deepStrictEqual(check.GATE_SCENARIOS, ["fresh", "page", "update"]);
	} },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => ({ check: await import(join(root, SCRIPT_FILE)) as Modules["check"] });

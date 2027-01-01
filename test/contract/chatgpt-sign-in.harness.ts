// Improvement 1061: `bun src/main.ts` over the real bridge and the pinned engine, with a made-up OpenAI inside both processes
// (test/fixtures/fake-openai-login.ts), a home, ports, launchd names and a Bun folder of its own, and made-up accounts.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DEFAULT_HOME, DEFAULT_LAUNCHD_PREFIX, DEFAULT_PORTS } from "../../src/runtime/paths.ts";
import { tildeHome } from "../../src/security/terms.ts";
import { accountHome } from "../fixtures/isolated-home.ts";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import { freePort, type Harness, startHarness, waitForLine, within } from "./harness.ts";

const ROOT = join(import.meta.dir, "../..");
export const CHATGPT = "chatgpt-subscription";
const APP_AGENT = "zigmini-android/chatgpt-sign-in-contract";

export interface Login {
	readonly phase: string;
	readonly url?: string;
	readonly prompt?: { readonly dialogId: string; readonly method: string; readonly options?: readonly string[] };
	readonly error?: string;
}
export interface Account { readonly name: string; readonly route?: string; readonly pinned: boolean; readonly signedOut?: boolean; readonly oneMoreSignIn?: boolean }

/** A newer-way account as the engine keeps it, of somebody with the mail address `<person>@example.com`. */
export const newerAccount = (person: string) => ({
	type: "oauth", access: `fake-newer-${person}`, refresh: `fake-newer-refresh-${person}`, expires: 4_102_444_800_000, route: "siwc", issuer: "https://auth.openai.com",
	clientId: `fake-client-${person}`, subject: `subject-${person}`, email: `${person}@example.com`, scopes: ["chatgpt.tokens.use.direct"], planUsageEnabled: true,
});

export const newerWay = (view: Login) => new URL(view.url!).pathname === "/api/accounts/authorize";

export async function startChatgptWorld(auth: object) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-chatgpt-sign-in-")));
	const apart = {
		BUN_INSTALL: join(root, "bun"), ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.chatgpt-sign-in-contract",
		BUN_OPTIONS: `--preload=${join(ROOT, "test/fixtures/fake-openai-login.ts")}`,
	};
	const callbackPort = freePort();
	let h: Harness | undefined;
	let gateway: Bun.Subprocess<"ignore", "pipe", "pipe"> | undefined;
	let drained: Promise<void> | undefined;
	let socket: WebSocket | undefined;
	let log = "";
	const stop = async () => {
		const errors: unknown[] = [];
		const note = (error: unknown) => { errors.push(error); };
		socket?.close();
		if (gateway) {
			if (gateway.exitCode === null) gateway.kill("SIGTERM");
			await within(gateway.exited, "chatgpt gateway exit", 30_000).catch(async (error: unknown) => {
				note(error);
				gateway?.kill("SIGKILL");
				await gateway?.exited;
			});
			if (drained) await within(drained, "chatgpt gateway pipes", 10_000).catch(note);
		}
		await h?.stop().catch(note);
		rmSync(root, { recursive: true, force: true });
		if (errors.length > 0) throw new AggregateError(errors, "chatgpt sign-in cleanup failed");
	};
	try {
		h = await startHarness({
			fakeAuth: true, agentFiles: { "auth.json": JSON.stringify({ [CHATGPT]: auth }) },
			inheritedEnv: { ...process.env, ...apart, PI_CHATGPT_OAUTH_CALLBACK_PORTS: String(callbackPort), PI_OPENAI_CHATGPT_OAUTH_CALLBACK_PORT: "0" },
		});
		const { agentDir } = h;
		mkdirSync(join(root, "no-tailscale"), { recursive: true });
		const webPort = freePort();
		const appPort = freePort();
		const env: Record<string, string | undefined> = {
			...process.env, ...apart, PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(":"), ZGW_TAILSCALE_ROOT: join(root, "no-tailscale"), HOME: root,
			ZIGMINI_HOME: h.home, ZGW_HOME: h.home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(appPort), ZGW_LAN_TLS_PORT: String(freePort()),
			ZGW_DATA_DIR: join(root, "data"), ZGW_OMO_URL: h.url, ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"), ZGW_OMO_AGENT_DIR: agentDir,
			ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_PERMISSION_PRESET: "read-only",
			ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_MEDIA_DIR: join(root, "media"), ZGW_MEDIA_HOST_DIR: "", ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "",
		};
		const home = join(accountHome(), DEFAULT_HOME);
		const installed = { ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_PORT: String(DEFAULT_PORTS.web), ZIGMINI_LAUNCHD_PREFIX: DEFAULT_LAUNCHD_PREFIX, BUN_INSTALL: join(accountHome(), ".bun") };
		for (const [key, value] of Object.entries(installed)) {
			console.log(`CHATGPT_ENV ${key}=${tildeHome(env[key] ?? "")} installed=${tildeHome(value)}`);
			if (!env[key] || env[key] === value) throw new Error(`the test gateway would share ${key} with the installed gateway`);
		}
		gateway = Bun.spawn(["bun", join(ROOT, "src/main.ts")], { cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe", env });
		const monitor = waitForLine(gateway, /zigmini-gateway listening/, "chatgpt gateway", 60_000, (text) => { log += text; });
		drained = monitor.drained;
		await monitor.ready;
		const ready = Promise.withResolvers<void>();
		const opened = socket = new WebSocket(`ws://127.0.0.1:${webPort}/ws`);
		opened.addEventListener("open", () => opened.send(JSON.stringify({ type: "hello" })));
		opened.addEventListener("error", () => ready.reject(new Error("gateway websocket failed")));
		opened.addEventListener("message", (message) => {
			const event = JSON.parse(String(message.data)) as { type: string; data?: { omo?: string; status?: string } };
			if ((event.type === "state.snapshot" && event.data?.omo === "ready") || (event.type === "omo.status" && event.data?.status === "ready")) ready.resolve();
		});
		await within(ready.promise, "gateway OMO ready", 60_000);
		const web = `http://127.0.0.1:${webPort}`;

		/** One caller: the web page of this computer, or an approved phone on the app port. */
		const caller = (base: string, headers: Record<string, string>) => {
			const call = async (method: string, path: string, body?: object) => {
				const res = await fetch(`${base}${path}`, { method, headers, signal: AbortSignal.timeout(30_000), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
				return { status: res.status, body: await res.json() as Record<string, unknown> };
			};
			const login = async () => (await call("GET", "/login")).body.login as Login | null;
			/** Reads the sign-in until `done` holds. Each read is a request to the gateway, and every view on the way is kept. */
			const until = async (what: string, done: (view: Login) => boolean): Promise<Login> => {
				const deadline = performance.now() + 30_000;
				for (;;) {
					const view = await login();
					if (view !== null) views.push(view);
					if (view !== null && done(view)) return view;
					if (performance.now() > deadline) throw new Error(`${what}: ${JSON.stringify(view)}`);
				}
			};
			const views: Login[] = [];
			return {
				call, until, views,
				/** From the press to the address; `slotId` signs in to that account again, `oneMore` is the button under it. */
				press: async (slotId?: string, oneMore?: true) => {
					const started = await call("POST", "/login", { provider: CHATGPT, slotId, oneMore });
					if (started.status !== 200) throw new Error(`the sign-in did not start: ${JSON.stringify(started)}`);
					return until("the sign-in address", ({ url, prompt }) => url !== undefined && prompt?.method === "input");
				},
				ended: () => until("the end of the sign-in", ({ phase }) => phase === "done" || phase === "failed" || phase === "interrupted"),
				accounts: async () => {
					const { providers } = (await call("GET", "")).body as { providers: { id: string; accounts: Account[] }[] };
					return providers.find(({ id }) => id === CHATGPT)?.accounts ?? [];
				},
			};
		};
		const app = `http://127.0.0.1:${appPort}`;
		const { credential } = await enrollDevice(web, app, h.home, APP_AGENT);
		return {
			web, stop, gatewayLog: () => log,
			mac: caller(`${web}/api/accounts`, {}), phone: caller(`${app}/api/app/accounts`, { authorization: `Bearer ${credential}`, "user-agent": APP_AGENT }),
			/** The address at which the browser ends after `person` approved, with the state of this sign-in. */
			approved: (view: Login, person: string, plan = "") => {
				const asked = new URL(view.url!).searchParams;
				const issued = newerWay(view) ? `&client_id=fake-client-${person}` : "";
				return `${asked.get("redirect_uri")}?code=${person}~${plan}~${asked.get("nonce") ?? ""}&state=${asked.get("state")}${issued}`;
			},
			usage: async () => ((await (await fetch(`${web}/api/usage`, { signal: AbortSignal.timeout(30_000) })).json()) as { accounts: { name: string; state: string; signInAgain?: boolean; windows: { usedPercent: number }[] }[] }).accounts,
			stored: () => (JSON.parse(readFileSync(join(agentDir, "auth.json"), "utf8")) as Record<string, Record<string, unknown> | undefined>)[CHATGPT],
			callbackPort,
		};
	} catch (error) {
		console.log(`CHATGPT_WORLD failed: ${tildeHome(log).split("\n").slice(-12).join(" | ").slice(0, 1_500)}`);
		await stop();
		throw error;
	}
}

export type ChatgptWorld = Awaited<ReturnType<typeof startChatgptWorld>>;

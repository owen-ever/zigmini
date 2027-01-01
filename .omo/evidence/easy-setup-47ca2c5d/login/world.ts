// Work 47ca2c5d, lane "login": the gateway the captures run on. It is `bun src/main.ts` of this checkout over the contract
// harness (the real bridge and engine with the fake sign-in providers), started as test/contract/accounts-api.contract.test.ts
// starts it: a temporary home, its own port, launchd names and Bun folder. The four are printed and compared with the
// installed gateway's before the gateway starts, and a match stops the run. `webDir` serves another copy of the page: the
// captures of the build before the change take the web folder of the base commit.
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { Subprocess } from "bun";
import { DEFAULT_HOME, DEFAULT_LAUNCHD_PREFIX, DEFAULT_PORTS } from "../../../../src/runtime/paths.ts";
import { tildeHome } from "../../../../src/security/terms.ts";
import { freePort, type Harness, startHarness, waitForLine, within } from "../../../../test/contract/harness.ts";
import { accountHome } from "../../../../test/fixtures/isolated-home.ts";

const ROOT = resolve(import.meta.dir, "../../../..");

export async function startWorld(webDir: string | null = null) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-login47-")));
	const apart = { BUN_INSTALL: join(root, "bun"), ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.login47-captures" };
	let h: Harness | undefined;
	let gateway: Subprocess<"ignore", "pipe", "pipe"> | undefined;
	let drained: Promise<void> | undefined;
	let socket: WebSocket | undefined;
	let log = "";
	let stopped: Promise<string> | undefined;
	const stop = () => stopped ??= (async () => {
		const errors: string[] = [];
		const failed = (error: unknown) => { errors.push(String(error)); };
		socket?.close();
		if (gateway) {
			if (gateway.exitCode === null) gateway.kill("SIGTERM");
			await within(gateway.exited, "gateway exit", 30_000).catch(async (error: unknown) => {
				failed(error);
				gateway?.kill("SIGKILL");
				await gateway?.exited;
			});
			if (drained) await within(drained.catch(() => {}), "gateway pipes", 10_000).catch(failed);
		}
		await h?.stop().catch(failed);
		if (root.startsWith(realpathSync(tmpdir()))) rmSync(root, { recursive: true, force: true });
		return `gateway exit=${gateway?.exitCode ?? "none"} temporary root removed=${!existsSync(root)} errors=${errors.length}${errors.length ? ` ${tildeHome(errors.join(" | ")).slice(0, 300)}` : ""}`;
	})();
	try {
		h = await startHarness({ fakeAuth: true, inheritedEnv: { ...process.env, ...apart } });
		mkdirSync(join(root, "no-tailscale"), { recursive: true });
		const webPort = freePort();
		let appPort = freePort();
		while (appPort === webPort) appPort = freePort();
		const env: Record<string, string | undefined> = {
			...process.env, ...apart, PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(":"), ZGW_TAILSCALE_ROOT: join(root, "no-tailscale"), HOME: root,
			ZIGMINI_HOME: h.home, ZGW_HOME: h.home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(appPort),
			ZGW_DATA_DIR: join(root, "data"), ZGW_OMO_URL: h.url, ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
			ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_PERMISSION_PRESET: "read-only",
			ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_MEDIA_DIR: join(root, "media"), ZGW_MEDIA_HOST_DIR: "", ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "",
			...(webDir === null ? {} : { ZGW_WEB_DIR: webDir }),
		};
		const home = join(accountHome(), DEFAULT_HOME);
		const installed = { ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_PORT: String(DEFAULT_PORTS.web), ZIGMINI_LAUNCHD_PREFIX: DEFAULT_LAUNCHD_PREFIX, BUN_INSTALL: join(accountHome(), ".bun") };
		for (const [key, value] of Object.entries(installed)) {
			console.log(`CAPTURE_ENV ${key}=${tildeHome(env[key] ?? "")} installed=${tildeHome(value)}`);
			if (!env[key] || env[key] === value || env[key]!.startsWith(`${home}/`)) throw new Error(`the capture gateway would share ${key} with the installed gateway`);
		}
		gateway = Bun.spawn(["bun", join(ROOT, "src/main.ts")], { cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe", env });
		const monitor = waitForLine(gateway, /zigmini-gateway listening/, "capture gateway", 60_000, (text) => { log += text; });
		drained = monitor.drained;
		await monitor.ready;
		const ready = Promise.withResolvers<void>();
		socket = new WebSocket(`ws://127.0.0.1:${webPort}/ws`);
		const opened = socket;
		opened.addEventListener("open", () => opened.send(JSON.stringify({ type: "hello" })));
		opened.addEventListener("error", () => ready.reject(new Error("the gateway's event socket failed")));
		opened.addEventListener("message", (message) => {
			const event = JSON.parse(String(message.data)) as { type: string; data?: { omo?: string; status?: string } };
			if ((event.type === "state.snapshot" && event.data?.omo === "ready") || (event.type === "omo.status" && event.data?.status === "ready")) ready.resolve();
		});
		await within(ready.promise, "the engine to be ready", 60_000);
		const web = `http://127.0.0.1:${webPort}`;
		/** The gateway's own login view, read beside the page: a read marks nothing. */
		const login = async () => ((await (await fetch(`${web}/api/accounts/login`, { signal: AbortSignal.timeout(10_000) })).json()) as { login: Record<string, unknown> | null }).login;
		return { web, stop, login };
	} catch (error) {
		console.log(`CAPTURE_WORLD failed to start: ${tildeHome(String(error)).slice(0, 600)}`);
		console.log(`CAPTURE_WORLD gateway output tail: ${tildeHome(log).split("\n").slice(-12).join(" | ").slice(0, 1500)}`);
		await stop();
		throw error;
	}
}

export type World = Awaited<ReturnType<typeof startWorld>>;

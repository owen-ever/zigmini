import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import {
	connectSocket, freePort, type GatewayProcess, type SocketClient,
	startQuestionGateway, startQuestionRpc, stopQuestionGateway,
} from "./question-notifications.harness.ts";

const APP_USER_AGENT = "zigmini-android/test (Android 16; Contract)";

// Plan Todo 45: the app reads the voice install status on the app port, with its device credential only, and every
// voice change request there stays 403 (installing and on/off are web settings on the Mac).
test("the app port answers the voice reads to an enrolled app, refuses voice changes and forwards voice events", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-voice-app-")));
	const port = freePort();
	const lanPort = freePort();
	const webBase = `http://127.0.0.1:${port}`;
	const appBase = `http://127.0.0.1:${lanPort}`;
	const rpc = startQuestionRpc();
	let gateway: GatewayProcess | null = null;
	let phone: SocketClient | null = null;
	try {
		gateway = await startQuestionGateway(root, port, lanPort, rpc.url);
		const { credential } = await enrollDevice(webBase, appBase, root, APP_USER_AGENT);
		const app = { "user-agent": APP_USER_AGENT, cookie: `zgw_device=${credential}` };
		const call = async (path: string, init: RequestInit = {}, headers: Record<string, string> = app) => {
			const response = await fetch(`${appBase}${path}`, { ...init, headers: { ...headers, "content-type": "application/json" }, signal: AbortSignal.timeout(10_000) });
			return [response.status, await response.json()];
		};

		expect(await call("/api/settings/voice")).toEqual([200, { enabled: true }]);
		// A checkout run: the host scripts set voice up, so there is nothing to install.
		expect(await call("/api/settings/voice/install")).toEqual([200, { installable: false }]);
		expect(await call("/api/settings/voice", { method: "PUT", body: JSON.stringify({ enabled: false }) })).toEqual([403, { error: "forbidden" }]);
		expect(await call("/api/settings/voice/install", { method: "POST" })).toEqual([403, { error: "forbidden" }]);
		const [anonymous] = await call("/api/settings/voice/install", {}, { "user-agent": APP_USER_AGENT });
		expect(anonymous).toBe(401);
		expect(await call("/api/settings/voice")).toEqual([200, { enabled: true }]);

		phone = await connectSocket(`ws://127.0.0.1:${lanPort}/ws`, app);
		phone.socket.send(JSON.stringify({ type: "hello", data: { client: "android", version: "test" } }));
		await phone.wait("app snapshot", (event) => event.type === "state.snapshot");
		const forwarded = phone.wait("voice.updated on the app socket", (event) => event.type === "voice.updated");
		const changed = await fetch(`${webBase}/api/settings/voice`, { method: "PUT", body: JSON.stringify({ enabled: false }), signal: AbortSignal.timeout(10_000) });
		expect(changed.status).toBe(200);
		expect((await forwarded).data).toEqual({ enabled: false });
		expect(await call("/api/settings/voice")).toEqual([200, { enabled: false }]);
	} finally {
		await phone?.close();
		await stopQuestionGateway(gateway);
		rpc.stop();
		rmSync(root, { recursive: true, force: true });
	}
}, 60_000);

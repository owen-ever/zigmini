import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import { freePort, type GatewayProcess, startQuestionGateway, startQuestionRpc, stopQuestionGateway } from "./question-notifications.harness.ts";

const APP_USER_AGENT = "zigmini-android/test (Android 16; Contract)";
const DOCS = join(import.meta.dir, "../../docs");

test("the gateway serves the manual in Korean by default and in English on both ports, and the app port needs a device", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-manual-")));
	const port = freePort();
	const lanPort = freePort();
	const webBase = `http://127.0.0.1:${port}`;
	const appBase = `http://127.0.0.1:${lanPort}`;
	const rpc = startQuestionRpc();
	let gateway: GatewayProcess | null = null;
	try {
		gateway = await startQuestionGateway(root, port, lanPort, rpc.url);
		const { credential } = await enrollDevice(webBase, appBase, root, APP_USER_AGENT);
		const app = { "user-agent": APP_USER_AGENT, cookie: `zgw_device=${credential}` };
		const get = async (url: string, headers: Record<string, string> = {}, init: RequestInit = {}) => {
			const response = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(10_000) });
			return { status: response.status, type: response.headers.get("content-type"), text: await response.text() };
		};
		const ko = readFileSync(join(DOCS, "manual.ko.md"), "utf8");
		const en = readFileSync(join(DOCS, "manual.md"), "utf8");

		for (const [base, headers] of [[webBase, {}], [appBase, app]] as const) {
			expect(await get(`${base}/api/manual`, headers)).toEqual({ status: 200, type: "text/markdown; charset=utf-8", text: ko });
			expect(await get(`${base}/api/manual?lang=ko`, headers)).toEqual({ status: 200, type: "text/markdown; charset=utf-8", text: ko });
			expect(await get(`${base}/api/manual?lang=en`, headers)).toEqual({ status: 200, type: "text/markdown; charset=utf-8", text: en });
			expect((await get(`${base}/api/manual?lang=fr`, headers)).status).toBe(400);
			expect((await get(`${base}/api/manual`, headers, { method: "POST" })).status).toBe(405);
		}
		expect((await get(`${appBase}/api/manual`, { "user-agent": APP_USER_AGENT })).status).toBe(401);
	} finally {
		await stopQuestionGateway(gateway);
		rpc.stop();
		rmSync(root, { recursive: true, force: true });
	}
}, 60_000);

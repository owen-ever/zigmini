// Task-owned real gateway for manual web QA. No production services or credentials.
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	freePort, startQuestionGateway, startQuestionRpc, stopQuestionGateway,
	type GatewayProcess,
} from "../../../test/contract/question-notifications.harness.ts";

// Keep the outer heavy-slot lease, but discard inherited production overrides.
for (const key of Object.keys(process.env)) {
	if ((key.startsWith("ZGW_") && !key.startsWith("ZGW_HEAVY_")) || key.startsWith("ZIGMINI_")) {
		delete process.env[key];
	}
}
const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-notification-ui-")));
const port = freePort();
const appPort = freePort();
const rpc = startQuestionRpc();
const stopped = Promise.withResolvers<void>();
let gateway: GatewayProcess | null = null;
let restarting = false;
const control = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (request.method !== "POST") return new Response(null, { status: 405 });
		if (path === "/stop") {
			stopped.resolve();
			return Response.json({ stopped: true });
		}
		if (path !== "/restart") return new Response(null, { status: 404 });
		if (restarting) return new Response(null, { status: 409 });
		restarting = true;
		try {
			await stopQuestionGateway(gateway);
			gateway = null;
			gateway = await startQuestionGateway(root, port, appPort, rpc.url);
			return Response.json({ restarted: true });
		} finally {
			restarting = false;
		}
	},
});
const stop = () => stopped.resolve();
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
const deadline = setTimeout(stop, 30 * 60 * 1000);
try {
	gateway = await startQuestionGateway(root, port, appPort, rpc.url);
	console.log(`QA_READY ${JSON.stringify({
		web: `http://127.0.0.1:${port}`,
		app: `http://127.0.0.1:${appPort}`,
		control: `http://127.0.0.1:${control.port}`,
	})}`);
	await stopped.promise;
} finally {
	clearTimeout(deadline);
	process.off("SIGINT", stop);
	process.off("SIGTERM", stop);
	control.stop(true);
	await stopQuestionGateway(gateway);
	rpc.stop();
	rmSync(root, { recursive: true, force: true });
	console.log("QA_CLEANED gateway rpc control temporary-home");
}

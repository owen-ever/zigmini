/**
 * Improvement 477 todo 9: the gateway for the browser QA of the "Scheduled runs" settings section. Starts the existing
 * isolated inbox server (temp home, own ports, the contract test engine and its fake model) and keeps it up, so a browser
 * can be driven against the real page step by step. No paid model is called.
 *
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun test/fixtures/scheduled-runs-web-qa.ts <stop-file>
 *
 * Prints `SRQ_READY {"webUrl":...,"gatewayPid":...}` when the page can be opened, stops when <stop-file> appears (or
 * SIGINT/SIGTERM, or after 60 minutes) and prints `SRQ_CLEANED` after the gateway, the engine and the temp home are gone.
 */
import { existsSync } from "node:fs";
import { startInboxServer } from "./inbox-server.ts";

if (import.meta.main) {
	const stopFile = process.argv[2];
	if (!stopFile) throw new Error("usage: bun test/fixtures/scheduled-runs-web-qa.ts <stop-file>");
	const server = await startInboxServer({});
	const stopped = Promise.withResolvers<void>();
	let stopping = false;
	const shutdown = () => {
		if (stopping) return;
		stopping = true;
		clearInterval(watch);
		clearTimeout(deadline);
		void server.stop().then(() => { console.log("SRQ_CLEANED"); stopped.resolve(); }, stopped.reject);
	};
	const watch = setInterval(() => { if (existsSync(stopFile)) shutdown(); }, 500);
	const deadline = setTimeout(shutdown, 60 * 60_000);
	process.once("SIGINT", shutdown);
	process.once("SIGTERM", shutdown);
	console.log(`SRQ_READY ${JSON.stringify({ webUrl: server.webUrl, gatewayPid: server.gatewayPid })}`);
	await stopped.promise;
}

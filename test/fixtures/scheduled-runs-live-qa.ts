/**
 * Improvement 477: live QA of scheduled runs. Starts the isolated inbox gateway (temp home, own ports, the contract test
 * engine and test/fixtures/fake-model.ts, so no real model is called) with its default 1-minute tick, and keeps it up
 * until <stop-file> appears (or SIGINT/SIGTERM, or after 40 minutes) so schedules can be created and observed from outside.
 *
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun test/fixtures/scheduled-runs-live-qa.ts <stop-file> <run-dir>
 *
 * <run-dir> is a folder the caller owns: the gateway's stdout and stderr go to <run-dir>/gateway.log while it runs, and
 * the fake model's request log is copied to <run-dir>/fake-model.jsonl before the temp home is removed.
 * Prints `SRQ_READY {"webUrl":...,"workDir":...,"fakeModelLog":...,"gatewayPid":...}` and, after teardown, `SRQ_CLEANED`.
 */
import { copyFileSync, createWriteStream, existsSync } from "node:fs";
import { join } from "node:path";
import { startInboxServer } from "./inbox-server.ts";

if (import.meta.main) {
	const [stopFile, runDir] = process.argv.slice(2);
	if (!stopFile || !runDir) throw new Error("usage: bun test/fixtures/scheduled-runs-live-qa.ts <stop-file> <run-dir>");
	const log = createWriteStream(join(runDir, "gateway.log"), { flags: "a" });
	const stamped = (text: string) => text.split(/(?<=\n)/).map((line) => `${new Date().toISOString()} ${line}`).join("");
	const server = await startInboxServer({ gatewayLog: { write: (text) => log.write(stamped(text)), end: () => log.end() } });
	const stopped = Promise.withResolvers<void>();
	let stopping = false;
	const shutdown = () => {
		if (stopping) return;
		stopping = true;
		clearInterval(watch);
		clearTimeout(deadline);
		try { copyFileSync(server.harness.fakeModelLog, join(runDir, "fake-model.jsonl")); }
		catch (error) { console.error(`SRQ_FAKE_LOG_COPY_FAILED ${error instanceof Error ? error.message : String(error)}`); }
		void server.stop().then(() => { console.log("SRQ_CLEANED"); stopped.resolve(); }, stopped.reject);
	};
	const watch = setInterval(() => { if (existsSync(stopFile)) shutdown(); }, 500);
	const deadline = setTimeout(shutdown, 40 * 60_000);
	process.once("SIGINT", shutdown);
	process.once("SIGTERM", shutdown);
	console.log(`SRQ_READY ${JSON.stringify({ webUrl: server.webUrl, workDir: server.harness.workDir, fakeModelLog: server.harness.fakeModelLog, gatewayPid: server.gatewayPid })}`);
	await stopped.promise;
}

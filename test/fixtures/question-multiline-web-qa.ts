/**
 * Improvement 506: screen QA of multi-line typed answers on a question card, and proof that the line breaks reach the
 * session. Starts the existing isolated inbox server (temp home, own ports, the contract engine or ZGW_OMO_BIN, the fake
 * model). Main runs on the full-access preset, as an installed gateway's main does, so the question needs no permission
 * card first. In the browser, send "please ask me later" in the chat: the fake model asks an optional question, so its card
 * answers the live engine call. When the engine hands the answer to the model as the next user message, the fixture
 * prints `QML_DELIVERED` and writes that message to <answer-file> as JSON.
 *
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
 *     SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test/fixtures/question-multiline-web-qa.ts <stop-file> <answer-file>
 *
 * Prints `QML_READY {"webUrl":...}` when the web is up, stops when <stop-file> appears (or SIGINT/SIGTERM, or after 30
 * minutes) and prints `QML_CLEANED` after the gateway, the engine and the temp home are gone.
 */
import { existsSync, writeFileSync } from "node:fs";
import { startInboxServer } from "./inbox-server.ts";

const ANSWER = "Answer to question";

if (import.meta.main) {
	const [stopFile, answerFile] = process.argv.slice(2);
	if (!stopFile || !answerFile) throw new Error("usage: bun test/fixtures/question-multiline-web-qa.ts <stop-file> <answer-file>");
	const server = await startInboxServer({ omoBin: process.env.ZGW_OMO_BIN, env: { ZGW_OMO_PERMISSION_PRESET: "full-access" } });
	let stopping = false;
	let delivered = false;
	const stopped = Promise.withResolvers<void>();
	const shutdown = () => {
		if (stopping) return;
		stopping = true;
		clearInterval(watch);
		clearTimeout(deadline);
		void server.stop().then(() => { console.log("QML_CLEANED"); stopped.resolve(); }, stopped.reject);
	};
	const watch = setInterval(() => {
		if (existsSync(stopFile)) return shutdown();
		if (delivered) return;
		const message = server.harness.fakeModelRequests().flatMap((request) => request.userMessages).find((text) => text.includes(ANSWER));
		if (message === undefined) return;
		delivered = true;
		writeFileSync(answerFile, `${JSON.stringify({ userMessage: message }, null, 2)}\n`);
		console.log(`QML_DELIVERED ${JSON.stringify(message)}`);
	}, 500);
	const deadline = setTimeout(shutdown, 30 * 60_000);
	process.once("SIGINT", shutdown);
	process.once("SIGTERM", shutdown);
	console.log(`QML_READY ${JSON.stringify({ webUrl: server.webUrl })}`);
	await stopped.promise;
}

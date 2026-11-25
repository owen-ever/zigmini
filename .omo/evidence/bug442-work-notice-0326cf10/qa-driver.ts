// Bug 442 web QA driver (evidence only, not a test). It starts an isolated gateway (real bridge and native engine, scripted
// model, notice probe extension), runs the scenario of test/contract/work-notice.contract.test.ts, prints
// "QA_READY <webUrl>" and keeps the gateway up for browser captures until SIGTERM or SIGINT.
// Run: ZGW_OMO_BIN=<contract engine> bun .omo/evidence/bug442-work-notice-0326cf10/qa-driver.ts
import { join } from "node:path";
import type { DecisionInfo, DecisionUpdatedData, Envelope } from "../../../src/protocol.ts";
import { cleanupInbox, startInboxServer, type InboxSocket } from "../../../test/fixtures/inbox-server.ts";

const ROOT = join(import.meta.dir, "..", "..", "..");
const server = await startInboxServer({
	modelFixture: join(ROOT, "test/fixtures/work-notice-model.ts"),
	extensions: [join(ROOT, "test/fixtures/notice-probe.ts")],
});
const sockets: InboxSocket[] = [];
let allowing = true;
const stop = async (code: number) => {
	allowing = false;
	await cleanupInbox(server, sockets).catch((error) => console.error(`QA_CLEANUP_ERROR ${String(error)}`));
	console.log("QA_STOPPED");
	process.exit(code);
};
process.once("SIGTERM", () => void stop(0));
process.once("SIGINT", () => void stop(0));
try {
	const device = await server.pair();
	const socket = await device.connect();
	sockets.push(socket);
	const handled = new Set<string>();
	void (async () => {
		let from = socket.events.length;
		while (allowing) {
			const event = await socket.wait((e) => {
				const d = e.type === "decision.updated" ? (e.data as DecisionUpdatedData).decision : undefined;
				return d !== undefined && d.permission && d.status === "pending" && !handled.has(d.id);
			}, from, 600_000).catch(() => null);
			if (event === null) return;
			const decision = (event.data as DecisionUpdatedData).decision as DecisionInfo;
			handled.add(decision.id);
			from = socket.events.indexOf(event) + 1;
			await device.request(`/api/decisions/${decision.id}/answer`, {
				method: "POST", headers: { "content-type": "application/json" },
				body: JSON.stringify({ expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "Allow once" } }),
			});
		}
	})();
	const said = (marker: string) => server.waitRpc(marker, (e) => e.type === "message_end" &&
		JSON.stringify(e.message ?? "").includes(marker), server.rpcEvents.length, 120_000).then((e) => JSON.stringify(e.message ?? ""));
	const send = (text: string) => socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
	const noticeWith = (token: string) => (e: Envelope) => e.type === "notice" && String((e.data as { message?: unknown }).message ?? "").includes(token);

	const workToken = "WORK-SESSION-ENGINE-NOTICE";
	const workDone = said("ZGW_NOTICE_WORK_DONE");
	send(`ZGW_NOTICE_WORK ${server.harness.workDir} ${workToken}`);
	await workDone;
	const start = server.rpcCommands.find((c) => typeof c.message === "string" && c.message.includes(`ZGW_NOTICE_WORK_RUN ${workToken}`));
	if (typeof start?.message !== "string") throw new Error("work start command not seen");
	const workId = (JSON.parse(start.message.slice("ZGW_WORK_COMMAND ".length)) as { work_id: string }).work_id;
	const get = await fetch(`${server.webUrl}/internal/work`, {
		method: "POST", headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
		body: JSON.stringify({ operation: "get", sourceSessionPath: server.mainPath, requestKey: JSON.stringify([server.mainPath, crypto.randomUUID()]),
			payload: { work_id: workId, include_observations: true } }),
	});
	const state = await get.json() as { updates: { kind: string; summary: string }[] };
	const mainToken = "MAIN-SESSION-ENGINE-NOTICE";
	const mainNotice = socket.wait(noticeWith(mainToken), socket.events.length, 120_000);
	send(`ZGW_NOTICE_MAIN ${mainToken}`);
	await mainNotice;
	const version = socket.wait((e) => e.type === "notice" && !noticeWith(mainToken)(e), socket.events.length, 30_000);
	send("/version");
	await version;
	console.log(`QA_RESULT ${JSON.stringify({
		workNoticeInMainChat: socket.events.filter(noticeWith(workToken)).length,
		workRecord: state.updates.filter((u) => u.summary === workToken).map((u) => u.kind),
		mainNoticeInMainChat: socket.events.filter(noticeWith(mainToken)).length,
	})}`);
	console.log(`QA_READY ${server.webUrl}`);
} catch (error) {
	console.error(`QA_FAILED ${String(error)}`);
	await stop(1);
}

// Asks main for a new session right after the gateway says that it listens, again and again until it is accepted, and notes every refusal.
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [tree, rounds] = [process.argv[2]!, Number(process.argv[3] ?? 5)];
const { connectSocket, freePort, startQuestionGateway, stopQuestionGateway } = await import(join(tree, "test/contract/question-notifications.harness.ts"));
const { startAgentRpc } = await import(join(tree, "test/contract/agent-api.harness.ts"));
for (let round = 1; round <= rounds; round++) {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-main342-"))), port = freePort(), rpc = startAgentRpc();
	let gateway = null;
	try {
		gateway = await startQuestionGateway(home, port, freePort(), rpc.url, { agentsOpen: true });
		const t0 = performance.now(), web = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		const refused: string[] = [];
		let accepted: number | null = null;
		while (accepted === null && performance.now() - t0 < 8000) {
			const from = web.events.length;
			web.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main" }));
			const event = await web.wait("rotate answer", (e: { type: string; data?: { active?: boolean } }) => e.type === "error" || (e.type === "session.transition" && e.data?.active === true), from);
			const ms = Math.round(performance.now() - t0);
			if (event.type === "error") {
				refused.push(`${ms}ms:${event.data.code ?? event.data.message}`);
				await Bun.sleep(5);
			} else accepted = ms;
		}
		console.log(`MAIN342 round ${round} refused ${refused.length} [${refused.slice(0, 3).join(", ")}${refused.length > 3 ? ` ... ${refused.at(-1)}` : ""}] accepted at ${accepted}ms`);
		await web.close();
	} finally {
		await stopQuestionGateway(gateway);
		rpc.stop();
		rmSync(home, { recursive: true, force: true });
	}
}

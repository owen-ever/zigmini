import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	freePort, startQuestionGateway, startQuestionRpc, stopQuestionGateway,
} from "../../../test/contract/question-notifications.harness.ts";

const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-engine-label-qa-")));
const rpc = startQuestionRpc();
const port = freePort();
try {
	const gateway = await startQuestionGateway(root, port, freePort(), rpc.url);
	let closing = false;
	const close = async () => {
		if (closing) return;
		closing = true;
		try {
			await stopQuestionGateway(gateway);
		} finally {
			rpc.stop();
			rmSync(root, { recursive: true, force: true });
		}
		console.log("WEB_QA_CLEANED");
	};
	process.on("SIGTERM", () => void close());
	process.on("SIGINT", () => void close());
	console.log(`REAL_WEB_QA http://127.0.0.1:${port}`);
} catch (error) {
	rpc.stop();
	rmSync(root, { recursive: true, force: true });
	throw error;
}

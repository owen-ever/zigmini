import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

export default function (pi: { setDocumentResolver(resolve: (request: Record<string, unknown>) => Promise<unknown>): void }) {
	const directory = process.env.ATTACHMENT_RPC_FIXTURE_DIR;
	if (!directory) throw new Error("fixture_directory_missing");
	pi.setDocumentResolver(async request => {
		appendFileSync(join(directory, "resolutions.ndjson"), `${JSON.stringify({ mode: request.mode, sessionId: request.sessionId,
			inputId: request.inputId, originInputId: request.originInputId })}\n`);
		const state = JSON.parse(readFileSync(join(directory, "state.json"), "utf8"));
		return state.status === "ready" ? state.replies[String(request.mode)] : { status: state.status };
	});
}

import { appendFileSync } from "node:fs";
import { join } from "node:path";

export default function (pi: { setDocumentResolver(resolve: () => Promise<unknown>): void }) {
	const directory = process.env.ATTACHMENT_RPC_FIXTURE_DIR;
	if (!directory) throw new Error("fixture_directory_missing");
	try {
		pi.setDocumentResolver(async () => ({ status: "attachment_unavailable" }));
		appendFileSync(join(directory, "second.txt"), "registered\n");
	} catch (error) {
		appendFileSync(join(directory, "second.txt"), `${error instanceof Error ? error.message : "non_error"}\n`);
	}
}

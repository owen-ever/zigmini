import { join } from "node:path";
import { world } from "./world.ts";
import { load } from "../../../unit/attachment-store.guards.ts";

const root = process.argv[2];
const mode = process.argv[3];
const requestJson = process.argv[4];
if (!root || !mode || !requestJson) throw new Error("writer_arguments_missing");
const w = world(await load(join(import.meta.dir, "../../../../src")), root);
const request: Parameters<typeof w.admit>[0] = JSON.parse(requestJson);
// Subscribe before publishing READY. The parent controls the exact competing writer boundary.
const proceed = Bun.stdin.stream().getReader();
try {
	console.log("READY");
	await proceed.read();
	if (mode === "locked") {
		w.db.exec("BEGIN IMMEDIATE");
		console.log("LOCKED");
		await proceed.read();
		const receipt = w.admit(request);
		w.db.exec("COMMIT");
		console.log("RECEIPT", JSON.stringify(receipt));
	} else if (mode === "crash") {
		w.db.exec("BEGIN IMMEDIATE");
		w.admit(request);
		console.log("UNCOMMITTED");
		await proceed.read();
		// Real process death: SQLite must roll back the open outer transaction.
		process.kill(process.pid, "SIGKILL");
	} else {
		console.log("ATTEMPT");
		console.log("RECEIPT", JSON.stringify(w.admit(request)));
	}
} finally {
	proceed.releaseLock();
	w.close();
}

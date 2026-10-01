import { readFileSync } from "node:fs";
import { OmoClient } from "../../../../src/omo/client.ts";
import { bounded } from "../../../../src/maintenance.ts";
import { canonical, digest, Hold, parentRow, requireFact, TARGET } from "./cutover.ts";

// Read-only, nonattaching observation. Never pause, reload or send user input.
const ready = Promise.withResolvers<void>();
const client = new OmoClient(TARGET.bridge, readFileSync(`${TARGET.zgw}/secrets/omo-ws-token`, "utf8").trim(), {
	onEvent() {},
	onStatus(status, detail) {
		if (status === "ready") ready.resolve();
		else if (detail) ready.reject(new Hold("history_probe_connection", detail));
	},
});
try {
	client.start();
	await bounded(ready.promise, AbortSignal.timeout(10_000));
	const registry = await client.command("list_sessions", { include_workers: true, include_all: true });
	const parent = parentRow(registry, 1, false);
	const reply = await bounded(client.command<{ entries: unknown[] }>(
		"get_entries", { sessionId: parent.sessionId }), AbortSignal.timeout(30_000));
	requireFact(Array.isArray(reply.entries), "history_probe_shape");
	const persisted: unknown[] = readFileSync(TARGET.session, "utf8").trimEnd().split("\n").map(line => JSON.parse(line));
	const receivedHash = digest(canonical(reply.entries));
	const prefixHash = digest(canonical(persisted.slice(1, reply.entries.length + 1)));
	console.log(JSON.stringify({ entries: reply.entries.length, receivedHash, prefixHash, identical: receivedHash === prefixHash }));
	requireFact(receivedHash === prefixHash, "legacy_history_transport_changed_data");
} finally {
	client.stop();
}

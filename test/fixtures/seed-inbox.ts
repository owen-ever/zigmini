import { existsSync, readdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { Store } from "../../src/store.ts";

/** Display fixture only. It never claims these source requests exist in OMO. */
export function seedInbox(dataDir: string, sourceSessionPath = join(resolve(dataDir), "seed-main.jsonl")) {
	const target = resolve(dataDir);
	const parent = realpathSync(dirname(target));
	const temporary = realpathSync(tmpdir());
	if (parent !== temporary && !parent.startsWith(`${temporary}${sep}`)) throw new Error("seed_requires_temporary_parent");
	if (existsSync(target) && readdirSync(target).length !== 0) throw new Error("seed_requires_fresh_empty_directory");
	const store = new Store(target);
	try {
		store.createConversation("main", "main");
		store.setThread("main", sourceSessionPath);
		const base = {
			ownerConv: "main", scope: "conv:main", sourceSessionPath,
			method: "select" as const, deadlineAt: null,
		};
		const pending = store.createDecision({
			...base, sourceRequestId: "seed-pending-ordinary", bindingState: "live",
			payload: { title: "Pending display fixture", options: ["A", "B"] },
		});
		const expired = store.createDecision({
			...base, sourceRequestId: "seed-expired-ordinary", bindingState: "expired",
			payload: { title: "Expired ordinary fixture", options: ["A", "B"] },
		});
		const permission = store.createDecision({
			...base, sourceRequestId: "seed-required-permission", bindingState: "expired", permission: true,
			payload: { title: "Required permission display fixture", options: ["Allow once", "Allow always", "Deny"] },
		});
		const counters = store.decisionCounters();
		if (counters.unresolved !== 3 || counters.required !== 3 || counters.pending !== 3) throw new Error("seed_counter_mismatch");
		return { pending: pending.id, expired: expired.id, permission: permission.id, counters };
	} finally {
		store.close();
	}
}

if (import.meta.main) {
	const directory = process.argv[2];
	if (!directory) throw new Error("usage: bun test/fixtures/seed-inbox.ts <new-temporary-data-directory>");
	console.log(JSON.stringify(seedInbox(directory)));
}

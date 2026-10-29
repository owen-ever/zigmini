import { Database } from "bun:sqlite";
import { copyFileSync, existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { containedIn } from "./schema-update-services.ts";

export interface DurableRegistration {
	readonly durableId: string;
	readonly incarnation: string;
	readonly endpointSocket: string;
	readonly endpointKind: "rpc_host";
	readonly walCopied: boolean;
}

/** Inspect only a disposable copy of the explicitly owned synthetic thread store. */
export function readDurableRegistration(root: string, agentDir: string, durableId: string, expectedSocket: string): DurableRegistration {
	const ownedRoot = realpathSync(root);
	if (!basename(ownedRoot).startsWith("zgw-contract-") || realpathSync(agentDir) !== join(ownedRoot, "agent")) {
		throw new Error("schema_registration_not_owned_agent");
	}
	const source = join(agentDir, "gateway/gateway.sqlite");
	const wal = `${source}-wal`;
	if (!containedIn(ownedRoot, source) || (existsSync(wal) && !containedIn(ownedRoot, wal))) {
		throw new Error("schema_registration_source_escape");
	}
	const snapshot = mkdtempSync(join(ownedRoot, "registration-copy-"));
	try {
		const file = join(snapshot, "gateway.sqlite");
		copyFileSync(source, file);
		const walCopied = existsSync(wal);
		if (walCopied) copyFileSync(wal, `${file}-wal`);
		const db = new Database(file, { readonly: true });
		try {
			const row = db.query<{
				incarnation: string | null;
				endpoint_socket: string | null;
				endpoint_kind: string | null;
			}, [string]>("SELECT incarnation, endpoint_socket, endpoint_kind FROM session_meta WHERE durable_id = ?").get(durableId);
			if (!row || !row.incarnation || row.endpoint_socket !== expectedSocket || row.endpoint_kind !== "rpc_host") {
				throw new Error("schema_registration_missing_or_wrong_owner");
			}
			return { durableId, incarnation: row.incarnation, endpointSocket: row.endpoint_socket, endpointKind: row.endpoint_kind, walCopied };
		} finally {
			db.close();
		}
	} finally {
		rmSync(snapshot, { recursive: true, force: true });
	}
}

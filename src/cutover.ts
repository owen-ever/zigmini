import { createHash } from "node:crypto";
import { maintenanceAuth, MaintenanceError, record } from "./maintenance.ts";
import type { Hub } from "./hub.ts";
import type { Store } from "./store.ts";
import type { WorkRouter } from "./work.ts";

/** Read using the gateway's existing connection. Never open a second live DB. */
export function cutoverLedger(store: Store) {
	const conversations = store.listConversations().map((conv) => ({
		id: conv.id, path: conv.threadId,
		userSeq: store.lastSeq(conv.id, "message.user"),
		pendingUsers: store.pendingMainUsers(conv.id).map((event) => event.seq),
		turn: store.mainTurn(conv.id)?.seq ?? null,
		works: store.listWorks(conv.id).map((work) => ({ id: work.id, path: work.sessionPath, cwd: work.cwd })),
		commands: store.listWorks(conv.id).flatMap((work) =>
			store.listWorkCommands(work.id).map((command) => ({
				workId: work.id, id: command.id, seq: command.seq, delivery: command.delivery,
			}))),
	})).sort((a, b) => a.id.localeCompare(b.id));
	return {
		conversations,
		sha256: createHash("sha256").update(JSON.stringify(conversations)).digest("hex"),
	};
}

/** Separate from ordinary maintenance/retirement eligibility: no Goal or inbox mutation. */
export class CutoverController {
	constructor(
		private readonly hub: Hub,
		private readonly work: WorkRouter,
		private readonly store: Store,
		private readonly token: string,
		private readonly recover: (retainedPaths: readonly string[]) => Promise<void>,
		private readonly permissionPreset: string,
	) {}

	private snapshot() {
		const ledger = cutoverLedger(this.store);
		return {
			version: 1, contract: "peer-preserving-cutover-v1",
			retainedRebind: true,
			permissionPreset: this.permissionPreset,
			owner: this.store.getSetting("cutover.owner") || null,
			blocker: this.hub.cutoverBlocker() ?? this.work.cutoverBlocker(),
			ledger,
		};
	}

	async handle(req: Request, trusted: boolean): Promise<Response> {
		const denied = maintenanceAuth(req, trusted, this.token);
		if (denied) return denied;
		if (req.method === "GET") return Response.json(this.snapshot());
		if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
		const body: unknown = await req.json().catch(() => null);
		if (!record(body) || typeof body.id !== "string" || !/^[0-9a-f-]{36}$/.test(body.id)) {
			return Response.json({ error: "invalid_cutover_request" }, { status: 400 });
		}
		try {
			switch (body.operation) {
				case "acquire": {
					const before = this.snapshot();
					if (before.owner || this.hub.maintenanceOwner()) throw new MaintenanceError("cutover_already_held");
					if (body.cutoff !== before.ledger.sha256) throw new MaintenanceError("cutover_input_changed");
					if (before.blocker) throw new MaintenanceError(before.blocker);
					// Synchronous with the evidence read: no input can enter between cutoff and fence.
					this.hub.holdCutover(body.id);
					this.store.setSetting("cutover.owner", body.id);
					return Response.json(this.snapshot());
				}
				case "release": {
					if (this.store.getSetting("cutover.owner") !== body.id ||
						this.hub.maintenanceOwner() !== body.id) throw new MaintenanceError("cutover_owner_mismatch");
					const before = this.snapshot();
					if (body.cutoff !== before.ledger.sha256) throw new MaintenanceError("cutover_input_changed");
					if (before.blocker) throw new MaintenanceError(before.blocker);
					const paths: unknown = body.retainedPaths === undefined ? [] : body.retainedPaths;
					if (!Array.isArray(paths) || !paths.every((path) => typeof path === "string")) {
						throw new MaintenanceError("cutover_retained_paths_invalid", 400);
					}
					const known = new Set(before.ledger.conversations.flatMap((conv) => [conv.path, ...conv.works.map((work) => work.path)]));
					if (new Set(paths).size !== paths.length || paths.some((path) => !known.has(path))) {
						throw new MaintenanceError("cutover_retained_paths_invalid", 400);
					}
					// Retained binding must finish before ordinary commands can race
					// into a peer's normal creation/defaults path.
					if (paths.length) await this.recover(paths);
					this.store.setSetting("cutover.owner", "");
					this.hub.releaseMaintenance(body.id);
					// The fence is now gone. A lost response is NOT permission to roll back.
					if (!paths.length) await this.recover(paths);
					return Response.json(this.snapshot());
				}
				default:
					throw new MaintenanceError("invalid_cutover_operation", 400);
			}
		} catch (error) {
			if (!(error instanceof MaintenanceError)) throw error;
			return Response.json({ error: error.code, held: this.hub.maintenanceOwner() !== null }, { status: error.status });
		}
	}
}

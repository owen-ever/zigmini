import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { MaintenanceError, maintenanceLease, record, type MaintenanceLease } from "../../src/maintenance.ts";

/** A durable admission fence, not an executor or a native activity approximation. */
export class BridgeMaintenance {
	readonly epoch = randomUUID();
	private lease: MaintenanceLease | null = null;
	private invalid = false;
	private restarting = false;
	constructor(
		private readonly path: string,
		private readonly runtime: () => { generation: string; binary: string },
		private readonly idleTransport: () => boolean,
		private readonly restart: () => Promise<void>,
	) {
		if (existsSync(path)) {
			try { this.lease = maintenanceLease(JSON.parse(readFileSync(path, "utf8"))); }
			catch { this.invalid = true; }
		}
	}
	get held(): boolean { return this.invalid || (this.lease !== null && this.lease.phase !== "released"); }

	allows(value: unknown): boolean {
		if (!this.held) return true;
		if (!record(value)) return false;
		if (["zgw_transport_info", "get_protocol_info", "set_client_info", "list_sessions", "get_state", "get_entries"].includes(String(value.type))) return true;
		return value.type === "extension_request" && value.name === "zgw.continuity_readiness";
	}
	private save(lease: MaintenanceLease): MaintenanceLease {
		// Install memory first: a disk error cannot leave admission open.
		this.lease = lease;
		try {
			writeFileSync(`${this.path}.tmp`, JSON.stringify(lease), { mode: 0o600 });
			renameSync(`${this.path}.tmp`, this.path);
		} catch (error) { this.invalid = true; throw error; }
		return lease;
	}
	async handle(body: unknown): Promise<MaintenanceLease> {
		if (!record(body) || typeof body.id !== "string" || !/^[0-9a-f-]{36}$/.test(body.id)) throw new MaintenanceError("invalid_maintenance_request", 400);
		if (this.invalid) throw new MaintenanceError("maintenance_state_unknown");
		if (body.operation === "acquire" && !this.held) {
			if (this.lease?.id === body.id) throw new MaintenanceError("maintenance_id_reused");
			// No asynchronous gap between checking old bytes and fencing new writes.
			if (!this.idleTransport()) throw new MaintenanceError("maintenance_transport_pending");
			return this.save({ version: 1, id: body.id, epoch: this.epoch, ...this.runtime(),
				phase: "checking", step: null, failure: null });
		}
		const lease = this.lease;
		if (!lease || lease.id !== body.id) throw new MaintenanceError("maintenance_owner_mismatch");
		if (lease.epoch !== this.epoch) throw new MaintenanceError("maintenance_bridge_generation_unknown");
		if (body.operation === "status") return lease;
		if (this.restarting) throw new MaintenanceError("maintenance_restart_in_progress");
		// Repeating the exact completed restart cannot kill the rollback generation.
		if (body.operation === "restart" && typeof body.step === "string" && lease.step === body.step) return lease;
		if (body.epoch !== lease.epoch || body.generation !== lease.generation) throw new MaintenanceError("maintenance_generation_mismatch");
		switch (body.operation) {
			case "authorize":
				if (lease.phase !== "checking" || !this.idleTransport()) throw new MaintenanceError("maintenance_transport_pending");
				return this.save({ ...lease, phase: "held" });
			case "begin":
				if (lease.phase !== "held" || !this.idleTransport() || this.runtime().generation !== lease.generation) {
					throw new MaintenanceError("maintenance_not_held");
				}
				return this.save({ ...lease, phase: "mutating" });
			case "restart": {
				// The checked fence already excludes normal writers. Rollback must
				// also work when the candidate child died; a dead child is not idle.
				if (lease.phase !== "mutating" || typeof body.step !== "string" || !body.step) {
					throw new MaintenanceError("maintenance_restart_refused");
				}
				this.restarting = true;
				this.save({ ...lease, step: body.step, failure: "restart_unconfirmed" });
				try {
					await this.restart();
					return this.save({ ...lease, ...this.runtime(), step: body.step, failure: null });
				} catch (error) {
					this.save({ ...lease, ...this.runtime(), step: body.step, failure: "restart_failed" });
					throw error;
				} finally { this.restarting = false; }
			}
			case "cancel":
				if (lease.phase !== "checking" && lease.phase !== "held") throw new MaintenanceError("maintenance_mutation_started");
				return this.save({ ...lease, phase: "released" });
			case "release":
				if (lease.phase === "released") return lease;
				if (lease.phase !== "mutating" || lease.failure || !this.idleTransport() ||
					this.runtime().generation !== lease.generation) throw new MaintenanceError("maintenance_release_unproved");
				return this.save({ ...lease, phase: "released" });
			default: throw new MaintenanceError("invalid_maintenance_operation", 400);
		}
	}
}

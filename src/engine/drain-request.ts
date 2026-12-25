import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { replaceFile } from "../runtime/replace-file.ts";

/**
 * How the bridge asks its engine to hand its sessions over to the next generation. senpi 2026.12.23-4 drains on SIGUSR1 only when a
 * drain request backs the signal (senpi#7044). Its own supervisor writes that request; the bridge starts the engine without one,
 * so it names a file of its slot in DRAIN_REQUEST_VARIABLE (the bridge-drain engine patch) and writes the request there first.
 * An older engine takes the bare signal and ignores both.
 */
export const DRAIN_REQUEST_VARIABLE = "ZGW_DRAIN_REQUEST_FILE";

export function drainRequestFile(socket: string): string {
	return `${socket}.drain.json`;
}

/** Writes the request in the engine's format (host-stop-intent.ts readDrainRequest): the engine sees none or a whole one. */
export function requestDrain(file: string): void {
	const partial = `${file}.${process.pid}`;
	writeFileSync(partial, JSON.stringify({ sender: { pid: process.pid, kind: "handoff" }, reason: "gateway_update", at: new Date().toISOString(), nonce: randomUUID() }), { mode: 0o600 });
	replaceFile(partial, file);
}

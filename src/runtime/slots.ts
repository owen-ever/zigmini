import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { RUNTIME_SLOTS, type RuntimeSlot } from "./paths.ts";
import { replaceFile } from "./replace-file.ts";

/**
 * Improvement 77: run/runtime-slots.json, the record of which runtime slot runs which bridge+OMO generation
 * (.omo/plans/gateway-zero-downtime-upgrade.md 0.2, 0.3). The update handoff writes it, the first start on Windows
 * makes it, and `start` and `restart` change its port (src/cli/launchd.ts bridgePlan). The gateway reads it at start and on
 * `/internal/runtime reload`, and a slot bridge reads it at start. No file means the single-generation
 * layout of before (slot `a`, the bridge from the installed package), so a checkout or a Docker install never changes.
 *
 * States: `starting` (launched, not yet healthy), `active` (new sessions open here; exactly one), `draining` (the old
 * generation; its sessions park at their own safe point and reopen on the active one).
 */

export type SlotState = "starting" | "active" | "draining";

export interface SlotRecord {
	readonly slot: RuntimeSlot;
	readonly state: SlotState;
	readonly port: number;
	readonly version: string;
	/** The package copy the bridge runs from, or null for the installed package itself. */
	readonly snapshot: string | null;
	/** The engine folder name under <home>/omo the bridge pins, or null for omo/current at its start. */
	readonly engine: string | null;
	readonly since: string;
}

export interface SlotRegistry {
	readonly schema: 1;
	readonly slots: readonly SlotRecord[];
}

const STATES: readonly SlotState[] = ["starting", "active", "draining"];

function parseRecord(raw: unknown): SlotRecord | null {
	if (typeof raw !== "object" || raw === null) return null;
	const r = raw as Record<string, unknown>;
	if (!RUNTIME_SLOTS.includes(r.slot as RuntimeSlot) || !STATES.includes(r.state as SlotState)) return null;
	if (typeof r.port !== "number" || !Number.isInteger(r.port) || r.port <= 0 || typeof r.version !== "string") return null;
	if ((r.snapshot !== null && typeof r.snapshot !== "string") || (r.engine !== null && typeof r.engine !== "string")) return null;
	if (typeof r.since !== "string") return null;
	return { slot: r.slot as RuntimeSlot, state: r.state as SlotState, port: r.port, version: r.version, snapshot: r.snapshot as string | null,
		engine: r.engine as string | null, since: r.since };
}

export function parseRegistry(raw: unknown): SlotRegistry | null {
	if (typeof raw !== "object" || raw === null) return null;
	const r = raw as { schema?: unknown; slots?: unknown };
	if (r.schema !== 1 || !Array.isArray(r.slots)) return null;
	const slots: SlotRecord[] = [];
	for (const item of r.slots) {
		const record = parseRecord(item);
		if (record === null || slots.some((other) => other.slot === record.slot)) return null;
		slots.push(record);
	}
	if (slots.filter((record) => record.state === "active").length !== 1) return null;
	return { schema: 1, slots };
}

export class SlotRegistryError extends Error {}

/** null when there is no file; a file that exists but does not parse is an error, never "no slots". */
export function readRegistry(file: string): SlotRegistry | null {
	let text: string;
	try {
		text = readFileSync(file, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw error;
	}
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		throw new SlotRegistryError(`runtime_slots_invalid:${file}`);
	}
	const registry = parseRegistry(raw);
	if (registry === null) throw new SlotRegistryError(`runtime_slots_invalid:${file}`);
	return registry;
}

export function writeRegistry(file: string, registry: SlotRegistry): void {
	if (parseRegistry(registry) === null) throw new SlotRegistryError("runtime_slots_invalid");
	mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
	const temp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
	writeFileSync(temp, `${JSON.stringify(registry, null, 2)}\n`, { mode: 0o600 });
	replaceFile(temp, file);
}

export function activeRecord(registry: SlotRegistry): SlotRecord {
	return registry.slots.find((record) => record.state === "active")!;
}

export function slotRecord(registry: SlotRegistry, slot: RuntimeSlot): SlotRecord | undefined {
	return registry.slots.find((record) => record.slot === slot);
}

export function otherSlot(slot: RuntimeSlot): RuntimeSlot {
	return slot === "a" ? "b" : "a";
}

export function slotUrl(record: Pick<SlotRecord, "port">): string {
	return `ws://127.0.0.1:${record.port}`;
}

/** What ZGW_OMO_PORT says for this bridge: slot `a` has that port and slot `b` the next one (paths.ts slotBridgePort). */
export function basePort(record: Pick<SlotRecord, "slot" | "port">): number {
	return record.slot === "b" ? record.port - 1 : record.port;
}

/** The bridge the gateway belongs to after its next start: during an update the one that is about to take over. */
export function nextBridge(slots: readonly SlotRecord[]): SlotRecord | undefined {
	return slots.find((record) => record.state === "starting") ?? slots.find((record) => record.state === "active");
}

/** Whether `url` is the address `localUrl` of this computer's own bridge. */
export function isLocalBridge(url: string, localUrl: string): boolean {
	if (!URL.canParse(url)) return false;
	const given = new URL(url);
	const local = new URL(localUrl);
	return given.protocol === local.protocol && given.port === local.port && given.pathname === "/" && given.search === "" &&
		(given.hostname === "127.0.0.1" || given.hostname === "localhost");
}

/** Bug 842: the bridge port config.env asks for, or null. Not the terminal's: the shell of an agent has the port of its own slot. */
export function configuredBridgePort(config: Readonly<Record<string, string>>): number | null {
	const port = Number(config.ZGW_OMO_PORT);
	return Number.isInteger(port) && port > 0 && port <= 65535 ? port : null;
}

/** The gateway connects to ZGW_OMO_URL alone when that is not its own bridge (src/omo/generations.ts), so the bridge must not leave it. */
export function namesOtherBridge(config: Readonly<Record<string, string>>, port: number): boolean {
	return Boolean(config.ZGW_OMO_URL) && !isLocalBridge(config.ZGW_OMO_URL!, slotUrl({ port }));
}

export function bridgeMayRun(registry: SlotRegistry | null, slot: RuntimeSlot): boolean {
	if (registry === null) return slot === "a";
	const record = slotRecord(registry, slot);
	return record !== undefined && record.state !== "draining";
}

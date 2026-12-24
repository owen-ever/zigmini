import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as DoctorModule from "../../src/cli/doctor.ts";
import type * as LaunchdModule from "../../src/cli/launchd.ts";
import type { RuntimeSlot } from "../../src/runtime/paths.ts";
import { type SlotRecord, type SlotState, writeRegistry } from "../../src/runtime/slots.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { doctorSystem } from "./cli-doctor.guards.ts";
import { context, GATEWAY_PLIST, QA_ENV } from "./cli-launchd.guards.ts";

// Bug 735: after an update the bridge of slot b listens on its own port, and `zigmini doctor` must check that port.
// The slot record is a real file in a temp home (and the same text in the fake launchd files); launchctl, the plists and
// the port probe are in memory. A port is open exactly when the launchd job of its slot has a process.

export interface Modules { readonly doctor: typeof DoctorModule; readonly launchd: typeof LaunchdModule }

const GATEWAY = "com.zigmini.qa-9.gateway";
const BRIDGE_A = "com.zigmini.qa-9.bridge";
const BRIDGE_B = "com.zigmini.qa-9.bridge-b";
const PORT_A = 18190;
const PORT_B = 18191;
const LABEL = { a: BRIDGE_A, b: BRIDGE_B } as const;

interface Install {
	/** Slot records of run/runtime-slots.json; null writes no record (the single-bridge layout). */
	readonly slots: Partial<Record<RuntimeSlot, SlotState>> | null;
	/** launchd bridge jobs and their pid (null: registered but not running). */
	readonly loaded: Partial<Record<string, number | null>>;
	/** Jobs that have a process but do not listen until launchd starts them again. */
	readonly deaf?: Readonly<Record<string, number>>;
}

async function withInstall(modules: Modules, install: Install, run: (system: ReturnType<typeof doctorSystem>, probed: number[], ctx: LaunchdModule.LaunchdContext) => Promise<void>): Promise<void> {
	const home = mkdtempSync(join(tmpdir(), "zgw-doctor-slot-"));
	try {
		const ctx = context({ ...QA_ENV, ZIGMINI_HOME: home, ZGW_OMO_PORT: String(PORT_A) });
		const records: SlotRecord[] = Object.entries(install.slots ?? {}).map(([slot, state]) => ({ slot: slot as RuntimeSlot, state, port: slot === "a" ? PORT_A : PORT_B,
			version: "1.0.0", snapshot: join(ctx.paths.generations, `1.0.0-${slot}`), engine: null, since: "2026-12-24T00:00:00.000Z" }));
		const files: Record<string, string> = { [GATEWAY_PLIST]: modules.launchd.plistXml(modules.launchd.agentSpec(ctx, "gateway", {})) };
		if (install.slots === null) {
			files[modules.launchd.plistPath(ctx.userHome, BRIDGE_A)] = modules.launchd.plistXml(modules.launchd.agentSpec(ctx, "bridge", {}));
		} else {
			writeRegistry(ctx.paths.slotsFile, { schema: 1, slots: records });
			files[ctx.paths.slotsFile] = JSON.stringify({ schema: 1, slots: records });
			for (const record of records) {
				const spec = modules.launchd.slotBridgeSpec(ctx, record, {});
				files[modules.launchd.plistPath(ctx.userHome, spec.label)] = modules.launchd.plistXml(spec);
			}
		}
		const probed: number[] = [];
		const portOf = (label: string) => label === BRIDGE_B ? PORT_B : PORT_A;
		const system: ReturnType<typeof doctorSystem> = doctorSystem(modules.launchd, {
			files,
			loaded: { [GATEWAY]: 1, ...install.loaded } as Record<string, number | null>,
			deps: { portOpen: async (port) => {
				probed.push(port);
				return [LABEL.a, LABEL.b].some((label) => {
					const pid = system.fake.loaded.get(label) ?? null;
					return portOf(label) === port && pid !== null && pid !== install.deaf?.[label];
				});
			} },
		});
		await run(system, probed, ctx);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}

function item(report: DoctorModule.DoctorReport, id: string) {
	const found = report.items.find((entry) => entry.id === id)!;
	return { status: found.status, detail: found.detail };
}

function mutating(system: ReturnType<typeof doctorSystem>): string[] {
	return system.fake.calls.filter((call) => !call.startsWith("print "));
}

const open = (port: number) => ({ status: "ok", detail: `127.0.0.1:${port}` });
const closed = (port: number) => ({ status: "bad", detail: `127.0.0.1:${port} 닫힘` });

/** `--fix` on an install whose active bridge is healthy: it reports success and starts nothing again. */
async function fixLeavesTheBridge(modules: Modules, install: Install, label: string, port: number): Promise<void> {
	await withInstall(modules, install, async (system, probed, ctx) => {
		const pid = system.fake.loaded.get(label);
		const code = await modules.doctor.doctorCommand(["--fix", "--json"], system.deps, ctx);
		const report = JSON.parse(system.fake.stdout) as DoctorModule.DoctorReport;
		deepStrictEqual(
			{ probed: [...new Set(probed)], launchctl: mutating(system), pid: system.fake.loaded.get(label), targets: report.fix?.targets ?? [], code },
			{ probed: [port], launchctl: [], pid, targets: [], code: 0 },
		);
	});
}

/** An active bridge that does not answer is bad, `--fix` starts that slot's job only, and nothing else. */
async function fixStartsSlotB(modules: Modules, install: Install): Promise<void> {
	await withInstall(modules, install, async (system, _probed, ctx) => {
		const before = await modules.doctor.collect(system.deps, ctx);
		strictEqual(before.ok, false);
		strictEqual(item(before, "bridge.port").status, "bad");
		deepStrictEqual(modules.doctor.fixTargets(before), ["bridge"]);
		await modules.doctor.doctorCommand(["--fix"], system.deps, ctx);
		deepStrictEqual(mutating(system), [`kickstart -k gui/501/${BRIDGE_B}`]);
	});
}

const SLOT_B: Install = { slots: { b: "active" }, loaded: { [BRIDGE_B]: 2 } };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "bug-735-a-healthy-bridge-in-slot-b-is-reported-healthy-on-the-slot-b-port", run: (modules) => withInstall(modules, SLOT_B, async (system, probed, ctx) => {
		const report = await modules.doctor.collect(system.deps, ctx);
		deepStrictEqual(probed, [PORT_B]);
		deepStrictEqual(item(report, "bridge.port"), open(PORT_B));
		deepStrictEqual(item(report, "launchd.bridge"), { status: "ok", detail: "pid 2" });
		strictEqual(report.ok, true);
		deepStrictEqual(modules.doctor.fixTargets(report), []);
	}) },
	{ name: "bug-735-fix-does-not-restart-the-healthy-bridge-of-slot-b", run: (modules) => fixLeavesTheBridge(modules, SLOT_B, BRIDGE_B, PORT_B) },
	{ name: "bug-735-a-healthy-bridge-in-slot-a-is-still-checked-on-the-slot-a-port", run: (modules) =>
		fixLeavesTheBridge(modules, { slots: { a: "active" }, loaded: { [BRIDGE_A]: 2 } }, BRIDGE_A, PORT_A) },
	{ name: "bug-735-without-a-slot-record-the-configured-bridge-port-is-checked", run: (modules) =>
		fixLeavesTheBridge(modules, { slots: null, loaded: { [BRIDGE_A]: 2 } }, BRIDGE_A, PORT_A) },
	{ name: "bug-735-a-stopped-bridge-in-slot-b-is-found-and-slot-b-is-started", run: (modules) =>
		fixStartsSlotB(modules, { slots: { b: "active" }, loaded: { [BRIDGE_B]: null } }) },
	{ name: "bug-735-a-slot-b-bridge-that-runs-but-does-not-listen-is-found-and-slot-b-is-started", run: (modules) =>
		fixStartsSlotB(modules, { slots: { b: "active" }, loaded: { [BRIDGE_B]: 2 }, deaf: { [BRIDGE_B]: 2 } }) },
	{ name: "bug-735-after-fix-restarted-slot-b-the-report-is-healthy", run: (modules) =>
		withInstall(modules, { slots: { b: "active" }, loaded: { [BRIDGE_B]: null } }, async (system, _probed, ctx) => {
			const code = await modules.doctor.doctorCommand(["--fix", "--json"], system.deps, ctx);
			const report = JSON.parse(system.fake.stdout) as DoctorModule.DoctorReport;
			deepStrictEqual(item(report, "bridge.port"), open(PORT_B));
			strictEqual(code, 0);
		}) },
	{ name: "bug-735-a-draining-slot-a-that-still-listens-does-not-hide-a-dead-active-slot-b", run: (modules) =>
		withInstall(modules, { slots: { a: "draining", b: "active" }, loaded: { [BRIDGE_A]: 2, [BRIDGE_B]: null } }, async (system, _probed, ctx) => {
			deepStrictEqual(item(await modules.doctor.collect(system.deps, ctx), "bridge.port"), closed(PORT_B));
		}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [{ file: "src/cli/doctor.ts", anchor: "const bridgePort =", lines: 1 }];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	doctor: await import(join(src, "cli", "doctor.ts")) as Modules["doctor"],
	launchd: await import(join(src, "cli", "launchd.ts")) as Modules["launchd"],
});

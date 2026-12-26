import { agentSpec, type LaunchdContext, slotBridgeSpec } from "../cli/launchd.ts";
import { engineFolderName } from "../runtime/engine-link.ts";
import { createSnapshot } from "../runtime/generations.ts";
import { slotSuffix } from "../runtime/paths.ts";
import { activeRecord, readRegistry, type SlotRecord, writeRegistry } from "../runtime/slots.ts";
import { installedVersion } from "../update/helper.ts";
import { type ServiceSpec, serviceSpec } from "./core.ts";

/**
 * Improvement 700: what a home without saved services starts. The bridge is runtime slot `a` and runs from its own copy of the
 * package from the first start. A Mac install starts its first bridge from the installed package; on Windows the first update
 * would then write over files a running program holds. A home that has a slot record already starts the active one.
 */
export function firstServices(ctx: LaunchdContext, config: Readonly<Record<string, string>>, base: Readonly<Record<string, string | undefined>>,
	now: Date = new Date(), platform: string = process.platform): ServiceSpec[] {
	const record = activeBridge(ctx, now, platform);
	return [
		serviceSpec(`bridge${slotSuffix(record.slot)}`, slotBridgeSpec(ctx, record, config), ctx.bunPath, config, base, platform),
		serviceSpec("gateway", agentSpec(ctx, "gateway", config), ctx.bunPath, config, base, platform),
	];
}

function activeBridge(ctx: LaunchdContext, now: Date, platform: string): SlotRecord {
	const { paths } = ctx;
	const registry = readRegistry(paths.slotsFile);
	if (registry !== null) return activeRecord(registry);
	const version = installedVersion(ctx.packageRoot) ?? "unknown";
	const first: SlotRecord = { slot: "a", state: "active", port: paths.ports.bridge, version, snapshot: createSnapshot(ctx.packageRoot, paths.generations, version, platform).dir,
		engine: engineFolderName(paths.omoCurrent, platform), since: now.toISOString() };
	writeRegistry(paths.slotsFile, { schema: 1, slots: [first] });
	return first;
}

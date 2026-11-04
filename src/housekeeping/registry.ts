import { agentTrash } from "./collectors/agent-trash.ts";
import { dbBackup } from "./collectors/db-backup.ts";
import { omoVersion } from "./collectors/omo-version.ts";
import { rpcDaemon } from "./collectors/rpc-daemon.ts";
import type { GcCollector, GcContext } from "./collectors/shared.ts";
import { tempDir } from "./collectors/temp-dir.ts";
import { updateFile } from "./collectors/update-file.ts";
import type { BoundCollector, Collector } from "./types.ts";

export function bind<D>(collector: Collector<D>, deps: D): BoundCollector {
	return {
		name: collector.name,
		role: collector.role,
		triggers: collector.triggers,
		confirmation: collector.confirmation,
		reversibility: collector.reversibility,
		find: () => collector.find(deps),
		judge: (c) => collector.judge(c, deps),
		act: (c) => collector.act(c, deps),
	};
}

/** The six kinds of improvement 66, in the order the old /api/gc report lists them (src/gc.ts runs these too). */
export const GC_COLLECTORS: readonly GcCollector[] = [dbBackup, agentTrash, omoVersion, updateFile, tempDir, rpcDaemon];

export interface RegistryDeps { readonly gc: GcContext }

/** Every registered collector, in report order. Adding a target = one collector file + one line here. */
export function registry(deps: RegistryDeps): BoundCollector[] {
	return [...GC_COLLECTORS.map((c) => bind(c, deps.gc))];
}

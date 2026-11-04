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

/** Every registered collector, in report order. Adding a target = one collector file + one line here. */
export function registry(): BoundCollector[] {
	return [];
}

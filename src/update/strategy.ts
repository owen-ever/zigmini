/**
 * How the helper brings the new version up (plan Todo 23). This release has one strategy, `restartAll`: restart the
 * bridge and the gateway, so a running turn is cut. Improvement 77 (zero downtime) plugs in here later as a
 * `generationHandoff` strategy (.omo/plans/gateway-zero-downtime-upgrade.md 6.6) without changing the helper.
 */

export type RestartTarget = "bridge" | "gateway";

export interface StrategyContext {
	/** Restarts one launchd agent; resolves to an error text, or null on success. */
	readonly restart: (target: RestartTarget) => Promise<string | null>;
	readonly log: (line: string) => void;
}

export interface UpdateStrategy {
	readonly name: string;
	/** Resolves to an error text, or null once the new version was asked to start. */
	run(ctx: StrategyContext): Promise<string | null>;
}

export const restartAll: UpdateStrategy = {
	name: "restartAll",
	async run(ctx) {
		for (const target of ["bridge", "gateway"] as const) {
			const error = await ctx.restart(target);
			if (error !== null) return `${target} 재시작 실패: ${error}`;
			ctx.log(`재시작함: ${target}`);
		}
		return null;
	},
};

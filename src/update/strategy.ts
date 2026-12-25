import { readFileSync } from "node:fs";
import { join } from "node:path";
import { say, type Text } from "../server-text.ts";
import type { UpdateRequest } from "./state.ts";

/**
 * How the helper brings the new version up (plan Todo 23). `restartAll` restarts the bridge and the gateway, so a
 * running turn is cut. Improvement 77 adds `generationHandoff` (.omo/plans/gateway-zero-downtime-upgrade.md 0.3): the
 * NEW package's `zigmini _update-handoff` starts a second bridge+OMO generation, restarts only the gateway, promotes the
 * new generation and drains the old one, so turns are not cut. The helper runs it when the installed package lists the
 * strategy in package.json `zigmini.updateStrategies`; the strategy code is therefore always the new version's.
 */

export type RestartTarget = "bridge" | "gateway";

const RESTART_FAILED: Text = { en: "Restarting {target} failed: {error}", ko: "{target} 재시작 실패: {error}" };
const NO_REQUEST: Text = { en: "There is no update request", ko: "업데이트 요청이 없습니다" };
const HANDOFF_FAILED_TEXT: Text = { en: "Generation handoff failed", ko: "세대 전환 실패" };
const HANDOFF_UNREADABLE: Text = { en: "Generation handoff failed (could not read the result)", ko: "세대 전환 실패(결과를 읽지 못함)" };
const HANDOFF_NO_RESULT: Text = { en: "The generation handoff command ended without a result (exit code {code})", ko: "세대 전환 명령이 결과 없이 끝났습니다(종료 코드 {code})" };

export interface StrategyContext {
	/** Restarts one launchd agent; resolves to an error text, or null on success. */
	readonly restart: (target: RestartTarget) => Promise<string | null>;
	readonly log: (line: string) => void;
	/** Says that the update still goes on: without news for 20 minutes it counts as dead (state.ts updateRunning). */
	readonly alive: () => void;
	readonly request?: UpdateRequest;
}

/** A failure that left the running gateway alone: the helper reinstalls the old package without a stop or a DB restore. */
export interface UntouchedFailure {
	readonly untouched: true;
	/** The bridge was stopped to put the engine's shared store back (engine-store.ts). */
	readonly bridgeStopped?: true;
	readonly message: string;
}

/**
 * Bug 704: a failure after the new gateway served conversations, so the way back must keep its records. With `engineKept` the old
 * engine still runs with its work, and only the gateway and the package go back to the old version.
 */
export interface ServedFailure {
	readonly served: true;
	readonly engineKept: boolean;
	readonly message: string;
}

export interface UpdateStrategy {
	readonly name: string;
	/** Resolves to an error text, or null once the new version was asked to start. */
	run(ctx: StrategyContext): Promise<string | UntouchedFailure | ServedFailure | null>;
	/** Work that continues after the update result is recorded (the old generation's drain); the helper waits for it. */
	settle?(): Promise<void>;
}

export const restartAll: UpdateStrategy = {
	name: "restartAll",
	async run(ctx) {
		for (const target of ["bridge", "gateway"] as const) {
			const error = await ctx.restart(target);
			if (error !== null) return say(RESTART_FAILED, { target, error });
			ctx.log(`재시작함: ${target}`);
		}
		return null;
	},
};

export const HANDOFF_STRATEGY = "generationHandoff";
export const HANDOFF_COMMAND = "_update-handoff";
export const HANDOFF_PROMOTED = "ZGW_HANDOFF PROMOTED";
/** Bug 704: main's check is still going on. */
export const HANDOFF_WAITING = "ZGW_HANDOFF WAITING";
export const HANDOFF_FAILED = "ZGW_HANDOFF FAILED ";

export function packageStrategies(packageRoot: string): readonly string[] {
	try {
		const pkg = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8")) as { zigmini?: { updateStrategies?: unknown } };
		const list = pkg.zigmini?.updateStrategies;
		return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : [];
	} catch {
		return [];
	}
}

export interface HandoffProcess {
	readonly lines: AsyncIterable<string>;
	readonly exited: Promise<number>;
}

export function externalHandoff(spawn: (requestId: string) => HandoffProcess): UpdateStrategy {
	let child: HandoffProcess | null = null;
	return {
		name: HANDOFF_STRATEGY,
		async run(ctx) {
			if (!ctx.request) return say(NO_REQUEST);
			const proc = spawn(ctx.request.id);
			child = proc;
			for await (const line of proc.lines) {
				ctx.log(`handoff: ${line}`);
				if (line === HANDOFF_PROMOTED) return null;
				if (line === HANDOFF_WAITING) ctx.alive();
				if (line.startsWith(HANDOFF_FAILED)) {
					try {
						const failure = JSON.parse(line.slice(HANDOFF_FAILED.length)) as { untouched?: unknown; served?: unknown; engineKept?: unknown; message?: unknown; bridgeStopped?: unknown };
						const message = typeof failure.message === "string" ? failure.message : say(HANDOFF_FAILED_TEXT);
						if (failure.untouched === true) return { untouched: true, message, ...(failure.bridgeStopped === true ? { bridgeStopped: true } : {}) };
						return failure.served === true ? { served: true, engineKept: failure.engineKept === true, message } : message;
					} catch {
						return say(HANDOFF_UNREADABLE);
					}
				}
			}
			return say(HANDOFF_NO_RESULT, { code: await proc.exited });
		},
		async settle() {
			if (child !== null) await child.exited;
		},
	};
}

export function chooseStrategy(packageRoot: string, handoff: () => UpdateStrategy): UpdateStrategy {
	let chosen: UpdateStrategy | null = null;
	return {
		get name() {
			return chosen?.name ?? "auto";
		},
		run(ctx) {
			chosen = packageStrategies(packageRoot).includes(HANDOFF_STRATEGY) ? handoff() : restartAll;
			ctx.log(`전략: ${chosen.name}`);
			return chosen.run(ctx);
		},
		async settle() {
			await chosen?.settle?.();
		},
	};
}

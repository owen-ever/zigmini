import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 448: the run-resume-repeat patch, OMO side (the engine side is run-resume-repeat). A paused child that is released but starts
// its turn only after a compaction answers without a turn id. The parent took that for a hold of the user and kept the child
// paused. It is a release: the child's turn is tracked from the answer on, so its end reaches the parent. A child held by
// somebody else says so. The guards run the real pause port, both runners' pause controls and the run controller.
const NAME = "run-resume-repeat";
const PATCH = patchFile("omo", NAME);
const SRC = "packages/senpi-task/src";
const FILES = { port: "pause/native-child-pause.ts", rpc: "runners/rpc/native-run-pause.ts", claim: "runners/rpc/turn-claim.ts", local: "runners/in-process/native-run-pause.ts",
	controller: "pause/run-controller.ts", registry: "pause/registry.ts", barrier: "pause/admission-barrier.ts" } as const;

type Fn = (...args: unknown[]) => unknown;
type Answer = { readonly otherHoldLive?: boolean; readonly turnId?: string; readonly outcome?: Promise<unknown> };
interface Claims { claim(): () => unknown; consume(): boolean }
export interface Modules {
	readonly at: (file: keyof typeof FILES, name: string) => unknown;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const modules = await importPlaced(source, Object.values(FILES).map((file) => `${SRC}/${file}`));
	return {
		targets: source.targets,
		at(file, name) {
			const value = modules[`${SRC}/${FILES[file]}`]?.[name];
			if (value === undefined) throw new Error(`engine_source_export_missing:${name}`);
			return value;
		},
	};
}

const REQUEST = { parentSessionId: "parent", parentPauseSeq: 3, resumeId: "resume-1", childSeqCutoff: 1, runRef: { kind: "task", id: "st_child" } };
const resumeTurn = async (m: Modules, runPause: unknown): Promise<Answer> =>
	await (m.at("port", "nativeChildPausePort") as { resumeTurn: Fn }).resumeTurn({ task_id: "st_child", runPause }, REQUEST) as Answer;

/** A child on a host whose engine gives `receipt`. `startsFirst`: the turn's agent_start is read together with the answer. */
async function onHost(m: Modules, receipt: object, startsFirst = false) {
	const claims = (m.at("claim", "createTurnClaim") as Fn)() as Claims;
	let begun = 0;
	const answer = await resumeTurn(m, (m.at("rpc", "createRpcRunPause") as Fn)({
		taskId: "st_child", claimNextTurn: claims.claim, beginTurn: () => { begun++; }, currentOutcome: async () => `outcome after ${begun} begun`,
		control: () => ({ resumeForRun: async () => { if (startsFirst) claims.consume(); return receipt; } }),
	}));
	return { held: answer.otherHoldLive === true, turnId: answer.turnId, outcome: await answer.outcome, begun, claimLeft: claims.consume() };
}
/** The same for a child in the parent's own process. */
async function inProcess(m: Modules, receipt: object) {
	let cancelled = false;
	const session = { pauseForRun: async () => ({ childSeq: 1 }), resumeForRun: async () => receipt, holdInput: () => ({ kind: "held" }), pauseView: { pauseSeq: 1, records: [] } };
	const answer = await resumeTurn(m, (m.at("local", "createInProcessRunPause") as Fn)(session, () => ({ outcome: Promise.resolve("its outcome"), cancel: () => { cancelled = true; } })));
	return { held: answer.otherHoldLive === true, turnId: answer.turnId, outcome: await answer.outcome, cancelled };
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a child on a host that starts its turn later is released, and its turn is tracked from the answer on", async run(m) {
		deepStrictEqual(await onHost(m, { released: true, otherHoldLive: false }), { held: false, turnId: undefined, outcome: "outcome after 1 begun", begun: 1, claimLeft: false });
	} },
	{ name: "a turn that started before the answer was read is not begun a second time", async run(m) {
		deepStrictEqual(await onHost(m, { released: true, otherHoldLive: false }, true), { held: false, turnId: undefined, outcome: "outcome after 0 begun", begun: 0, claimLeft: false });
	} },
	{ name: "a child in the parent's process that starts its turn later is released", async run(m) {
		deepStrictEqual(await inProcess(m, { released: true, otherHoldLive: false }), { held: false, turnId: undefined, outcome: "its outcome", cancelled: false });
	} },
	{ name: "a retry that fails keeps the reason the child was lost for", async run(m) {
		const dir = mkdtempSync(join(tmpdir(), "zgw-run-resume-"));
		try {
			const make = (file: "controller" | "registry" | "barrier", name: string, ...args: unknown[]) => new (m.at(file, name) as new (...args: unknown[]) => object)(...args);
			const registry = make("registry", "PauseRegistry", dir, make("barrier", "AdmissionBarrier")) as { require(parent: string): { participants: Record<string, { state: string; lostReason?: string }> } };
			const participant = { key: "a", kind: "task", taskId: "a", runEpoch: 0, runRef: { kind: "task", id: "a" }, state: "pending", at: new Date(0).toISOString(),
				admission: { model: "test/model", laneKey: "test/model", sequence: 1, phase: "parked" } };
			const failures = ["the host is gone", "not_held"];
			const nothing = async () => {};
			const controller = make("controller", "RunPauseController", registry, {
				snapshot: () => [participant], quiesce: nothing, addFences: nothing, pause: async () => ({ kind: "held", childSeq: 8 }), dispatchGuidance: nothing,
				resume: async () => { throw new Error(failures.shift()); }, install: nothing, acknowledgeInstalled: nothing, cancel: nothing,
			}) as { pause: Fn; resume: Fn; released: Fn; retryLost: Fn };
			await controller.pause("root", 1);
			await controller.resume("root", 1, "resume-1");
			strictEqual(controller.released("root", 1, "resume-1"), true);
			await controller.retryLost("root", 1);
			deepStrictEqual(failures, [], "the lost child was tried again");
			const { state, lostReason } = registry.require("root").participants.a!;
			deepStrictEqual([state, lostReason], ["lost", "resume failed: the host is gone"]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a child somebody else holds stays held", async run(m) {
		deepStrictEqual(await onHost(m, { released: true, otherHoldLive: true }), { held: true, turnId: undefined, outcome: undefined, begun: 0, claimLeft: false });
		deepStrictEqual(await inProcess(m, { released: true, otherHoldLive: true }), { held: true, turnId: undefined, outcome: undefined, cancelled: true });
	} },
	{ name: "a child that starts its turn at once answers with it", async run(m) {
		deepStrictEqual(await onHost(m, { released: true, otherHoldLive: false, turnId: "7" }, true), { held: false, turnId: "7", outcome: "outcome after 0 begun", begun: 0, claimLeft: false });
		deepStrictEqual(await inProcess(m, { released: true, otherHoldLive: false, turnId: "7" }), { held: false, turnId: "7", outcome: "its outcome", cancelled: false });
	} },
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes only the pause code of the task package", run: ({ targets }) => deepStrictEqual([...targets].sort(),
		["manager/run-pause.ts", "pause/native-child-pause.ts", "pause/ports.ts", "pause/run-controller.ts", "runners/in-process/native-run-pause.ts", "runners/rpc-host/handle.ts",
			"runners/rpc/handle.ts", "runners/rpc/native-run-pause.ts", "runners/rpc/turn-claim.ts"].map((file) => `${SRC}/${file}`)) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+        lostReason: participant.lostReason ?? reason,", lines: 1 },
	{ file: PATCH, anchor: "+        if (result.otherHoldLive) {", lines: 1 },
	{ file: PATCH, anchor: "+        if (receipt.otherHoldLive === true) {", lines: 1 },
	{ file: PATCH, anchor: "+        if (receipt.turnId === undefined && releaseClaim()) input.beginTurn()", lines: 1 },
	{ file: PATCH, anchor: "+        if (claimed !== claim) return false", lines: 3 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "last-reason", pattern: /participant\.lostReason \?\? reason/g, replace: () => "reason" },
	{ name: "hold-ignored", pattern: /if \((?:result\.otherHoldLive|receipt\.otherHoldLive === true)\)/g, replace: () => "if (false)" },
	{ name: "begun-twice", pattern: /receipt\.turnId === undefined && releaseClaim\(\)/g, replace: () => "receipt.turnId === undefined" },
	{ name: "never-begun", pattern: /input\.beginTurn\(\)/g, replace: () => "undefined" },
	{ name: "claim-always-live", pattern: /if \(claimed !== claim\) return false/g, replace: () => "" },
	{ name: "claim-left", pattern: /claimed = undefined/g, replace: () => "" },
	{ name: "claim-unsaid", pattern: /return true/g, replace: () => "return false" },
];

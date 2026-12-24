import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import {
	load as loadSession, OPENED, onEndpoint, openSession, sessionFile, within,
	type Endpoint, type Modules, type Session,
} from "./restart-contract.guards.ts";

// Bug 721: the person-stop-kept patch. A parent's run Resume released the person's Stop of its child too when the Stop was older than
// the parent's pause, and the child went on by itself. The guards run the real child session: its Stop, the parent's pause and Resume.
// The parent's side of the answer (otherHoldLive becomes held_by_user, and no turn starts) is held by omo-run-resume-repeat.
const NAME = "person-stop-kept";
const PATCH = patchFile("senpi", NAME);
const RUN = { kind: "task", id: "st_person_stop" } as const;
const ROOT_SESSION = "parent";
type Owner = { readonly parentSessionId: string; readonly parentPauseSeq: number; readonly runRef: typeof RUN };
type Release = { readonly released: false; readonly reason: string } |
	{ readonly released: true; readonly otherHoldLive: boolean; readonly turnId?: string };
interface RunSession extends Session {
	readonly sessionId: string;
	readonly pauseView: { readonly pauseSeq: number };
	stop(): Promise<void>;
	pauseForRun(owner: Owner): Promise<{ readonly childSeq: number } | { readonly refused: string }>;
	resumeForRun(request: { readonly parentSessionId: string; readonly parentPauseSeq: number; readonly childSeqCutoff: number }): Promise<Release>;
	requestStepHandoff(): void;
}

/**
 * The session with every Senpi source patch, because the update case needs update-background, which comes later in the series.
 * `without` is the engine up to the patch before this one.
 */
export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	if (options.without === true) return loadSession(src, root, { patch: NAME, without: true });
	const series = JSON.parse(readFileSync(join(root, "host/omo-check/source/series.json"), "utf8")) as {
		readonly patches: readonly { readonly repo: string; readonly name: string }[];
	};
	const last = series.patches.filter(({ repo }) => repo === "senpi").at(-1);
	ok(last, "the pinned engine has a Senpi patch series");
	return loadSession(src, root, { patch: last.name });
}

async function child(m: Modules, endpoint: Endpoint, parentSessionId = ROOT_SESSION) {
	const path = sessionFile(m, endpoint, {
		spawnedBy: { parentSessionId, rootSessionId: parentSessionId, taskId: RUN.id },
	});
	const opened = await openSession(m, endpoint, path, OPENED);
	const session = opened.session as RunSession;
	return { ...opened, session };
}

async function pauseChild(session: RunSession, owner: Owner) {
	const paused = await within("the child acknowledges its parent's pause", session.pauseForRun(owner));
	ok("childSeq" in paused, "the child accepted its own parent's pause");
	strictEqual(session.holds.some(({ kind }) => kind === "inherited_hold"), true);
	return { parentSessionId: owner.parentSessionId, parentPauseSeq: owner.parentPauseSeq, childSeqCutoff: paused.childSeq };
}

const owner = (parentSessionId = ROOT_SESSION, parentPauseSeq = 1): Owner => ({ parentSessionId, parentPauseSeq, runRef: RUN });
const directStops = (session: Session) => session.holds.filter(({ key }) => key.startsWith("session_hold:")).map(({ key }) => key);

async function stoppedBeforeParentPause(m: Modules, endpoint: Endpoint, updating: boolean) {
	const parentPath = sessionFile(m, endpoint, {});
	const oldParent = await openSession(m, endpoint, parentPath, OPENED);
	const parent = oldParent.session as RunSession;
	const c = await child(m, endpoint, parent.sessionId);
	await within("the operator Stops the child", c.session.stop());
	const stops = directStops(c.session);
	strictEqual(stops.length, 1, "the child's Stop was recorded before the parent's pause");
	const grandparent = owner("grandparent");
	const parentRelease = updating ? undefined : await pauseChild(parent, grandparent);
	if (updating) parent.requestStepHandoff();
	const request = await pauseChild(c.session, owner(parent.sessionId, parent.pauseView.pauseSeq));
	if (updating) {
		ok(oldParent.held().includes("host-drain"), "the update parked the parent under the drain hold");
		// Reopen the persisted image of the drained parent. Leave the child's existing session bound.
		const successor = join(endpoint.dir, "successor.jsonl");
		copyFileSync(parentPath, successor);
		const reopened = await openSession(m, endpoint, successor, { ...OPENED, continued: true });
		strictEqual(reopened.held().includes("host-drain"), false, "the successor released the parent's drain hold");
	} else if (parentRelease) {
		const resumed = await within("the parent's own run Resume", parent.resumeForRun(parentRelease));
		strictEqual(resumed.released, true);
	}
	await assertParentReleaseKeepsStop(c, request, stops);
}

async function assertParentReleaseKeepsStop(
	c: Awaited<ReturnType<typeof child>>,
	request: Awaited<ReturnType<typeof pauseChild>>,
	stops: readonly string[],
) {
	const before = c.requests().length;
	const receipt = await within("the child's run Resume receipt", c.session.resumeForRun(request));
	await within("any resumed child turn settles", c.session.waitForIdle());
	deepStrictEqual({
		released: receipt.released,
		otherHoldLive: receipt.released && receipt.otherHoldLive,
		directStops: directStops(c.session),
		inherited: c.session.holds.some(({ kind }) => kind === "inherited_hold"),
		childModelRequests: c.requests().length - before,
	}, { released: true, otherHoldLive: true, directStops: stops, inherited: false, childModelRequests: 0 });
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "the person's Stop survives a plain parent run Resume", run: onEndpoint((m, t) => stoppedBeforeParentPause(m, t, false)) },
];

/**
 * A paused child that an update parks under its drain hold (update-background) while the parent resumes it on the old host. The parent's
 * Resume lifts that hold only when no person's Stop holds the child; with a Stop the drain hold stays too, as the run-resume-repeat
 * guards keep it for a stopped child.
 */
async function drainedChild(m: Modules, endpoint: Endpoint, stopped: boolean) {
	const c = await child(m, endpoint);
	if (stopped) await within("the operator Stops the child", c.session.stop());
	const stops = directStops(c.session);
	const request = await pauseChild(c.session, owner());
	c.session.requestStepHandoff();
	ok(c.held().includes("host-drain"), "the update parked the child under the drain hold");
	const before = c.requests().length;
	const receipt = await within("the child's run Resume receipt", c.session.resumeForRun(request));
	const drainHeld = c.held().includes("host-drain");
	await within("any resumed child turn settles", c.session.waitForIdle());
	deepStrictEqual({
		released: receipt.released,
		otherHoldLive: receipt.released && receipt.otherHoldLive,
		directStops: directStops(c.session),
		drainHeld,
		// Only a stopped child must not run; a freed one may start its resume turn.
		stoppedChildRan: stopped && c.requests().length > before,
	// The handoff keeps a hold of its own until the next host takes the child, so the answer is held in both cases; what the Stop
	// decides is whether the parent may lift the drain hold before that answer.
	}, { released: true, otherHoldLive: true, directStops: stops, drainHeld: stopped, stoppedChildRan: false });
}

/** Not among PATCH_GUARDS: the engine without the patch is older than update-background and has no step handoff. */
const UPDATE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "the person's Stop survives a parent run Resume after update handoff", run: onEndpoint((m, t) => stoppedBeforeParentPause(m, t, true)) },
	{ name: "the parent's Resume lifts the drain hold of a child an update parked, and the handoff still holds it", run: onEndpoint((m, t) => drainedChild(m, t, false)) },
	{ name: "the person's Stop of a child an update parked keeps the Stop and the drain hold", run: onEndpoint((m, t) => drainedChild(m, t, true)) },
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "the parent's own hold is released and the child runs", run: onEndpoint(async (m, t) => {
		const c = await child(m, t);
		const request = await pauseChild(c.session, owner());
		const receipt = await within("the child answers the parent's Resume", c.session.resumeForRun(request));
		await c.turn();
		deepStrictEqual([receipt.released, c.held(), c.requests().length], [true, [], 1]);
	}) },
	...(["Resume", "new message"] as const).map((action): Guard<Modules> => ({
		name: `the person's ${action} releases a surviving Stop`,
		run: onEndpoint(async (m, t) => {
			const c = await child(m, t);
			const request = await pauseChild(c.session, owner());
			// A Stop newer than the cutoff already survives on the broken engine.
			await within("a newer Stop is recorded", c.session.stop());
			await assertParentReleaseKeepsStop(c, request, directStops(c.session));
			await within("the person's turn settles", action === "Resume" ? c.session.resumeSession() : c.session.prompt("fixture input"));
			await c.turn();
			deepStrictEqual([c.held(), c.requests().length], [[], 1]);
		}),
	})),
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...UPDATE_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = BEHAVIOR_GUARDS;

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+\t\tthis.ledger.release([INHERITED_KEY], \"run_resume\");", lines: 1 },
	{ file: PATCH, anchor: "+\t\treturn { released: true, otherHoldLive:", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "stops-released", pattern: /release\(\[INHERITED_KEY\]/g,
		replace: () => 'release([INHERITED_KEY, ...this.ledger.holds.filter((hold) => hold.kind === "session_hold").map((hold) => hold.key)]' },
	{ name: "own-hold-kept", pattern: /release\(\[INHERITED_KEY\]/g, replace: () => "release([]" },
	{ name: "stop-unsaid", pattern: /otherHoldLive: this\.ledger\.holds\.some\([^}]*\)/g, replace: () => "otherHoldLive: false" },
	{ name: "any-hold-said", pattern: /hold\.kind === "session_hold"/g, replace: () => "true" },
	{ name: "other-kind-said", pattern: /hold\.kind === "session_hold"/g, replace: () => 'hold.kind === "inherited_hold"' },
];

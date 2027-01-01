import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as MoveModule from "../../src/omo/main-move.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 704 guard tests: an update moves main to the new engine first and checks it there without a model call of its own.

export interface Modules { readonly move: typeof MoveModule }

const MODEL = { provider: "p", id: "m" };

async function flush(): Promise<void> {
	for (let i = 0; i < 8; i++) await new Promise((resolve) => setImmediate(resolve));
}

function rig(m: Modules, states: Record<string, MoveModule.MainState>, over: Partial<MoveModule.MainMoveDeps> = {}) {
	const calls: string[] = [];
	let left = false;
	const mover = new m.move.MainMover({
		onActive: (id) => id !== "old", supported: () => true,
		handOff: async (id) => { calls.push(`handoff ${id}`); left = true; },
		open: async () => { calls.push("open"); return left ? "new" : "old"; },
		state: async (id) => { calls.push(`state ${id}`); return states[id]!; },
		worksBack: () => true,
		...over,
	});
	return { mover, calls };
}

const IDLE = { sessionId: "d", model: MODEL, isStreaming: false };
const answer = (sessionId: string, stopReason: string, role = "assistant") => ({ type: "message_end", sessionId, message: { role, stopReason } });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "704 an idle main is opened on the new engine after the old one released it, and its state alone is the check", run: async (m) => {
		const { mover, calls } = rig(m, { old: IDLE, new: IDLE });
		deepStrictEqual(mover.poll(), { state: "moving" });
		await flush();
		deepStrictEqual(calls, ["open", "state old", "handoff old"]);
		mover.event({ type: "session_closed", sessionId: "other" });
		mover.event({ type: "agent_settled", sessionId: "old" });
		await flush();
		deepStrictEqual(calls.length, 3, "only the release of main itself opens it again");
		deepStrictEqual(mover.poll(), { state: "moving" });
		mover.event({ type: "session_closed", sessionId: "old" });
		await flush();
		deepStrictEqual(calls, ["open", "state old", "handoff old", "open", "state new"]);
		deepStrictEqual(mover.poll(), { state: "moved" });
		deepStrictEqual(mover.poll(), { state: "moving" }, "the next question starts a new move");
		await flush();
		deepStrictEqual([mover.poll(), calls.slice(5)], [{ state: "moved" }, ["open", "state new"]], "main is on the new engine already");
		const parked = rig(m, { old: IDLE, new: IDLE });
		parked.mover.poll();
		await flush();
		parked.mover.event({ type: "session_parked", sessionId: "old" });
		await flush();
		deepStrictEqual(parked.mover.poll(), { state: "moved" });
	} },
	{ name: "704 a main in the middle of a turn has moved when the model answered it on the new engine", run: async (m) => {
		const running = { old: { ...IDLE, isStreaming: true }, new: { ...IDLE, isStreaming: true } };
		const begin = async () => {
			const r = rig(m, running);
			r.mover.poll();
			await flush();
			r.mover.event({ type: "session_closed", sessionId: "old" });
			await flush();
			deepStrictEqual(r.mover.poll(), { state: "moving" });
			return r.mover;
		};
		const good = await begin();
		for (const event of [answer("new", "error"), answer("new", "aborted"), answer("new", "stop", "user"), answer("work", "stop"), { type: "message_end", sessionId: 7, message: { role: "assistant" } }]) good.event(event as never);
		await flush();
		deepStrictEqual(good.poll(), { state: "moving" });
		good.event(answer("new", "toolUse"));
		await flush();
		deepStrictEqual(good.poll(), { state: "moved" });
		const bad = await begin();
		bad.event(answer("new", "error"));
		bad.event({ type: "agent_settled", sessionId: "new" });
		await flush();
		deepStrictEqual(bad.poll(), { state: "failed", reason: "main_turn_failed" });
	} },
	{ name: "704 a release and an answer that come while the move still asks the engines count, too", run: async (m) => {
		const running = { ...IDLE, isStreaming: true };
		let left = false;
		const r: ReturnType<typeof rig> = rig(m, {}, {
			open: async () => left ? "new" : "old",
			handOff: async () => { left = true; r.mover.event({ type: "session_closed", sessionId: "old" }); },
			state: async (id) => { if (id === "new") r.mover.event(answer("new", "toolUse")); return running; },
		});
		r.mover.poll();
		await flush();
		deepStrictEqual(r.mover.poll(), { state: "moved" });
	} },
	{ name: "704 what main answered before its move does not count for the new engine, also when both engines give main the same id", run: async (m) => {
		for (const last of ["toolUse", "settled"]) {
			let left = false;
			const { mover } = rig(m, { "rpc-2": { ...IDLE, isStreaming: true } }, { onActive: () => left, handOff: async () => {}, open: async () => "rpc-2" });
			mover.poll();
			await flush();
			mover.event(last === "settled" ? { type: "agent_settled", sessionId: "rpc-2" } : answer("rpc-2", last));
			left = true;
			mover.event({ type: "session_closed", sessionId: "rpc-2" });
			await flush();
			deepStrictEqual(mover.poll(), { state: "moving" }, last);
			mover.event(answer("rpc-2", "stop"));
			await flush();
			deepStrictEqual(mover.poll(), { state: "moved" }, last);
		}
	} },
	{ name: "704 main with another session, another model, no model or a failed open is a failed check", run: async (m) => {
		const check = async (state: MoveModule.MainState, over: Partial<MoveModule.MainMoveDeps> = {}) => {
			const { mover } = rig(m, { old: IDLE, new: state }, over);
			mover.poll();
			await flush();
			mover.event({ type: "session_closed", sessionId: "old" });
			await flush();
			return mover.poll();
		};
		deepStrictEqual(await check({ ...IDLE, sessionId: "e" }), { state: "failed", reason: "main_session_changed" });
		deepStrictEqual(await check({ ...IDLE, model: { ...MODEL, id: "n" } }), { state: "failed", reason: "main_model_changed" });
		deepStrictEqual(await check({ ...IDLE, model: { ...MODEL, provider: "q" } }), { state: "failed", reason: "main_model_changed" });
		deepStrictEqual(await check({ ...IDLE, model: null }), { state: "failed", reason: "main_model_missing" });
		deepStrictEqual(await check(IDLE, { open: async () => { throw new Error("open_refused"); } }), { state: "failed", reason: "open_refused" });
		deepStrictEqual(await check(IDLE, { open: async () => null }), { state: "moved" }, "no conversation yet");
		const again = (second: string | null) => {
			let opens = 0;
			return async () => opens++ === 0 ? "old" : second;
		};
		deepStrictEqual(await check(IDLE, { open: again("old") }), { state: "failed", reason: "main_not_moved" }, "the old engine still holds main");
		deepStrictEqual(await check(IDLE, { open: again(null) }), { state: "failed", reason: "main_not_moved" });
	} },
	{ name: "704 the old engine is not told to drain before the works are open again, except after a failed check", run: async (m) => {
		// A draining engine refuses open_session: a work the restarted gateway had not opened yet could not even report (update of 2026-12-23 21:59).
		let back = false;
		const waits = { worksBack: () => back };
		for (const [over, state] of [[{ open: async () => "new" }, "moved"], [{ supported: () => false }, "unsupported"]] as const) {
			back = false;
			const { mover } = rig(m, { new: IDLE }, { ...waits, ...over });
			mover.poll();
			await flush();
			deepStrictEqual([mover.poll(), mover.poll()], [{ state: "moving" }, { state: "moving" }]);
			back = true;
			deepStrictEqual(mover.poll(), { state });
		}
		back = false;
		const failed = rig(m, { new: IDLE }, { ...waits, open: async () => { throw new Error("open_refused"); } });
		failed.mover.poll();
		await flush();
		deepStrictEqual(failed.mover.poll(), { state: "failed", reason: "open_refused" });
	} },
	{ name: "1017 a gateway that is not connected to the engines yet says so, and the move starts once it is", run: async (m) => {
		let supported: boolean | null = null;
		const { mover, calls } = rig(m, { old: IDLE, new: IDLE }, { supported: () => supported });
		for (let asked = 0; asked < 3; asked++) {
			deepStrictEqual(mover.poll(), { state: "moving", connecting: true });
			await flush();
		}
		deepStrictEqual(calls, [], "nothing is asked of an engine, so nothing can fail");
		supported = true;
		deepStrictEqual(mover.poll(), { state: "moving" });
		await flush();
		mover.event({ type: "session_closed", sessionId: "old" });
		await flush();
		deepStrictEqual([mover.poll(), calls], [{ state: "moved" }, ["open", "state old", "handoff old", "open", "state new"]]);
	} },
	{ name: "1017 a move that began and then lost the new engine has failed, as before", run: async (m) => {
		let supported: boolean | null = true;
		let left = false;
		const { mover } = rig(m, { old: IDLE }, { supported: () => supported, handOff: async () => { left = true; }, open: async () => {
			if (left) throw new Error("omo_not_ready");
			return "old";
		} });
		mover.poll();
		await flush();
		supported = null;
		deepStrictEqual(mover.poll(), { state: "moving" }, "the old engine still holds main");
		mover.event({ type: "session_closed", sessionId: "old" });
		await flush();
		deepStrictEqual([mover.poll(), mover.poll()], [{ state: "failed", reason: "omo_not_ready" }, { state: "moving", connecting: true }]);
	} },
	{ name: "704 an old engine without the step boundary moves nothing, and a main that is closed or already moved is only checked", run: async (m) => {
		const old = rig(m, { old: IDLE, new: IDLE }, { supported: () => false });
		old.mover.poll();
		await flush();
		deepStrictEqual([old.mover.poll(), old.calls], [{ state: "unsupported" }, []]);
		const there = rig(m, { new: { ...IDLE, sessionId: "e" } }, { open: async () => "new" });
		there.mover.poll();
		await flush();
		deepStrictEqual([there.mover.poll(), there.calls], [{ state: "moved" }, ["state new"]]);
		strictEqual(old.calls.length, 0);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/omo/main-move.ts", anchor: "const modelOf =", lines: 1 },
	{ file: "src/omo/main-move.ts", anchor: "\tpoll(): MainMove {" },
	{ file: "src/omo/main-move.ts", anchor: "\tevent(event: OmoEvent): void {" },
	{ file: "src/omo/main-move.ts", anchor: "\tprivate until(ok: () => boolean): Promise<void> {" },
	{ file: "src/omo/main-move.ts", anchor: "\tprivate async move(supported: boolean): Promise<MainMove> {" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({ move: await import(join(src, "omo", "main-move.ts")) as Modules["move"] });

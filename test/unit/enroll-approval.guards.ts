import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as ApprovalModule from "../../src/enroll-approval.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guards of the approval on the computer: a new phone waits until its request is allowed. The clock and the timer are the test's own.

export type Modules = typeof ApprovalModule;

const T0 = Date.parse("2026-12-26T09:00:00.000Z");
const LIMIT = 600_000;
const PHONE = { enrollmentId: "0123456789abcdef", name: "Pixel 9", model: "Pixel 9 Pro", replaces: null };

function world(m: Modules) {
	const state = { now: T0, changes: 0 };
	const timers: { at: number; run: () => void }[] = [];
	const requests = new m.EnrollRequests({ now: () => state.now, schedule: (run, ms) => { timers.push({ at: state.now + ms, run }); }, changed: () => { state.changes++; } });
	/** Moves the clock and runs the timers that are due by then, as the event loop would. */
	const at = (ms: number) => {
		state.now = T0 + ms;
		for (const timer of timers.splice(0)) (timer.at <= state.now ? timer.run() : timers.push(timer));
	};
	return { state, requests, at };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a request shows the phone and its number, and the claim appears nowhere but in the answer to the phone", run: (m) => {
		const { requests, state } = world(m);
		const { claim, code, msLeft } = requests.open(PHONE);
		ok(/^[A-Za-z0-9_-]{43}$/.test(claim), claim);
		ok(/^[1-9]\d{3}$/.test(code), code);
		strictEqual(msLeft, LIMIT);
		const [shown] = requests.list();
		ok(/^[0-9a-f]{16}$/.test(shown!.id), shown!.id);
		deepStrictEqual(shown, { id: shown!.id, name: "Pixel 9", model: "Pixel 9 Pro", code, status: "pending", createdAt: "2026-12-26T09:00:00.000Z",
			expiresAt: "2026-12-26T09:10:00.000Z", enrollmentId: PHONE.enrollmentId, encrypted: true });
		ok(!JSON.stringify(requests.list()).includes(claim));
		strictEqual(state.changes, 1);
		strictEqual(requests.find("x".repeat(43)), null);
		strictEqual(requests.find(claim)?.state, "pending");
	} },
	{ name: "allowing or denying answers one request once and leaves the other phone waiting", run: (m) => {
		const { requests, state } = world(m);
		const one = requests.open(PHONE);
		const two = requests.open({ ...PHONE, enrollmentId: "fedcba9876543210", name: "Galaxy" });
		notStrictEqual(one.claim, two.claim);
		const [first, second] = requests.list().map((r) => r.id) as [string, string];
		strictEqual(requests.answer("0".repeat(16), true), false);
		strictEqual(state.changes, 2);
		strictEqual(requests.answer(first, true), true);
		strictEqual(state.changes, 3);
		deepStrictEqual([requests.find(one.claim)?.state, requests.find(two.claim)?.state], ["accepted", "pending"]);
		deepStrictEqual(requests.list().map((r) => [r.name, r.status]), [["Pixel 9", "accepted"], ["Galaxy", "pending"]]);
		strictEqual(requests.answer(first, true), true, "the same answer again, from the page and the terminal, is no error");
		strictEqual(state.changes, 3);
		strictEqual(requests.answer(first, false), false);
		strictEqual(requests.answer(second, false), true);
		strictEqual(requests.find(two.claim)?.state, "denied", "the phone can still read that it was denied");
		deepStrictEqual(requests.list().map((r) => r.name), ["Pixel 9"]);
		strictEqual(requests.answer(second, true), false);
	} },
	{ name: "a request ends ten minutes after the scan, answered or not, and the list is published then", run: (m) => {
		for (const allowed of [false, true]) {
			const { requests, state, at } = world(m);
			const { claim } = requests.open(PHONE);
			const [{ id }] = requests.list() as [ApprovalModule.OpenRequest];
			if (allowed) requests.answer(id, true);
			const before = state.changes;
			at(LIMIT - 1);
			strictEqual(requests.list().length, 1);
			strictEqual(requests.find(claim)?.msLeft, 1);
			strictEqual(state.changes, before);
			at(LIMIT);
			strictEqual(requests.find(claim), null);
			deepStrictEqual(requests.list(), []);
			strictEqual(requests.answer(id, true), false);
			strictEqual(state.changes, before + 1);
		}
	} },
	{ name: "a late timer does not keep a request open", run: (m) => {
		const { requests, state } = world(m);
		const { claim } = requests.open(PHONE);
		const [{ id }] = requests.list() as [ApprovalModule.OpenRequest];
		state.now = T0 + LIMIT;
		strictEqual(requests.find(claim), null);
		strictEqual(requests.answer(id, true), false);
		deepStrictEqual(requests.list(), []);
	} },
	{ name: "cancel ends an open request once, publishes the list, and leaves the other phone waiting", run: (m) => {
		for (const allowed of [false, true]) {
			const { requests, state, at } = world(m);
			const { claim } = requests.open(PHONE);
			const other = requests.open({ ...PHONE, name: "Galaxy" });
			const [{ id }] = requests.list() as [ApprovalModule.OpenRequest];
			if (allowed) requests.answer(id, true);
			const before = state.changes;
			strictEqual(requests.cancel("x".repeat(43)), null);
			strictEqual(state.changes, before);
			strictEqual(requests.cancel(claim)?.collected, null);
			strictEqual(state.changes, before + 1);
			deepStrictEqual(requests.list().map((r) => r.name), ["Galaxy"]);
			strictEqual(requests.find(claim), null);
			strictEqual(requests.answer(id, true), false, "the computer cannot allow it any more");
			strictEqual(requests.cancel(claim), null);
			at(LIMIT - 1);
			strictEqual(requests.find(other.claim)?.state, "pending");
			strictEqual(state.changes, before + 1);
		}
	} },
	{ name: "cancel hands back a collected registration, and there is nothing to cancel after a denial or the end", run: (m) => {
		const { requests, state } = world(m);
		const { claim } = requests.open(PHONE);
		requests.answer(requests.list()[0]!.id, true);
		const collected = { deviceId: "d".repeat(16), credential: "c" };
		requests.find(claim)!.collected = collected;
		strictEqual(requests.cancel(claim)?.collected, collected);
		strictEqual(requests.cancel(claim), null);
		const denied = requests.open(PHONE);
		requests.answer(requests.list()[0]!.id, false);
		strictEqual(requests.cancel(denied.claim), null);
		strictEqual(requests.find(denied.claim)?.state, "denied");
		const late = requests.open(PHONE);
		state.now = T0 + LIMIT;
		strictEqual(requests.cancel(late.claim), null);
	} },
	{ name: "a phone that collected its registration leaves the list but may ask again until the request ends", run: (m) => {
		const { requests, state, at } = world(m);
		const { claim } = requests.open(PHONE);
		requests.answer(requests.list()[0]!.id, true);
		const collected = { deviceId: "d".repeat(16), credential: "c" };
		requests.find(claim)!.collected = collected;
		deepStrictEqual(requests.list(), []);
		strictEqual(requests.find(claim)?.collected, collected);
		const before = state.changes;
		at(LIMIT);
		strictEqual(requests.find(claim), null);
		strictEqual(state.changes, before, "nothing the list showed has changed");
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/enroll-approval.ts", anchor: "export const REQUEST_TTL_MS", lines: 1 },
	{ file: "src/enroll-approval.ts", anchor: "\topen(phone: " },
	{ file: "src/enroll-approval.ts", anchor: "\tfind(claim: string)" },
	{ file: "src/enroll-approval.ts", anchor: "\tanswer(id: string, allowed: boolean)" },
	{ file: "src/enroll-approval.ts", anchor: "\tcancel(claim: string)" },
	{ file: "src/enroll-approval.ts", anchor: "\tlist(): OpenRequest[]" },
	{ file: "src/enroll-approval.ts", anchor: "\tprivate end(" },
];

/** Imports the module the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => await import(join(src, "enroll-approval.ts")) as Modules;

import { expect, test } from "bun:test";
import type { Envelope } from "../../src/protocol.ts";
import { STALE_MS, UPDATE_PROGRESS, UPDATE_RESULT, UPDATE_STATE_PATH, type UpdateState, writeState } from "../../src/update/state.ts";
import { startInboxServer } from "../fixtures/inbox-server.ts";

// Bug 961: what a phone hears of an update from a real gateway. The result goes out once, so a phone between two connections reads
// the state instead, and a helper that ended without a result doesn't stand there as a running update.

const FROM = "3.3.2-beta";
const TO = "4.0.0-beta";

test("a phone that was away when the result went out reads it, and a silent update ends for everyone", async () => {
	const server = await startInboxServer({});
	try {
		const { home } = server.harness;
		const device = await server.pair();
		const of = (type: string, id: string) => (e: Envelope) => e.type === type && (e.data as { id?: string }).id === id;
		const state = async () => await (await device.request(UPDATE_STATE_PATH)).json() as (UpdateState & { label: string }) | null;
		const step = (id: string, at = new Date()): UpdateState => ({ id, from: FROM, to: TO, phase: "restart", at: at.toISOString(), result: null });
		expect(await state()).toBeNull();

		const away = await device.connect();
		const stays = await device.connect();
		writeState(home, step("u1"));
		const progress = await away.wait(of(UPDATE_PROGRESS, "u1"));
		expect((await state())?.label).toBe((progress.data as { label: string }).label);
		await away.close();
		const result = { ok: true, from: FROM, to: TO, rolledBack: false, logPath: "", message: "done", omo: "ready", finishedAt: new Date().toISOString() };
		writeState(home, { ...step("u1"), phase: "done", result });
		await stays.wait(of(UPDATE_RESULT, "u1"));
		const back = await device.connect();
		expect((await state())?.result).toEqual(result);

		writeState(home, step("u2", new Date(Date.now() - STALE_MS)));
		const silent = await back.wait(of(UPDATE_RESULT, "u2"));
		const told = (await state())?.result;
		expect([told?.ok, told?.rolledBack]).toEqual([false, false]);
		expect(silent.data).toEqual({ id: "u2", ...told });
		expect(back.events.some(of(UPDATE_RESULT, "u1"))).toBe(false);
	} finally {
		await server.stop();
	}
}, 120_000);

import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type Entry, scenario, until } from "./update-background.harness.ts";

// Work 5417268e, with the feature opened for tests (test/parked.json): the user writes to a work in the middle of an update, while the old
// engine hands its sessions over. Two real engines and the real update steps run.
const said = (entries: readonly Entry[], role: string, text: string) => entries.filter((entry) => entry.message?.role === role && JSON.stringify(entry.message.content).includes(text)).length;

test("a message the user sends while the work moves to the new engine is read there once, and main reads its note once", () => scenario({
	instructions: (probe) => `fixture:steps:${probe}`, foregroundSeconds: 600, gatewayEntry: "test/fixtures/work-chat-open-gateway.ts",
}, async (s) => {
	await until("the work is inside its turn", [s.probe], () => s.ticks("steps") >= 2 || undefined, 60_000);
	const { id } = (await s.workItem())!;
	const gate = `answer-bg_step_${s.ticks("steps") + 4}`;
	expect((await s.control("hold", gate)).ok).toBe(true);
	expect((await s.control("entered", gate)).ok).toBe(true);
	const asked = join(s.probe, "asked");
	mkdirSync(asked);
	const update = s.update();
	await update.draining;
	const sent = await s.api(`/api/works/${id}/chat/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: crypto.randomUUID(), text: `fixture:steps:${asked}` }) });
	expect([sent.status, ((await sent.json()) as { commandSeq: number }).commandSeq]).toEqual([200, 2]);
	await s.control("release", gate);
	expect(await update.done).toBe("promoted");
	await until("the work acts on the message", [asked], () => s.ticks("asked/steps") >= 2 || undefined, 120_000);
	expect(said(s.entries(), "user", "\\\"command_seq\\\":2,")).toBe(1);
	await s.say("ZGW_TEST_MAIN_PING after the update");
	await s.say("ZGW_TEST_MAIN_PING and once more");
	expect(said(s.mainEntries(), "user", "ZGW_WORK_USER_NOTES")).toBe(1);
}), 600_000);

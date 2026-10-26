import { expect, test } from "bun:test";
import * as continuity from "../../host/omo-bridge/continuity-control.ts";
import * as approvals from "../../src/approvals.ts";
import * as decisions from "../../src/decisions.ts";
import * as hub from "../../src/hub.ts";
import * as store from "../../src/store.ts";
import { GUARDS, rig } from "./rotation-recovery.guards.ts";
import { MessageGuard, defaultChecker, type HeldState } from "../../src/security-check.ts";
import { SAMPLES } from "./security-check.guards.ts";

for (const guard of GUARDS) test(`bugs 152/153 guard: ${guard.name}`, () => guard.run({ continuity, store, hub, approvals, decisions }));

test("admitted security input stays unconfirmed after close recovery exhaustion and follows its receipt", async () => {
	const observed = Promise.withResolvers<HeldState>();
	const timer = setTimeout(() => observed.reject(new Error("no_security_outcome")), 2000);
	let guard: MessageGuard | undefined;
	try {
		await rig({ continuity, store, hub, approvals, decisions }, async (t) => {
			if (!guard) throw new Error("security_fixture_missing");
			t.native.list = new Error("verification unavailable");
			await expect(t.hub.rotateSession("main", "manual")).rejects.toThrow("verification unavailable");
			for (let attempt = 0; attempt < 3; attempt++) await t.tick();
			await t.hub.sendText("main", SAMPLES.ip, { channel: "web", adapter: "test" }, "owner");
			const id = guard.list()[0]!.id;
			await guard.resolve(id, { send: true, remember: true, expectedRevision: 1, submissionId: crypto.randomUUID() },
				{ client: "web", deviceId: null });
			const before = await observed.promise;
			const pendingBeforeRecovery = t.store.pendingMainUsers("main").length;
			await t.hub.onOmoStatus("disconnected");
			t.native.list = { sessions: [] };
			await t.hub.onOmoStatus("ready");
			expect({ before: before.status, error: before.errorCode, pendingBeforeRecovery,
				after: guard.detail(id)?.status, prompts: t.native.commands.filter((command) => command === "prompt").length,
			}).toEqual({ before: "unconfirmed", error: "dispatch_unknown", pendingBeforeRecovery: 1, after: "sent", prompts: 1 });
		}, (storage) => {
			guard = new MessageGuard(defaultChecker(), null, () => {}, { store: storage, state: (state) => {
				if (state.status === "failed" || state.status === "unconfirmed") { clearTimeout(timer); observed.resolve(state); }
			} });
			return guard;
		});
	} finally { clearTimeout(timer); }
});

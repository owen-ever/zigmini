import { expect, spyOn } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Check from "../../src/security-check.ts";
import { APPROVER, fixture, intent, type Modules } from "./security-check.backend.guards.ts";
import { SAMPLES } from "./security-check.guards.ts";

export function backendCases(modules: Modules) {
	const { check, storage, allow } = modules;
	const { SecurityRuntimeError } = allow;
	const { DecisionService } = modules.decisions;
	const cases: { readonly name: string; readonly run: () => void | Promise<void> }[] = [];
	const test = (name: string, run: () => void | Promise<void>) => { cases.push({ name, run }); };
	const base = "http://fixture/api/security-check/held";
	const post = (guard: Check.MessageGuard, id: string, body: unknown) => check.handleHeld(
		new Request(`${base}/${id}`, { method: "POST", body: JSON.stringify(body) }), new URL(`${base}/${id}`), guard, () => {}, APPROVER,
	);

	test("legacy HTTP approval sends once and cannot acquire consent afterward", () => fixture(modules, async ({ guard, store, hold }) => {
		const held = hold();
		const first = await post(guard, held.id, { send: true });
		const repeat = await post(guard, held.id, { send: true });
		expect(first?.status).toBe(200);
		expect(await first?.json()).toMatchObject({ status: "sent", remembered: false, outcome: "sent" });
		expect(await repeat?.json()).toMatchObject({ status: "sent", remembered: false });
		expect((await post(guard, held.id, { send: true, remember: true }))?.status).toBe(409);
		expect(store.securityAllowedValues()).toEqual({ revision: 0, values: [] });
	}));

	test("cancel ignores any remember type and leaves no allowlist writes", () => fixture(modules, async ({ guard, store, hold }) => {
		for (const remember of [true, "yes", null, {}]) {
			let sends = 0;
			const held = hold(SAMPLES.ip, async () => { sends++; });
			const response = await post(guard, held.id, { send: false, remember });
			expect(await response?.json()).toMatchObject({ status: "cancelled", remembered: false, outcome: "dropped" });
			expect(sends).toBe(0);
		}
		expect(store.securityAllowedValues()).toEqual({ revision: 0, values: [] });
	}));

	test("invalid approval fields cannot claim or dispatch the held message", () => fixture(modules, async ({ guard, hold }) => {
		const held = hold();
		for (const body of [
			{ send: true, remember: "yes" }, { send: true, expectedRevision: 1 }, { send: true, submissionId: crypto.randomUUID() },
			{ send: true, expectedRevision: 0, submissionId: crypto.randomUUID() }, { send: true, expectedRevision: 1, submissionId: "invalid" },
			{ send: true, expectedRevision: null, submissionId: null },
		]) expect((await post(guard, held.id, body))?.status).toBe(400);
		expect(guard.detail(held.id)?.status).toBe("pending");
	}));

	test("new approval is idempotent before stale revision checking and rejects intent changes", () => fixture(modules, async ({ guard, hold }) => {
		const held = hold();
		const request = intent(true);
		await guard.resolve(held.id, request, APPROVER);
		expect((await guard.resolve(held.id, request, APPROVER))?.status).toBe("sent");
		await expect(guard.resolve(held.id, { ...request, remember: false }, APPROVER)).rejects.toMatchObject({ code: "held_conflict" });
		await expect(guard.resolve(held.id, intent(true), APPROVER)).rejects.toMatchObject({ code: "held_conflict" });
	}));

	test("approval submission IDs cannot be reused on another held identity", () => fixture(modules, async ({ guard, hold }) => {
		const a = hold();
		const b = hold(SAMPLES.email);
		const request = intent(true);
		await guard.resolve(a.id, request, APPROVER);
		await expect(guard.resolve(b.id, request, APPROVER)).rejects.toMatchObject({ code: "held_conflict" });
		expect(guard.detail(b.id)?.status).toBe("pending");
	}));

	test("remember persistence failure prevents dispatch and returns only a safe code", () => fixture(modules, async ({ guard, store, hold }) => {
		let sends = 0;
		const held = hold(SAMPLES.ip, async () => { sends++; });
		const fault = spyOn(store, "reserveSecurityDispatch").mockImplementation(() => { throw new Error(SAMPLES.github); });
		try {
			const response = await post(guard, held.id, { ...intent(true), send: true });
			expect(response?.status).toBe(503);
			const text = await response?.text();
			expect(text).not.toContain(SAMPLES.github);
			expect(text).toContain("allowlist_persist_failed");
			expect(sends).toBe(0);
			expect(store.securityAllowedValues().values).toHaveLength(0);
			expect(guard.detail(held.id)?.status).toBe("failed");
		} finally { fault.mockRestore(); }
	}));

	test("claim persistence failure cannot run the callback", () => fixture(modules, async ({ guard, store, hold }) => {
		let sends = 0;
		const held = hold(SAMPLES.ip, async () => { sends++; });
		const fault = spyOn(store, "claimSecurityHold").mockImplementation(() => { throw new Error(SAMPLES.ip); });
		try {
			expect((await post(guard, held.id, { send: true }))?.status).toBe(503);
			expect(sends).toBe(0);
			expect(store.securityAllowedValues().values).toHaveLength(0);
		} finally { fault.mockRestore(); }
	}));

	test("failure to persist even the failed claim cannot reopen dispatch after storage recovers", () => fixture(modules, async ({ guard, store, hold }) => {
		let sends = 0;
		const held = hold(SAMPLES.ip, async () => { sends++; });
		const claimFault = spyOn(store, "claimSecurityHold").mockImplementation(() => { throw new Error(SAMPLES.ip); });
		const resultFault = spyOn(store, "updateSecurityHold").mockImplementation(() => { throw new Error(SAMPLES.github); });
		try {
			expect((await post(guard, held.id, { send: true }))?.status).toBe(503);
		} finally { claimFault.mockRestore(); resultFault.mockRestore(); }
		expect((await post(guard, held.id, { send: true }))?.status).toBe(503);
		expect(store.securityHold(held.id)?.state.revision).toBe(1);
		expect(sends).toBe(0);
	}));

	test("dispatch uncertainty keeps remembered values and never leaks the thrown payload", () => fixture(modules, async ({ guard, store, hold, terminal }) => {
		const held = hold(SAMPLES.ip, async () => { throw new Error(SAMPLES.github); });
		const result = terminal(held.id);
		await guard.resolve(held.id, intent(true), APPROVER);
		expect(await result).toMatchObject({ status: "unconfirmed", remembered: true, errorCode: "dispatch_unknown" });
		expect(store.securityAllowedValues().values).toHaveLength(1);
		expect(JSON.stringify(guard.detail(held.id))).not.toContain(SAMPLES.github);
	}));

	test("a definite pre-dispatch failure keeps committed consent but reports failed", () => fixture(modules, async ({ guard, hold, terminal }) => {
		const held = hold(SAMPLES.ip, async () => { throw new SecurityRuntimeError("dispatch_failed"); });
		const result = terminal(held.id);
		await guard.resolve(held.id, intent(true), APPROVER);
		expect(await result).toMatchObject({ status: "failed", remembered: true, errorCode: "dispatch_failed" });
	}));

	test("late exact receipt upgrades unconfirmed without another callback", () => fixture(modules, async ({ guard, store, hold, terminal }) => {
		let sends = 0;
		const message = store.appendEvent("fixture", "message.user", { text: "fixture" });
		const input = store.appendEvent("fixture", "main.input", { origin: "user", input_ref: { message_seq: message.seq }, session_path: "fixture-session", handoff: null });
		const held = hold(SAMPLES.ip, async (receipt) => {
			sends++;
			receipt({ kind: "message", conv: "fixture", messageSeq: message.seq });
			throw new Error("synthetic");
		});
		const result = terminal(held.id);
		await guard.resolve(held.id, intent(false), APPROVER);
		await result;
		store.ackMainInput(input);
		expect(guard.detail(held.id)?.status).toBe("sent");
		expect(sends).toBe(1);
	}));

	test("list metadata deletion clear and stale revisions use the same transaction order", () => fixture(modules, async ({ guard, store, hold }) => {
		const a = hold(SAMPLES.ip);
		const b = hold(SAMPLES.email);
		await guard.resolve(a.id, intent(true), APPROVER);
		await guard.resolve(b.id, intent(true), { client: "web", deviceId: null });
		const url = new URL(`http://fixture${check.SECURITY_ALLOWED_PATH}`);
		const call = (body?: unknown, id = "") => check.handleSecurityAllowedValues(new Request(url + id, body === undefined ? {} : { method: "DELETE", body: JSON.stringify(body) }), new URL(url + id), store, () => {});
		const listing = await call();
		expect(listing?.headers.get("Cache-Control")).toBe("no-store");
		const rows = store.securityAllowedValues();
		expect(rows.values.map((row) => row.approvedBy.client).sort()).toEqual(["android", "web"]);
		expect((await call({ expectedRevision: 0 }))?.status).toBe(409);
		expect(await (await call({ expectedRevision: 2 }, `/${rows.values[0]!.id}`))?.json()).toEqual({ revision: 3, removed: 1 });
		expect(await (await call({ expectedRevision: 3 }))?.json()).toEqual({ revision: 4, removed: 1 });
		expect(await (await call({ expectedRevision: 4 }))?.json()).toEqual({ revision: 4, removed: 0 });
	}));

	test("list and delete storage errors never masquerade as an empty successful list", () => fixture(modules, async ({ store, guard }) => {
		const fault = spyOn(store, "securityAllowedValues").mockImplementation(() => { throw new Error(SAMPLES.ip); });
		try {
			const url = new URL(`http://fixture${check.SECURITY_ALLOWED_PATH}`);
			const response = await check.handleSecurityAllowedValues(new Request(url), url, store, () => {});
			expect(response?.status).toBe(503);
			expect(await response?.json()).toEqual({ error: "allowlist_persist_failed" });
			expect(guard.check(["plain message"])).toBeNull();
			expect(() => guard.check([SAMPLES.ip])).toThrow(SecurityRuntimeError);
		} finally { fault.mockRestore(); }
	}));

	test("restart preserves consent and opaque results but never replays payloads", async () => {
		const dir = mkdtempSync(join(tmpdir(), "security-restart-"));
		const other = mkdtempSync(join(tmpdir(), "security-isolation-"));
		let store = new storage.Store(dir);
		let guard = new check.MessageGuard(check.defaultChecker(), null, () => {}, { store });
		const isolated = new storage.Store(other);
		try {
			const pending = guard.hold("fixture", "message", guard.check([SAMPLES.ip])!, async () => {});
			const processing = guard.hold("fixture", "message", guard.check([SAMPLES.email])!, async () => {});
			await guard.resolve(processing.id, intent(true), APPROVER);
			guard.stop();
			store.close();
			store = new storage.Store(dir);
			guard = new check.MessageGuard(check.defaultChecker(), null, () => {}, { store });
			expect(guard.detail(pending.id)).toMatchObject({ status: "failed", errorCode: "payload_lost" });
			expect(guard.detail(processing.id)).toMatchObject({ status: "unconfirmed", remembered: true });
			expect(guard.check([SAMPLES.email])).toBeNull();
			expect(isolated.securityAllowedValues().values).toHaveLength(0);
			expect(guard.list()).toEqual([]);
			expect(JSON.stringify(store["db"].query("SELECT data FROM security_holds").all())).not.toContain(SAMPLES.email);
		} finally { guard.stop(); store.close(); isolated.close(); rmSync(dir, { recursive: true, force: true }); rmSync(other, { recursive: true, force: true }); }
	});

	test("held answer cancellation keeps the original question revision and answer untouched", () => fixture(modules, async ({ guard, store }) => {
		store.createConversation("fixture", "Fixture");
		store.setThread("fixture", "fixture-session");
		const original = store.createDecision({ ownerConv: "fixture", scope: "conv:fixture", sourceSessionPath: "fixture-session", sourceRequestId: "original",
			method: "input", bindingState: "live", payload: {} });
		const ports = { liveBinding: () => undefined, sendLive: () => false, dispatchWork: async () => {}, dispatchMain: async () => {}, reconcile: async () => {} };
		const service = new DecisionService(store, ports, () => {}, { guard });
		try {
			const request = { expectedRevision: original.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: SAMPLES.ip } };
			expect(() => service.answer(original.id, request)).toThrow(check.SecurityCheckError);
			expect(() => service.answer(original.id, request)).toThrow(check.SecurityCheckError);
			expect(guard.list()).toHaveLength(1);
			const held = guard.list()[0]!;
			await guard.resolve(held.id, intent(false, false), APPROVER);
			expect(store.getDecision(original.id)).toEqual(original);
		} finally { service.stop(); }
	}));

	test("security inbox detail never reconciles native owners and rejects generic answer and dismiss", () => fixture(modules, async ({ guard, store, hold }) => {
		let reconciles = 0;
		const ports = { liveBinding: () => undefined, sendLive: () => false, dispatchWork: async () => {}, dispatchMain: async () => {}, reconcile: async () => { reconciles++; } };
		const service = new DecisionService(store, ports, () => {}, { guard });
		try {
			const held = hold();
			const url = `http://fixture/api/decisions/${held.id}`;
			expect((await service.handleHttp(new Request(url))).status).toBe(200);
			expect(reconciles).toBe(0);
			expect(service.get(held.id)).toMatchObject({ revision: 1, allowedActions: [], security: { id: held.id, status: "pending" } });
			for (const action of ["answer", "dismiss"]) {
				const response = await service.handleHttp(new Request(`${url}/${action}`, { method: "POST", body: "{}" }));
				expect(response.status).toBe(400);
				expect(await response.json()).toMatchObject({ error: "security_endpoint_required" });
			}
			expect(guard.detail(held.id)?.status).toBe("pending");
		} finally { service.stop(); }
	}));

	test("every detector rule produces a full canonical unit without changing raw hits", () => {
		const c = check.defaultChecker();
		const quotePath = `"${SAMPLES.home} directory/file"`;
		const pem = [SAMPLES.privateKey, SAMPLES.ip, SAMPLES.privateKey.replace("BEGIN", "END")].join("\n");
		const ssh = ["host", "ssh-ed25519", "A".repeat(40), SAMPLES.email].join(" ");
		const auth = ["Authorization: Bearer ", "X".repeat(12), " extra"].join("");
		const cookie = ["Cookie: sid=", "X".repeat(12), "; Secure; SameSite=Lax"].join("");
		for (const [text, canonical] of [
			[quotePath, quotePath.slice(1, -1)], [pem, pem], [ssh, ssh],
			[auth, auth.slice("Authorization: Bearer ".length)], [cookie, cookie.slice("Cookie: ".length)],
		] as const) {
			const raw = c.occurrences([text]);
			const runtime = c.runtimeOccurrences([text]);
			expect(raw.length).toBeGreaterThan(0);
			expect(runtime.map(({ canonicalValue, ruleId, start, end, ...hit }) => hit)).toEqual(raw);
			expect(runtime.every((hit) => hit.canonicalValue === canonical)).toBe(true);
		}
		const run = (prefix: string, size: number) => prefix + "aB3dE5gH7jK9".repeat(size).slice(0, size);
		const samples: Record<string, string> = {
			"github-token": SAMPLES.github, "npm-token": run(["npm", "_"].join(""), 36),
			"anthropic-key": run(["sk", "-ant-"].join(""), 30), "openai-key": run(["sk", "-proj-"].join(""), 30),
			"notion-token": run(["ntn", "_"].join(""), 45), "slack-token": run(["xox", "b-"].join(""), 30),
			"slack-webhook": ["https", "://hooks.slack.com/services/", "aB3".repeat(12)].join(""),
			"aws-access-key": ["AK", "IA", "A1".repeat(8)].join(""),
			"gcp-api-key": run(["AI", "za"].join(""), 35),
			"tailscale-key": run(["tskey", "-auth-"].join(""), 30),
			jwt: ["eyJ", "a".repeat(12), ".eyJ", "b".repeat(12), ".", "c".repeat(12)].join(""),
			"high-entropy-assignment": SAMPLES.highEntropy,
			email: SAMPLES.email, ipv4: SAMPLES.ip, "user-home-path": SAMPLES.home,
			"private-key": pem, "ssh-public-key": ssh, "ipv6-internal": ["fc", "00::a%fixture"].join(""),
			"internal-host": ["vault", ".internal"].join(""), "internal-url": ["ssh", "://vault:8765/x"].join(""),
			"adb-device": ["adb-", "FIXTURE123", "._adb-tls-connect._tcp"].join(""),
			"device-serial": ["device_id=", "FIXTURE123"].join(""),
			"credential-assignment": ["password=", "fixture-value!"].join(""), authorization: auth, "cookie-header": cookie,
			"phone-number": ["010", "-1234", "-5678"].join(""),
		};
		for (const [rule, text] of Object.entries(samples)) {
			const hit = c.runtimeOccurrences([text]).find((entry) => entry.ruleId === rule);
			expect(hit, rule).toBeDefined();
			expect(hit?.canonicalValue?.length, rule).toBeGreaterThanOrEqual(hit?.value.length ?? 0);
		}
	});

	test("ambiguous quote fallback and token suffixes retain exact original bytes", () => {
		const c = check.defaultChecker();
		const unclosed = `note "${SAMPLES.home} directory`;
		expect(c.runtimeOccurrences([unclosed])[0]?.canonicalValue).toBe(`${SAMPLES.home} directory`);
		const token = ["npm", "_", "a".repeat(36), "+suffix"].join("");
		expect(c.runtimeOccurrences([token]).find((hit) => hit.ruleId === "npm-token")?.canonicalValue).toBe(token);
		const assignment = ["password='", "fixture-value extra", "\\'tail", "'"].join("");
		expect(c.runtimeOccurrences([assignment]).find((hit) => hit.ruleId === "credential-assignment")?.canonicalValue).toBe(assignment.slice("password='".length, -1));
		const duplicatePrefix = ["password=", "password"].join("");
		expect(c.runtimeOccurrences([duplicatePrefix])[0]?.canonicalValue).toBe("password");
		expect(c.runtimeOccurrences([`token=${SAMPLES.github}`])[0]?.canonicalValue).toBe(SAMPLES.github);
	});

	test("remembering an existing exact value preserves first metadata and list revision", () => fixture(modules, async ({ guard, store, hold }) => {
		const a = hold();
		const b = hold();
		await guard.resolve(a.id, intent(true), APPROVER);
		const first = store.securityAllowedValues();
		await guard.resolve(b.id, intent(true), { client: "web", deviceId: null });
		expect(store.securityAllowedValues()).toEqual(first);
		expect(guard.detail(b.id)).toMatchObject({ remembered: true, allowlistRevision: 1 });
	}));

	test("deleting committed values during dispatch does not revoke its reservation", () => fixture(modules, async ({ guard, store, hold, terminal }) => {
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const held = hold(SAMPLES.ip, async () => { entered.resolve(); await release.promise; throw new SecurityRuntimeError("dispatch_failed"); });
		const done = terminal(held.id);
		await guard.resolve(held.id, intent(true), APPROVER);
		await entered.promise;
		expect(store.deleteSecurityAllowedValues(1)).toEqual({ revision: 2, removed: 1 });
		expect(store.securityHold(held.id)?.dispatchReserved).toBe(true);
		release.resolve();
		expect(await done).toMatchObject({ remembered: true, status: "failed" });
		expect(guard.check([SAMPLES.ip])).not.toBeNull();
	}));

	test("post-dispatch state persistence failure keeps reservation and can recover from the exact receipt", () => fixture(modules, async ({ guard, store, hold }) => {
		let sends = 0;
		const held = hold(SAMPLES.ip, async (receipt) => {
			sends++;
			const user = store.appendEvent("fixture", "message.user", {});
			const input = store.appendEvent("fixture", "main.input", { origin: "user", input_ref: { message_seq: user.seq }, session_path: "fixture-session", handoff: null });
			receipt({ kind: "message", conv: "fixture", messageSeq: user.seq });
			store.ackMainInput(input);
		});
		const update = store.updateSecurityHold.bind(store);
		const fault = spyOn(store, "updateSecurityHold").mockImplementation((id, change, receipt) => {
			if (change.status) throw new Error(SAMPLES.github);
			return update(id, change, receipt);
		});
		try {
			const response = await post(guard, held.id, { send: true });
			expect(response?.status).toBe(503);
			expect(await response?.text()).not.toContain(SAMPLES.github);
			expect(store.securityHold(held.id)?.dispatchReserved).toBe(true);
		} finally { fault.mockRestore(); }
		expect(guard.detail(held.id)?.status).toBe("sent");
		expect(sends).toBe(1);
		expect((await post(guard, held.id, { send: true }))?.status).toBe(200);
	}));

	test("held answers with an original claim conflict fail without editing the original", () => fixture(modules, async ({ guard, store, terminal }) => {
		store.createConversation("fixture", "Fixture");
		store.setThread("fixture", "fixture-session");
		const original = store.createDecision({ ownerConv: "fixture", scope: "conv:fixture", sourceSessionPath: "fixture-session", sourceRequestId: "original", method: "input", bindingState: "live", payload: {} });
		const service = new DecisionService(store, { liveBinding: () => undefined, sendLive: () => false, dispatchWork: async () => {}, dispatchMain: async () => {}, reconcile: async () => {} }, () => {}, { guard });
		try {
			expect(() => service.answer(original.id, { expectedRevision: 1, submissionId: crypto.randomUUID(), mode: "answer", response: { value: SAMPLES.ip } })).toThrow(check.SecurityCheckError);
			const held = guard.list()[0]!;
			const revised = store.reviseDecision(original.id, 1, { payload: { marker: "new" } });
			const done = terminal(held.id);
			await guard.resolve(held.id, intent(true), APPROVER);
			expect(await done).toMatchObject({ status: "failed", remembered: true, errorCode: "original_decision_conflict" });
			expect(store.getDecision(original.id)).toEqual(revised);
		} finally { service.stop(); }
	}));

	test("held answer dispatch uses the immutable parsed input and the original delivered receipt", () => fixture(modules, async ({ guard, store }) => {
		store.createConversation("fixture", "Fixture");
		store.setThread("fixture", "fixture-session");
		const original = store.createDecision({ ownerConv: "fixture", scope: "conv:fixture", sourceSessionPath: "fixture-session", sourceRequestId: "original", method: "input", bindingState: "live", payload: {} });
		const service = new DecisionService(store, {
			liveBinding: () => ({ sourceSessionPath: "fixture-session", sourceRequestId: "original" }),
			sendLive: (decision) => { store.transitionDecision(decision.id, decision.revision, { status: "delivered", reason: "fixture_receipt" }); return true; },
			dispatchWork: async () => {}, dispatchMain: async () => {}, reconcile: async () => {},
		}, () => {}, { guard });
		try {
			const request = { expectedRevision: 1, submissionId: crypto.randomUUID(), mode: "answer", response: { value: SAMPLES.ip } };
			expect(() => service.answer(original.id, request)).toThrow(check.SecurityCheckError);
			const held = guard.list()[0]!;
			request.response.value = SAMPLES.email;
			await guard.resolve(held.id, intent(true), APPROVER);
			expect(store.getDecision(original.id)?.answer).toEqual({ value: SAMPLES.ip });
			expect(guard.detail(held.id)).toMatchObject({ status: "sent", originalDecisionId: original.id });
		} finally { service.stop(); }
	}));

	test("another submission delivery cannot prove that a held answer was sent", () => fixture(modules, async ({ guard, store }) => {
		store.createConversation("fixture", "Fixture");
		store.setThread("fixture", "fixture-session");
		const original = store.createDecision({ ownerConv: "fixture", scope: "conv:fixture", sourceSessionPath: "fixture-session",
			sourceRequestId: "original", method: "input", bindingState: "live", payload: {} });
		const service = new DecisionService(store, {
			liveBinding: () => ({ sourceSessionPath: "fixture-session", sourceRequestId: "original" }),
			sendLive: (decision) => { store.transitionDecision(decision.id, decision.revision, { status: "delivered", reason: "fixture_receipt" }); return true; },
			dispatchWork: async () => {}, dispatchMain: async () => {}, reconcile: async () => {},
		}, () => {}, { guard });
		try {
			expect(() => service.answer(original.id, {
				expectedRevision: 1, submissionId: crypto.randomUUID(), mode: "answer", response: { value: SAMPLES.ip },
			})).toThrow(check.SecurityCheckError);
			const held = guard.list()[0];
			if (!held) throw new Error("held_answer_fixture_missing");
			const other = service.answer(original.id, {
				expectedRevision: 1, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "safe other answer" },
			});
			expect(other.status).toBe("delivered");
			await guard.resolve(held.id, intent(true), APPROVER);
			expect(guard.detail(held.id)).toMatchObject({ status: "failed", errorCode: "original_decision_conflict" });
			expect(store.getDecision(original.id)?.answer).toEqual({ value: "safe other answer" });
		} finally { service.stop(); }
	}));

	test("unclosed quoted value approval never remembers the surrounding explanation", () => fixture(modules, async ({ guard, store, hold }) => {
		const suffix = `${SAMPLES.home} directory`;
		const held = hold(`first explanation "${suffix}`);
		await guard.resolve(held.id, intent(true), APPROVER);
		expect(store.securityAllowedValues().values.map((row) => row.value)).toEqual([suffix]);
		expect(guard.check([`different explanation "${suffix}`])).toBeNull();
	}));

	test("receipt bound expires as unconfirmed without interpreting callback return as receipt", () => fixture(modules, async ({ store }) => {
		const finished = Promise.withResolvers<Check.HeldState>();
		const guard = new check.MessageGuard(check.defaultChecker(), null, () => {}, {
			store, receiptTimeoutMs: 0, state: (state) => { if (state.status === "unconfirmed") finished.resolve(state); },
		});
		try {
			let sends = 0;
			const held = guard.hold("fixture", "message", guard.check([SAMPLES.ip])!, async () => { sends++; });
			const request = intent(false);
			await guard.resolve(held.id, request, APPROVER);
			expect(await finished.promise).toMatchObject({ status: "unconfirmed", remembered: false, errorCode: "dispatch_unknown" });
			await guard.resolve(held.id, request, APPROVER);
			expect(sends).toBe(1);
		} finally { guard.stop(); }
	}));
	return cases;
}

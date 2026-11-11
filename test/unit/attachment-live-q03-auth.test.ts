import { expect, test } from "bun:test";
import { isolateQ03Credential } from "../fixtures/attachments/runtime/live-q03-auth.ts";

const now = 2_000_000;
const slot = { name: "one", access: "synthetic-access", refresh: "synthetic-refresh", expires: now + 900_001 };
const credential = {
	type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed",
	expires: 4_102_444_800_000, accounts: [slot],
};

test("Q03 isolates one eligible subscription account in memory", () => {
	const result = isolateQ03Credential(credential, now);
	expect(result.accounts).toEqual([slot]);
	expect(result.pinned).toBe("one");
	expect(credential.accounts).toEqual([slot]);
	expect(isolateQ03Credential({ ...credential, accounts: [{ ...slot, blockedUntil: now, modelBlocks: {} }] }, now).accounts).toHaveLength(1);
});

test("Q03 refuses expired, near-expiry and blocked accounts", () => {
	for (const changed of [
		{ expires: now - 1 }, { expires: now + 900_000 }, { blockedUntil: now + 1 },
		{ blockReason: "auth_error" }, { modelBlocks: { opus: now + 1 } },
	]) expect(() => isolateQ03Credential({ ...credential, accounts: [{ ...slot, ...changed }] }, now)).toThrow();
});

test("Q03 does not select an ambiguous account or fall back from a pinned account", () => {
	const other = { ...slot, name: "two" };
	expect(() => isolateQ03Credential({ ...credential, accounts: [slot, other] }, now)).toThrow();
	const result = isolateQ03Credential({ ...credential, pinned: "two", accounts: [slot, other] }, now);
	expect(result.accounts).toEqual([other]);
	expect(() => isolateQ03Credential({
		...credential, pinned: "two", accounts: [slot, { ...other, blockedUntil: now + 1 }],
	}, now)).toThrow();
});

test("Q03 errors do not reveal synthetic credential values", () => {
	try {
		isolateQ03Credential({ ...credential, accounts: [{ ...slot, expires: now }] }, now);
		throw new Error("unexpected_success");
	} catch (error) {
		expect(String(error)).not.toContain(slot.access);
		expect(String(error)).not.toContain(slot.refresh);
	}
});

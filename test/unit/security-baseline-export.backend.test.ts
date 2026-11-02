import { expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SecurityBaseline } from "../../src/security-baseline.ts";
import { readBaseline, type BaselineFile } from "../../src/security/baseline.ts";
import { defaultChecker, handleHeld, handleSecurityAllowedValues, MessageGuard } from "../../src/security-check.ts";
import { Store } from "../../src/store.ts";

function emptyExport(path: string): BaselineFile {
	// Bug 268: no added terms, but the automatic account term makes the export usable.
	expect(readBaseline({ kind: "baseline", path, explicit: true }).ok).toBe(true);
	return JSON.parse(fs.readFileSync(path, "utf8"));
}

async function fixture(run: (context: {
	store: Store; guard: MessageGuard; baseline: SecurityBaseline; path: string;
	updated: (revision: number) => void; events: number[];
}) => Promise<void>) {
	const dir = fs.mkdtempSync(join(tmpdir(), "zgw-baseline-backend-"));
	const store = new Store(join(dir, "data"));
	const secrets = join(dir, "secrets");
	const baseline = new SecurityBaseline(store, { secrets, gatewayVersion: "0.0.0-fixture" },
		{ home: ["", "Users", "plorbin"].join("/"), user: "plorbin", log: () => {} });
	const events: number[] = [];
	const updated = (revision: number) => { baseline.export(); events.push(revision); };
	const guard = new MessageGuard(defaultChecker(), null, () => {}, { store, allowedUpdated: updated });
	try { await run({ store, guard, baseline, path: join(secrets, "security-baseline.json"), updated, events }); }
	finally { guard.stop(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

for (const failure of [false, true]) {
	test(`remember response and dispatch survive export failure=${failure}`, () => fixture(async ({ store, guard, baseline, path, events }) => {
		// Given a real held message and an exporter at the gateway's allowedUpdated boundary.
		const text = [10, 77, 66, 55].join(".");
		const findings = guard.check([text]);
		expect(findings).not.toBeNull();
		if (!findings) throw new Error("fixture_findings_missing");
		let sends = 0;
		const held = guard.hold("fixture", "message", findings, async (receipt) => {
			sends++;
			const message = store.appendEvent("fixture", "message.user", { text: "fixture" });
			const input = store.appendEvent("fixture", "main.input", {
				origin: "user", input_ref: { message_seq: message.seq }, session_path: "fixture-session", handoff: null,
			});
			receipt({ kind: "message", conv: "fixture", messageSeq: message.seq });
			store.ackMainInput(input);
		}, text);
		const denied = failure ? spyOn(fs, "openSync").mockImplementation(() => {
			throw Object.assign(new Error("fixture-denied"), { code: "EACCES" });
		}) : null;
		// When the existing HTTP handler remembers and sends the message.
		const url = new URL(`http://fixture/api/security-check/held/${held.id}`);
		let response: Response | null;
		try {
			response = await handleHeld(new Request(url, { method: "POST", body: JSON.stringify({ send: true, remember: true }) }),
				url, guard, () => {}, { client: "web", deviceId: null });
		} finally { denied?.mockRestore(); }
		// Then the dispatch and response stay successful; only export health changes on file failure.
		expect(response?.status).toBe(200);
		expect(await response?.json()).toMatchObject({ status: "sent", remembered: true });
		expect(sends).toBe(1);
		expect(events).toEqual([1]);
		expect(baseline.status().exportError).toBe(failure ? "write_failed" : null);
		const file = emptyExport(path);
		expect(file.revision).toBe(failure ? 0 : 1);
		expect(file.allow).toEqual(failure ? [] : [{ value: text, scopes: ["transport"] }]);
	}));

	test(`allow deletion response survives export failure=${failure}`, () => fixture(async ({ store, guard, baseline, path, updated, events }) => {
		// Given an allowed value remembered through the existing guard path.
		const text = [10, 77, 66, 55].join(".");
		const findings = guard.check([text]);
		if (!findings) throw new Error("fixture_findings_missing");
		const held = guard.hold("fixture", "message", findings, async () => {}, text);
		await guard.resolve(held.id, { send: true, remember: true, expectedRevision: 1, submissionId: crypto.randomUUID() },
			{ client: "web", deviceId: null });
		const denied = failure ? spyOn(fs, "openSync").mockImplementation(() => {
			throw Object.assign(new Error("fixture-denied"), { code: "EACCES" });
		}) : null;
		// When the existing HTTP handler deletes all allowed values.
		const url = new URL("http://fixture/api/settings/security-check/allowed-values");
		let response: Response | null;
		try {
			response = await handleSecurityAllowedValues(new Request(url, { method: "DELETE", body: JSON.stringify({ expectedRevision: 1 }) }),
				url, store, updated);
		} finally { denied?.mockRestore(); }
		// Then the DB result and published revision remain unchanged by a file failure.
		expect(response?.status).toBe(200);
		expect(await response?.json()).toEqual({ revision: 2, removed: 1 });
		expect(events).toEqual([1, 2]);
		expect(baseline.status().exportError).toBe(failure ? "write_failed" : null);
		const file = emptyExport(path);
		expect(file.revision).toBe(failure ? 1 : 2);
		expect(file.allow).toEqual(failure ? [{ value: text, scopes: ["transport"] }] : []);
	}));
}

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { admission, connectNative, executeCutover, protectedHashes, snapshots } from "../../../host/omo-check/account-cutover.ts";
import { startAccountCutoverFixture, accountCutoverLifecycle } from "../../../test/fixtures/account-cutover.ts";

const output = process.argv[2];
assert.ok(output, "evidence output path required");
const { server, config } = await startAccountCutoverFixture();
const { harness: h } = server;
const report: Record<string, unknown> = { status: "FAIL", http: [], stages: [] };
const http: unknown[] = [];
const stages: unknown[] = [];
let client: Awaited<ReturnType<typeof connectNative>> | undefined;
try {
	const initial = await snapshots(config, h.omo, (await admission(config)).ledger);
	for (const saved of initial.filter((value) => value.row.kind === "worker" || value.row.context.zgw_conv === "peer")) {
		await h.omo.command("extension_request", { sessionId: saved.row.sessionId, name: "zgw.set_model",
			data: { provider: "fake", modelId: "fake-2" } });
		await h.omo.command("set_thinking_level", { sessionId: saved.row.sessionId, level: "high", scope: "turn" });
	}
	const before = await snapshots(config, h.omo, (await admission(config)).ledger);
	const protectedBefore = protectedHashes(config);
	console.log("QA_SCENARIO", JSON.stringify({ invocation: "executeCutover(config, real nativeLifecycle)",
		gateway: config.gateway, pass: "all peer controls/history/Goal survive owning gateway access" }));
	report.receipt = await executeCutover(config, await accountCutoverLifecycle(server, config),
		(stage, data) => stages.push({ stage, data }));
	client = await connectNative(config);
	for (const conv of ["main", "peer"]) {
		const url = `${server.webUrl}/api/commands?conv=${conv}`;
		console.log("QA_SCENARIO", JSON.stringify({ invocation: `GET ${url}`, pass: "HTTP 200 and final strict snapshot equality" }));
		const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
		http.push({ method: "GET", url, status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
		assert.equal(response.status, 200);
	}
	const after = await snapshots(config, client, (await admission(config)).ledger);
	assert.equal(after.length, before.length);
	for (const restored of after) {
		const saved = before.find((value) => value.row.durableSessionId === restored.row.durableSessionId);
		assert.ok(saved);
		assert.equal(restored.controls, saved.controls);
		assert.equal(restored.goal, saved.goal);
		assert.deepEqual({ ...restored.row, sessionId: saved.row.sessionId }, saved.row);
		assert.equal(createHash("sha256").update(readFileSync(restored.row.sessionPath).subarray(0, saved.bytes)).digest("hex"), saved.history);
	}
	report.preservation = { before, after, equal: true };
	assert.equal(protectedHashes(config), protectedBefore);
	assert.deepEqual(h.fakeModelRequests(), []);

	const url = `${server.webUrl}/api/model`;
	const body = { provider: "fake", modelId: "fake-1" };
	console.log("QA_SCENARIO", JSON.stringify({ invocation: `PUT ${url}`, body,
		pass: "HTTP 200; main and formerly different peer now select explicitly requested fake/fake-1" }));
	const response = await fetch(url, {
		method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
		signal: AbortSignal.timeout(15_000),
	});
	http.push({ method: "PUT", url, request: body, status: response.status,
		headers: Object.fromEntries(response.headers), body: await response.text() });
	assert.equal(response.status, 200);
	for (const value of after.filter((saved) => saved.row.kind === "interactive")) {
		const state: { readonly model: { readonly provider: string; readonly id: string } } =
			await client.command("get_state", { sessionId: value.row.sessionId });
		assert.equal(state.model.provider, "fake");
		assert.equal(state.model.id, "fake-1");
	}
	assert.equal(protectedHashes(config), protectedBefore);
	report.userSelection = "PASS";
	report.status = "PASS";
} finally {
	client?.stop();
	await server.stop();
	const root = dirname(h.home);
	report.cleanup = { root, removed: !existsSync(root), serverStopCompleted: true };
	assert.equal(existsSync(root), false);
	report.http = http;
	report.stages = stages;
	writeFileSync(output, JSON.stringify(report, null, 2) + "\n", { flag: "wx", mode: 0o600 });
	console.log("QA_RECEIPT", JSON.stringify({ status: report.status, output, cleanup: report.cleanup }));
}

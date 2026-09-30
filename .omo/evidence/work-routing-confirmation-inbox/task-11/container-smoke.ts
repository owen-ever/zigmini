import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seedInbox } from "../../../../test/fixtures/seed-inbox.ts";
import { freePort, within } from "../../../../test/contract/harness.ts";
import type { DecisionInfo } from "../../../../src/protocol.ts";

const evidence = import.meta.dir;
const root = mkdtempSync(join(tmpdir(), "zgw-container-inbox-"));
const dataDir = join(root, "data");
const name = `zgw-task11-${crypto.randomUUID()}`;
const port = freePort();
const base = `http://127.0.0.1:${port}`;
const ids = seedInbox(dataDir, "/fixture/sessions/container-main.jsonl");
chmodSync(root, 0o755);
chmodSync(dataDir, 0o777);
for (const file of readdirSync(dataDir)) chmodSync(join(dataDir, file), 0o666);
writeFileSync(join(root, "token"), "isolated-container-smoke-token", { mode: 0o644 });
mkdirSync(join(root, "sessions"));

const ready = Promise.withResolvers<void>();
let output = "";
const container = Bun.spawn([
	"docker", "run", "--rm", "--name", name,
	"-p", `127.0.0.1:${port}:8700`, "-v", `${root}:/fixture`,
	"-e", "ZGW_DATA_DIR=/fixture/data",
	"-e", "ZGW_OMO_TOKEN_FILE=/fixture/token",
	"-e", "ZGW_OMO_URL=ws://127.0.0.1:1",
	"-e", "ZGW_OMO_CWD=/fixture",
	"-e", "ZGW_OMO_SESSION_DIR=/fixture/sessions",
	"zigmini-gateway:work-inbox-qa",
], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
async function drain(stream: ReadableStream<Uint8Array>) {
	const reader = stream.getReader();
	const decoder = new TextDecoder();
	for (;;) {
		const { done, value } = await reader.read();
		if (done) return;
		output += decoder.decode(value, { stream: true });
		if (output.includes("zigmini-gateway listening on")) ready.resolve();
	}
}
const drained = Promise.all([drain(container.stdout), drain(container.stderr)]);
void container.exited.then((code) => ready.reject(new Error(`container_exit:${code}:${output}`)));
try {
	await within(ready.promise, "container listening", 90_000);
	const health = await fetch(`${base}/api/health`);
	assert.equal(health.status, 200);
	const healthBody = await health.json();
	const page = await fetch(`${base}/api/decisions`);
	assert.equal(page.status, 200);
	const pageBody = await page.json() as { counters: { unresolved: number } };
	assert.equal(pageBody.counters.unresolved, 3);
	const detail = await fetch(`${base}/api/decisions/${ids.expired}`);
	assert.equal(detail.status, 200);
	const before = await detail.json() as DecisionInfo;
	const submissionId = crypto.randomUUID();
	const body = { expectedRevision: before.revision, submissionId, mode: "resume", response: { value: "A" } };
	const submit = () => fetch(`${base}/api/decisions/${before.id}/answer`, {
		method: "POST", headers: { "content-type": "application/json" },
		body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
	});
	const answer = await submit();
	assert.equal(answer.status, 200);
	const accepted = await answer.json() as DecisionInfo;
	assert.equal(accepted.submissionId, submissionId);
	assert.notEqual(accepted.status, "delivered");
	const retry = await submit();
	assert.equal(retry.status, 200);
	assert.equal((await retry.json() as DecisionInfo).submissionId, submissionId);
	const stale = await fetch(`${base}/api/decisions/${before.id}/answer`, {
		method: "POST", headers: { "content-type": "application/json" },
		body: JSON.stringify({ ...body, submissionId: crypto.randomUUID() }),
	});
	assert.equal(stale.status, 409);
	const result = {
		image: "zigmini-gateway:work-inbox-qa", health: healthBody,
		inboxStatus: page.status, initialUnresolved: pageBody.counters.unresolved,
		answerStatus: answer.status, decisionStatus: accepted.status,
		retryStatus: retry.status, staleStatus: stale.status,
		submissionId, nativeDeliveryClaimed: false,
	};
	writeFileSync(join(evidence, "container-smoke.json"), `${JSON.stringify(result, null, 2)}\n`);
	console.log("CONTAINER_INBOX_SMOKE", JSON.stringify(result));
} finally {
	const stopped = Bun.spawnSync(["docker", "rm", "-f", name], { stdout: "pipe", stderr: "pipe" });
	await within(container.exited, "owned container exit", 30_000);
	await drained;
	writeFileSync(join(evidence, "container-smoke.log"), output);
	const inspected = Bun.spawnSync(["docker", "container", "inspect", name], { stdout: "ignore", stderr: "ignore" });
	assert.notEqual(inspected.exitCode, 0, "owned container remained");
	rmSync(root, { recursive: true });
	console.log("CONTAINER_INBOX_CLEANUP", JSON.stringify({ name, removed: true, stopExit: stopped.exitCode }));
}

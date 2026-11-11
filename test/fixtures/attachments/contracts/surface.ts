import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import corpus from "./corpus.json";
import recovery from "./recovery.json";
import wire from "./wire.json";

/** Manual T1 JSON stdin/stdout surface, deliberately separate from file/parser/runtime proof. */
async function invoke(input: string): Promise<{ readonly code: number; readonly value: unknown }> {
	const child = Bun.spawn([process.execPath, join(import.meta.dir, "contracts.ts")], {
		cwd: join(import.meta.dir, "../../../.."), env: process.env, stdin: Buffer.from(input), stdout: "pipe", stderr: "pipe",
	});
	const exited = child.exited;
	const stdout = new Response(child.stdout).text();
	const stderr = new Response(child.stderr).text();
	const code = await exited;
	strictEqual(await stderr, "");
	const value: unknown = JSON.parse(await stdout);
	return { code, value };
}

let count = 0;
async function check(key: string, payload: unknown, expected: boolean): Promise<void> {
	const result = await invoke(JSON.stringify({ key, payload }));
	strictEqual(result.code, expected ? 0 : 1);
	deepStrictEqual(result.value, expected ? { valid: true, payload } : { valid: false });
	console.log(JSON.stringify({ case: `${key}:${count}`, expected, ...result }));
	count++;
}
for (const document of corpus.documents) {
	const { original: _original, identity, ...metadata } = document;
	for (const [key, payload] of [["ownerDocument", metadata], ["privateIdentity", identity]] as const) {
		const result = await invoke(JSON.stringify({ key, payload }));
		strictEqual(result.code, 0);
		deepStrictEqual(result.value, { valid: true, payload });
		console.log(JSON.stringify({ case: `${document.format}:${key}`, ...result }));
		count++;
	}
}
for (const field of ["path", "agentId", "trust", "grantId", "sourceGrantId", "authorityEpoch"]) {
	const result = await invoke(JSON.stringify({ key: "read", payload: { ...corpus.client.read, [field]: "forged" } }));
	strictEqual(result.code, 1);
	deepStrictEqual(result.value, { valid: false });
	console.log(JSON.stringify({ case: `reject:${field}`, ...result }));
	count++;
}
for (const event of recovery.updates) await check("attachmentUpdated", event, true);
for (const [key, payload] of Object.entries(wire.positive)) await check(key, payload, true);
for (const { key, payload } of wire.negative) await check(key, payload, false);
for (const field of ["device", "inode", "mtimeNs", "ctimeNs"]) {
	for (const value of ["not-a-number", "../outside", "NaN"]) {
		await check("privateIdentity", { ...corpus.documents[0]?.identity, [field]: value }, false);
	}
}
await check("ownerRead", recovery.repeatedRead, true);
const event = recovery.updates[0];
if (event === undefined) throw new RangeError("update_fixture_missing");
for (const field of ["draftId", "attachmentId", "revision"]) {
	const data = Object.fromEntries(Object.entries(event.data).filter(([key]) => key !== field));
	await check("attachmentUpdated", { ...event, data }, false);
}
const malformed = await invoke("{");
strictEqual(malformed.code, 1);
deepStrictEqual(malformed.value, { valid: false, error: "invalid_json" });
console.log(JSON.stringify({ case: "malformed-json", ...malformed }));
console.log(JSON.stringify({ level: "T1-schema-only", cases: count + 1, failed: 0, runtimeFileReadsProved: false, childrenReaped: count + 1 }));

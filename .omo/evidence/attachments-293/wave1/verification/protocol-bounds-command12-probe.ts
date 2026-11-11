import { strictEqual, deepStrictEqual, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, realpathSync, renameSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { gzipSync } from "node:zlib";
import type { TextFrame, TextCursor } from "../../../../../test/fixtures/attachments/native-protocol/text.ts";

// Independent native codec observations, not parser, authority or model proof.
const root = process.cwd();
const owned = realpathSync(mkdtempSync(join(tmpdir(), "verify-protocol-command12-")));
const executable = join(owned, "codec");
const safe = (value: string) => value.replaceAll(homedir(), "~");
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const json = JSON.stringify;
const environment = { ...process.env, ZIGMINI_HOME: owned, ZGW_HOME: owned, CLANG_MODULE_CACHE_PATH: owned };
const requestId = "81000000-0000-4000-8000-000000000001";
const originalSha256 = hash("xyz");
const request = { version: 1, requestId, operation: "document.text",
	originalBase64: "eHl6", options: { format: "txt" } };
let observations = 0;
const failures: string[] = [];
console.log("C12_RESOURCE", safe(owned));

async function run(command: readonly string[], input = "", bound = 15_000) {
	const child = Bun.spawn([...command], { cwd: root, env: environment,
		stdin: new Blob([input]), stdout: "pipe", stderr: "pipe" });
	const stdout = new Response(child.stdout).text();
	const stderr = new Response(child.stderr).text();
	const exit = child.exited;
	let timedOut = false;
	const deadline = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, bound);
	try {
		return { pid: child.pid, exit: await exit, stdout: await stdout, stderr: safe(await stderr), timedOut };
	} finally {
		clearTimeout(deadline);
		if (child.exitCode === null) child.kill("SIGKILL");
		await exit;
	}
}

function raw(name: string, value: string) {
	const encoded = gzipSync(Buffer.from(value)).toString("base64");
	console.log("C12_RAW_BEGIN", json({ observation: observations, name, bytes: Buffer.byteLength(value),
		sha256: hash(value), encoding: "gzip+base64" }));
	for (let offset = 0; offset < encoded.length; offset += 240) console.log("C12_RAW", encoded.slice(offset, offset + 240));
	console.log("C12_RAW_END");
}

async function native(name: string, value: unknown, input: string) {
	const result = await run([executable, name, json(value)], input);
	observations++;
	console.log("C12_IO", json({ observation: observations, mode: name, request: value,
		pid: result.pid, exit: result.exit, timedOut: result.timedOut, stderr: result.stderr }));
	raw("stdin", input);
	raw("stdout", result.stdout);
	strictEqual(result.timedOut, false);
	return result;
}

async function check(name: string, action: () => Promise<void>) {
	try {
		await action();
		console.log("C12_RESULT", json({ name, verdict: "pass" }));
	} catch (error) {
		if (!(error instanceof Error)) throw error;
		failures.push(name);
		console.log("C12_RESULT", json({ name, verdict: "fail", error: safe(error.message) }));
	}
}

try {
	const version = await run(["sw_vers", "-productVersion"]);
	strictEqual(version.exit, 0);
	const built = await run(["xcrun", "swiftc", "-target", `arm64-apple-macosx${version.stdout.trim()}`,
		"-warnings-as-errors", "-module-cache-path", join(owned, "module-cache"),
		join(root, "host/document-reader/Protocol.swift"),
		join(root, "test/fixtures/attachments/native-protocol/Driver.swift"), "-o", executable], "", 120_000);
	console.log("C12_BUILD", json(built));
	strictEqual(built.exit, 0);
	strictEqual(built.timedOut, false);

	await check("command11-identical-invalid-byte-accounting", async () => {
		// Given: the exact command11 JSON values; object key order is not wire semantics.
		const representationSha256 = hash("x".repeat(49151) + "e\u0301\u{1f600}z");
		const frame = { type: "document.complete", requestId, originalSha256, representationSha256,
			coverage: { totalPages: 1, pages: [{ page: 1, representation: "native-text" }] },
			content: [{ type: "text", text: "\u{1f600}".repeat(12288) }],
			textRange: { start: 0, end: 12288, totalScalars: 12289, totalBytes: 49152 },
			nextCursor: { originalSha256, representationSha256, offset: 12288 } };
		// When: the real decoder/state/writer receives the impossible continuation.
		const result = await native("document-frames", request, json(frame) + "\n");
		// Then: rejection precedes every success byte, unlike command11.
		strictEqual(result.exit, 1);
		strictEqual(result.stdout, "");
		strictEqual(result.stderr, "invalid_bounds\n");
	});

	const text = "A\u00e9\uD55C\u{1f600}";
	for (const [label, scalar] of [["minimum", "q"], ["interior-two", "\u00e9"],
		["interior-three", "\uD55C"], ["maximum", "\u{1f600}"]] as const) {
		await check(`feasible-${label}-prefix-suffix-and-both`, async () => {
			for (const [prefix, suffix] of [["", scalar.repeat(3)], [scalar.repeat(2), ""],
				[scalar.repeat(2), scalar.repeat(3)]] as const) {
				// Given: independently constructed complete bytes with known unseen parts.
				const full = prefix + text + suffix;
				const representationSha256 = hash(full);
				const start = [...prefix].length;
				const end = start + [...text].length;
				const cursor = { originalSha256, representationSha256, offset: start };
				const value = { ...request, options: { format: "txt", ...(start ? { cursor } : {}) } };
				const frame = { type: "document.complete", requestId, originalSha256, representationSha256,
					coverage: { totalPages: 1, pages: [{ page: 1, representation: "native-text" }] },
					content: [{ type: "text", text }],
					textRange: { start, end, totalScalars: [...full].length, totalBytes: Buffer.byteLength(full) },
					...(suffix ? { nextCursor: { ...cursor, offset: end } } : {}) };
				// When: the native stream completes normally.
				const result = await native("document-frames", value, json(frame) + "\n");
				// Then: exact fields and content roundtrip at inclusive and interior bounds.
				strictEqual(result.exit, 0);
				strictEqual(result.stderr, "");
				deepStrictEqual(JSON.parse(result.stdout), frame);
			}
		});
	}

	for (const limit of ["minimum", "maximum"] as const) {
		await check(`impossible-${limit}-prefix-suffix-and-both`, async () => {
			for (const [start, suffix] of [[0, 3], [2, 0], [2, 3]] as const) {
				// Given: global scalar/byte bounds hold; only residual accounting is impossible.
				const chunk = limit === "minimum" ? "\u{1f600}".repeat(12) : "a".repeat(12);
				const representationSha256 = hash("independent-invalid-fixture");
				const end = start + 12;
				const totalBytes = limit === "minimum" ? 48 + start + suffix - 1 : 12 + 4 * (start + suffix) + 1;
				const cursor = { originalSha256, representationSha256, offset: start };
				const value = { ...request, options: { format: "txt", ...(start ? { cursor } : {}) } };
				const frame = { type: "document.complete", requestId, originalSha256, representationSha256,
					coverage: { totalPages: 1, pages: [{ page: 1, representation: "native-text" }] },
					content: [{ type: "text", text: chunk }],
					textRange: { start, end, totalScalars: end + suffix, totalBytes },
					...(suffix ? { nextCursor: { ...cursor, offset: end } } : {}) };
				// When: the actual codec receives one byte outside the feasible interval.
				const result = await native("document-frames", value, json(frame) + "\n");
				// Then: both bounds reject before emitting content.
				strictEqual(result.exit, 1);
				strictEqual(result.stdout, "");
				strictEqual(result.stderr, "invalid_bounds\n");
			}
		});
	}

	await check("giant-line-current-source-continuation-control", async () => {
		// Given: a 48KiB scalar boundary, combining mark, and mixed-width page suffix.
		const pages = [{ page: 1, representation: "native-text", text: "x".repeat(49151) + "e\u0301\u{1f600}z" },
			{ page: 2, representation: "ocr-text", text: "\u{1f600}\uD55C".repeat(8000) }];
		const full = pages.map(page => page.text).join("");
		const pieces: string[] = [];
		let cursor: TextCursor | undefined;
		for (let index = 0; index < 4; index++) {
			// When: each real prepared-text response uses the previous exact scalar cursor.
			const value = { ...request, options: { format: "txt", ...(cursor ? { cursor } : {}) } };
			const result = await native("text", value, json(pages));
			strictEqual(result.exit, 0);
			const frame: TextFrame = JSON.parse(result.stdout);
			const part = frame.content.map(item => item.text).join("");
			// Then: bytes, offsets, digests, coverage and terminal state match the input.
			ok(Buffer.byteLength(part) <= 49152);
			strictEqual(frame.textRange.start, cursor?.offset ?? 0);
			strictEqual(frame.textRange.end, frame.textRange.start + [...part].length);
			ok(frame.textRange.end > frame.textRange.start);
			strictEqual(frame.textRange.totalBytes, Buffer.byteLength(full));
			strictEqual(frame.textRange.totalScalars, [...full].length);
			strictEqual(frame.originalSha256, originalSha256);
			strictEqual(frame.representationSha256, hash(full));
			deepStrictEqual(frame.coverage.pages.map(page => page.page), index === 0 ? [1] : index === 1 ? [1, 2] : [2]);
			pieces.push(part);
			cursor = frame.nextCursor;
			if (cursor === undefined) break;
		}
		strictEqual(cursor, undefined);
		strictEqual(pieces[0], "x".repeat(49151) + "e");
		strictEqual(pieces.join(""), full);
		strictEqual(hash(pieces.join("")), hash(full));
	});
	console.log("C12_SUMMARY", json({ groups: 8, observations, failures, parserExecuted: false, modelCalls: 0 }));
	process.exitCode = failures.length ? 1 : 0;
} finally {
	const exact = realpathSync(owned);
	ok(exact.startsWith(realpathSync(tmpdir()) + "/"));
	ok(basename(exact).startsWith("verify-protocol-command12-"));
	const destination = join(homedir(), ".Trash", basename(exact));
	console.log("C12_CLEANUP", json({ source: safe(exact), destination: safe(destination) }));
	renameSync(exact, destination);
}

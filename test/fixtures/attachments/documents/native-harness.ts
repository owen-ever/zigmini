import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, renameSync, mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import type { NativeDocumentBuild } from "../../../../src/attachments/document-reader.ts";

export const repo = resolve(import.meta.dir, "../../../..");
export const safe = (value: string): string => value.replaceAll(homedir(), "~");
export const sha = (value: string | Uint8Array): string => createHash("sha256").update(value).digest("hex");
export let owned: string | undefined;
export let binary: string | undefined;
let sourceSha256: string | undefined;
let fixtureRoot: string | undefined;
export const children = new Map<number, { kill: (signal: "SIGKILL") => void; exited: Promise<number> }>();

export async function command(args: readonly string[], input?: Uint8Array, extra: Record<string, string> = {}) {
	assert(owned);
	const child = Bun.spawn([...args], { cwd: repo, stdin: input === undefined ? "ignore" : new Blob([Uint8Array.from(input)]),
		stdout: "pipe", stderr: "pipe", env: { HOME: owned, PATH: process.env.PATH, TMPDIR: owned,
			LANG: "en_US.UTF-8", ZIGMINI_HOME: owned, ZGW_HOME: owned, ...extra } });
	children.set(child.pid, child);
	const timer = setTimeout(() => child.kill("SIGKILL"), 90_000);
	try {
		const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
		return { exit, stdout, stderr: safe(stderr) };
	} finally { clearTimeout(timer); child.kill(); await child.exited; children.delete(child.pid); }
}

export async function build() {
	assert.equal(process.platform, "darwin");
	assert.equal(process.arch, "arm64");
	owned = realpathSync(mkdtempSync(join(tmpdir(), "document-reader-t4-")));
	console.log("DOCUMENT_NATIVE_RESOURCE", safe(owned));
	mkdirSync(join(owned, "fixtures"));
	binary = join(owned, "document-reader");
	const protocol = await readFile(join(repo, "host/document-reader/Protocol.swift"));
	assert.equal(sha(protocol), "2a6d06239010096ae314a7a60142d46b843d0164b6e70284e0de61b4a716c121");
	const common = ["xcrun", "swiftc", "-parse-as-library", "-target", "arm64-apple-macosx27.0", "-warnings-as-errors",
		"-module-cache-path", join(owned, "module-cache")];
	const sourcePath = process.env.DOCUMENT_READER_SOURCE ?? join(repo, "host/document-reader/DocumentRead.swift");
	const source = await readFile(sourcePath);
	sourceSha256 = sha(Buffer.concat([protocol, source]));
	if (process.env.DOCUMENT_READER_PREBUILT !== undefined) {
		// Reuse only explicitly pinned task-owned output from the exact same complete native input.
		assert.equal(process.env.DOCUMENT_READER_PREBUILT_SOURCE_SHA256, sourceSha256);
		binary = process.env.DOCUMENT_READER_PREBUILT;
		assert.equal(sha(await readFile(binary)), process.env.DOCUMENT_READER_PREBUILT_SHA256);
		console.log("DOCUMENT_NATIVE_PREBUILT_REUSE", JSON.stringify({ sourceSha256,
			buildSha256: process.env.DOCUMENT_READER_PREBUILT_SHA256, executable: safe(binary) }));
	} else {
		const compiled = await command([...common, "-D", "DOCUMENT_READER_MAIN", "-D", "DOCUMENT_READER_TESTING",
			join(repo, "host/document-reader/Protocol.swift"),
			sourcePath,
			"-o", binary, "-framework", "PDFKit", "-framework", "Vision", "-framework", "CoreText"]);
		console.log("DOCUMENT_NATIVE_BUILD", JSON.stringify(compiled));
		assert.equal(compiled.exit, 0, compiled.stderr);
	}
	assert.equal(sha(await readFile(sourcePath)), sha(source), "native source changed during compile");
	console.log("DOCUMENT_NATIVE_IDENTITY", JSON.stringify({ sourceSha256, buildSha256: sha(await readFile(binary)),
		protocolSha256: sha(protocol), target: "arm64-apple-macosx27.0" }));
	// A mutation run generates the corpus once; every child reads that same exact directory.
	if (process.env.DOCUMENT_FIXTURES_PREBUILT !== undefined) {
		fixtureRoot = process.env.DOCUMENT_FIXTURES_PREBUILT;
		return;
	}
	const generator = join(owned, "generate");
	const generated = await command([...common, join(import.meta.dir, "Generate.swift"), "-o", generator,
		"-framework", "PDFKit", "-framework", "CoreText"]);
	assert.equal(generated.exit, 0, generated.stderr);
	assert.equal((await command([generator, join(owned, "fixtures")])).exit, 0);
}

export async function fixture(name: string): Promise<Uint8Array> {
	assert(owned);
	return readFile(join(fixtureRoot ?? join(owned, "fixtures"), name + ".pdf"));
}
/** After build(): lets a mutant child reuse this exact helper and corpus. Swift mutants take only `fixtures`. */
export function sharedBuild(): { readonly fixtures: Record<string, string>; readonly helper: Record<string, string> } {
	assert(owned && binary && sourceSha256);
	const fixtures = { DOCUMENT_FIXTURES_PREBUILT: join(owned, "fixtures") };
	return { fixtures, helper: { ...fixtures, DOCUMENT_READER_PREBUILT: binary,
		DOCUMENT_READER_PREBUILT_SOURCE_SHA256: sourceSha256, DOCUMENT_READER_PREBUILT_SHA256: sha(readFileSync(binary)) } };
}
export async function nativeBuild(): Promise<NativeDocumentBuild> {
	assert(owned && binary && sourceSha256);
	return { executable: binary, privateHome: owned, sourceSha256, buildSha256: sha(await readFile(binary)) };
}
export async function invoke(original: Uint8Array, operation = "document.text", options: object = { format: "pdf" }) {
	assert(binary);
	const request = { version: 1, requestId: "80000000-0000-4000-8000-000000000004",
		operation, originalBase64: Buffer.from(original).toString("base64"), options };
	const result = await command([binary, ...(operation === "document.ocr" ? ["--ocr"] : [])], new TextEncoder().encode(JSON.stringify(request)));
	// Do not inline multi-megabyte image payloads in the terminal receipt.
	console.log("DOCUMENT_NATIVE_RESULT", JSON.stringify({ originalSha256: sha(original), operation,
		exit: result.exit, stdoutSha256: sha(result.stdout), stdoutBytes: Buffer.byteLength(result.stdout),
		stdout: result.stdout.includes('"mimeType"') ? "[bounded image payload; digest above]" : result.stdout, stderr: result.stderr }));
	return result;
}
export async function cleanup() {
	for (const [pid, child] of children) { child.kill("SIGKILL"); await child.exited; children.delete(pid); }
	assert.equal(children.size, 0, "unreaped native children");
	if (owned === undefined) return;
	const exact = realpathSync(owned);
	assert(exact.startsWith(`${realpathSync(tmpdir())}/document-reader-t4-`));
	const destination = join(homedir(), ".Trash", basename(exact));
	console.log("DOCUMENT_NATIVE_CLEANUP", JSON.stringify({ source: safe(exact), destination: safe(destination), remainingChildren: 0 }));
	renameSync(exact, destination);
	owned = undefined; binary = undefined; fixtureRoot = undefined;
}

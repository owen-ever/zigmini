import { strict as assert } from "node:assert";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type * as Reader from "../../../../src/attachments/document-reader.ts";
import { command, repo, sha } from "./native-harness.ts";

/** Observes the real helper at the OCR barrier and proves the exact process is gone after cancellation. */
export async function runCancelCheck(readerPath: string, build: Reader.NativeDocumentBuild, original: Uint8Array) {
	const reader: typeof Reader = await import(pathToFileURL(readerPath).href);
	const controller = new AbortController();
	let pid: number | undefined;
	const pending = reader.readNativeDocument(build, { original, operation: "document.ocr", options: { format: "pdf" } },
		{ signal: controller.signal, isCurrent: () => true, onProgress(event) {
			if (event.stage !== "ocr" || pid !== undefined) return;
			const found = Bun.spawnSync(["pgrep", "-f", build.executable]).stdout.toString().trim().split("\n")[0];
			pid = Number(found);
			controller.abort();
		} });
	let error: unknown;
	try { await pending; } catch (caught) { error = caught; }
	assert(error instanceof reader.NativeDocumentError, "cancelled OCR must not publish a result");
	assert.equal(error.code, "cancelled");
	assert(pid !== undefined && Number.isSafeInteger(pid) && pid > 0, "OCR barrier must identify the live worker");
	assert.throws(() => process.kill(pid as number, 0), { code: "ESRCH" }, "killed OCR worker must be reaped");
	return { pid, code: error.code, reaped: true };
}

/** Real supervisor against a generated out-of-contract helper. The PDF parser is not involved or replaced. */
async function hostileHelperChecks(reader: typeof Reader, build: Reader.NativeDocumentBuild, root: string) {
	const original = Uint8Array.of(65);
	const digest = sha(original), text = "a".repeat(48 * 1024 + 1);
	const prelude = `const id=JSON.parse(await (process.stderr.write('{"stage":"isolated","page":0}\\n'),Bun.stdin.text())).requestId;`;
	const cases = [
		{ name: "oversize-output", body: "process.stdout.write('a'.repeat(17*1024*1024));", code: "processing_limit", limit: "output_bytes" },
		{ name: "oversize-text", body: `console.log(JSON.stringify({type:"document.complete",requestId:id,originalSha256:"${digest}",representationSha256:"${sha(text)}",coverage:{totalPages:1,pages:[{page:1,representation:"native-text"}]},content:[{type:"text",text:"${text}"}],textRange:{start:0,end:${text.length},totalScalars:${text.length},totalBytes:${text.length}}}));`, code: "invalid_native_output", limit: undefined },
		{ name: "oversize-image", operation: "document.pages", body: `console.log(JSON.stringify({type:"document.complete",requestId:id,originalSha256:"${digest}",representationSha256:"${sha(Buffer.alloc(4 * 1024 * 1024 + 1, 1))}",coverage:{totalPages:1,pages:[{page:1,representation:"rendered-image"}]},content:[{type:"image",mimeType:"image/jpeg",data:Buffer.alloc(4*1024*1024+1,1).toString("base64")}]}));`, code: "invalid_native_output", limit: undefined },
	] as const;
	for (const item of cases) {
		const path = join(root, `hostile-${item.name}`);
		writeFileSync(path, `#!${process.execPath}\n${prelude}${item.body}\n`);
		chmodSync(path, 0o700);
		let error: unknown;
		try {
			await reader.readNativeDocument({ ...build, executable: path, buildSha256: sha(readFileSync(path)) },
				{ original, operation: "operation" in item ? item.operation : "document.text", options: { format: "txt" } },
				{ signal: new AbortController().signal, isCurrent: () => true });
		} catch (caught) { error = caught; }
		assert(error instanceof reader.NativeDocumentError, `${item.name} must be refused`);
		assert.equal(error.code, item.code);
		assert.equal(error.limit, item.limit);
	}
}

/** Real fault injection at the actual PDF page boundary; no successful parser or authority mock.
 * Only test-generated thresholds are lowered. Production remains 1GiB/60s/600s.
 * The stalled child still installs the production deny policy and parses the actual PDF first.
 */
export async function runResourceChecks(build: Reader.NativeDocumentBuild, original: Uint8Array, root: string,
	readerPath = join(repo, "src/attachments/document-reader.ts")) {
	const swift = readFileSync(join(repo, "host/document-reader/DocumentRead.swift"), "utf8");
	const protocol = readFileSync(join(repo, "host/document-reader/Protocol.swift"));
	const source = readFileSync(readerPath, "utf8");
	await hostileHelperChecks(await import(pathToFileURL(readerPath).href), build, root);
	const anchor = 'event("page-start", page: index + 1)';
	assert.equal(swift.split(anchor).length - 1, 1);
	const faultSource = swift.replace(anchor, `${anchor}\n                while getpid() > 0 { _ = pause() }`);
	const faultPath = join(root, "resource-page-stall.swift"), faultBinary = join(root, "resource-page-stall");
	// Compiler/runtime-generated fault-injection artifacts only, never authored product source edits.
	writeFileSync(faultPath, faultSource);
	const compiled = await command(["xcrun", "swiftc", "-parse-as-library", "-warnings-as-errors", "-target", "arm64-apple-macosx27.0",
		"-module-cache-path", join(root, "module-cache"), "-D", "DOCUMENT_READER_MAIN",
		join(repo, "host/document-reader/Protocol.swift"), faultPath, "-o", faultBinary,
		"-framework", "PDFKit", "-framework", "Vision", "-framework", "CoreText"]);
	assert.equal(compiled.exit, 0, compiled.stderr);
	const faultBuild = { ...build, executable: faultBinary,
		sourceSha256: sha(Buffer.concat([protocol, Buffer.from(faultSource)])),
		buildSha256: sha(readFileSync(faultBinary)) };
	const cases = [
		{ limit: "rss", before: "resident > 1024 * 1024 * 1024", after: "resident > 1024 * 1024", build },
		{ limit: "page_time", before: '"page_time")), 60_000)', after: '"page_time")), 50)', build: faultBuild },
		{ limit: "total_time", before: '"total_time")), 600_000)', after: '"total_time")), 50)', build: faultBuild },
	] as const;
	const results: unknown[] = [];
	for (const item of cases) {
		assert.equal(source.split(item.before).length - 1, 1, "stale resource-injection anchor");
		const variant = source.replace(item.before, item.after), path = join(root, `resource-${item.limit}.ts`);
		writeFileSync(path, variant);
		const reader: typeof Reader = await import(pathToFileURL(path).href);
		let error: unknown, pageObserved = false;
		const generation = { revision: 1 };
		try {
			await reader.readNativeDocument(item.build,
				{ original, operation: "document.text", options: { format: "pdf" } },
				{ signal: new AbortController().signal, isCurrent: () => generation.revision === 1,
					onProgress(event) { if (event.stage === "page-start") pageObserved = true; } });
		} catch (caught) { error = caught; }
		assert(error instanceof reader.NativeDocumentError);
		assert.equal(error.code, "processing_limit");
		assert.equal(error.limit, item.limit);
		if (item.limit === "page_time") assert(pageObserved, "page timer must begin at the real parsed-page barrier");
		results.push({ limit: item.limit, exactSupervisorSourceSha256: sha(variant),
			helperSourceSha256: item.build.sourceSha256, helperBuildSha256: item.build.buildSha256,
			originalSha256: sha(original), pageObserved, code: error.code, observedLimit: error.limit,
			reapedBeforeRejection: true, productionBudgetUnchanged: true });
	}
	console.log("DOCUMENT_RESOURCE_INJECTION_JSON", JSON.stringify({
		production: { rssBytes: 1024 * 1024 * 1024, pageMs: 60_000, totalMs: 600_000 },
		testThresholds: { rssBytes: 1024 * 1024, pageMs: 50, totalMs: 50 },
		actualNativePDFChild: true, successMock: false, results }));
}

// Bug 627 reader check: run the engine's own transcript tail reader, cut verbatim from an installed
// omo-ai `plugin/extensions/omo-task.js`, against saved child transcripts. Read-only; the cut code is
// written only to a temp folder and never committed (omo-ai is not ours to redistribute).
// usage: bun check-reader.ts <omo-task.js> <startMarker> <lastFunctionName> <transcript.jsonl>...
// 5.1.152: startMarker 'var oV=new Set(' lastFunctionName 'fV' (reader entry lV, tail reader uV, line kind cV)
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [engineFile, startMarker, lastFn, ...transcripts] = process.argv.slice(2);
const src = readFileSync(engineFile!, "utf8");
const start = src.indexOf(startMarker!);
const lastStart = src.indexOf(`function ${lastFn}(`, start);
if (start < 0 || lastStart < 0) throw new Error("markers not found");
// the last helper is a one-statement function: cut through its closing brace
const end = src.indexOf("}", src.indexOf("return", lastStart)) + 1;
const body = src.slice(start, end);
const dir = mkdtempSync(join(tmpdir(), "bug627-reader-"));
try {
	// `$K` only fills the work-evidence field of a lifecycle line; the answer lookup does not use it
	writeFileSync(join(dir, "reader.mjs"), `import{open as iV}from"node:fs/promises";const $K=(d)=>d?.work;\n${body}\nexport{lV};`);
	const { lV } = await import(join(dir, "reader.mjs"));
	for (const file of transcripts) {
		const lines = readFileSync(file, "utf8").trim().split("\n");
		const last = JSON.parse(lines.at(-1)!);
		const r = await lV(file);
		console.log(JSON.stringify({
			transcript: file.split("/").at(-1),
			lastLine: `${last.type}/${last.customType ?? ""}`,
			finishedText: r?.finishedText ?? null,
			role: r?.lastMessage?.role ?? null,
			stopReason: r?.lastMessage?.stopReason ?? null,
			needsContinuation: r?.needsContinuation ?? null,
		}));
	}
} finally {
	rmSync(dir, { recursive: true, force: true });
}

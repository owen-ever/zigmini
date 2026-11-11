// Independent verifier probe for plan item 4. Runs real helper builds against fresh-sentinel fixtures.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { prepareText } from "../../../../../../src/attachments/prepare.ts";
import { readNativeDocument } from "../../../../../../src/attachments/document-reader.ts";

const repo = resolve(import.meta.dir, "../../../../../..");
const home = process.env.HOME as string;
const work = join(import.meta.dir, "work");
const sha = (v: string | Uint8Array) => createHash("sha256").update(v).digest("hex");
const results: Record<string, unknown> = {};
const failures: string[] = [];
const check = (name: string, ok: boolean, detail?: unknown) => {
	results[name] = { ok, detail };
	if (!ok) failures.push(name);
	console.log(ok ? "PROBE_OK" : "PROBE_FAIL", name, detail === undefined ? "" : JSON.stringify(detail));
};
async function run(args: string[], input?: Uint8Array, extra: Record<string, string> = {}) {
	const child = Bun.spawn(args, { cwd: work, stdin: input ? new Blob([Uint8Array.from(input)]) : "ignore", stdout: "pipe", stderr: "pipe",
		env: { HOME: work, PATH: process.env.PATH as string, TMPDIR: work, LANG: "en_US.UTF-8", ...extra } });
	const timer = setTimeout(() => child.kill("SIGKILL"), 120_000);
	const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
	clearTimeout(timer);
	return { exit, stdout, stderr };
}
const proto = join(repo, "host/document-reader/Protocol.swift");
const docSrc = join(repo, "host/document-reader/DocumentRead.swift");
async function compile(out: string, source: string, defines: string[]) {
	const r = await run(["xcrun", "swiftc", "-parse-as-library", "-target", "arm64-apple-macosx27.0", "-module-cache-path", join(work, "mc"),
		...defines.flatMap(d => ["-D", d]), proto, source, "-o", out, "-framework", "PDFKit", "-framework", "Vision", "-framework", "CoreText"]);
	if (r.exit !== 0) throw new Error("compile failed " + out + " " + r.stderr.slice(0, 2000));
}
const FIXED_ID = "80000000-0000-4000-8000-000000000004";
const bin = join(work, "document-reader");
async function invoke(binary: string, original: Uint8Array, operation: string, options: object) {
	const body = JSON.stringify({ version: 1, requestId: FIXED_ID, operation, originalBase64: Buffer.from(original).toString("base64"), options });
	const r = await run([binary, ...(operation === "document.ocr" ? ["--ocr"] : [])], new TextEncoder().encode(body));
	return { exit: r.exit, frame: r.stdout.trim() ? JSON.parse(r.stdout.trim().split("\n")[0] as string) : undefined, stderr: r.stderr };
}
const section = (text: string, page: number) => {
	const native = text.split(`[Page ${page} native]\n`)[1]?.split(`[Page ${page} OCR]`)[0] ?? "";
	const ocr = text.split(`[Page ${page} OCR]\n`)[1]?.split(`[Page ${page + 1} native]`)[0] ?? "";
	return { native, ocr };
};

mkdirSync(work, { recursive: true });
try {
	await compile(bin, docSrc, ["DOCUMENT_READER_MAIN", "DOCUMENT_READER_TESTING"]);
	// Fresh sentinels: the helper has never seen these strings, so no canned answer can match.
	const generator = readFileSync(join(repo, "test/fixtures/attachments/documents/Generate.swift"), "utf8")
		.replace("BLUE ORCHID SEVEN", "GREEN MAPLE FOUR").replace("파란 하늘 문서 확인", "노란 바람 기록 완료")
		.replace("NATIVE HEADER 829", "NATIVE FOOTER 316").replace("NATIVE ORCHID 742", "NATIVE CEDAR 518");
	const genSource = join(work, "Generate.swift");
	writeFileSync(genSource, generator);
	const gen = await run(["xcrun", "swiftc", "-parse-as-library", "-target", "arm64-apple-macosx27.0", "-module-cache-path", join(work, "mc"),
		genSource, "-o", join(work, "gen"), "-framework", "PDFKit", "-framework", "CoreText"]);
	if (gen.exit !== 0) throw new Error("gen " + gen.stderr.slice(0, 2000));
	const fx = join(work, "fx"); mkdirSync(fx);
	const made = await run([join(work, "gen"), fx]);
	if (made.exit !== 0) throw new Error("fixtures " + made.stderr.slice(0, 500));
	const load = (n: string) => new Uint8Array(readFileSync(join(fx, n + ".pdf")));

	const scan = load("scan"), mixed = load("mixed"), blank = load("blank"), all = load("all");
	// Scanned: native extraction must be empty, so OCR is the only source of the sentinels.
	const scanText = await invoke(bin, scan, "document.text", { format: "pdf" });
	const scanNative = scanText.frame.content[0].text as string;
	check("scan_has_no_native_text", scanText.exit === 0 && scanNative.trim() === "", { nativeChars: scanNative.length, coverage: scanText.frame.coverage });
	const scanOcr = await invoke(bin, scan, "document.ocr", { format: "pdf" });
	const so = section(scanOcr.frame.content[0].text, 1);
	console.log("OCR_SCAN_TEXT", JSON.stringify(scanOcr.frame.content[0].text));
	check("scan_ocr_reads_fresh_en_and_ko", scanOcr.exit === 0 && so.ocr.includes("GREEN MAPLE FOUR") && so.ocr.includes("노란 바람 기록 완료") && so.native.trim() === "",
		{ coverage: scanOcr.frame.coverage, originalMatches: scanOcr.frame.originalSha256 === sha(scan), digestMatches: scanOcr.frame.representationSha256 === sha(scanOcr.frame.content[0].text) });
	check("scan_ocr_label", JSON.stringify(scanOcr.frame.coverage.pages) === '[{"page":1,"representation":"ocr-text"}]');
	const rev = /"stage":"ocr-config","revision":(\d+)/.exec(scanOcr.stderr);
	check("ocr_config_revision_reported", !!rev && /"languages":\["ko-KR","en-US"\]/.test(scanOcr.stderr), { revision: rev?.[1] });
	// Mixed: native header stays native, raster sentinels come only from OCR.
	const mixedText = await invoke(bin, mixed, "document.text", { format: "pdf" });
	const mt = mixedText.frame.content[0].text as string;
	check("mixed_native_excludes_raster_sentinels", mt.includes("NATIVE FOOTER 316") && !mt.includes("GREEN MAPLE") && !mt.includes("노란"), { mt });
	const mixedOcr = await invoke(bin, mixed, "document.ocr", { format: "pdf" });
	const mo = section(mixedOcr.frame.content[0].text, 1);
	console.log("OCR_MIXED_TEXT", JSON.stringify(mixedOcr.frame.content[0].text));
	check("mixed_ocr_keeps_native_and_raster", mixedOcr.exit === 0 && mo.native.includes("NATIVE FOOTER 316") && mo.ocr.includes("GREEN MAPLE FOUR") && mo.ocr.includes("노란 바람 기록 완료"), { coverage: mixedOcr.frame.coverage });
	// Multi-page order and labels.
	const allOcr = await invoke(bin, all, "document.ocr", { format: "pdf" });
	const allT = allOcr.frame.content[0].text as string;
	check("all_ocr_pages", allOcr.exit === 0 && [1, 2, 3, 4].every(p => allT.includes(`[Page ${p} native]`) && allT.includes(`[Page ${p} OCR]`))
		&& allOcr.frame.coverage.pages.every((p: { representation: string }) => p.representation === "ocr-text"), { coverage: allOcr.frame.coverage });
	// Blank claim: nothing may ever be labelled verified-blank from empty native text.
	for (const [name, bytes, op] of [["scan", scan, "document.inspect"], ["blank", blank, "document.inspect"], ["all", all, "document.inspect"],
		["scan", scan, "document.text"], ["blank", blank, "document.text"], ["blank", blank, "document.ocr"], ["all", all, "document.ocr"]] as const) {
		const r = await invoke(bin, bytes, op, { format: "pdf" });
		const reps = r.frame.coverage.pages.map((p: { representation: string }) => p.representation);
		check(`no_blank_label_${name}_${op}`, r.exit === 0 && !reps.some((x: string) => /blank/.test(x)), { reps });
	}
	const inspect = await invoke(bin, all, "document.inspect", { format: "pdf" });
	check("inspect_empty_native_is_renderable", JSON.stringify(inspect.frame.coverage.pages.map((p: { representation: string }) => p.representation))
		=== '["native-text","rendered-image","native-text","rendered-image"]', { pages: inspect.frame.coverage.pages });
	// Vision route must rasterize without OCR.
	const pages = await invoke(bin, all, "document.pages", { format: "pdf", firstPage: 2, pageLimit: 2 });
	check("pages_route_runs_no_ocr", pages.exit === 0 && !pages.stderr.includes('"stage":"ocr"') && !pages.stderr.includes("bootstrap-recognize") && pages.frame.content.length === 2, { stages: pages.stderr.split("\n").length });

	// CP949 from an independent encoder.
	const iconv = async (text: string, enc: string) => new Uint8Array(await Bun.$`printf %s ${text} | iconv -f UTF-8 -t ${enc}`.arrayBuffer());
	const sentinel = "노란 바람 똠방각하 뷁";
	const cp = await iconv(sentinel, "CP949");
	const cpOut = await invoke(bin, cp, "document.text", { format: "txt", encoding: "cp949" });
	check("cp949_exact_decode", cpOut.exit === 0 && cpOut.frame.content[0].text === sentinel && cpOut.frame.originalSha256 === sha(cp), { text: cpOut.frame.content?.[0]?.text });
	const none = await invoke(bin, cp, "document.text", { format: "txt" });
	check("cp949_without_choice_is_encoding_required", none.exit !== 0 && none.frame.code === "encoding_required", none.frame);
	const euc = await invoke(bin, cp, "document.text", { format: "txt", encoding: "euc-kr" });
	check("cp949_only_refused_as_euckr", euc.exit !== 0 && euc.frame.code === "unsupported_encoding", euc.frame);
	const bad = await invoke(bin, Uint8Array.of(0xc7, 0xff, 0xff), "document.text", { format: "txt", encoding: "cp949" });
	check("invalid_cp949_refused", bad.exit !== 0 && bad.frame.code === "unsupported_encoding", bad.frame);
	const eucPlain = await iconv("노란 바람", "EUC-KR");
	const eucOut = await invoke(bin, eucPlain, "document.text", { format: "txt", encoding: "euc-kr" });
	check("euckr_exact_decode", eucOut.exit === 0 && eucOut.frame.content[0].text === "노란 바람", {});
	// The real TS path through the supervisor.
	const manifest = { executable: bin, privateHome: work, sourceSha256: sha(Buffer.concat([readFileSync(proto), readFileSync(docSrc)])), buildSha256: sha(readFileSync(bin)) };
	const { chmodSync } = await import("node:fs"); chmodSync(work, 0o700);
	const context = { signal: new AbortController().signal, isCurrent: () => true };
	const prepared = await prepareText(cp, { format: "txt", encoding: "cp949", helperSourceSha256: manifest.sourceSha256, helperBuildSha256: manifest.buildSha256 }, { build: manifest, context });
	check("prepare_cp949_through_supervisor", prepared.text === sentinel && prepared.originalSha256 === sha(cp), { encoding: prepared.encoding });
	let noChoice = "";
	try { await prepareText(cp, { format: "txt", helperSourceSha256: manifest.sourceSha256, helperBuildSha256: manifest.buildSha256 }, { build: manifest, context }); } catch (e) { noChoice = (e as { code: string }).code; }
	check("prepare_cp949_no_guess", noChoice === "encoding_required", { noChoice });
	const viaSup = await readNativeDocument(manifest, { original: scan, operation: "document.ocr", options: { format: "pdf" } }, context);
	const supText = viaSup.content[0]?.type === "text" ? viaSup.content[0].text : "";
	check("supervisor_ocr_reads_fresh_sentinels", supText.includes("GREEN MAPLE FOUR") && supText.includes("노란 바람 기록 완료") && viaSup.ocrRevision >= 1, { ocrRevision: viaSup.ocrRevision });

	// Fresh sandbox probes: unmodified policy, extended actions, and a no-policy control.
	const target = join(work, "owned-secret.txt"); writeFileSync(target, "probe-target");
	const hostFile = join(repo, "package.json");
	for (const mode of [[], ["--ocr"]]) {
		const label = mode.length ? "ocr" : "plain";
		for (const path of [target, hostFile]) {
			const r = await run([bin, "--isolation-probe", ...mode], undefined, { DOCUMENT_OWNED_PROBE: path });
			check(`shipped_probe_denies_${label}_${path === target ? "owned" : "host"}`, r.exit === 0 && JSON.parse(r.stdout).fileDenied === true && JSON.parse(r.stdout).networkDenied === true, r.stdout.trim());
		}
	}
	const extension = `
                if ProcessInfo.processInfo.environment["PROBE_EXT"] != nil {
                    let readFd = open(path, O_RDONLY | O_NOFOLLOW); let readErr = errno; if readFd >= 0 { close(readFd) }
                    let writeFd = open(path + ".created", O_WRONLY | O_CREAT, 0o600); let writeErr = errno; if writeFd >= 0 { close(writeFd) }
                    let socketFd = socket(AF_INET, SOCK_STREAM, 0); var connectResult: Int32 = -2; var connectErr: Int32 = 0
                    if socketFd >= 0 {
                        var addr = sockaddr_in(); addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size); addr.sin_family = sa_family_t(AF_INET)
                        addr.sin_port = UInt16(ProcessInfo.processInfo.environment["PROBE_PORT"]!)!.bigEndian; addr.sin_addr.s_addr = inet_addr("127.0.0.1")
                        connectResult = withUnsafePointer(to: &addr) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(socketFd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }
                        connectErr = errno; close(socketFd)
                    }
                    var pid: pid_t = 0; let argv: [UnsafeMutablePointer<CChar>?] = [strdup("/usr/bin/true"), nil]
                    let spawnResult = posix_spawn(&pid, "/usr/bin/true", nil, nil, argv, environ)
                    print("{\\"read\\":\\(readFd),\\"readErr\\":\\(readErr),\\"write\\":\\(writeFd),\\"writeErr\\":\\(writeErr),\\"connect\\":\\(connectResult),\\"connectErr\\":\\(connectErr),\\"spawn\\":\\(spawnResult)}")
                    exit(0)
                }
`;
	const original = readFileSync(docSrc, "utf8");
	const marker = 'let fd = open(path, O_RDONLY | O_NOFOLLOW)';
	if (!original.includes(marker) || !original.includes("try isolate(ocr: ocr)")) throw new Error("probe markers moved");
	const ext = original.replace(marker, extension + marker);
	const extPath = join(work, "ExtSandbox.swift"), ctlPath = join(work, "ExtControl.swift");
	writeFileSync(extPath, ext);
	writeFileSync(ctlPath, ext.replace("try isolate(ocr: ocr)", 'DocumentRead.event("isolated")'));
	const extBin = join(work, "ext-sandbox"), ctlBin = join(work, "ext-control");
	await compile(extBin, extPath, ["DOCUMENT_READER_MAIN", "DOCUMENT_READER_TESTING"]);
	await compile(ctlBin, ctlPath, ["DOCUMENT_READER_MAIN", "DOCUMENT_READER_TESTING"]);
	let connections = 0;
	const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { open(s) { connections++; s.end(); }, data() {} } });
	const env = { DOCUMENT_OWNED_PROBE: target, PROBE_EXT: "1", PROBE_PORT: String(listener.port) };
	const parse = (s: string) => JSON.parse(s.trim().split("\n").pop() as string);
	const control = await run([ctlBin, "--isolation-probe"], undefined, env);
	const controlJson = parse(control.stdout);
	const afterControl = connections;
	check("control_without_policy_can_do_everything", controlJson.read >= 0 && controlJson.write >= 0 && controlJson.connect === 0 && controlJson.spawn === 0 && afterControl === 1, { controlJson, afterControl });
	const createdByControl = target + ".created";
	if (existsSync(createdByControl)) renameSync(createdByControl, createdByControl + ".control");
	for (const mode of [[], ["--ocr"]]) {
		const label = mode.length ? "ocr" : "plain";
		const before = connections;
		const r = await run([extBin, "--isolation-probe", ...mode], undefined, env);
		const j = parse(r.stdout);
		check(`extended_policy_denies_${label}`, j.read === -1 && [1, 13].includes(j.readErr) && j.write === -1 && [1, 13].includes(j.writeErr)
			&& j.connect === -1 && [1, 13].includes(j.connectErr) && j.spawn !== 0 && connections === before && !existsSync(createdByControl), { j, newConnections: connections - before });
	}
	listener.stop(true);
	// A production build must not honour the test-only probe.
	const prod = join(work, "document-reader-prod");
	await compile(prod, docSrc, ["DOCUMENT_READER_MAIN"]);
	const prodProbe = await run([prod, "--isolation-probe"], undefined, { DOCUMENT_OWNED_PROBE: target });
	check("production_build_has_no_probe_output", !prodProbe.stdout.includes("fileDenied"), { exit: prodProbe.exit });
	const prodText = await invoke(prod, load("text"), "document.text", { format: "pdf" });
	check("production_build_reads", prodText.exit === 0 && prodText.frame.content[0].text.includes("NATIVE CEDAR 518"));
} finally {
	const dest = join(home, ".Trash", `verify-t4-work-${Date.now()}`);
	if (existsSync(work)) { renameSync(work, dest); console.log("PROBE_CLEANUP", dest.replace(home, "~")); }
	console.log("PROBE_RESULT_JSON", JSON.stringify({ failures, count: Object.keys(results).length }));
}
process.exit(failures.length ? 1 : 0);

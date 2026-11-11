import { afterAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { build as buildTestSelector, cleanup as cleanupSelector, fixture as selectorFixture } from "../fixtures/attachments/host-selector/harness.ts";
import { startInboxServer } from "../fixtures/inbox-server.ts";
import { readNativeDocument } from "../../src/attachments/document-reader.ts";
import { DOCUMENT_ASSET_DIR, DOCUMENT_MANIFEST, DOCUMENT_READER, documentLaunchProblems } from "../../scripts/package-shape.ts";
import { ROOT } from "./document-package.guards.ts";

// Run only through test:documents:native (the name has no .test, so portable runs never collect it). The helpers here
// are the shipped binaries in assets/document-reader, found the way src/main.ts finds them.

const dir = process.env.ZGW_DOCUMENT_READER_DIR ?? join(ROOT, DOCUMENT_ASSET_DIR);

function minimalPdf(text: string): Uint8Array {
	const stream = `BT /F1 24 Tf 20 40 Td (${text}) Tj ET`;
	const objects = [
		"<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>",
		"<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 100]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
		`<</Length ${stream.length}>>\nstream\n${stream}\nendstream`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
	];
	let body = "%PDF-1.4\n";
	const offsets = objects.map((object, index) => {
		const offset = body.length;
		body += `${index + 1} 0 obj\n${object}\nendobj\n`;
		return offset;
	});
	const xref = body.length;
	body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
	body += `trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
	return new TextEncoder().encode(body);
}

function withHome<T>(run: (home: string) => Promise<T> | T): Promise<T> | T {
	const home = mkdtempSync(join(tmpdir(), "zgw-docnative-"));
	chmodSync(home, 0o700);
	const finish = () => rmSync(home, { recursive: true, force: true });
	try {
		const value = run(home);
		if (value instanceof Promise) return value.finally(finish);
		finish();
		return value;
	} catch (error) {
		finish();
		throw error;
	}
}

test("the shipped document-reader reads a real PDF through the gateway's lookup contract", () => withHome(async (home) => {
	const manifest = JSON.parse(readFileSync(join(dir, DOCUMENT_MANIFEST), "utf8")) as { sourceSha256: string; buildSha256: string };
	const result = await readNativeDocument(
		{ executable: join(dir, DOCUMENT_READER), sourceSha256: manifest.sourceSha256, buildSha256: manifest.buildSha256, privateHome: home },
		{ original: minimalPdf("ZIGPACKAGE"), operation: "document.text", options: { format: "pdf" } as never },
		{ signal: new AbortController().signal, isCurrent: () => true });
	expect(JSON.stringify(result)).toContain("ZIGPACKAGE");
}), 120_000);

test("the shipped document-reader refuses a changed manifest hash", () => withHome(async (home) => {
	const manifest = JSON.parse(readFileSync(join(dir, DOCUMENT_MANIFEST), "utf8")) as { sourceSha256: string };
	await expect(readNativeDocument(
		{ executable: join(dir, DOCUMENT_READER), sourceSha256: manifest.sourceSha256, buildSha256: "0".repeat(64), privateHome: home },
		{ original: minimalPdf("ZIGPACKAGE"), operation: "document.text", options: { format: "pdf" } as never },
		{ signal: new AbortController().signal, isCurrent: () => true })).rejects.toThrow(/native_reader_unavailable/);
}), 120_000);

afterAll(cleanupSelector);

const fileSha = (path: string): string => createHash("sha256").update(readFileSync(path)).digest("hex");
interface Tamper { readonly manifest?: (value: Record<string, unknown>) => unknown; readonly removeManifest?: boolean; readonly removeSelector?: boolean }

/** A real gateway on its own home and port. Only the selector's Home root is a fixture, through its test-only build flag. */
async function pickerStatus(tamper: Tamper): Promise<{ readonly status: number; readonly body: { error?: string; currentDirectoryToken?: string; pickerId?: string }; readonly listStatus: number | null }> {
	const world = selectorFixture();
	const assets = join(world.temp, "assets");
	mkdirSync(assets, { mode: 0o700 });
	copyFileSync(await buildTestSelector(), join(assets, "host-selector"));
	copyFileSync(join(dir, DOCUMENT_READER), join(assets, DOCUMENT_READER));
	const identity = (name: string) => ({ sourceSha256: "a".repeat(64), buildSha256: fileSha(join(assets, name)) });
	const manifest = { sourceSha256: "a".repeat(64), buildSha256: fileSha(join(assets, DOCUMENT_READER)), executables: { [DOCUMENT_READER]: identity(DOCUMENT_READER), "host-selector": identity("host-selector") } };
	if (!tamper.removeManifest) writeFileSync(join(assets, DOCUMENT_MANIFEST), JSON.stringify(tamper.manifest ? tamper.manifest(manifest) : manifest));
	if (tamper.removeSelector) rmSync(join(assets, "host-selector"));
	const server = await startInboxServer({
		cleanupRoot: async (root) => renameSync(root, join(homedir(), ".Trash", `${basename(root)}-${Date.now()}`)),
		env: { ZGW_DOCUMENT_READER_DIR: assets, HOST_SELECTOR_TEST_HOME: world.home, HOST_SELECTOR_TEST_COMPUTER: world.computer },
	});
	try {
		const headers = { Origin: server.webUrl, "x-zigmini-host-files": "1", "content-type": "application/json" };
		const opened = await fetch(`${server.webUrl}/api/host-file-pickers`, { method: "POST", headers, body: JSON.stringify({ convId: "main", draftId: "11111111-1111-4111-8111-111111111111" }) });
		const body = await opened.json() as { error?: string; currentDirectoryToken?: string; pickerId?: string };
		if (opened.status !== 200) return { status: opened.status, body, listStatus: null };
		const cookie = opened.headers.get("set-cookie")!.split(";")[0]!;
		const listed = await fetch(`${server.webUrl}/api/host-file-pickers/${body.pickerId}/list`, { method: "POST", headers: { ...headers, cookie }, body: JSON.stringify({ directoryToken: body.currentDirectoryToken }) });
		return { status: opened.status, body, listStatus: listed.status };
	} finally {
		await server.stop();
	}
}

const refused = { status: 503, error: "host_selector_unavailable" };
const selected = (value: Awaited<ReturnType<typeof pickerStatus>>) => ({ status: value.status, error: value.body.error });

test("the real gateway runs the selector through the host-selector file named in the manifest", async () => {
	const result = await pickerStatus({});
	expect(result.status).toBe(200);
	expect(result.listStatus).toBe(200);
}, 180_000);

test("the real gateway refuses a host-selector whose hash differs from the manifest", async () => {
	expect(selected(await pickerStatus({ manifest: (value) => {
		const executables = value.executables as Record<string, unknown>;
		return { ...value, executables: { ...executables, "host-selector": { sourceSha256: "a".repeat(64), buildSha256: "0".repeat(64) } } };
	} }))).toEqual(refused);
}, 180_000);

test("the real gateway keeps the selector closed when host-selector is missing", async () => {
	expect(selected(await pickerStatus({ removeSelector: true }))).toEqual(refused);
}, 180_000);

test("the real gateway keeps the selector closed when the manifest is missing", async () => {
	expect(selected(await pickerStatus({ removeManifest: true }))).toEqual(refused);
}, 180_000);

test("the real gateway keeps the selector closed for a manifest with no executable hashes", async () => {
	expect(selected(await pickerStatus({ manifest: ({ sourceSha256, buildSha256 }) => ({ sourceSha256, buildSha256 }) }))).toEqual(refused);
}, 180_000);

test("both shipped helpers start with no compiler on PATH and report real OCR support", () => withHome((home) => {
	const launched = documentLaunchProblems(dir, home);
	expect(launched.problems).toEqual([]);
	expect(launched.selfTest?.ocrLanguages).toEqual(["ko-KR", "en-US"]);
	expect(launched.selfTest?.ocrRevision).toBeGreaterThan(0);
}), 180_000);

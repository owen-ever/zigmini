// Q17: run with PATH=/nonexistent/no-compiler and ZGW_DOCUMENT_READER_DIR set to the extracted package's helper folder.
import { chmodSync, existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const packageRoot = process.argv[2]!;
const dir = process.env.ZGW_DOCUMENT_READER_DIR!;
const shape = await import(join(packageRoot, "scripts/package-shape-copy.ts")) as typeof import("../../../../../scripts/package-shape.ts");
const { readNativeDocument } = await import(join(packageRoot, "src/attachments/document-reader.ts")) as typeof import("../../../../../src/attachments/document-reader.ts");
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as { sourceSha256: string; buildSha256: string; executables: Record<string, { sourceSha256: string; buildSha256: string }> };
const home = mkdtempSync(join(process.env.TMPDIR!, "q17-private-"));
chmodSync(home, 0o700);

const stream = "BT /F1 24 Tf 20 40 Td (Q17PACKAGE) Tj ET";
const objects = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>",
	"<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 100]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
	`<</Length ${stream.length}>>\nstream\n${stream}\nendstream`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
let body = "%PDF-1.4\n";
const offsets = objects.map((object, index) => { const at = body.length; body += `${index + 1} 0 obj\n${object}\nendobj\n`; return at; });
const xref = body.length;
body += `xref\n0 6\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;

const probe = shape.probeDocumentDir(dir);
const read = await readNativeDocument(
	{ executable: join(dir, "document-reader"), sourceSha256: manifest.sourceSha256, buildSha256: manifest.buildSha256, privateHome: home },
	{ original: new TextEncoder().encode(body), operation: "document.text", options: { format: "pdf" } as never },
	{ signal: new AbortController().signal, isCurrent: () => true });
console.log(`Q17_JSON ${JSON.stringify({
	path: process.env.PATH, swiftcOnPath: Bun.which("swiftc"), xcrunOnPath: Bun.which("xcrun"),
	probe,
	documentReader: { covered: "self-test, sandbox, real PDF read through readNativeDocument with the manifest keys src/main.ts reads", textFound: JSON.stringify(read).includes("Q17PACKAGE") },
	hostSelector: { covered: "launch and refusal of a document operation, no PDFKit or Vision link; no real directory was listed", exists: existsSync(join(dir, "host-selector")), mode: (statSync(join(dir, "host-selector")).mode & 0o777).toString(8) },
})}`);

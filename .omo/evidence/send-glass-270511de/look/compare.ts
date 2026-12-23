// Work 270511de: one picture that puts the mockup, the web and the app next to each other.
//   bun compare.ts <look folder> <output png> <title> <sheet.json>
// sheet.json: { "columns": ["..."], "rows": [{ "name": "...", "pictures": ["file.png" | null, ...] }] }; files are in the look folder.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [folder, out, title, sheetFile] = process.argv.slice(2);
if (!folder || !out || !title || !sheetFile) throw new Error("usage: bun compare.ts <look folder> <output png> <title> <sheet.json>");
const sheet = JSON.parse(readFileSync(sheetFile, "utf8")) as { columns: string[]; rows: { name: string; pictures: (string | null)[] }[] };
// The lower right part of the 390 x 220 stage, where the two buttons stand, at twice its size.
const cell = (file: string | null) => file === null ? '<div class="none">확인하지 못함</div>'
	: '<div class="crop"><img src="data:image/png;base64,' + readFileSync(join(folder, file)).toString("base64") + '"></div>';
const html = '<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>' +
	'body{margin:0;padding:28px;background:#e4e7f1;color:#172033;font:16px/1.5 "Apple SD Gothic Neo",sans-serif;width:max-content}h1{font-size:22px;margin:0 0 18px}' +
	'table{border-collapse:separate;border-spacing:14px 12px;margin:-12px -14px}th{text-align:left;font-size:16px}td.name{font-weight:600;max-width:120px}' +
	'.crop{width:400px;height:240px;overflow:hidden;border-radius:14px;position:relative}.crop img{position:absolute;width:780px;height:440px;right:0;bottom:0}' +
	'.none{width:400px;height:240px;border-radius:14px;border:2px dashed #8b93a8;display:grid;place-items:center}</style></head><body><h1></h1><table><thead><tr><th></th>' +
	sheet.columns.map((name) => "<th>" + Bun.escapeHTML(name) + "</th>").join("") + "</tr></thead><tbody>" +
	sheet.rows.map((row) => '<tr><td class="name">' + Bun.escapeHTML(row.name) + "</td>" + row.pictures.map((file) => "<td>" + cell(file) + "</td>").join("") + "</tr>").join("") + "</tbody></table></body></html>";
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(html.replace("<h1></h1>", "<h1>" + Bun.escapeHTML(title) + "</h1>"), { headers: { "content-type": "text/html; charset=utf-8" } }) });
const profile = mkdtempSync(join(tmpdir(), "zgw-send-glass-compare-"));
const width = 200 + sheet.columns.length * 430, height = 140 + sheet.rows.length * 256;
const chrome = Bun.spawn(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--mute-audio", "--no-first-run", "--no-default-browser-check",
	"--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--user-data-dir=" + profile, "--window-size=" + width + "," + height, "--force-device-scale-factor=1.5",
	"--hide-scrollbars", "--screenshot=" + join(profile, "shot.png"), "http://127.0.0.1:" + server.port + "/"], { env: process.env, stdin: "ignore", stdout: "ignore", stderr: "ignore", timeout: 60_000 });
try {
	if (await chrome.exited !== 0) throw new Error("chrome_failed");
	writeFileSync(out, readFileSync(join(profile, "shot.png")));
	console.log("COMPARE_DONE");
} finally {
	chrome.kill();
	await server.stop(true);
	rmSync(profile, { recursive: true, force: true });
}

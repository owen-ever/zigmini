// Work 2818469f: the font item in the renewed settings, by hand of a script, in Aside background tabs.
//   bun renewal-look.ts <font file> <output folder> [part of a case name]
// One isolated gateway; every case is a material (liquid, lite), a theme and a width, and goes through upload, sample, use, back to the
// default and delete. The file reaches the page's own file input as a File, because Aside opens no file dialog.
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { startRig } from "../rig.ts";

const [fontFile, out, only = ""] = process.argv.slice(2) as [string, string, string?];
mkdirSync(out, { recursive: true });
const CASES = (["liquid", "lite"] as const).flatMap((material) => (["light", "dark"] as const).flatMap((theme) =>
	([[1440, 900], [390, 844]] as const).map(([width, height]) => ({ name: `${material}-${theme}-${width}`, material, theme, width, height, language: material === "liquid" ? "ko" : "en" }))))
	.filter(({ name }) => name.includes(only));

const rig = await startRig();
const files = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response(Bun.file(fontFile), { headers: { "access-control-allow-origin": "*" } }) });

const script = (one: (typeof CASES)[number]) => `
const CASE = ${JSON.stringify(one)}, FONT = ${JSON.stringify({ url: `http://127.0.0.1:${files.port}/`, name: basename(fontFile) })};
const tab = (await openTab(${JSON.stringify(`${rig.web}/`)})) ?? page;
const until = (body, arg) => tab.evaluate(async ({ body, arg }) => {
	const what = new Function("arg", "return (" + body + ")");
	for (const end = performance.now() + 6000; performance.now() < end;) { if (what(arg)) return true; await new Promise((done) => setTimeout(done, 40)); }
	return false;
}, { body, arg });
const seen = {};
const step = async (name, ok) => { seen[name] = ok; if (!ok) throw new Error("step failed: " + name); };
const shoot = async (name) => {
	await tab.evaluate(async () => { document.getElementById("font-settings").scrollIntoView({ block: "center" }); await document.fonts.ready; await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); });
	console.log("PICTURE " + name + " " + Buffer.from(await tab.screenshot({ type: "jpeg", quality: 80 })).toString("base64"));
};
const layout = () => tab.evaluate(() => {
	const row = document.getElementById("font-settings"), card = row.closest(".set-card").getBoundingClientRect(), wrong = [];
	for (const node of row.querySelectorAll("*")) {
		if (!node.checkVisibility()) continue;
		const box = node.getBoundingClientRect(), name = node.id || node.className || node.tagName;
		if (box.left < card.left - 1 || box.right > card.right + 1) wrong.push(name + " leaves the card");
		if (node.tagName !== "SELECT" && node.scrollWidth > node.clientWidth + 1 && node.clientWidth > 0) wrong.push(name + " is cut");
	}
	return { wrong, page: document.documentElement.scrollWidth <= innerWidth, buttons: [...row.querySelectorAll("button")].filter((node) => node.checkVisibility()).map((node) => Math.round(node.getBoundingClientRect().height)) };
});
try {
	await tab.setViewportSize({ width: CASE.width, height: CASE.height });
	await tab.evaluate(({ theme, material }) => { localStorage.setItem("zgw.theme", theme); localStorage.setItem("zgw.lite", material === "lite" ? "1" : "0"); }, CASE);
	await tab.reload();
	await step("the chat shows", await until('document.body?.innerText.includes("The last line")'));
	for (let i = 0; i < 3; i++) await tab.keyboard.press("Escape");
	seen.look = await tab.evaluate(() => ({ theme: document.documentElement.dataset.theme, lite: document.documentElement.hasAttribute("data-lite"), page: getComputedStyle(document.body).backgroundColor, code: getComputedStyle(document.querySelector(".msg-text pre code")).fontFamily.split(",")[0] }));
	await tab.evaluate(() => { document.getElementById("toggle-settings").click(); document.querySelector('[data-show-pane="display"]').click(); });
	await step("the font row shows under low-spec mode", await until('document.getElementById("font-settings").checkVisibility() && document.getElementById("font-settings").previousElementSibling.id === "toggle-lite-row" && !document.getElementById("font-upload").disabled'));
	seen.defaultLayout = await layout();
	await shoot("1-default");
	await tab.evaluate(async ({ url, name }) => {
		const input = document.getElementById("font-file"), data = new DataTransfer();
		data.items.add(new File([await (await fetch(url)).arrayBuffer()], name));
		input.files = data.files;
		input.dispatchEvent(new Event("change", { bubbles: true }));
	}, FONT);
	await step("uploaded, shown and not in use", await until('document.getElementById("font-choice").value !== "" && !document.getElementById("font-use").disabled && document.documentElement.style.getPropertyValue("--font-ui") === ""'));
	await step("the sample has its font", await until('document.getElementById("font-sample").style.fontFamily.includes("zgw-font-") && [...document.fonts].some((face) => face.family.includes("zgw-font-") && face.status === "loaded")'));
	seen.sampleLayout = await layout();
	await shoot("2-sample");
	await tab.evaluate(() => document.getElementById("font-use").click());
	await step("in use on the whole page", await until('getComputedStyle(document.body).fontFamily.includes("zgw-font-") && getComputedStyle(document.getElementById("font-upload")).fontFamily.includes("zgw-font-") && document.getElementById("font-use").disabled'));
	seen.codeKeepsMono = await tab.evaluate(() => getComputedStyle(document.querySelector(".msg-text pre code")).fontFamily.split(",")[0]);
	seen.inUseLayout = await layout();
	await shoot("3-in-use");
	seen.id = await tab.evaluate(() => { const list = document.getElementById("font-choice"), id = list.value; list.value = ""; list.dispatchEvent(new Event("change", { bubbles: true })); document.getElementById("font-use").click(); return id; });
	await step("back to the default", await until('getComputedStyle(document.body).fontFamily.includes("Pretendard Variable") && !getComputedStyle(document.body).fontFamily.includes("zgw-font-") && document.documentElement.style.getPropertyValue("--font-ui") === "" && !document.getElementById("font-choice").disabled'));
	await tab.evaluate((id) => { const list = document.getElementById("font-choice"); list.value = id; list.dispatchEvent(new Event("change", { bubbles: true })); document.getElementById("font-delete").click(); }, seen.id);
	await step("delete asks first", await until('document.getElementById("font-confirm").checkVisibility() && document.activeElement.id === "font-delete-keep"'));
	seen.deleteLayout = await layout();
	await shoot("4-delete");
	await tab.evaluate(() => document.getElementById("font-delete-confirm").click());
	await step("deleted", await until('![...document.getElementById("font-choice").options].some((option) => option.value === arg) && document.getElementById("font-delete").hidden', seen.id));
} catch (error) { seen.error = String(error).slice(0, 300); console.log("PICTURE failure " + Buffer.from(await tab.screenshot({ type: "jpeg", quality: 70 })).toString("base64")); }
finally {
	console.log("SEEN" + JSON.stringify(seen) + "END");
	await tab.evaluate(() => localStorage.clear()).catch(() => {});
	await closeTab(tab);
}`;

const results: Record<string, unknown>[] = [];
try {
	for (const one of CASES) {
		await fetch(`${rig.web}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: one.language }) });
		const child = Bun.spawn(["perl", "-e", "alarm shift; exec @ARGV", "60", "aside", "repl", script(one)], { stdout: "pipe", stderr: "pipe" });
		const [text, errors] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
		await child.exited;
		for (const [, name, data] of text.matchAll(/^PICTURE (\S+) (\S+)$/gm)) writeFileSync(join(out, `renewal-${one.name}-${name}.jpg`), Buffer.from(data!, "base64"));
		const seen = /SEEN(\{.*\})END/.exec(text)?.[1];
		results.push({ name: one.name, language: one.language, ...(seen ? JSON.parse(seen) as Record<string, unknown> : { error: (text + errors).replace(/PICTURE \S+ \S+/g, "").slice(-400) }) });
		console.log(JSON.stringify(results.at(-1)));
	}
} finally {
	void files.stop(true);
	await rig.stop();
}
writeFileSync(join(out, "renewal-look.json"), `${JSON.stringify({ font: basename(fontFile), results }, null, 2)}\n`);
const failed = results.filter((result) => "error" in result).length;
console.log(`RENEWAL_LOOK cases=${results.length} failed=${failed}`);
process.exit(failed > 0 ? 1 : 0);

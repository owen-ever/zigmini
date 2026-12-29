// Work 2818469f: the page when the file of the font in use is damaged or gone. bun broken-file.ts <folder with the test fonts> <output folder>
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fonts, pick, startRig, upload } from "../rig.ts";

const [testFonts, out] = process.argv.slice(2) as [string, string];
const rig = await startRig();
const file = (id: string) => join(rig.root, "home/data/fonts", `${id}.ttf`);

/** `host`: the same gateway under another name is a new address for the browser, which then has nothing cached. */
async function look(name: string, host = "127.0.0.1"): Promise<Record<string, unknown>> {
	const script = `
const tab = (await openTab(${JSON.stringify(`${rig.web.replace("127.0.0.1", host)}/`)})) ?? page;
try {
	const seen = await tab.evaluate(async () => {
		const until = async (what) => { for (const end = performance.now() + 15000; performance.now() < end;) { if (what()) return true; await new Promise((done) => setTimeout(done, 50)); } return false; };
		await until(() => document.body?.innerText.includes("The last line"));
		await until(() => [...document.fonts].some((face) => face.status === "loaded"));
		await until(() => ![...document.fonts].some((face) => face.status === "loading"));
		document.getElementById("toggle-settings").click();
		await until(() => document.getElementById("font-choice").options.length > 0 && !document.getElementById("font-choice").disabled);
		return {
			stack: getComputedStyle(document.body).fontFamily.slice(0, 44), userFont: document.documentElement.style.getPropertyValue("--font-ui"),
			shown: document.getElementById("font-choice").selectedOptions[0]?.textContent, status: document.getElementById("font-status").textContent,
			loaded: [...document.fonts].filter((face) => face.status === "loaded").map((face) => face.family),
		};
	});
	console.log("SEEN" + JSON.stringify(seen) + "END");
	console.log("PICTURE " + Buffer.from(await tab.screenshot({ type: "jpeg", quality: 75 })).toString("base64"));
	await tab.evaluate(() => localStorage.clear());
} finally { await closeTab(tab); }`;
	const child = Bun.spawn(["perl", "-e", "alarm shift; exec @ARGV", "50", "aside", "repl", script], { stdout: "pipe", stderr: "pipe" });
	const [text, errors] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	await child.exited;
	const picture = /^PICTURE (\S+)$/m.exec(text)?.[1];
	if (picture) writeFileSync(join(out, `broken-${name}.jpg`), Buffer.from(picture, "base64"));
	const seen = /SEEN(\{.*\})END/.exec(text)?.[1];
	return { name, ...(seen ? JSON.parse(seen) as Record<string, unknown> : { error: (text + errors).replace(/PICTURE \S+/, "").slice(-400) }) };
}

try {
	const id = await upload(rig.web, join(testFonts, "NanumPenScript-Regular.ttf"));
	await pick(rig.web, id);
	const results = [await look("good")];
	writeFileSync(file(id), Buffer.alloc(3000, 7));
	results.push({ ...await look("damaged"), gateway: (await fonts(rig.web)).selected });
	results.push({ ...await look("damaged-new-browser", "localhost"), gateway: (await fonts(rig.web)).selected });
	await rig.restart();
	results.push({ ...await look("damaged-after-restart"), gateway: (await fonts(rig.web)).selected });
	rmSync(file(id));
	results.push({ ...await look("gone"), gateway: (await fonts(rig.web)).selected });
	writeFileSync(join(out, "broken-file.json"), `${JSON.stringify(results, null, 2)}\n`);
	for (const result of results) console.log(JSON.stringify(result));
} finally {
	await rig.stop();
}

// Takes the pictures of the switch for public networks with the Aside CLI, over screen-server.ts. It opens its own background tab for each
// theme and width, presses the real switch, answers the pretended approval window, and closes the tab and the server at the end.
// Run from the repository: bun .omo/evidence/public-network-bebc63b9/screens.ts <folder for the pictures>
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const out = process.argv[2]!;
mkdirSync(out, { recursive: true });
const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
const port = probe.port;
await probe.stop(true);
const server = Bun.spawn([process.execPath, join(import.meta.dir, "screen-server.ts"), String(port), out], { stdout: "pipe", stderr: "inherit" });
const base = `http://127.0.0.1:${port}`;

/** Runs in Aside. The frame gives the page its width, because a tab of Aside has the width of its window. */
const visit = (name: string, page: string, width: number, height: number) => `
const tab = await openTab(${JSON.stringify(`${base}/qa/frame?w=${width}&h=${height}&page=${encodeURIComponent(page)}`)});
try {
	const run = (fn, arg) => tab.evaluate(fn, arg);
	const until = async (what, fn) => { for (let i = 0; i < 100; i++) { if (await run(fn)) return; await sleep(100); } throw new Error("not reached: " + what); };
	const qa = (path) => run((p) => fetch(p).then((r) => r.text()), path);
	const reload = async () => {
		await run(() => { document.getElementById("f").contentWindow.location.reload(); });
		await sleep(300);
		await until("the page", () => { const d = document.getElementById("f").contentDocument; return d.readyState === "complete" && d.getElementById("toggle-settings") !== null && d.getElementById("toggle-settings").onclick !== null; });
		await run(() => { const d = document.getElementById("f").contentDocument; for (const id of ["tour", "tour-skip"]) d.getElementById(id)?.click?.(); d.getElementById("toggle-settings").click(); d.querySelector('#settings-nav [data-show-pane="phone"]').click(); });
		await until("the access section", () => document.getElementById("f").contentDocument.getElementById("access-current").textContent !== "");
	};
	const seen = {};
	const shot = async (step) => {
		await run(() => { document.getElementById("f").contentDocument.getElementById("access-settings").scrollIntoView({ block: "start" }); });
		await sleep(450);
		seen[step] = await run(() => { const d = document.getElementById("f").contentDocument, s = d.getElementById("toggle-public-network"); return [d.getElementById("access-public").hidden ? "no switch" : s.getAttribute("aria-checked"), s.disabled, d.getElementById("access-message").textContent, d.getElementById("access-public-status").textContent, d.getElementById("access-settings").scrollWidth > d.getElementById("access-settings").clientWidth]; });
		const picture = await tab.locator("#f").screenshot({ type: "png" });
		await run(([at, body]) => fetch(at, { method: "POST", body }).then((r) => r.text()), ["/qa/shot?name=${name}-" + step, Buffer.from(picture).toString("base64")]);
	};
	const press = () => run(() => { document.getElementById("f").contentDocument.getElementById("toggle-public-network").click(); });
	await qa("/qa/set?on=4&rule=8702&choice=lan");
	await reload();
	await shot("1-off");
	await press();
	await until("Windows asks", () => fetch("/qa/state").then((r) => r.json()).then((s) => s.asking));
	await until("the page says so", () => document.getElementById("f").contentDocument.getElementById("access-message").textContent.length > 30 && document.getElementById("f").contentDocument.getElementById("toggle-public-network").disabled);
	await sleep(600);
	await shot("2-asking");
	await qa("/qa/answer?yes=0");
	await until("a no", () => document.getElementById("f").contentDocument.getElementById("access-public-status").textContent !== "");
	await shot("3-refused");
	await press();
	await until("Windows asks again", () => fetch("/qa/state").then((r) => r.json()).then((s) => s.asking));
	await qa("/qa/answer?yes=1");
	await until("a yes", () => document.getElementById("f").contentDocument.getElementById("toggle-public-network").getAttribute("aria-checked") === "true");
	await shot("4-on");
	await run(() => { const w = document.getElementById("f").contentWindow, c = w.document.getElementById("access-choice"); c.value = "tailscale"; c.dispatchEvent(new w.Event("change")); });
	await shot("5-another-method");
	await qa("/qa/set?on=0&rule=8702&choice=lan");
	await reload();
	await shot("6-firewall-off");
	await qa("/qa/set?silent&choice=lan");
	await reload();
	await shot("7-unread");
	await qa("/qa/set?on=2&rule=8701&choice=tailscale");
	await reload();
	await shot("8-tailscale");
	console.log("SEEN " + JSON.stringify(seen));
} finally {
	await closeTab(tab);
}`;

let failed = 0;
try {
	for (let i = 0; i < 100; i++) {
		if (await fetch(`${base}/qa/state`).then((answer) => answer.ok, () => false)) break;
		await Bun.sleep(100);
	}
	for (const [lang, theme, width, height] of [["ko", "light", 1280, 900], ["ko", "dark", 1280, 900], ["ko", "light", 390, 1000], ["ko", "dark", 390, 1000], ["en", "light", 390, 1000], ["en", "dark", 1280, 900]] as const) {
		const name = `${lang}-${theme}-${width}`;
		const child = Bun.spawn(["aside", "repl", visit(name, `lang=${lang}&theme=${theme}&decisions=0`, width, height)], { cwd: "/tmp", stdout: "pipe", stderr: "pipe" });
		const text = await new Response(child.stdout).text() + await new Response(child.stderr).text();
		const seen = /^SEEN (.+)$/m.exec(text)?.[1];
		if (seen === undefined) {
			failed += 1;
			console.log(`${name} FAILED\n${text.replaceAll(homedir(), "~")}`);
			continue;
		}
		for (const [step, line] of Object.entries(JSON.parse(seen) as Record<string, unknown>)) console.log(`${name} ${step} ${JSON.stringify(line)}`);
	}
} finally {
	server.kill();
	await server.exited;
}
process.exit(failed === 0 ? 0 : 1);

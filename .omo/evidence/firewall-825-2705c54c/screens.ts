// Takes the pictures of the notice of an unused port (bug 825) with the Aside CLI, over screen-server.ts. It opens its own background tab for
// each theme and width, presses the real button, answers the pretended approval window, and closes the tab and the server at the end.
// Run from the repository: bun .omo/evidence/firewall-825-2705c54c/screens.ts <folder for the pictures>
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
		seen[step] = await run(() => {
			const $ = (id) => document.getElementById("f").contentDocument.getElementById(id), button = $("access-unused-close"), section = $("access-settings");
			return {
				notice: $("access-unused").hidden ? null : $("access-unused-text").textContent, button: button.hidden ? "none" : button.disabled ? "locked" : button.textContent, status: $("access-unused-status").textContent,
				message: $("access-message").textContent, askAgain: !$("access-ask").hidden, switch: $("access-public").hidden ? null : $("toggle-public-network").getAttribute("aria-checked"), overflow: section.scrollWidth > section.clientWidth,
			};
		});
		const picture = await tab.locator("#f").screenshot({ type: "png" });
		await run(([at, body]) => fetch(at, { method: "POST", body }).then((r) => r.text()), ["/qa/shot?name=${name}-" + step, Buffer.from(picture).toString("base64")]);
	};
	const show = async (step, state) => { await qa("/qa/set?" + state); await reload(); await shot(step); };
	const press = async () => {
		await run(() => { document.getElementById("f").contentDocument.getElementById("access-unused-close").click(); });
		await until("Windows asks", () => fetch("/qa/state").then((r) => r.json()).then((s) => s.asking));
	};
	await show("1-notice", "on=2&rule=8701,8702&choice=lan");
	await press();
	await until("the page says so", () => { const d = document.getElementById("f").contentDocument; return d.getElementById("access-message").textContent.length > 30 && d.getElementById("access-unused-close").disabled; });
	await sleep(600);
	await shot("2-asking");
	await qa("/qa/answer?yes=0");
	await until("a no", () => document.getElementById("f").contentDocument.getElementById("access-unused-status").textContent !== "");
	await shot("3-refused");
	await press();
	await qa("/qa/answer?yes=1");
	await until("a yes", () => document.getElementById("f").contentDocument.getElementById("access-unused").hidden);
	await shot("4-closed");
	await show("5-switch-on", "on=2&rule=8701,8702&public=8702&choice=lan");
	await show("6-new-port-not-allowed", "on=2&rule=8701&choice=lan");
	await show("7-firewall-off", "on=0&rule=8701&choice=lan");
	await show("8-domain", "on=2&rule=8701,8702&choice=domain");
	await show("9-nothing-left", "on=2&rule=8702&choice=lan");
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
	for (const [lang, theme, width, height] of [["ko", "light", 1280, 900], ["ko", "dark", 1280, 900], ["ko", "light", 390, 1300], ["ko", "dark", 390, 1300], ["en", "light", 390, 1300], ["en", "dark", 1280, 900]] as const) {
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

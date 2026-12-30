// Work 2a31df47, the switches that slide: close pictures of a switch on its way, to look at its corners, its edge and its colours.
// A step of qa-host.ts:
//   {"cmd": ["bun", ".omo/evidence/switch-slide-2a31df47/closeups.ts", "<folder for pictures>", "[a pattern of the names]"]}
// Each case holds a move at five moments (0, 60, 120, 180 and 240ms), cuts the switch out of the five pictures of the page and sets
// them under each other, four times enlarged: closeups/<name>.png beside this file. The first row of a picture is the start.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type Look, repl, settings, show, step } from "./browser.ts";

const FFMPEG = "/opt/homebrew/bin/ffmpeg";
const OUT = join(import.meta.dir, "closeups");
const wide = (theme: Look["theme"]): Look => ({ width: 1440, height: 900, theme });
const phone = (theme: Look["theme"]): Look => ({ width: 390, height: 844, theme });
const MOMENTS = [0, 60, 120, 180, 240];

/** The code that tells where [selector] stands, presses [press] and takes a picture at each moment. */
const held = (selector: string, press: string, by: "press" | "go" = "press") => `
	data("box", await run("(() => { const box = " + sel(${JSON.stringify(selector)}) + ".getBoundingClientRect(); return [box.left, box.top, box.width, box.height]; })()"));
	await run("qa.${by}(" + sel(${JSON.stringify(press)}) + ")");
	for (const ms of ${JSON.stringify(MOMENTS)}) { await run("qa.at(" + ms + ")"); await shot(); }
	await run("qa.end()");`;
const WORK = `
	await run(sel("#toggle-status") + ".click()");
	await pass(30);
	await until("the cards", sel("#work-slot .ws-opens"));`;
const SHEET = `${WORK}
	await run(sel("#work-slot .ws-opens") + ".dispatchEvent(new MouseEvent('click', { bubbles: true }))");
	await until("the conversation of the work", sel(".wc-details"));
	await pass(30);
	await run(sel(".wc-details") + ".click()");
	await until("the tabs", sel("#work-detail .work-tabs"));
	await pass(40);`;
const EDITOR = `
	await run(sel("#agent-manage") + ".click()");
	await until("the list of agents", sel("#pe-agent-list [data-act=edit]"));
	await run(sel("#pe-agent-list [data-act=edit]") + ".click()");
	await until("the editor", sel("#pe-form #pe-field-notify"));
	await pass(40);${show("#pe-field-notify")}`;

export const PARTS: { readonly name: string; readonly look: Look; readonly body: string; readonly room?: number }[] = [
	{ name: "theme-light-to-dark-1440", look: wide("light"), body: `${settings("display")}${held("#theme-choice", "[data-theme-choice=dark]")}` },
	{ name: "theme-dark-to-device-1440", look: wide("dark"), body: `${settings("display")}${held("#theme-choice", "[data-theme-choice=system]")}` },
	{ name: "theme-dark-to-light-390", look: phone("dark"), body: `${settings("display")}${held("#theme-choice", "[data-theme-choice=light]")}` },
	{ name: "main-goal-light-1440", look: wide("light"), room: 40, body: `${settings("notify")}${held("#toggle-main-goal", "#toggle-main-goal", "go")}
	await until("the switch can be pressed", "!" + sel("#toggle-main-goal") + ".disabled");
	await run("qa.go(" + sel("#toggle-main-goal") + ")");` },
	{ name: "main-goal-dark-390", look: phone("dark"), room: 40, body: `${settings("notify")}${show("#toggle-main-goal")}${held("#toggle-main-goal", "#toggle-main-goal", "go")}
	await until("the switch can be pressed", "!" + sel("#toggle-main-goal") + ".disabled");
	await run("qa.go(" + sel("#toggle-main-goal") + ")");` },
	{ name: "usage-light-1440", look: wide("light"), room: 24, body: `
	await until("the usage", sel("#usage .usage-side"));${held("#usage .usage-side", "#usage [data-focus='side:used']")}
	await run("qa.press(" + sel("#usage [data-focus='side:left']") + ")");` },
	{ name: "usage-dark-1440", look: wide("dark"), room: 24, body: `
	await until("the usage", sel("#usage .usage-side"));${held("#usage .usage-side", "#usage [data-focus='side:used']")}
	await run("qa.press(" + sel("#usage [data-focus='side:left']") + ")");` },
	{ name: "work-tabs-light-1440", look: wide("light"), room: 24, body: `${WORK}
	await until("the tabs", sel("#work-detail .work-tabs"));
	await pass(20);${held("#work-detail .work-tabs", "#work-detail [data-focus='tab:pane']")}` },
	{ name: "work-tabs-dark-390", look: phone("dark"), room: 24, body: `${SHEET}${held("#work-detail .work-tabs", "#work-detail [data-focus='tab:pane']")}` },
	{ name: "schedule-dark-1440", look: wide("dark"), room: 40, body: `${settings("auto")}
	await until("the schedule", sel("#scheduled-runs-body [data-schedule] .switch"));${show("#scheduled-runs-body [data-schedule] .switch")}${held("#scheduled-runs-body [data-schedule] .switch", "#scheduled-runs-body [data-schedule] .switch", "go")}
	await until("the switch can be pressed", "!" + sel("#scheduled-runs-body [data-schedule] .switch") + ".disabled");
	await run("qa.go(" + sel("#scheduled-runs-body [data-schedule] .switch") + ")");` },
	{ name: "agent-editor-light-1440", look: wide("light"), room: 40, body: `${EDITOR}${held("#pe-field-notify", "#pe-field-notify")}` },
	// A press on the way: the mark stands at 120ms of its way to the device's theme when Dark is pressed. The rows: before the
	// second press, then the new way at its five moments.
	{ name: "on-the-way-light-1440", look: wide("light"), body: `${settings("display")}
	data("box", await run("(() => { const box = " + sel("#theme-choice") + ".getBoundingClientRect(); return [box.left, box.top, box.width, box.height]; })()"));
	await run("qa.press(" + sel("[data-theme-choice=system]") + ")");
	await run("qa.at(120)");
	await shot();
	await run("qa.press(" + sel("[data-theme-choice=dark]") + ")");
	for (const ms of ${JSON.stringify(MOMENTS)}) { await run("qa.at(" + ms + ")"); await shot(); }
	await run("qa.end()");` },
];

if (import.meta.main) {
	const [pictures, pattern] = process.argv.slice(2);
	if (!pictures) throw new Error("usage: bun closeups.ts <folder for pictures> [a pattern of the names]");
	mkdirSync(OUT, { recursive: true });
	let failed = 0;
	for (const part of PARTS) {
		if (pattern && !new RegExp(pattern).test(part.name)) continue;
		const folder = join(pictures, `closeup-${part.name}`);
		const ran = await repl(step(part.look, part.body), folder);
		const box = ran.data.find((entry) => entry.name === "box")?.value as number[] | undefined;
		let cut = -1;
		if (ran.ok && box) {
			const room = part.room ?? 14;
			const x = Math.max(0, Math.floor(box[0]! - room)), y = Math.max(0, Math.floor(box[1]! - 10));
			const w = Math.min(part.look.width - x, Math.ceil(box[2]! + 2 * room)), h = Math.min(part.look.height - y, Math.ceil(box[3]! + 20));
			cut = await Bun.spawn([FFMPEG, "-y", "-loglevel", "error", "-framerate", "1", "-pattern_type", "glob", "-i", join(folder, "*.jpg"), "-vf", `crop=${w}:${h}:${x}:${y},scale=${w * 4}:${h * 4}:flags=lanczos,tile=1x${ran.shots}`, "-frames:v", "1", join(OUT, `${part.name}.png`)],
				{ stdout: "inherit", stderr: "inherit" }).exited;
		}
		if (!ran.ok || cut !== 0) failed++;
		console.log(`CLOSEUP ${part.name} ok=${ran.ok} pictures=${ran.shots} cut=${cut}${ran.error ? ` error=${ran.error}` : ""}`);
	}
	console.log(`CLOSEUPS_DONE failed=${failed}`);
	process.exit(failed === 0 ? 0 : 1);
}

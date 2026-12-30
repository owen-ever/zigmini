// Work 2a31df47, the switches that slide: the films, for the operator to look at. A step of qa-host.ts:
//   {"cmd": ["bun", ".omo/evidence/switch-slide-2a31df47/films.ts", "<folder for pictures>", "[a pattern of the films to make]"]}
// Each film is one tab of Aside in the background. The page's time is held and goes on by 1/60 of a second for each picture
// (browser.ts), so a film at 60 pictures a second has the true pace; a film named "-slow" has four pictures for each of those
// and is four times slower. The red ring is the film's own: it shows where a press lands for the six pictures before the press,
// and goes with the press, so it never covers what moves.
// Every name, schedule, agent, work and account in a film is invented (measure.ts "setup" and qa-host.ts make them).
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { film, type Look, repl, settings, show, step } from "./browser.ts";

const OUT = join(homedir(), "Documents", "zigmini-output", "ui-renewal-feedback-20261229", "settings-switch-slide");
type Theme = "light" | "dark";

/** A press on a switch of the page, the move it starts, and a rest. */
const PRESS = (selector: string, rest = 46) => `
	await press(${JSON.stringify(selector)}); await frames(${rest + 8});`;
/** The same for a switch that moves when the gateway has answered. */
const GO = (selector: string, rest = 46) => `
	await until("the switch can be pressed", "!" + sel(${JSON.stringify(selector)}) + ".disabled");
	await go(${JSON.stringify(selector)}); await frames(${rest + 8});`;
const choice = (theme: string) => `[data-theme-choice=${theme}]`;
const other = (theme: Theme): Theme => (theme === "light" ? "dark" : "light");

const SCENES = {
	/** The theme: light, dark, the device's, and light again. */
	theme: (_look: Look, rest = 46) => `${settings("display")}
	await frames(30);${PRESS(choice("dark"), rest)}${PRESS(choice("system"), rest)}${PRESS(choice("light"), rest)}`,
	mainGoal: () => `${settings("notify")}${show("#toggle-main-goal")}
	await frames(30);${GO("#toggle-main-goal")}${GO("#toggle-main-goal")}`,
	/** A press on the way: the mark is turned twice from where it stands, then the knob of the goal switch once. */
	onTheWay: (look: Look) => {
		const turns = look.theme === "light" ? [["system", "dark"], ["light", "system"]] : [["light", "system"], ["light", "dark"]];
		return `${settings("display")}
	await frames(24);${turns.map(([first, then]) => `
	await press(${JSON.stringify(choice(first!))}); await frames(4);
	await press(${JSON.stringify(choice(then!))}, 3); await frames(48);`).join("")}${look.theme === "light" ? PRESS(choice("light"), 24) : ""}
	await run(sel("[data-show-pane=notify]") + ".click()");${show("#toggle-main-goal")}
	await frames(24);
	await go("#toggle-main-goal"); await frames(4);
	await go("#toggle-main-goal", 3); await frames(48);`;
	},
	/** The low-spec switch: with it on everything changes at once; turning it off gives the page its pace back, so that press slides. */
	lowSpec: (look: Look) => `${settings("display")}
	await frames(24);${PRESS("#toggle-lite", 30)}${PRESS(choice(other(look.theme as Theme)), 30)}${PRESS(choice(look.theme), 30)}${PRESS("#toggle-lite", 40)}`,
	usage: (look: Look) => `${look.width < 700 ? `
	await run(sel("#toggle-status") + ".click()");
	await pass(30);` : ""}
	await until("the usage", sel("#usage .usage-side"));
	await until("the accounts", sel("#usage .usage-account .usage-percent"), 40000).catch(() => data("usage", "no account showed"));
	await frames(30);${PRESS("#usage [data-focus='side:used']")}${PRESS("#usage [data-focus='side:left']")}`,
	/** The tabs of a work's detail. On a phone the detail is a sheet over the conversation of the work, which a card opens. */
	workTabs: (look: Look) => `
	await run(sel("#toggle-status") + ".click()");
	await pass(30);
	await until("the cards", sel("#work-slot .ws-opens"));${look.width < 700 ? `
	await run(sel("#work-slot .ws-opens") + ".dispatchEvent(new MouseEvent('click', { bubbles: true }))");
	await until("the conversation of the work", sel(".wc-details"));
	await pass(30);
	await run(sel(".wc-details") + ".click()");` : ""}
	await until("the tabs", sel("#work-detail .work-tabs"));
	await pass(20);
	await frames(30);${PRESS("#work-detail [data-focus='tab:pane']")}${PRESS("#work-detail [data-focus='tab:info']")}`,
	schedule: () => `${settings("auto")}
	await until("the schedule", sel("#scheduled-runs-body [data-schedule] .switch"));${show("#scheduled-runs-body [data-schedule] .switch")}
	await frames(30);${GO("#scheduled-runs-body [data-schedule] .switch")}${GO("#scheduled-runs-body [data-schedule] .switch")}`,
	agent: (look: Look) => `
	await run(sel(${JSON.stringify(look.width < 700 ? "#toggle-agents" : "#agent-manage")}) + ".click()");
	await until("the list of agents", sel("#pe-agent-list [data-act=edit]"));
	await run(sel("#pe-agent-list [data-act=edit]") + ".click()");
	await until("the editor", sel("#pe-form #pe-field-notify"));
	await pass(40);${show("#pe-field-notify")}
	await frames(30);${PRESS("#pe-field-notify")}${PRESS("#pe-field-notify")}`,
};

const LOOKS: readonly (readonly [string, Look])[] = [
	["light-1440", { width: 1440, height: 900, theme: "light" }], ["dark-1440", { width: 1440, height: 900, theme: "dark" }],
	["light-390", { width: 390, height: 844, theme: "light" }], ["dark-390", { width: 390, height: 844, theme: "dark" }],
];
const [WIDE, , PHONE] = LOOKS.map(([, look]) => look) as [Look, Look, Look, Look];

export const FILMS: { readonly name: string; readonly look: Look; readonly body: string }[] = [
	{ name: "web-theme-1440", look: WIDE, body: SCENES.theme(WIDE) },
	{ name: "web-theme-390", look: PHONE, body: SCENES.theme(PHONE) },
	{ name: "web-theme-1440-slow", look: { ...WIDE, slow: 4 }, body: SCENES.theme(WIDE, 20) },
	...LOOKS.flatMap(([tag, look]) => [
		{ name: `web-main-goal-${tag}`, look, body: SCENES.mainGoal() },
		{ name: `web-press-on-the-way-${tag}`, look, body: SCENES.onTheWay(look) },
		{ name: `web-low-spec-${tag}`, look, body: SCENES.lowSpec(look) },
		{ name: `web-usage-switch-${tag}`, look, body: SCENES.usage(look) },
		{ name: `web-work-tabs-${tag}`, look, body: SCENES.workTabs(look) },
		{ name: `web-schedule-${tag}`, look, body: SCENES.schedule() },
		{ name: `web-agent-editor-${tag}`, look, body: SCENES.agent(look) },
	]),
	{ name: "web-press-on-the-way-light-1440-slow", look: { ...WIDE, slow: 4 }, body: SCENES.onTheWay(WIDE) },
];

if (import.meta.main) {
	const [pictures, pattern] = process.argv.slice(2);
	if (!pictures) throw new Error("usage: bun films.ts <folder for pictures> [a pattern of the films to make]");
	mkdirSync(OUT, { recursive: true });
	let failed = 0;
	for (const each of FILMS) {
		if (pattern && !new RegExp(pattern).test(each.name)) continue;
		const folder = join(pictures, each.name);
		const ran = await repl(step(each.look, each.body), folder);
		const joined = ran.ok && ran.shots > 0 ? await film(folder, join(OUT, `${each.name}.mp4`)) : -1;
		if (!ran.ok || joined !== 0) failed++;
		const back = ran.data.find((entry) => entry.name === "the tab's own size is back")?.value;
		console.log(`FILM ${each.name} ok=${ran.ok} pictures=${ran.shots} seconds=${(ran.shots / 60).toFixed(1)} ffmpeg=${joined} ms=${ran.ms}${back ? ` size_back=${JSON.stringify(back)}` : ""}${ran.error ? ` error=${ran.error}` : ""}`);
	}
	console.log(`FILMS_DONE failed=${failed}`);
	process.exit(failed === 0 ? 0 : 1);
}

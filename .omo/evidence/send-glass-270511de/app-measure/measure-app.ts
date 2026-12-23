// Work 270511de: CPU, frame times and stop conditions of the app's two send pills on one emulator.
//   bun measure-app.ts <33|31> <out.json>
// Needs the emulator started by ../emulator/emulator.sh and a build with the measuring screen dev.zigmini.app/.GlassStageActivity
// (../stage/build-stage.sh; extras: ground, still, shown). The rate goes in through the global setting that the shipped code of a debug
// build reads, so the measured clock is the real one. The CPU numbers are the app's own process, in percent of one core of the emulator.
const [api, out] = process.argv.slice(2);
if (!api || !out) throw new Error("usage: bun measure-app.ts <33|31> <out.json>");
const SCRIPT = new URL("../emulator/emulator.sh", import.meta.url).pathname, PKG = "dev.zigmini.app";
const RATES = [60, 30, 24, 15], ROUNDS = 3, WARM = 4, SECONDS = 10;
const adb = async (...args: string[]): Promise<string> => {
	const child = Bun.spawn([SCRIPT, "adb", api, ...args], { env: process.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const text = (await new Response(child.stdout).text()).replaceAll("\r", "");
	if (await child.exited !== 0) throw new Error("adb " + args.join(" ") + ": " + await new Response(child.stderr).text());
	return text;
};
const shell = (command: string) => adb("shell", command);
const wait = (seconds: number) => Bun.sleep(seconds * 1000);
const open = async (extras: string) => { await shell("am force-stop " + PKG); await shell("am start -W -n " + PKG + "/.GlassStageActivity " + extras); await wait(WARM); };
/** CPU seconds of the app and of its drawing thread, and the emulator's own clock, read in one go. */
async function snap() {
	const [up, app, ...threads] = (await shell("P=$(pidof " + PKG + "); cat /proc/uptime; cat /proc/$P/stat; cat /proc/$P/task/*/stat")).trim().split("\n");
	const ticks = (line: string) => { const f = line.slice(line.lastIndexOf(")") + 2).split(" "); return (Number(f[11]) + Number(f[12])) / 100; };
	return { at: Number(up!.split(" ")[0]), app: ticks(app!), render: threads.filter((line) => line.includes("(RenderThread)")).reduce((sum, line) => sum + ticks(line), 0) };
}
async function sample() {
	await shell("dumpsys gfxinfo " + PKG + " reset > /dev/null");
	const a = await snap();
	await wait(SECONDS);
	const b = await snap(), gfx = await shell("dumpsys gfxinfo " + PKG), span = b.at - a.at;
	const number = (pattern: RegExp) => { const match = pattern.exec(gfx); return match ? Number(match[1]) : null; };
	const percent = (x: number, y: number) => Math.round((y - x) / span * 1000) / 10;
	return { cpuPercent: percent(a.app, b.app), renderThreadPercent: percent(a.render, b.render), framesPerSecond: Math.round((number(/Total frames rendered: (\d+)/) ?? 0) / span * 10) / 10,
		p50ms: number(/50th percentile: (\d+)ms/), p90ms: number(/90th percentile: (\d+)ms/), p99ms: number(/99th percentile: (\d+)ms/), jankyFrames: number(/Janky frames: (\d+)/) };
}
const rows: object[] = [];
const note = async (row: object) => { rows.push(row); console.log("ROW " + JSON.stringify(row)); await Bun.write(out, JSON.stringify({ meta, rows }, null, 2) + "\n"); };
const meta = { api, release: (await shell("getprop ro.build.version.release")).trim(), graphics: /GLES: .*/.exec(await shell("dumpsys SurfaceFlinger"))?.[0] ?? null,
	screen: (await shell("wm size; wm density")).trim().replaceAll("\n", ", "), refresh: /fps=[\d.]+/.exec(await shell("dumpsys display"))?.[0] ?? null, secondsPerMeasure: SECONDS };
await shell("settings put global animator_duration_scale 1");
try {
	for (let round = 1; round <= ROUNDS; round++) {
		await open("--es ground app --el still 1500");
		await note({ state: "held still", round, ...await sample() });
		for (const rate of round % 2 ? RATES : [...RATES].reverse()) {
			await shell("settings put global zigmini_wave_rate " + rate);
			await open("--es ground app");
			await note({ state: "moving", rate, round, ...await sample() });
		}
	}
	// Each stop condition, at the shipped rate: no frame may be drawn.
	await shell("settings delete global zigmini_wave_rate");
	await open("--es ground app --ez shown false");
	await note({ state: "pills not shown", ...await sample() });
	await open("--es ground app");
	await shell("input keyevent KEYCODE_HOME");
	await wait(2);
	await note({ state: "app in the background", ...await sample() });
	await shell("settings put global animator_duration_scale 0");
	await open("--es ground app");
	await note({ state: "system animations off", ...await sample() });
	console.log("APP_MEASURE_DONE rows=" + rows.length);
} finally {
	await shell("settings delete global zigmini_wave_rate");
	await shell("settings put global animator_duration_scale 1");
	await shell("am force-stop " + PKG);
}

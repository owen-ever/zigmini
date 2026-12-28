// Work cabd5bf9: frames and CPU of the app's two send pills, the commit where this branch left dev ("before") against this branch ("after"), on one emulator.
//   bun measure-app.ts <folder of before.apk and after.apk> <out folder>
// Needs the emulator that emulator.sh started. The method is that of work 270511de (its app-measure/measure-app.ts): the app's own process,
// in percent of one core of the emulator, and the frames that gfxinfo counted, at the shipped rate of 24 a second.
const [apks, out] = process.argv.slice(2);
if (!apks || !out) throw new Error("usage: bun measure-app.ts <apks> <out>");
const SCRIPT = new URL("./emulator.sh", import.meta.url).pathname, PKG = "dev.zigmini.app", WARM = 4, SECONDS = 10;
const run = async (args: string[]) => {
	const child = Bun.spawn([SCRIPT, "adb", "33", ...args], { env: process.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [bytes, err] = await Promise.all([new Response(child.stdout).bytes(), new Response(child.stderr).text()]);
	if (await child.exited !== 0) throw new Error("adb " + args.join(" ") + ": " + err);
	return bytes;
};
const shell = async (command: string) => new TextDecoder().decode(await run(["shell", command])).replaceAll("\r", "");
const wait = (seconds: number) => Bun.sleep(seconds * 1000);
const open = async (extras = "") => { await shell("am force-stop " + PKG); await shell("am start -W -n " + PKG + "/.WaveStageActivity " + extras); await wait(WARM); };
const shoot = async (name: string) => { await Bun.write(out + "/" + name + ".png", await run(["exec-out", "screencap", "-p"])); };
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
	const percent = (x: number, y: number) => Math.round((y - x) / span * 1000) / 10;
	return { cpuPercent: percent(a.app, b.app), renderThreadPercent: percent(a.render, b.render), framesPerSecond: Math.round(Number(/Total frames rendered: (\d+)/.exec(gfx)?.[1] ?? 0) / span * 10) / 10 };
}
const rows: object[] = [];
const note = async (row: object) => { rows.push(row); console.log("ROW " + JSON.stringify(row)); await Bun.write(out + "/app-measure.json", JSON.stringify({ sdk: 33, secondsPerMeasure: SECONDS, rows }, null, 2) + "\n"); };
await shell("settings put global animator_duration_scale 1");
for (const [round, order] of [["before", "after"], ["after", "before"], ["before", "after"], ["after", "before"]].entries()) for (const build of order) {
	await run(["install", "-r", apks + "/" + build + ".apk"]);
	await open();
	await note({ build, state: "open", round: round + 1, ...await sample() });
	if (round > 1) continue;
	if (round === 0) {
		// Three openings in one run of the app: a tap on the words closes the pills, the next one opens them.
		for (let i = 0; i < 3; i++) {
			await shoot(build + "-open-" + i);
			await shell("input tap 200 320"); await wait(1);
			await shell("input tap 200 320"); await wait(2);
		}
		continue;
	}
	// The stops, where no frame may be drawn.
	await open("--ez shown false");
	await note({ build, state: "pills not shown", ...await sample() });
	await open();
	await shell("input keyevent KEYCODE_HOME"); await wait(2);
	await note({ build, state: "app in the background", ...await sample() });
	await shell("settings put global animator_duration_scale 0");
	await open();
	await note({ build, state: "system animations off", ...await sample() });
	await shell("settings put global animator_duration_scale 1");
}
await shell("am force-stop " + PKG);
console.log("APP_MEASURE_DONE rows=" + rows.length);

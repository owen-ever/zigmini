// Work cabd5bf9: a second measure, because CPU percent fell into two groups for one and the same build (measure-app.ts).
//   bun measure-instructions.ts <folder of before.apk and after.apk> <out folder>
// It counts the instructions of the emulator's own process on the Mac (proc_pid_rusage), which hardly move with the clock speed of the core.
// Decided before the run: 8 rounds of each build in turn, the very first run is left out, and "after" passes when its median lies
// inside the range of "before".
import { dlopen, FFIType, ptr } from "bun:ffi";
const [apks, out] = process.argv.slice(2);
if (!apks || !out) throw new Error("usage: bun measure-instructions.ts <apks> <out>");
const sys = dlopen("libSystem.B.dylib", { proc_pid_rusage: { args: [FFIType.i32, FFIType.i32, FFIType.ptr], returns: FFIType.i32 } });
const SCRIPT = new URL("./emulator.sh", import.meta.url).pathname, PKG = "dev.zigmini.app", WARM = 4, SECONDS = 8, ROUNDS = 8;
const pids = Bun.spawnSync(["pgrep", "-f", "qemu-system.*-port 5596"]).stdout.toString().trim().split("\n").filter(Boolean).map(Number);
if (pids.length !== 1) throw new Error("emulator processes: " + pids.length);
const instructions = () => { const b = new BigUint64Array(80); if (sys.symbols.proc_pid_rusage(pids[0]!, 6, ptr(b)) !== 0) throw new Error("rusage failed"); return Number(b[248 / 8]); };
const adb = async (...args: string[]) => {
	const child = Bun.spawn([SCRIPT, "adb", "33", ...args], { env: process.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [text, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	if (await child.exited !== 0) throw new Error("adb " + args.join(" ") + ": " + err);
	return text.replaceAll("\r", "");
};
const guest = async () => { const [up, stat] = (await adb("shell", "cat /proc/uptime; cat /proc/$(pidof " + PKG + ")/stat")).trim().split("\n"); const f = stat!.slice(stat!.lastIndexOf(")") + 2).split(" "); return { at: Number(up!.split(" ")[0]), app: (Number(f[11]) + Number(f[12])) / 100 }; };
const rows: { build: string; round: number; millionInstructionsPerSecond: number; cpuPercent: number; framesPerSecond: number }[] = [];
async function measure(build: string, round: number) {
	await adb("install", "-r", apks + "/" + build + ".apk");
	await adb("shell", "am force-stop " + PKG + "; am start -W -n " + PKG + "/.WaveStageActivity");
	await Bun.sleep(WARM * 1000);
	await adb("shell", "dumpsys gfxinfo " + PKG + " reset > /dev/null");
	const a = await guest(), i = instructions(), t = performance.now();
	await Bun.sleep(SECONDS * 1000);
	const j = instructions(), span = (performance.now() - t) / 1000, b = await guest();
	const frames = Number(/Total frames rendered: (\d+)/.exec(await adb("shell", "dumpsys gfxinfo " + PKG))?.[1] ?? 0);
	const row = { build, round, millionInstructionsPerSecond: Math.round((j - i) / 1e5 / span) / 10, cpuPercent: Math.round((b.app - a.app) / (b.at - a.at) * 1000) / 10, framesPerSecond: Math.round(frames / (b.at - a.at) * 10) / 10 };
	rows.push(row); console.log("ROW " + JSON.stringify(row));
}
await adb("shell", "settings put global animator_duration_scale 1");
await measure("before", 0);
for (let round = 1; round <= ROUNDS; round++) for (const build of round % 2 ? ["before", "after"] : ["after", "before"]) await measure(build, round);
await adb("shell", "am force-stop " + PKG);
const of = (build: string) => rows.filter((row) => row.round > 0 && row.build === build).map((row) => row.millionInstructionsPerSecond).sort((x, y) => x - y);
const median = (s: number[]) => (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2;
const before = of("before"), after = of("after"), pass = median(after) <= before.at(-1)! && median(after) >= before[0]!;
const verdict = { before: { median: median(before), range: [before[0], before.at(-1)] }, after: { median: median(after), range: [after[0], after.at(-1)] }, pass };
await Bun.write(out + "/app-instructions.json", JSON.stringify({ sdk: 33, warmSeconds: WARM, secondsPerMeasure: SECONDS, verdict, rows }, null, 1) + "\n");
console.log("INSTRUCTIONS " + JSON.stringify(verdict)); console.log("INSTRUCTIONS_DONE rows=" + rows.length);

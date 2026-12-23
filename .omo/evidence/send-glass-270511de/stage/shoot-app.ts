// Work 270511de: pictures of the app's two pills on the same backgrounds and at the same wave moments as ../look/look.ts takes of the web.
//   bun shoot-app.ts <33|31|26> <output folder>
// Needs the emulator started by ../emulator/emulator.sh. Installs the APK of build-stage.sh on that emulator only.
import { homedir } from "node:os";
import { join } from "node:path";

const [api, out] = process.argv.slice(2);
if (!api || !["33", "31", "26"].includes(api) || !out) throw new Error("usage: bun shoot-app.ts <33|31|26> <output folder>");
const SCRIPT = new URL("../emulator/emulator.sh", import.meta.url).pathname, PKG = "dev.zigmini.app";
const APK = join(homedir(), "Developer/zigmini-gateway-wt/send-glass-android-270511de/stage/glass-stage.apk");
/** The stage on the screen in pixels: 104 dp from the top and 8 dp from the left, 390 by 220 dp, at 420 dpi. */
const TOP = 273, LEFT = 21, WIDTH = 1024, HEIGHT = 578;

const adb = async (...args: string[]): Promise<Uint8Array> => {
	const child = Bun.spawn([SCRIPT, "adb", api, ...args], { env: process.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const bytes = await new Response(child.stdout).bytes();
	if (await child.exited !== 0) throw new Error(`adb ${args.join(" ")}: ${await new Response(child.stderr).text()}`);
	return bytes;
};
const open = async (extras: string) => {
	await adb("shell", `am force-stop ${PKG}`);
	await adb("shell", `am start -W -n ${PKG}/.GlassStageActivity ${extras}`);
	// The pills need about half a second to come out; the picture is taken well after that.
	await Bun.sleep(2500);
};
const shoot = async (name: string): Promise<Uint8Array> => {
	const file = join(out, `${name}.png`);
	await Bun.write(file, await adb("exec-out", "screencap", "-p"));
	const cut = Bun.spawn(["sips", "-c", String(HEIGHT), String(WIDTH), "--cropOffset", String(TOP), String(LEFT), file], { env: process.env, stdin: "ignore", stdout: "ignore", stderr: "pipe" });
	if (await cut.exited !== 0) throw new Error(`sips ${name}: ${await new Response(cut.stderr).text()}`);
	return Bun.file(file).bytes();
};

try {
	await adb("install", "-r", APK);
	await adb("shell", "settings put global animator_duration_scale 1");
	for (const ground of ["light", "dark", "app"]) for (const moment of [0, 1500]) {
		await open(`--es ground ${ground} --el still ${moment}`);
		await shoot(`app${api}-${ground}-${moment}`);
	}
	// The running water: two pictures of the same screen a second apart must differ.
	await open("--es ground app");
	const first = await shoot(`app${api}-live-a`);
	await Bun.sleep(1000);
	const second = await shoot(`app${api}-live-b`);
	console.log(`APP_PICTURES_DONE api=${api} moving=${!Bun.deepEquals(first, second)}`);
} finally {
	await adb("shell", `am force-stop ${PKG}`);
}

// Work 3a19d263 (improvement 927): a closed folding phone and a plain phone with the same narrow screen (1092x2184 at 420dpi, 416dp wide).
// Only the hinge sensor differs. A scene counts only when Android itself says that the screen is 416dp wide.
//   bun check-closed-fold.mjs <scratch folder with old.apk and merged.apk>
import { mkdirSync, openSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { phone } from "./emu.mjs";

const Q = process.argv[2];
const tools = `${homedir()}/.zigmini-release/android-emulator`;
const shots = `${Q}/shots`;
const say = (...a) => console.log(new Date().toLocaleTimeString("ko-KR", { hour12: false, timeZone: "Asia/Seoul" }), ...a);
const toFile = (cmd, file) => { const fd = openSync(file, "w"); return Bun.spawn(cmd, { stdin: "ignore", stdout: fd, stderr: fd }); };
const HINGE = [
	"hw.sensor.hinge=yes", "hw.sensor.hinge.count=1", "hw.sensor.hinge.type=1", "hw.sensor.hinge.sub_type=1", "hw.sensor.hinge.ranges=0-180",
	"hw.sensor.hinge.defaults=180", "hw.sensor.hinge.areas=1008-0-0-2184", "hw.sensor.hinge.fold_to_displayRegion.0.1_at_posture=1",
	"hw.sensor.posture_list=1,2,3", "hw.sensor.hinge_angles_posture_definitions=0-30, 30-150, 150-180",
];
const open = new Set();
async function close(work) {
	if (!open.delete(work)) return;
	const p = phone(work, shots);
	await p.emu("stop", "35");
	await Bun.sleep(3000);
	await p.emu("stop-adb");
	rmSync(`${work}/user`, { recursive: true, force: true });
	say("closed", work.split("/").pop());
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, async () => { for (const work of [...open]) await close(work); process.exit(143); });

for (const [name, folds] of [["with-hinge", true], ["without-hinge", false]]) {
	const work = `${Q}/${name}`, avd = `${work}/user/avd/api35.avd`;
	mkdirSync(avd, { recursive: true });
	const base = (await Bun.file(`${tools}/avd.config.ini`).text()).replaceAll("@API@", "35").split("\n").filter((line) => !line.startsWith("hw.lcd"));
	await Bun.write(`${avd}/config.ini`, [...base.filter(Boolean), "hw.lcd.density=420", "hw.lcd.width=2016", "hw.lcd.height=2184", ...(folds ? HINGE : [])].join("\n") + "\n");
	await Bun.write(`${work}/user/avd/api35.ini`, ["avd.ini.encoding=UTF-8", `path=${avd}`, "path.rel=avd/api35.avd", "target=android-35"].join("\n") + "\n");
	if (await toFile([`${tools}/emulator.sh`, work, "start-adb"], `${work}/adb.log`).exited !== 0) throw new Error(`${name}: start-adb failed`);
	open.add(work);
	const p = phone(work, shots);
	try {
		const emulator = toFile([`${work}/emulator.sh`, "run", "35", "-camera-back", "emulated"], `${work}/run.log`);
		const booted = await Promise.race([p.emu("wait", "35"), emulator.exited.then((code) => ({ text: "", err: `the emulator ended with ${code}` }))]);
		if (!booted.text.includes("BOOTED")) throw new Error(`${name}: ${booted.err}`);
		if (folds) say("fold:", (await p.adb("emu", "fold")).text.trim());
		await Bun.sleep(2000);
		await p.sh("input keyevent WAKEUP; wm dismiss-keyguard; wm size 1092x2184; settings put secure show_ime_with_hard_keyboard 1");
		await Bun.sleep(3000);
		say(`===== ${name}:`, booted.text.trim(), "| hinge sensors:", await p.sh("dumpsys sensorservice | grep -c 'type: android.sensor.hinge_angle'"), "| state:", (await p.sh("cmd device_state print-state")).trim());
		for (const [app, apk] of [["old", `${Q}/old.apk`], ["new", `${Q}/merged.apk`]]) {
			const installed = await p.install(apk);
			if (!installed.includes("Success")) throw new Error(`${name}: ${installed}`);
			const width = async () => (await p.sh("dumpsys window displays | grep -oE 'sw[0-9]+dp w[0-9]+dp h[0-9]+dp' | head -1")).trim() || "?";
			const scene = async (what, body) => {
				const seen = await body(), dp = await width();
				say(`[${name}, ${app}] ${dp.startsWith("sw416dp") ? "" : "DOES NOT COUNT (width) "}${what}: ${seen} | ${dp}`);
			};
			await p.lay(0);
			await p.start();
			await Bun.sleep(3000);
			await scene("upright", () => p.shot(`${name}-${app}-1-upright`));
			await p.tap("android.widget.EditText");
			await p.sh("input text kept927");
			await p.lay(1);
			await Bun.sleep(4000);
			await scene("lying while writing", async () => `${await p.shot(`${name}-${app}-2-lying`)}, text kept: ${(await p.find("kept927")) !== null}`);
			await p.stop();
			await p.start();
			await Bun.sleep(3000);
			await scene("started on its side", () => p.shot(`${name}-${app}-3-started-lying`));
			await p.lay(0);
			await Bun.sleep(2500);
			await p.tap((await p.find("Enroll with a QR code")) ? "Enroll with a QR code" : "QR로 등록");
			await Bun.sleep(3500);
			await scene("QR scan, held upright", async () => `${(await p.sh("dumpsys activity activities | grep -m1 topResumedActivity")).match(/\/(\S+)/)?.[1]}, ${await p.shot(`${name}-${app}-4-scan`)}`);
			await p.stop();
		}
		say("crash lines:", (await p.sh("logcat -d -b crash | grep -c zigmini")).trim());
	} catch (e) {
		say("BROKE:", e.message);
	} finally { await close(work); }
}
say("CHECK_DONE");

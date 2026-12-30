// Work 3a19d263 (improvement 927): every scene on the virtual phones in one heavy command. The old app and the merged app go through the same scenes.
//   bun check.mjs <folder with emu.mjs, old.apk, merged.apk, emu-fold>
import { existsSync, mkdirSync, openSync, rmSync } from "node:fs";
import { homedir } from "node:os";

const Q = process.argv[2];
const { phone } = await import(`${Q}/emu.mjs`);
const shared = `${homedir()}/.zigmini-release/android-emulator/emulator.sh`;
const shots = `${Q}/shots`;
mkdirSync(shots, { recursive: true });
const say = (...a) => console.log(new Date().toLocaleTimeString("ko-KR", { hour12: false, timeZone: "Asia/Seoul" }), ...a);
const open = new Set();

// The adb server keeps the output it was started with, so that goes to a file: a pipe would never end.
const toFile = (cmd, file) => { const fd = openSync(file, "w"); return Bun.spawn(cmd, { stdin: "ignore", stdout: fd, stderr: fd }); };

async function withPhone(name, options, body) {
	const work = `${Q}/${name}`;
	mkdirSync(work, { recursive: true });
	if (await toFile([shared, work, "start-adb"], `${Q}/${name}-adb.log`).exited !== 0) throw new Error(`${name}: start-adb failed`);
	open.add(work);
	const p = phone(work, shots);
	try {
		const emulator = toFile([`${work}/emulator.sh`, "run", "35", ...options], `${Q}/${name}-run.log`);
		const booted = await Promise.race([p.emu("wait", "35"), emulator.exited.then((code) => ({ text: "", err: `the emulator ended with ${code}` }))]);
		if (!booted.text.includes("BOOTED")) throw new Error(`${name}: ${booted.err}`);
		say(name, booted.text.trim());
		await p.sh("settings put secure show_ime_with_hard_keyboard 1; settings put global stay_on_while_plugged_in 3; wm dismiss-keyguard");
		await body(p);
	} finally { await close(work); }
}
async function close(work) {
	if (!open.delete(work)) return;
	const p = phone(work, shots);
	await p.emu("stop", "35");
	await Bun.sleep(3000);
	await p.emu("stop-adb");
	say("closed", work.split("/").pop());
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, async () => { for (const work of [...open]) await close(work); process.exit(143); });

/** One scene that breaks says so and does not take the others with it. */
const scene = async (name, body) => { try { say(`[${name}]`, await body()); } catch (e) { say(`[${name}] BROKE: ${e.message}`); } };
const top = async (p) => (await p.sh("dumpsys activity activities | grep -m1 topResumedActivity")).replace(/.* (\S+\/\S+) .*/, "$1");
const apps = [["old", `${Q}/old.apk`], ["new", `${Q}/merged.apk`]];

await withPhone("emu-phone", ["-camera-back", "emulated"], async (p) => {
	say("hinge features:", JSON.stringify(await p.sh("pm list features | grep -i hinge")), "|", (await p.sh("wm size; wm density")).replaceAll("\n", " "));
	for (const [app, apk] of apps) {
		say(`===== phone, ${app} app:`, await p.install(apk));
		await scene(`${app}: write, lie down, stand up`, async () => {
			await p.lay(0);
			await p.start();
			await Bun.sleep(3000);
			const said = [await p.shot(`phone-${app}-1-upright`), await p.tap("android.widget.EditText")];
			await p.sh("input text kept927");
			await p.lay(1);
			await Bun.sleep(4000);
			said.push(await p.shot(`phone-${app}-2-lying-while-writing`), `text on its side: ${(await p.find("kept927")) !== null}`);
			await p.lay(0);
			await Bun.sleep(3000);
			said.push(await p.shot(`phone-${app}-3-upright-again`), `text after: ${(await p.find("kept927")) !== null}`);
			return said.join(" | ");
		});
		await scene(`${app}: QR scan`, async () => {
			await p.stop();
			await p.start();
			await Bun.sleep(3000);
			const tapped = await p.tap((await p.find("Enroll with a QR code")) ? "Enroll with a QR code" : "QR로 등록");
			await Bun.sleep(4000);
			const said = [tapped, await top(p), await p.shot(`phone-${app}-4-scan`)];
			await p.lay(1);
			await Bun.sleep(3000);
			said.push(await p.shot(`phone-${app}-5-scan-lying`));
			await p.sh("input keyevent BACK");
			await Bun.sleep(2000);
			said.push(await top(p));
			return said.join(" | ");
		});
		for (const [from, before] of [["home", "input keyevent HOME"], ["a-lying-app", "am start -W -a android.settings.SETTINGS >/dev/null"]])
			await scene(`${app}: cold start on its side from ${from}`, async () => {
				await p.lay(1);
				const film = await p.film(`film-${app}-from-${from}`, before);
				return `${film.start.replaceAll("\n", " ")} | ${film.frames} different frames | ${await p.shot(`phone-${app}-6-cold-from-${from}`)}\n${film.events}`;
			});
		await scene(`${app}: tablet size`, async () => {
			await p.stop();
			await p.sh("wm size 1600x2560; wm density 320");
			await Bun.sleep(3000);
			const said = [];
			for (const lay of [0, 1]) {
				await p.lay(lay);
				await p.start();
				await Bun.sleep(4000);
				said.push(await p.shot(`tablet-${app}-lay${lay}`));
			}
			await p.stop();
			await p.sh("wm size reset; wm density reset");
			await Bun.sleep(3000);
			return said.join(" | ");
		});
		await scene(`${app}: a phone set to turn every app`, async () => {
			await p.sh("cmd window fixed-to-user-rotation enabled");
			await p.lay(1);
			await p.start();
			await Bun.sleep(4000);
			const said = await p.shot(`phone-${app}-7-forced-lying`);
			await p.stop();
			await p.sh("cmd window fixed-to-user-rotation default");
			return said;
		});
		await scene(`${app}: first start on its side asks for its permission`, async () => {
			await p.adb("uninstall", "dev.zigmini.app");
			await p.adb("install", apk);
			await p.lay(1);
			await p.start();
			await Bun.sleep(5000);
			return `${await top(p)} | ${await p.shot(`phone-${app}-8-first-start-lying`)}`;
		});
		await p.lay(0);
	}
	await Bun.write(`${shots}/phone-crashes.txt`, await p.sh("logcat -d -b crash | tail -60"));
	say("crash lines:", (await p.sh("logcat -d -b crash | grep -c zigmini")).trim());
});

await withPhone("emu-fold", [], async (p) => {
	say("hinge features:", JSON.stringify(await p.sh("pm list features | grep -i hinge")), "| sensors:", JSON.stringify((await p.sh("dumpsys sensorservice | grep -i -m3 hinge")).slice(0, 300)));
	say("states:", (await p.sh("cmd device_state print-states 2>&1 | head -8")).replaceAll("\n", " ; "));
	for (const [app, apk] of apps) {
		say(`===== fold, ${app} app:`, await p.install(apk));
		for (const posture of ["unfold", "fold"])
			await scene(`${app}: ${posture}`, async () => {
				const said = [(await p.adb("emu", posture)).text.trim()];
				await Bun.sleep(4000);
				await p.sh("input keyevent WAKEUP; wm dismiss-keyguard");
				for (const lay of [0, 1]) {
					await p.stop();
					await p.lay(lay);
					await p.start();
					await Bun.sleep(4000);
					said.push(await p.shot(`fold-${app}-${posture}-lay${lay}`));
				}
				said.push((await p.sh("dumpsys window displays | grep -oE 'sw[0-9]+dp w[0-9]+dp h[0-9]+dp' | head -1")).trim());
				return said.join(" | ");
			});
		await scene(`${app}: write, then fold and unfold`, async () => {
			await p.adb("emu", "unfold");
			await p.lay(0);
			await Bun.sleep(3000);
			await p.sh("input keyevent WAKEUP; wm dismiss-keyguard");
			await p.stop();
			await p.start();
			await Bun.sleep(3000);
			const said = [await p.tap("android.widget.EditText")];
			await p.sh("input text kept927");
			await p.adb("emu", "fold");
			await Bun.sleep(4000);
			await p.sh("input keyevent WAKEUP; wm dismiss-keyguard");
			await Bun.sleep(1500);
			said.push(`text when closed: ${(await p.find("kept927")) !== null}`, await p.shot(`fold-${app}-kept-closed`));
			await p.adb("emu", "unfold");
			await Bun.sleep(4000);
			said.push(`text when open: ${(await p.find("kept927")) !== null}`);
			return said.join(" | ");
		});
	}
	say("crash lines:", (await p.sh("logcat -d -b crash | grep -c zigmini")).trim());
}).catch((e) => say("FOLD BROKE:", e.message));
for (const name of ["emu-phone", "emu-fold"]) if (existsSync(`${Q}/${name}/user`)) rmSync(`${Q}/${name}/user`, { recursive: true, force: true });
say("CHECK_DONE");

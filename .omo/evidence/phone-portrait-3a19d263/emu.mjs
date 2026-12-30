// Work 3a19d263 (improvement 927): the steps of the check on a virtual phone. Each function returns what it saw.
import { mkdirSync, rmSync, readdirSync } from "node:fs";

const APP = "dev.zigmini.app";
const run = async (cmd) => {
	const p = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
	const [out, err, code] = await Promise.all([new Response(p.stdout).arrayBuffer(), new Response(p.stderr).text(), p.exited]);
	return { out: Buffer.from(out), text: Buffer.from(out).toString().replaceAll("\r", ""), err, code };
};

export const phone = (work, shots) => {
	mkdirSync(shots, { recursive: true });
	const adb = (...a) => run([`${work}/emulator.sh`, "adb", "35", ...a]);
	const sh = async (c) => (await adb("shell", c)).text.trim();
	const self = {
		adb,
		sh,
		emu: (...a) => run([`${work}/emulator.sh`, ...a]),
		/** Width and height of the screen as it stands now, and the picture. */
		async shot(name) {
			const { out } = await adb("exec-out", "screencap", "-p");
			await Bun.write(`${shots}/${name}.png`, out);
			return `${name}: ${out.readUInt32BE(16)}x${out.readUInt32BE(20)}`;
		},
		/** 0 upright, 1 on its side; the phone's own rotation is off, so the shell's word stands for the hand. */
		async lay(rotation) {
			await sh(`settings put system accelerometer_rotation 0; settings put system user_rotation ${rotation}`);
		},
		async install(apk) {
			await adb("uninstall", APP);
			const r = await adb("install", apk);
			await sh(`pm grant ${APP} android.permission.POST_NOTIFICATIONS; pm grant ${APP} android.permission.CAMERA; cmd deviceidle whitelist +${APP}`);
			return r.text.trim() + r.err.trim();
		},
		start: () => sh(`am start -W -n ${APP}/.MainActivity | grep -E 'Status|TotalTime|LaunchState'`),
		stop: () => sh(`am force-stop ${APP}`),
		/** The app's word and what came of it. */
		async orientation() {
			const top = await sh(`dumpsys activity activities | grep -E 'topResumedActivity|mLastReportedConfigurations|requestedOrientation|mRequestedOrientation|OrientationRequest' | head -6`);
			const screen = await sh(`dumpsys window displays | grep -oE 'cur=[0-9x]+|mCurrentRotation=[A-Z_0-9]+|mLastOrientation=-?[0-9]+' | head -4 | tr '\\n' ' '`);
			return `${screen}\n${top}`;
		},
		/** Centre of the node whose text holds [text]. */
		async find(text) {
			const xml = await sh("uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml");
			const node = [...xml.matchAll(/<node [^>]*>/g)].map((m) => m[0]).find((n) => n.includes(text));
			if (!node) return null;
			const [, x1, y1, x2, y2] = node.match(/bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"/).map(Number);
			return { x: (x1 + x2) >> 1, y: (y1 + y2) >> 1, node };
		},
		async tap(text) {
			const at = await self.find(text);
			if (!at) return `no "${text}" on the screen`;
			await sh(`input tap ${at.x} ${at.y}`);
			return `tapped "${text}"`;
		},
		/** Records a start of the app and returns the size of what each different frame shows; frames go to a folder of their own. */
		async film(name, before) {
			await self.stop();
			await sh("rm -f /sdcard/film.mp4; logcat -b events -c");
			await sh(before);
			await Bun.sleep(2500);
			const film = adb("shell", "screenrecord --time-limit 7 --bit-rate 12000000 /sdcard/film.mp4");
			await Bun.sleep(1200);
			const start = await self.start();
			await film;
			await adb("pull", "/sdcard/film.mp4", `${shots}/${name}.mp4`);
			const frames = `${shots}/${name}`;
			rmSync(frames, { recursive: true, force: true });
			mkdirSync(frames);
			await run(["ffmpeg", "-v", "error", "-i", `${shots}/${name}.mp4`, "-vf", "mpdecimate=hi=200:lo=100:frac=0.01,scale=300:-1", "-fps_mode", "passthrough", "-frame_pts", "1", `${frames}/%06d.png`]);
			const events = await sh(`logcat -b events -d | grep -E 'wm_on_create|wm_on_resume|wm_relaunch|wm_on_destroy|wm_activity_launch_time|input_focus|wm_restart|configuration_changed' | grep -E 'zigmini|configuration|input_focus' | cut -c1-190`);
			await Bun.write(`${shots}/${name}-events.txt`, events + "\n");
			return { start, frames: readdirSync(frames).length, events };
		},
	};
	return self;
};

// Work 270511de: CPU, frame times and updates per second of the send buttons in the app on the operator's phone (main command 17).
//   ADB="<adb path> -P <server port> -s <serial>" bun measure-phone.ts <label> <out.json>
// Types one letter into the empty message field and deletes it, twice; it never presses Enter, Send, Ultra or Swarm. It installs nothing,
// changes no setting and keeps no screen content: the screen structure is read into memory only, to find the field and to see that it is empty.
// Brings the app to the front (main command 21). Stops with PHONE_STOP and a reason during a phone call, when the phone is locked or
// when the field already holds text.
const [label, out] = process.argv.slice(2);
if (!label || !out || !process.env.ADB) throw new Error('usage: ADB="<adb> -P <port> -s <serial>" bun measure-phone.ts <label> <out.json>');
const ADB = process.env.ADB.split(" "), PKG = "dev.zigmini.app", SECONDS = 20;
const shell = async (command: string): Promise<string> => {
	const child = Bun.spawn([...ADB, "shell", command], { env: process.env, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 30_000 });
	const text = (await new Response(child.stdout).text()).replaceAll("\r", "");
	if (await child.exited !== 0 && text === "") throw new Error("PHONE_COMMAND_FAILED " + command.split(" ")[0]);
	return text;
};
class Stop extends Error {}
const first = (text: string, pattern: RegExp) => pattern.exec(text)?.[1] ?? null;

async function front(): Promise<string> {
	const window = await shell("dumpsys window | grep -E 'mCurrentFocus|KeyguardShowing|mDreamingLockscreen|isKeyguardShowing'");
	if (!/mWakefulness=Awake/.test(await shell("dumpsys power | grep mWakefulness="))) throw new Stop("the screen is off");
	if (/(KeyguardShowing|mDreamingLockscreen|isKeyguardShowing)=true/i.test(window)) throw new Stop("the phone is locked");
	return first(window, /mCurrentFocus=.*?\s([\w.]+)\//) ?? "none";
}
/** The message field and whether the two buttons stand on the screen; the rest of the screen is dropped at once. */
async function look() {
	const xml = await shell("uiautomator dump --compressed /data/local/tmp/zgw-ui.xml > /dev/null 2>&1; cat /data/local/tmp/zgw-ui.xml; rm -f /data/local/tmp/zgw-ui.xml");
	const fields = [...xml.matchAll(/<node [^>]*class="android\.widget\.EditText"[^>]*>/g)].filter((node) => node[0].includes(`package="${PKG}"`)).map((node) => {
		const [, left, top, right, bottom] = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node[0])!.map(Number);
		return { text: first(node[0], / text="([^"]*)"/) ?? "", x: Math.round((left! + right!) / 2), y: Math.round((top! + bottom!) / 2) };
	});
	const text = fields.length !== 1 ? null : fields[0]!.text === process.env.FIELD_HINT ? "" : fields[0]!.text;
	return { field: fields[0], text, buttons: /content-desc="(울트라 전송|Ultra send)"/.test(xml) && /content-desc="(스웜 전송|Swarm send)"/.test(xml) };
}
const ticks = (line: string) => { const part = line.slice(line.lastIndexOf(")") + 2).split(" "); return (Number(part[11]) + Number(part[12])) / 100; };
async function snap() {
	const [up, app, ...threads] = (await shell(`P=$(pidof ${PKG}); cat /proc/uptime; cat /proc/$P/stat; cat /proc/$P/task/*/stat 2>/dev/null`)).trim().split("\n");
	return { at: Number(up!.split(" ")[0]), app: ticks(app!), render: threads.filter((line) => line.includes("(RenderThread)")).reduce((sum, line) => sum + ticks(line), 0) };
}
async function sample(state: string, round: number) {
	await Bun.sleep(3000);
	await shell(`dumpsys gfxinfo ${PKG} reset > /dev/null`);
	const from = await snap();
	await Bun.sleep(SECONDS * 1000);
	const to = await snap(), gfx = await shell(`dumpsys gfxinfo ${PKG} | grep -E 'Total frames rendered|Janky frames:|percentile'`), span = to.at - from.at;
	const number = (pattern: RegExp) => { const value = first(gfx, pattern); return value === null ? null : Number(value); };
	const percent = (a: number, b: number) => Math.round((b - a) / span * 1000) / 10;
	const row = { state, round, cpuPercentOfOneCore: percent(from.app, to.app), renderThreadPercent: percent(from.render, to.render),
		framesPerSecond: Math.round((number(/rendered: (\d+)/) ?? 0) / span * 10) / 10, p50ms: number(/50th percentile: (\d+)ms/), p90ms: number(/90th percentile: (\d+)ms/),
		p99ms: number(/99th percentile: (\d+)ms/), gpuP50ms: number(/50th gpu percentile: (\d+)ms/), jankyFrames: number(/Janky frames: (\d+)/) };
	console.log("ROW " + JSON.stringify(row));
	return row;
}
const facts = async () => {
	const pack = await shell(`dumpsys package ${PKG} | grep -E 'versionName|versionCode'`), battery = await shell("dumpsys battery"), display = await shell("dumpsys display | grep -oE 'mActiveRenderFrameRate=[0-9.]+|renderFrameRate [0-9.]+|fps=[0-9.]+' | head -3");
	return { versionName: first(pack, /versionName=(\S+)/), versionCode: Number(first(pack, /versionCode=(\d+)/)), android: (await shell("getprop ro.build.version.release")).trim(),
		refresh: display.trim().split("\n"), animatorScale: (await shell("settings get global animator_duration_scale")).trim(), batteryLevel: Number(first(battery, /level: (\d+)/)),
		batteryCelsius: Number(first(battery, /temperature: (\d+)/)) / 10, charging: /powered: true/.test(battery), thermalStatus: first(await shell("dumpsys thermalservice | grep -m1 'Thermal Status'"), /Status: (\d+)/) };
};

let typed = false, tapped = false;
const rows: object[] = [];
try {
	if (/mCallState=[12]/.test(await shell("dumpsys telephony.registry | grep mCallState"))) throw new Stop("a phone call is going on");
	if (await front() !== PKG) await shell(`am start -W -n ${PKG}/.MainActivity`);
	await Bun.sleep(3000);
	if (await front() !== PKG) throw new Stop("the app did not come to the front");
	const before = await facts();
	console.log("PHONE " + JSON.stringify(before));
	const start = await look();
	if (start.text === null) throw new Stop("no message field on the screen");
	if (start.text !== "") throw new Stop("the message field already holds text");
	const field = start.field!;
	tapped = true;
	await shell(`input tap ${field.x} ${field.y}`);
	await Bun.sleep(1500);
	for (let round = 1; round <= 2; round++) {
		// A row counts only when the app was in front and showed the state it is named after, before and after the sample; no key goes elsewhere.
		const expect = async (shown: boolean) => {
			if (await front() !== PKG) throw new Stop("another app came to the front");
			const now = await look();
			if (now.text?.length !== (shown ? 1 : 0) || now.buttons !== shown) throw new Stop(`the screen does not show the state: buttons ${now.buttons}, letters ${now.text?.length ?? "no field"}`);
		};
		await expect(false);
		const hidden = await sample("buttons hidden", round);
		await expect(false);
		rows.push(hidden);
		await shell("input text a");
		typed = true;
		await Bun.sleep(1500);
		await expect(true);
		const shown = await sample("buttons shown", round);
		await expect(true);
		rows.push(shown);
		await shell("input keyevent KEYCODE_DEL");
		typed = false;
	}
	await Bun.write(out, JSON.stringify({ label, secondsPerRow: SECONDS, before, after: await facts(), rows }, null, 2) + "\n");
	console.log("PHONE_DONE rows=" + rows.length);
} catch (error) {
	if (!(error instanceof Stop)) throw error;
	console.log("PHONE_STOP " + error.message);
	process.exitCode = 3;
} finally {
	// A key goes to whatever is in front, so none is pressed unless the app itself is there; Back only closes the keyboard.
	if (tapped && await front().catch(() => "") === PKG) {
		if (typed && (await look()).text?.length === 1) await shell("input keyevent KEYCODE_DEL");
		if (/mInputShown=true/.test(await shell("dumpsys input_method | grep mInputShown"))) await shell("input keyevent KEYCODE_BACK");
		const left = (await look()).text;
		console.log(`PHONE_LEFT ${left === null ? "no message field on the screen, its content is unknown" : left === "" ? "field empty" : `${left.length} letters in the field`}`);
	} else console.log("PHONE_LEFT nothing pressed at the end; one letter may remain in the field: " + typed);
}

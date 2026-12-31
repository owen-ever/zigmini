// Bug 957: the new app tests against the fixed code, the code before the fix and source mutants of the changed lines, in one build
// container (screen-mutants.sh). The seed orders the candidates and the first ones run.
//   bun screen-mutants.ts make <folder under android/app/build> [seed] [how many, 6]
//   bash screen-mutants.sh <the same folder>            in an `android` heavy slot
//   bun screen-mutants.ts judge <folder>                exits 0 when the fixed code passes and neither the old code nor a mutant does
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../../.."), UI = "android/app/src/main/kotlin/dev/zigmini/app/ui";
const BEFORE = "3484e8310";
const COMPOSER = `${UI}/Composer.kt`, TALK = `${UI}/WorkTalkPage.kt`;
const RATIO = ".aspectRatio(image.width.toFloat() / image.height.coerceAtLeast(1))", BESIDE = "Modifier.padding(end = CROSS_ROOM)", EDGE = ".border(1.dp, Zig.icon, PHOTO_SHAPE)";
const CANDIDATES: readonly (readonly [name: string, before: string, after: string])[] = [
	["one-shape-for-every-photo", RATIO, ".aspectRatio(104f / 64f)"],
	["shape-turned", RATIO, ".aspectRatio(image.height.toFloat() / image.width)"],
	["widest-104", "PHOTO_MAX_WIDTH = 200.dp", "PHOTO_MAX_WIDTH = 104.dp"],
	["higher-photo", "PHOTO_MAX_HEIGHT = 60.dp", "PHOTO_MAX_HEIGHT = 64.dp"],
	["no-room-for-a-narrow-photo", "PHOTO_MIN_ROOM = 60.dp", "PHOTO_MIN_ROOM = 0.dp"],
	["cross-over-the-photo", BESIDE, "Modifier.padding(end = 0.dp)"],
	["no-edge", EDGE, ""],
	["faint-edge", EDGE, EDGE.replace("Zig.icon", "Zig.line")],
	["nothing-behind", ".drawBehind { seeThrough() }", ""],
	["dark-grey-behind", "0xFF7D8290", "0xFF3A3D47"],
	["light-grey-behind", "0xFF8A8F9D", "0xFFDBDEE1"],
	["memo-photo-takes-the-row", "if (photos == 1) Spacer(Modifier.weight(1f))", ""],
	["memo-photo-as-wide-as-its-shape", ".widthIn(max = PHOTO_MAX_WIDTH + CROSS_ROOM).fillMaxWidth()", ""],
];

const [mode, folder, seedText, count = "6"] = process.argv.slice(2);
if (folder === undefined || (mode !== "make" && mode !== "judge")) throw new Error("usage: screen-mutants.ts make <folder> [seed] [how many] | judge <folder>");

if (mode === "make") {
	const seed = Number(seedText ?? crypto.getRandomValues(new Uint32Array(1))[0]);
	const composer = await Bun.file(join(ROOT, COMPOSER)).text(), talk = await Bun.file(join(ROOT, TALK)).text();
	const old = (path: string) => Bun.spawnSync(["git", "-C", ROOT, "show", `${BEFORE}:${path}`]).stdout.toString();
	let a = seed >>> 0;
	const mulberry32 = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
	const order = CANDIDATES.map((candidate) => ({ candidate, at: mulberry32() })).sort((x, y) => x.at - y.at).map(({ candidate }) => candidate);
	const variants: [name: string, composer: string, talk: string][] = [["00-fixed", composer, talk], ["01-before-the-fix", old(COMPOSER), old(TALK)]];
	for (const [index, [name, before, after]] of order.entries()) {
		if (composer.split(before).length !== 2) throw new Error(`${name}: its code is not in Composer.kt exactly once`);
		if (index < Number(count)) variants.push([`${String(index + 2).padStart(2, "0")}-${name}`, composer.replace(before, () => after), talk]);
	}
	for (const [name, first, second] of variants) {
		mkdirSync(join(folder, "variants", name), { recursive: true });
		await Bun.write(join(folder, "variants", name, "Composer.kt"), first);
		await Bun.write(join(folder, "variants", name, "WorkTalkPage.kt"), second);
	}
	await Bun.write(join(folder, "plan.json"), JSON.stringify({ seed, chosen: variants.slice(1).map(([name]) => name), left: order.slice(Number(count)).map(([name]) => name) }));
	console.log(`seed=${seed} candidates=${CANDIDATES.length} chosen=${count}`);
} else {
	const plan = await Bun.file(join(folder, "plan.json")).json() as { seed: number; chosen: string[]; left: string[] };
	/** The tests of a variant that ran and those that failed. A suite without a result means that the variant did not compile, which proves nothing. */
	const result = async (variant: string) => {
		const failed: string[] = [];
		let ran = 0;
		for (const suite of ["ComposerPhotoScreenTest", "MemoPhotoScreenTest", "WorkTalkScreenTest"]) {
			const xml = Bun.file(join(folder, `results/${variant}/TEST-dev.zigmini.app.${suite}.xml`));
			if (!(await xml.exists())) throw new Error(`${variant}: ${suite} has no result`);
			for (const [, name, body] of (await xml.text()).matchAll(/<testcase name="([^"]+)"[^>]*?(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
				ran++;
				if (body?.includes("<failure")) failed.push(name!);
			}
		}
		return { ran, failed };
	};
	console.log(`seed=${plan.seed} candidates=${CANDIDATES.length} chosen=${plan.chosen.length - 1}`);
	const control = await result("00-fixed");
	console.log(`fixed code: ${control.failed.length === 0 ? "passed" : `FAILED ${control.failed.join(" ")}`} (${control.ran} tests)`);
	let survivors = 0;
	for (const name of plan.chosen) {
		const { failed } = await result(name);
		if (failed.length === 0) survivors++;
		console.log(`${name.slice(3)} ${failed.length === 0 ? "SURVIVED" : `killed: ${failed.join(" ")}`}`);
	}
	console.log(`not run: ${plan.left.join(", ")}\nsurvivors: ${survivors}`);
	process.exit(survivors === 0 && control.failed.length === 0 ? 0 : 1);
}

// Bug 899: source mutants of the changed lines in ui/Composer.kt. Each is compiled and run against ComposerPhotoScreenTest and
// MemoPhotoScreenTest in one build container (screen-mutants.sh). The seed orders the candidates and the first ones run.
//   bun screen-mutants.ts make <folder under android/app/build> [seed] [how many, 6]     writes the unchanged code and the mutants
//   sh screen-mutants.sh <that folder, as the container sees it>                         in the container, in an `android` slot
//   bun screen-mutants.ts judge <folder>                                                 exits 0 when the unchanged code passes and no mutant does
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const COMPOSER = join(import.meta.dir, "../../../android/app/src/main/kotlin/dev/zigmini/app/ui/Composer.kt");
const WIDTH = "private val PHOTO_WIDTH = 104.dp", SIZE = "modifier.size(PHOTO_WIDTH, 64.dp)";
const SHOWS = "LaunchedEffect(row.maxValue) { row.scrollTo(row.maxValue) }", SCROLLS = ".horizontalScroll(row)";
const BEFORE = "if (row.canScrollBackward)", AFTER = "if (row.canScrollForward)", CLEAR_END = "listOf(clear, ground)";
const CANDIDATES: readonly (readonly [name: string, before: string, after: string])[] = [
	["width-104-to-64", WIDTH, WIDTH.replace("104", "64")],
	["width-104-to-84", WIDTH, WIDTH.replace("104", "84")],
	["width-ignored", SIZE, "modifier.size(64.dp)"],
	["width-and-height-swapped", SIZE, "modifier.size(64.dp, PHOTO_WIDTH)"],
	["row-does-not-scroll", SCROLLS, ""],
	["scroll-switched-off", SCROLLS, ".horizontalScroll(row, enabled = false)"],
	["added-photo-not-shown", SHOWS, ""],
	["scrolls-to-the-start", SHOWS, SHOWS.replace("scrollTo(row.maxValue)", "scrollTo(0)")],
	["scrolls-only-once", SHOWS, SHOWS.replace("(row.maxValue) {", "(Unit) {")],
	["fade-at-the-start-negated", BEFORE, "if (!row.canScrollBackward)"],
	["fade-at-the-end-negated", AFTER, "if (!row.canScrollForward)"],
	["fade-at-the-end-reversed", CLEAR_END, "listOf(ground, clear)"],
];

const [mode, folder, seedText, count = "6"] = process.argv.slice(2);
if (folder === undefined || (mode !== "make" && mode !== "judge")) throw new Error("usage: screen-mutants.ts make <folder> [seed] [how many] | judge <folder>");

if (mode === "make") {
	const seed = Number(seedText ?? crypto.getRandomValues(new Uint32Array(1))[0]);
	const code = await Bun.file(COMPOSER).text();
	let a = seed >>> 0;
	const mulberry32 = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
	const order = CANDIDATES.map((candidate) => ({ candidate, at: mulberry32() })).sort((x, y) => x.at - y.at).map(({ candidate }) => candidate);
	mkdirSync(join(folder, "variants"), { recursive: true });
	await Bun.write(join(folder, "variants/0-unchanged.kt"), code);
	for (const [name, before, after] of CANDIDATES) {
		if (code.split(before).length !== 2) throw new Error(`${name}: its code is not in Composer.kt exactly once`);
		const at = order.findIndex(([other]) => other === name);
		if (at < Number(count)) await Bun.write(join(folder, `variants/${at + 1}-${name}.kt`), code.replace(before, () => after));
	}
	await Bun.write(join(folder, "plan.json"), JSON.stringify({ seed, chosen: order.slice(0, Number(count)).map(([name]) => name), left: order.slice(Number(count)).map(([name]) => name) }));
	console.log(`seed=${seed} candidates=${CANDIDATES.length} chosen=${count}`);
} else {
	const plan = await Bun.file(join(folder, "plan.json")).json() as { seed: number; chosen: string[]; left: string[] };
	/** The failed tests of a variant. A suite without a result means that the variant did not compile, which proves nothing. */
	const failed = async (variant: string) => {
		const names: string[] = [];
		for (const suite of ["ComposerPhotoScreenTest", "MemoPhotoScreenTest"]) {
			const xml = Bun.file(join(folder, `results/${variant}/TEST-dev.zigmini.app.${suite}.xml`));
			if (!(await xml.exists())) throw new Error(`${variant}: ${suite} has no result`);
			for (const [, name, body] of (await xml.text()).matchAll(/<testcase name="([^"]+)"[^>]*?(?:\/>|>([\s\S]*?)<\/testcase>)/g)) if (body?.includes("<failure")) names.push(name!);
		}
		return names;
	};
	console.log(`seed=${plan.seed} candidates=${CANDIDATES.length} chosen=${plan.chosen.length}`);
	const control = await failed("0-unchanged");
	console.log(`unchanged code: ${control.length === 0 ? "passed" : `FAILED ${control.join(" ")}`}`);
	let survivors = 0;
	for (const [index, name] of plan.chosen.entries()) {
		const names = await failed(`${index + 1}-${name}`);
		if (names.length === 0) survivors++;
		console.log(`${name} ${names.length === 0 ? "SURVIVED" : `killed: ${names.join(" ")}`}`);
	}
	console.log(`not run: ${plan.left.join(", ")}\nsurvivors: ${survivors}`);
	process.exit(survivors === 0 && control.length === 0 ? 0 : 1);
}

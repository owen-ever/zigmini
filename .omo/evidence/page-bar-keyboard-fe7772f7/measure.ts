// Work fe7772f7: where the composer, the bar and the messages stand on every frame of the films of keyboard-film.ts.
//   bun measure.ts <folder of the films> [<part of a name>]
// It looks for three pieces of the first frame, where all is at rest, on each later frame: the clip button of the composer, the word of the last item of the bar
// and some lines of the messages. For each move of the composer it says from where to where it went, and how far it went the wrong way ("back"). For the bar it lists
// every stretch of frames that shows it on its way; the buttons of Android cover its word at the very bottom.
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

interface Place { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
interface Piece { readonly left: number; readonly width: number; readonly top: number; readonly height: number }
const [folder, only = ""] = process.argv.slice(2) as [string, string?];
const text = async (command: string[]) => new Response(Bun.spawn(command, { stdout: "pipe", stderr: "ignore" }).stdout).text();

/** The grey pictures of all frames, cut down to the upright strips that the pieces stand in, side by side. The film is read once. */
async function strips(film: string, height: number, pieces: Piece[]): Promise<Uint8Array[]> {
	const names = pieces.map((_, i) => `[s${i}]`), cuts = pieces.map(({ left, width }, i) => `${names[i]}crop=${width}:${height}:${left}:0[c${i}]`);
	const filter = `format=gray,split=${pieces.length}${names.join("")};${cuts.join(";")};${pieces.map((_, i) => `[c${i}]`).join("")}hstack=${pieces.length}`;
	const child = Bun.spawn(["ffmpeg", "-v", "error", "-i", film, "-fps_mode", "passthrough", "-filter_complex", filter, "-f", "rawvideo", "-"], { stdout: "pipe", stderr: "inherit" });
	const all = await new Response(child.stdout).bytes(), size = pieces.reduce((sum, { width }) => sum + width, 0) * height;
	return Array.from({ length: Math.floor(all.length / size) }, (_, i) => all.subarray(i * size, (i + 1) * size));
}
/** How much the piece of the first frame, [left] in the strips of [stride], differs from what stands at [top], per pixel. */
function differs({ width, height, top: from }: Piece, rows: Uint8Array[], left: number, stride: number, frame: number, top: number, best: number): number {
	const first = rows[0]!, now = rows[frame]!, limit = best * width * height / 4;
	let sum = 0;
	for (let y = 0; y < height; y += 2) {
		for (let x = left; x < left + width; x += 2) { const d = first[(from + y) * stride + x]! - now[(top + y) * stride + x]!; sum += d < 0 ? -d : d; }
		if (sum > limit) return Infinity;
	}
	return sum * 4 / (width * height);
}
/** Where the piece stands on every frame, or null where it is covered or gone. */
function follow(what: Piece, rows: Uint8Array[], left: number, stride: number, screen: number, most = 14): (number | null)[] {
	let last = what.top;
	return rows.map((_, frame) => {
		let at = -1, best = most;
		for (let step = 0; step <= screen; step++) for (const top of step ? [last - step, last + step] : [last]) {
			if (top < 0 || top + what.height > screen) continue;
			const seen = differs(what, rows, left, stride, frame, top, best);
			if (seen < best) { best = seen; at = top; }
			if (best < 0.6) break;
		}
		if (at < 0) return null;
		return last = at;
	});
}

const report: Record<string, unknown> = {};
for (const file of readdirSync(folder).filter((name) => name.endsWith(".mp4") && name.includes(only)).sort()) {
	const name = file.slice(0, -4), film = join(folder, file);
	const places = await Bun.file(join(folder, `${name}.json`)).json() as { clip?: Place; bar: Place };
	// The More page has no composer to follow.
	if (!places.clip) continue;
	const [width, height] = (await text(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height", "-of", "csv=p=0", film])).trim().split(",").map(Number) as [number, number];
	const times = (await text(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "frame=pts_time", "-of", "csv=p=0", film])).trim().split("\n").map((line) => Number.parseFloat(line));
	const inside = ({ left, top, right, bottom }: Place, edge: number): Piece => ({ left, width: right - left, top: top + edge, height: bottom - top - 2 * edge });
	const pieces = [inside(places.clip, 4), inside(places.bar, 8), { left: 120, width: 400, top: Math.round(height * 0.2), height: 160 }];
	const rows = await strips(film, height, pieces), stride = pieces.reduce((sum, { width }) => sum + width, 0);
	const [composer, bar, lines] = pieces.map((what, i) => follow(what, rows, pieces.slice(0, i).reduce((sum, { width }) => sum + width, 0), stride, height)) as [(number | null)[], (number | null)[], (number | null)[]];
	const moves: Record<string, unknown>[] = [];
	for (let i = 1; i < composer.length; i++) {
		if (composer[i] === composer[i - 1]) continue;
		let end = i;
		while (end + 1 < composer.length && (composer[end + 1] !== composer[end] || times.slice(end + 1).some((t, k) => t - times[end]! < 0.25 && composer[end + 1 + k] !== composer[end]))) end++;
		const way = composer.slice(i - 1, end + 1).filter((y) => y !== null), from = way[0]!, to = way.at(-1)!, steps = way.slice(1).map((y, k) => y - way[k]!);
		const down = steps.filter((d) => d > 0).reduce((a, b) => a + b, 0), up = -steps.filter((d) => d < 0).reduce((a, b) => a + b, 0);
		moves.push({ at: times[i], ms: Math.round((times[end]! - times[i - 1]!) * 1000), frames: end - i + 1, from, to, back: to < from ? down : to > from ? up : Math.min(up, down), turns: steps.filter((d) => d).map(Math.sign).filter((s, k, all) => k > 0 && s !== all[k - 1]).length, composer: composer.slice(i - 1, end + 1).join(" "), bar: bar.slice(i - 1, end + 1).map((y) => y ?? "-").join(" ") });
		i = end;
	}
	const seen = lines.filter((y) => y !== null), glides: { at: number; ms: number; way: string }[] = [];
	for (let i = 1; i < bar.length; i++) {
		if (bar[i] === bar[i - 1]) continue;
		let end = i;
		while (end + 1 < bar.length && bar[end + 1] !== bar[end]) end++;
		glides.push({ at: times[i]!, ms: Math.round((times[end]! - times[i - 1]!) * 1000), way: bar.slice(i - 1, end + 1).map((y) => y ?? "-").join(" ") });
		i = end;
	}
	report[name] = { size: `${width}x${height}`, frames: times.length, moves, glides, lines: { from: lines[0], to: lines.at(-1), least: Math.min(...seen), most: Math.max(...seen), lost: lines.length - seen.length }, rest: { composer: [composer[0], composer.at(-1)], bar: [bar[0], bar.at(-1)] } };
	console.log(`\n${name}  ${width}x${height}  ${times.length} frames  messages ${JSON.stringify((report[name] as { lines: unknown }).lines)}`);
	for (const move of moves) console.log(`  ${JSON.stringify(move)}`);
	for (const glide of glides) console.log(`  bar ${JSON.stringify(glide)}`);
}
writeFileSync(join(folder, "measured.json"), `${JSON.stringify(report, null, "\t")}\n`);

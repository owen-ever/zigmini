// Work 78761c5e: where the last line of the chat and the upper edge of the composer stand on every frame of the films of last-line-film.ts.
//   bun last-line-measure.ts <folder of the films> [<part of a name>]
// It looks for three pieces of the first frame, where all is at rest, on each later frame: the last line, the clip button of the composer and some lines in the upper
// part of the chat. The upper edge of the composer is where its field colour ends above the clip, in a narrow strip inside its left edge that no word reaches.
// "room" is from the lower edge of the last line to that edge: below zero the line would stand behind the composer. A frame without the line has none.
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

interface Place { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
interface Piece { readonly left: number; readonly width: number; readonly top: number; readonly height: number }
const [folder, only = ""] = process.argv.slice(2) as [string, string?];
const text = async (command: string[]) => new Response(Bun.spawn(command, { stdout: "pipe", stderr: "ignore" }).stdout).text();

/** The grey pictures of the frames one after the other, cut down to the upright strips that the pieces stand in, side by side. */
async function* strips(film: string, height: number, pieces: Piece[]): AsyncGenerator<Uint8Array> {
	const names = pieces.map((_, i) => `[s${i}]`), cuts = pieces.map(({ left, width }, i) => `${names[i]}crop=${width}:${height}:${left}:0:exact=1[c${i}]`);
	const filter = `format=gray,split=${pieces.length}${names.join("")};${cuts.join(";")};${pieces.map((_, i) => `[c${i}]`).join("")}hstack=${pieces.length}`;
	const child = Bun.spawn(["ffmpeg", "-v", "error", "-threads", "2", "-i", film, "-fps_mode", "passthrough", "-filter_complex", filter, "-f", "rawvideo", "-"], { stdout: "pipe", stderr: "inherit" });
	const size = pieces.reduce((sum, { width }) => sum + width, 0) * height;
	let frame = new Uint8Array(size), filled = 0;
	for await (const chunk of child.stdout) {
		for (let from = 0; from < chunk.length;) {
			const part = chunk.subarray(from, from + size - filled);
			frame.set(part, filled);
			from += part.length;
			filled += part.length;
			if (filled < size) continue;
			yield frame;
			frame = new Uint8Array(size);
			filled = 0;
		}
	}
}
/** How much the piece of the [first] frame, [left] in the strips of [stride], differs from what stands at [top] of [now], per pixel. */
function differs({ width, height, top: from }: Piece, first: Uint8Array, now: Uint8Array, left: number, stride: number, top: number, best: number): number {
	const limit = best * width * height / 4;
	let sum = 0;
	for (let y = 0; y < height; y += 2) {
		for (let x = left; x < left + width; x += 2) { const d = first[(from + y) * stride + x]! - now[(top + y) * stride + x]!; sum += d < 0 ? -d : d; }
		if (sum > limit) return Infinity;
	}
	return sum * 4 / (width * height);
}
/** Finds the piece on one frame after the other, or null where it is covered or gone. */
function follow(what: Piece, left: number, stride: number, screen: number, most: number): (first: Uint8Array, now: Uint8Array) => number | null {
	let last = what.top;
	return (first, now) => {
		let at = -1, best = most;
		for (let step = 0; step <= screen && best >= 0.6; step++) for (const top of step ? [last - step, last + step] : [last]) {
			if (top < 0 || top + what.height > screen) continue;
			const seen = differs(what, first, now, left, stride, top, best);
			if (seen < best) { best = seen; at = top; }
		}
		if (at < 0) return null;
		return last = at;
	};
}

const report: Record<string, unknown> = {};
for (const file of readdirSync(folder).filter((name) => name.endsWith(".mp4") && name.includes(only)).sort()) {
	const name = file.slice(0, -4), film = join(folder, file);
	const { density, clip, last: answer } = await Bun.file(join(folder, `${name}.json`)).json() as { density: number; clip: Place; last?: Place };
	// The last answer is one text on the screen: its last line is the lowest 21dp of it.
	// Further up it is out of sight, and only the upper lines count.
	const last = answer && !name.endsWith("-reading") ? { ...answer, top: answer.bottom - Math.round(21 * density) } : undefined;
	const [width, height] = (await text(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height", "-of", "csv=p=0", film])).trim().split(",").map(Number) as [number, number];
	const times = (await text(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "frame=pts_time", "-of", "csv=p=0", film])).trim().split("\n").map((line) => Number.parseFloat(line));
	const inset = Math.round(24 * density);
	const pieces: Piece[] = [
		{ left: clip.left + 10, width: 60, top: clip.top + 4, height: clip.bottom - clip.top - 8 },
		{ left: inset, width: 4, top: 0, height: 1 },
		{ left: 120, width: 120, top: Math.round(height * 0.2), height: 160 },
		...(last ? [{ left: last.left, width: Math.min(last.right - last.left, 200), top: last.top, height: last.bottom - last.top }] : []),
	];
	const stride = pieces.reduce((sum, { width }) => sum + width, 0), lefts = pieces.map((_, i) => pieces.slice(0, i).reduce((sum, { width }) => sum + width, 0));
	const clipAt = follow(pieces[0]!, 0, stride, height, 14), upperAt = follow(pieces[2]!, lefts[2]!, stride, height, 14), lastAt = last ? follow(pieces[3]!, lefts[3]!, stride, height, 8) : () => null;
	const lines: (number | null)[] = [], lasts: (number | null)[] = [], edges: (number | null)[] = [];
	let first: Uint8Array | undefined;
	for await (const now of strips(film, height, pieces)) {
		first ??= now;
		lines.push(upperAt(first, now));
		lasts.push(lastAt(first, now));
		const from = clipAt(first, now);
		let edge = from;
		if (from !== null) {
			const at = (y: number) => now[y * stride + lefts[1]! + 1]!, field = at(from);
			const other = (y: number) => Math.abs(at(y) - field) > 8;
			// The line of the composer is two rows high or more; a single row is what the film left of the frame before.
			for (edge = from; edge > 1 && !(other(edge) && other(edge - 1));) edge--;
		}
		edges.push(edge);
	}
	const high = last ? last.bottom - last.top : 0;
	const room = edges.map((_, i) => lasts[i] == null || edges[i] == null ? null : edges[i]! - lasts[i]! - high);
	const known = room.filter((r) => r !== null), covered = last ? lasts.filter((y) => y === null).length : 0;
	// Each stretch of frames on which the composer or the last line moves: where both begin and end, and whether the line ever turns back on its way.
	const moves: Record<string, unknown>[] = [];
	const moved = (i: number) => edges[i] !== edges[i - 1] || lasts[i] !== lasts[i - 1];
	for (let i = 1; i < edges.length; i++) {
		if (!moved(i)) continue;
		let end = i;
		while (end + 1 < edges.length && times.slice(end + 1).some((t, k) => t - times[end]! < 0.25 && moved(end + 1 + k))) end++;
		const way = lasts.slice(i - 1, end + 1).filter((y) => y !== null), steps = way.slice(1).map((y, k) => y - way[k]!).filter((d) => d !== 0), rooms = room.slice(i - 1, end + 1).filter((r) => r !== null);
		moves.push({
			at: Number(times[i]!.toFixed(2)), ms: Math.round((times[end]! - times[i - 1]!) * 1000), composer: [edges[i - 1], edges[end]], last: [lasts[i - 1], lasts[end]], room: [Math.min(...rooms), Math.max(...rooms)],
			turns: steps.map(Math.sign).filter((s, k, all) => k > 0 && s !== all[k - 1]).length, edges: edges.slice(i - 1, end + 1).join(" "), lasts: lasts.slice(i - 1, end + 1).map((y) => y ?? "-").join(" "),
		});
		i = end;
	}
	const seen = lines.filter((y) => y !== null);
	report[name] = {
		size: `${width}x${height}`, density, frames: edges.length, rest: { composer: edges[0], last: last && last.bottom, room: room[0] }, room: known.length ? [Math.min(...known), Math.max(...known)] : null, covered,
		behind: last ? last.bottom - Math.min(...edges.filter((y) => y !== null)) : null, upper: { from: lines[0], to: lines.at(-1), least: Math.min(...seen), most: Math.max(...seen), lost: lines.length - seen.length }, moves,
	};
	const { moves: _, ...short } = report[name] as { moves: unknown };
	console.log(`\n${name}  ${JSON.stringify(short)}`);
	for (const { edges: _e, lasts: _l, ...move } of moves) console.log(`  ${JSON.stringify(move)}`);
}
writeFileSync(join(folder, `measured${only && `-${only}`}.json`), `${JSON.stringify(report, null, "\t")}\n`);

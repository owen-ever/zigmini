// Work 2a31df47, kept as evidence: reads the films of app-film.ts, finds for every switch the frames in the middle of
// each move, says where the knob or the mark stands in them, and lays those frames side by side to be looked at.
//   bun app-analyze.ts <folder of the results> [name of one film]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [out, onlyFilm] = process.argv.slice(2) as [string, string?];
if (!out) throw new Error("usage: analyze.ts <folder of the results> [name of one film]");
mkdirSync(join(out, "frames"), { recursive: true });
const { filmed } = JSON.parse(readFileSync(join(out, "filmed.json"), "utf8")) as { filmed: { name: string; display: string; rois: Record<string, [number, number, number, number]> }[] };

async function command(...args: string[]): Promise<Uint8Array> {
	const child = Bun.spawn(args, { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [bytes, errors] = await Promise.all([new Response(child.stdout).bytes(), new Response(child.stderr).text()]);
	if (await child.exited !== 0) throw new Error(`${args.slice(0, 3).join(" ")}: ${errors.slice(-600)}`);
	return bytes;
}
const text = async (...args: string[]) => new TextDecoder().decode(await command(...args)).trim();

/** A pixel counts as changed when one of its colours differs by more than this, of 255: more than what the film's compression leaves. */
const PIXEL = 8;
/** A frame differs from another one when more than this share of the switch changed. */
const SHARE = 0.003;
/** Two changes further apart than this, in seconds, are two moves. */
const PAUSE = 0.15;

function changed(a: Uint8Array, b: Uint8Array): number {
	let count = 0;
	for (let i = 0; i < a.length; i += 3) if (Math.abs(a[i]! - b[i]!) > PIXEL || Math.abs(a[i + 1]! - b[i + 1]!) > PIXEL || Math.abs(a[i + 2]! - b[i + 2]!) > PIXEL) count++;
	return count / (a.length / 3);
}
const luma = (frame: Uint8Array, i: number) => (frame[3 * i]! + frame[3 * i + 1]! + frame[3 * i + 2]!) / 3;
const hex = (frame: Uint8Array, i: number) => `#${[0, 1, 2].map((c) => frame[3 * i + c]!.toString(16).padStart(2, "0")).join("")}`;

/** The knob of a ZigSwitch: the longest white run in the middle row, and the colour of the track in the middle of the room beside it. */
function knob(frame: Uint8Array, w: number, h: number): { left: number; right: number; track: string } | null {
	const row = Math.floor(h / 2) * w;
	let left = -1, right = -1, from = -1;
	for (let x = 0; x <= w; x++) {
		const white = x < w && Math.min(frame[3 * (row + x)]!, frame[3 * (row + x) + 1]!, frame[3 * (row + x) + 2]!) > 225;
		if (white && from < 0) from = x;
		if (!white && from >= 0) { if (x - from > right - left + 1) { left = from; right = x - 1; } from = -1; }
	}
	if (right - left < w / 4) return null;
	const beside = left > w - right ? Math.floor(left / 2) + 2 : Math.floor((right + w) / 2) - 2;
	return { left, right, track: hex(frame, row + beside) };
}
/**
 * The mark of a WordSwitch: where its line crosses the row just under its upper edge, where no letter ever stands. The line bends there
 * for its corner, so both places lie some 7 px inside the true edges, the same in every frame.
 */
function mark(frame: Uint8Array, w: number, unit: number): { left: number; right: number } | null {
	// The ground of the frame is read between its own line and the leftmost place of the mark; the row is read inside the frame's line.
	const row = Math.round(4.5 * unit) * w, ground = luma(frame, row + Math.round(3.8 * unit)), runs: [number, number][] = [];
	for (let x = Math.round(3.4 * unit); x < w - Math.round(4.6 * unit); x++) {
		if (Math.abs(luma(frame, row + x) - ground) < 18) continue;
		const last = runs.at(-1);
		if (last && x - last[1] <= 2) last[1] = x; else runs.push([x, x]);
	}
	const lines = runs.filter(([from, to]) => to - from <= Math.round(3.5 * unit));
	return lines.length >= 2 ? { left: lines[0]![0], right: lines.at(-1)![1] } : null;
}

/** One move of a switch. The times count from its first changed frame; `lastsMs` is from that frame to the last one, a frame less than the move itself. */
interface Move { fromMs: number; lastsMs: number; frames: number; between: number; betweenAtMs: number[]; seen: string[]; sheet: string }
const report: { film: string; codec: string; pixelFormat: string; size: string; frames: number; seconds: number; switches: Record<string, Move[]> }[] = [];
for (const { name, display, rois } of filmed) {
	if (onlyFilm && onlyFilm !== name) continue;
	const [displayWidth, displayHeight] = display.split("x").map(Number) as [number, number];
	const file = join(out, "films", `app-${name}.mp4`);
	// ffprobe writes the fields in its own order, whatever the order they are asked for in.
	const [codec, width, height, pixelFormat] = (await text("ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,width,height,pix_fmt", "-of", "csv=p=0", file)).split(",") as [string, string, string, string];
	const times = (await text("ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "frame=pts_time", "-of", "csv=p=0", file)).split("\n").map((line) => Number(line.split(",")[0]));
	const sx = Number(width) / displayWidth, sy = Number(height) / displayHeight, unit = sx * (display === "1812x2176" ? 2.25 : 2.625);
	const switches: Record<string, Move[]> = {};
	for (const [key, [left, top, right, bottom]] of Object.entries(rois)) {
		const x = Math.round(left * sx), y = Math.round(top * sy), w = Math.round((right - left) * sx), h = Math.round((bottom - top) * sy);
		const raw = await command("ffmpeg", "-v", "error", "-i", file, "-vf", `crop=${w}:${h}:${x}:${y}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-fps_mode", "passthrough", "-");
		const frames = Array.from({ length: Math.floor(raw.length / (w * h * 3)) }, (_, i) => raw.subarray(i * w * h * 3, (i + 1) * w * h * 3));
		const moving = frames.map((frame, i) => i > 0 && changed(frame, frames[i - 1]!) > SHARE);
		const groups: number[][] = [];
		for (let i = 1; i < frames.length; i++) {
			if (!moving[i]) continue;
			const group = groups.at(-1);
			if (group && times[i]! - times[group.at(-1)!]! < PAUSE) group.push(i); else groups.push([i]);
		}
		const word = w > 1.5 * h;
		const where = (frame: Uint8Array) => {
			if (word) { const found = mark(frame, w, unit); return found ? `${found.left}..${found.right} (${found.right - found.left + 1} wide)` : "?"; }
			const found = knob(frame, w, h);
			return found ? `${found.left}..${found.right} ${found.track}` : "?";
		};
		switches[key] = [];
		for (const [g, group] of groups.entries()) {
			const first = group[0]!, last = group.at(-1)!, from = frames[first - 1]!, to = frames[last]!;
			const between = group.filter((i) => changed(frames[i]!, from) > SHARE && changed(frames[i]!, to) > SHARE);
			// Up to eight frames of the move between the picture before it and the one it ends with.
			const some = between.length <= 8 ? between : Array.from({ length: 8 }, (_, i) => between[Math.round(i * (between.length - 1) / 7)]!);
			const shown = [...new Set([first - 1, ...some, last])].sort((a, b) => a - b);
			const sheet = `app-${name}-${key}-${g + 1}.png`, margin = Math.round(4 * unit), scale = word ? 2 : 3;
			const cw = Math.min(Number(width) - Math.max(0, x - margin), w + 2 * margin), ch = h + 2 * margin;
			await command("ffmpeg", "-v", "error", "-y", "-i", file, "-vf",
				`select='${shown.map((i) => `eq(n\\,${i})`).join("+")}',crop=${cw}:${ch}:${Math.max(0, x - margin)}:${Math.max(0, y - margin)},scale=iw*${scale}:ih*${scale}:flags=neighbor,tile=${word ? `1x${shown.length}` : `${shown.length}x1`}:padding=6:color=0x808080`,
				"-fps_mode", "passthrough", "-frames:v", "1", join(out, "frames", sheet));
			switches[key]!.push({
				fromMs: Math.round(times[first]! * 1000), lastsMs: Math.round((times[last]! - times[first]!) * 1000), frames: group.length, between: between.length,
				betweenAtMs: between.map((i) => Math.round((times[i]! - times[first]!) * 1000)), seen: shown.map((i) => `${i < first ? "before" : `${Math.round((times[i]! - times[first]!) * 1000)}ms`} ${where(frames[i]!)}`), sheet,
			});
		}
	}
	report.push({ film: `app-${name}.mp4`, codec, pixelFormat, size: `${width}x${height}`, frames: times.length, seconds: Math.round((times.at(-1)! - times[0]!) * 10) / 10, switches });
	console.log(`FILM app-${name}.mp4 ${codec} ${pixelFormat} ${width}x${height} frames=${times.length}`);
	for (const [key, moves] of Object.entries(switches)) for (const move of moves) console.log(`  ${key}: ${move.frames} frames in ${move.lastsMs} ms, ${move.between} between, ${move.seen.join(" | ")}`);
}
writeFileSync(join(out, onlyFilm ? `analysis-${onlyFilm}.json` : "analysis.json"), `${JSON.stringify(report, null, "\t")}\n`);
console.log(`ANALYZE_DONE films=${report.length}`);

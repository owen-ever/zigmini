import { expect, test } from "bun:test";
// @ts-expect-error plain browser module without type declarations
import { ClapDetector } from "../../web/clap.js";

type Burst = { at: number; ms: number; peak: number };

function run(bursts: Burst[], untilMs = 4000): number[] {
	const detector = new ClapDetector();
	const fired: number[] = [];
	for (let t = 0; t <= untilMs; t += 10) {
		const b = bursts.find((x) => t >= x.at && t < x.at + x.ms);
		const peak = b ? (t === b.at ? b.peak : b.peak * 0.1) : 0.005;
		const loud = bursts.find((x) => x.ms > 50 && t >= x.at && t < x.at + x.ms);
		if (detector.feed(t, loud ? loud.peak : peak)) fired.push(t);
	}
	return fired;
}

const clap = (at: number): Burst => ({ at, ms: 20, peak: 0.6 });

test("two claps 150-700ms apart fire once", () => {
	expect(run([clap(1000), clap(1300)])).toHaveLength(1);
});

test("a single clap or two claps too far apart do not fire", () => {
	expect(run([clap(1000)])).toEqual([]);
	expect(run([clap(1000), clap(2000)])).toEqual([]);
});

test("sustained loud sound such as speech is not taken for claps", () => {
	expect(run([{ at: 1000, ms: 400, peak: 0.5 }, { at: 1700, ms: 400, peak: 0.5 }])).toEqual([]);
});

test("a third clap right after a double clap is ignored", () => {
	expect(run([clap(1000), clap(1300), clap(1600), clap(1900)])).toHaveLength(1);
});

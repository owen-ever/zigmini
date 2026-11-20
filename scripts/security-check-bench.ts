#!/usr/bin/env bun
// Improvement 165 benchmark: time of one security check of a 4 KB and a 100 KB user message (clean and with findings).
// Usage: bun scripts/security-check-bench.ts [evidence.json]. Prints JSON; the medians are the evidence of the speed goal.
import { writeFileSync } from "node:fs";
import { defaultChecker } from "../src/security-check.ts";
import ruleConfig from "../src/security/secret-scan.rules.json";

const compileStart = performance.now();
const checker = defaultChecker();
const compileMs = performance.now() - compileStart;

const prose = "오늘 배포 전에 테스트 결과를 정리해 주세요. The build passed on dev and the notes are in ~/Developer/notes.md. ";
const sized = (bytes: number, extra = "") => {
	let text = "";
	while (Buffer.byteLength(text) < bytes) text += prose;
	return text + extra;
};
const finding = ["gh", "p_", "Zq9".repeat(13)].join("");
const cases = {
	"4KB-clean": sized(4 * 1024),
	"4KB-finding": sized(4 * 1024, ` ${finding}`),
	"100KB-clean": sized(100 * 1024),
	"100KB-finding": sized(100 * 1024, ` ${finding}`),
};
const runs = 200;
const results: Record<string, { bytes: number; medianMs: number; p95Ms: number; maxMs: number; findings: number }> = {};
for (const [name, text] of Object.entries(cases)) {
	for (let i = 0; i < 20; i++) checker.scan([text]);
	const times: number[] = [];
	for (let i = 0; i < runs; i++) {
		const start = performance.now();
		checker.scan([text]);
		times.push(performance.now() - start);
	}
	times.sort((a, b) => a - b);
	const round = (ms: number) => Math.round(ms * 1000) / 1000;
	results[name] = { bytes: Buffer.byteLength(text), medianMs: round(times[runs / 2]!), p95Ms: round(times[Math.floor(runs * 0.95)]!), maxMs: round(times.at(-1)!), findings: checker.scan([text]).length };
}
const report = { rules: ruleConfig.rules.length, compileMs: Math.round(compileMs * 1000) / 1000, runs, bun: Bun.version, results };
console.log(JSON.stringify(report, null, 2));
if (process.argv[2]) writeFileSync(process.argv[2], `${JSON.stringify(report, null, 2)}\n`);

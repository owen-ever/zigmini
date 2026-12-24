import { expect, test } from "bun:test";
import { randomInt } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { requireTargets, supervised } from "../fixtures/mutation.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

test("native text watchers kill bounded actual Swift source mutations", async () => {
	// Given: the same real Swift codec, a fresh replayable seed, and bounded candidates.
	const root = resolve(import.meta.dir, "../..");
	const source = readFileSync(join(root, "host/document-reader/Protocol.swift"), "utf8");
	const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
	const delta = 1 + seed % 3;
	const candidates = [
		{ name: "text-byte-overrun", before: "static let textBytes = 48 * 1024", after: `static let textBytes = ${48 + delta} * 1024`,
			watcher: "C3 surveillance: giant Unicode" },
		{ name: "line-overrun", before: "lines < (request.options.lineLimit ?? 2000)", after: `lines < ((request.options.lineLimit ?? 2000) + ${delta})`,
			watcher: "C3 surveillance: line limits" },
		{ name: "prepared-byte-overrun", before: "static let preparedTextBytes = 20 * 1024 * 1024",
			after: `static let preparedTextBytes = ${20 + delta} * 1024 * 1024`, watcher: "C3 surveillance: prepared text" },
		{ name: "scalar-position-overrun", before: "end += 1", after: `end += ${1 + delta}`,
			watcher: "C3 surveillance: cursor cannot" },
		{ name: "partial-minimum-missing", before: "remainingBytes >= remainingScalars",
			after: `remainingBytes >= remainingScalars - ${delta}`,
			watcher: "C11 surveillance: partial ranges reject impossible minimum" },
		{ name: "partial-maximum-missing", before: "remainingBytes <= remainingScalars * 4",
			after: `remainingBytes <= remainingScalars * 4 + ${delta}`,
			watcher: "C11 surveillance: partial ranges reject impossible maximum" },
		{ name: "partial-prefix-omitted", before: "range.totalScalars - (range.end - range.start)",
			after: "range.totalScalars - range.end",
			watcher: "C11 surveillance: partial ranges reject impossible minimum" },
		{ name: "partial-minimum-exclusive", before: "remainingBytes >= remainingScalars",
			after: "remainingBytes > remainingScalars",
			watcher: "C11 surveillance: feasible multibyte" },
		{ name: "partial-maximum-exclusive", before: "remainingBytes <= remainingScalars * 4",
			after: "remainingBytes < remainingScalars * 4",
			watcher: "C11 surveillance: feasible multibyte" },
	];
	// Bug 752: the anchor check of scripts/mutation-select.ts stops here, before a build or a control.
	requireTargets(candidates.map(({ before }) => ({ file: "host/document-reader/Protocol.swift", before })));
	const shift = seed % candidates.length;
	const selected = [...candidates.slice(shift), ...candidates.slice(0, shift)];
	// Control uses the same watcher cases before any actual source is changed.
	async function run(watcher: string, candidate?: string) {
		const child = Bun.spawn(supervised(["/usr/bin/perl", "-e", "alarm shift; exec @ARGV", "100",
			process.execPath, "test", "test/native/attachment-protocol.test.ts", "-t", watcher]), {
			cwd: root, env: { ...process.env, ...(candidate ? { NATIVE_PROTOCOL_SOURCE: candidate } : {}) },
			stdin: "pipe", stdout: "pipe", stderr: "pipe",
		});
		const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		return { stdout, stderr, exit };
	}
	const control = await run("C3 surveillance:|C11 surveillance:");
	console.log("NATIVE_MUTATION_CONTROL", JSON.stringify(control).replaceAll(homedir(), "~"));
	expect(control.exit).toBe(0);
	for (const mutant of selected) {
		const temp = realpathSync(mkdtempSync(join(tmpdir(), "attachment-protocol-mutant-")));
		try {
			const candidate = join(temp, "Protocol.swift");
			// When: the compiler receives the mutated real source, not changed input values.
			writeFileSync(candidate, source.replace(mutant.before, mutant.after));
			const { stdout, stderr, exit } = await run(mutant.watcher, candidate);
			const output = (stdout + stderr).replaceAll(homedir(), "~");
			// Then: compilation succeeds and the designated behavioral watcher fails.
			const compiled = /PROTOCOL_BUILD .*"exit":0/.test(output);
			const killed = compiled && exit === 1 && /1 fail/.test(output) && /\(fail\).*surveillance:/.test(output) && !/timed out/i.test(output);
			console.log("NATIVE_MUTATION_JSON", JSON.stringify({ seed, mutant, exit, compiled, killed,
				survived: killed ? 0 : 1, excluded: [], output }));
			expect(killed).toBe(true);
		} finally {
			if (!temp.startsWith(`${realpathSync(tmpdir())}/attachment-protocol-mutant-`)) throw new RangeError("mutation_cleanup_refused");
			console.log("PROTOCOL_MUTANT_CLEANUP", JSON.stringify({ source: temp.replaceAll(homedir(), "~"), action: "remove" }));
			removeOwnedTemp(temp);
		}
	}
}, 360_000);

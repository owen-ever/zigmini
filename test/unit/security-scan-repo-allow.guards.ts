import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type { Guard } from "../fixtures/mutation.ts";
import type { BaselineAllow } from "../../src/security/baseline.ts";
import type { Modules } from "./private-strings.guards.ts";

const TERM = "zorblax";
export const ALLOW_MACHINE = { home: ["", "Users", "plorbin"].join("/"), user: "PlOrBiN" };
const repo = (value: string): BaselineAllow => ({ value, scopes: ["transport", "repo"] });
const assignment = (value: string) => `${["pass", "word"].join("")}="${value}"`;
interface Case {
	readonly name: string;
	readonly text: string;
	readonly terms: readonly string[];
	readonly hashed?: boolean;
	readonly allow: readonly BaselineAllow[];
	readonly kept: readonly string[];
	readonly removed: number;
}
const CASES: readonly Case[] = [
	{ name: "transport-only", text: TERM, terms: [TERM], allow: [{ value: TERM, scopes: ["transport"] }], kept: ["private-list"], removed: 0 },
	{ name: "repo-exact", text: TERM, terms: [TERM], allow: [repo(TERM)], kept: [], removed: 1 },
	{ name: "case-normalization", text: TERM.toUpperCase(), terms: [TERM], allow: [repo(TERM)], kept: [], removed: 1 },
	{ name: "nfc-normalization", text: "\uac00\ub098", terms: ["\uac00\ub098"], allow: [repo("\u1100\u1161\u1102\u1161")], kept: [], removed: 1 },
	{ name: "longer-token", text: `${TERM}-extra`, terms: [TERM], allow: [repo(TERM)], kept: ["private-list"], removed: 0 },
	{ name: "prefixed-token-at-file-start", text: `x${TERM}`, terms: [TERM], allow: [repo(TERM)], kept: ["private-list"], removed: 0 },
	{ name: "empty-registration-has-no-span", text: "clean", terms: [""], allow: [repo("clean")], kept: ["private-list"], removed: 0 },
	{ name: "all-occurrences", text: `${TERM} ${TERM}-extra`, terms: [TERM], allow: [repo(TERM)], kept: ["private-list"], removed: 0 },
	{ name: "whole-longer-token", text: `${TERM} ${TERM}-extra`, terms: [TERM], allow: [repo(TERM), repo(`${TERM}-extra`)], kept: [], removed: 1 },
	{ name: "hash-exact", text: TERM, terms: [], hashed: true, allow: [repo(TERM)], kept: [], removed: 1 },
	{ name: "hash-longer-token", text: `${TERM}-extra`, terms: [], hashed: true, allow: [repo(TERM)], kept: ["private-term"], removed: 0 },
	{ name: "hash-all-occurrences", text: `${TERM} ${TERM}-extra`, terms: [], hashed: true, allow: [repo(TERM)], kept: ["private-term"], removed: 0 },
	{ name: "hash-whole-token", text: `${TERM}-extra`, terms: [], hashed: true, allow: [repo(`${TERM}-extra`)], kept: [], removed: 1 },
	{ name: "overlapping-rules", text: assignment(`${TERM}/suffix`), terms: [TERM], hashed: true, allow: [repo(`${TERM}/suffix`)], kept: [], removed: 3 },
	{ name: "standalone-outside-span", text: `${assignment(`${TERM}/suffix`)}\n${TERM}`, terms: [TERM], hashed: true,
		allow: [repo(`${TERM}/suffix`)], kept: ["private-term", "private-list"], removed: 3 },
	{ name: "public-masking-coordinates", text: `${["owen", "ever"].join("-")} ${assignment("safeabcdef")} zorblx`,
		terms: ["zorblx"], allow: [repo("safeabcdef")], kept: ["private-list"], removed: 1 },
	{ name: "account-exception", text: "PLORBIN", terms: ["plorbin"], allow: [repo("plorbin")], kept: ["private-list"], removed: 0 },
	{ name: "account-never-creates-an-allowed-span", text: "plorbin", terms: ["plor"], allow: [repo("plorbin")], kept: ["private-list"], removed: 0 },
	{ name: "home-exception", text: ALLOW_MACHINE.home, terms: [], allow: [repo(ALLOW_MACHINE.home)], kept: ["user-home-path"], removed: 0 },
	{ name: "generic-pattern", text: ["SM", "F900N"].join("-"), terms: [], allow: [repo(["SM", "F900N"].join("-"))], kept: [], removed: 1 },
];

export const REPO_ALLOW_GUARDS: readonly Guard<Modules>[] = [
	...CASES.map((entry): Guard<Modules> => ({ name: `repo-allow-${entry.name}`, run: ({ ps }) => {
		// Given: real scanner occurrences, not manufactured values or offsets.
		const hits = ps.scanBytes("fixture.txt", new TextEncoder().encode(entry.text), {
			hashes: new Set(entry.hashed ? [ps.hashTerm(TERM)] : []), terms: entry.terms,
		});
		strictEqual(hits.length, entry.kept.length + entry.removed);
		// When: repository-scoped exact values are applied to the file.
		const result = ps.applyRepoAllow(hits, entry.allow, ALLOW_MACHINE);
		// Then: every unapproved occurrence remains, and only whole findings count.
		deepStrictEqual(result.kept.map(({ rule }) => rule), entry.kept);
		strictEqual(result.allowedRepo, entry.removed);
		for (const hit of result.kept) ok(hits.includes(hit));
	} })),
	{ name: "repo-allow-never-shares-spans-between-files", run: ({ ps }) => {
		const set = { terms: [TERM], hashes: new Set<string>() };
		const hits = [TERM, `${TERM}-extra`].flatMap((text, i) => ps.scanBytes(`${i}.txt`, new TextEncoder().encode(text), set));
		const result = ps.applyRepoAllow(hits, [repo(TERM)], ALLOW_MACHINE);
		deepStrictEqual(result.kept, [hits[1]]);
		strictEqual(result.allowedRepo, 1);
	} },
	{ name: "repo-allow-containment-requires-both-boundaries", run: ({ ps }) => {
		// Given: real captures partially overlap a term that includes an assignment prefix or suffix.
		for (const term of [`${["pass", "word"].join("")}="${TERM}`, `${TERM}" tail`]) {
			const text = `${assignment(TERM)} tail`;
			const hits = ps.scanBytes("fixture.txt", new TextEncoder().encode(text), { terms: [term], hashes: new Set() });
			const result = ps.applyRepoAllow(hits, [repo(TERM)], ALLOW_MACHINE);
			deepStrictEqual(result.kept.map(({ rule }) => rule), ["private-list"]);
			strictEqual(result.allowedRepo, 1);
		}
	} },
	{ name: "repo-allow-never-hides-an-account-inside-an-approved-value", run: ({ ps }) => {
		const value = "plorbin/suffix";
		const hits = ps.scanBytes("fixture.txt", new TextEncoder().encode(assignment(value)), { terms: ["plorbin"], hashes: new Set() });
		const result = ps.applyRepoAllow(hits, [repo(value)], ALLOW_MACHINE);
		deepStrictEqual(result.kept.map(({ rule }) => rule), ["private-list"]);
		strictEqual(result.allowedRepo, 1);
	} },
	{ name: "repo-allow-maps-decomposed-hash-occurrences", run: ({ ps }) => {
		const term = "\uac00\ub098", raw = term.normalize("NFD");
		const hits = ps.scanBytes("fixture.txt", new TextEncoder().encode(`${["owen", "ever"].join("-")} ${raw}`),
			{ terms: [], hashes: new Set([ps.hashTerm(term)]) });
		const result = ps.applyRepoAllow(hits, [repo(term)], ALLOW_MACHINE);
		deepStrictEqual(result, { kept: [], allowedRepo: 1 });
	} },
	{ name: "repo-allow-canonical-span-is-the-enclosing-occurrence-not-the-first-string", run: ({ ps }) => {
		const value = `${TERM}/suffix`, text = `${value}\n${assignment(value)}`;
		const hits = ps.scanBytes("fixture.txt", new TextEncoder().encode(text), { terms: [TERM], hashes: new Set() });
		const result = ps.applyRepoAllow(hits, [repo(value)], ALLOW_MACHINE);
		deepStrictEqual(result.kept, [hits[0]]);
		strictEqual(result.allowedRepo, 2);
	} },
	{ name: "repo-allow-canonical-record-covers-nested-terms-across-lines", run: ({ ps }) => {
		const email = ["fixture", "mail.invalidmail.org"].join("@");
		const record = `${"-----BEGIN "}PRIVATE KEY-----\n${email} ${TERM}\n${"-----END "}PRIVATE KEY-----`;
		const hits = ps.scanBytes("fixture.txt", new TextEncoder().encode(record), { terms: [TERM], hashes: new Set() });
		ok(hits.some(({ rule }) => rule === "private-list"));
		const result = ps.applyRepoAllow(hits, [repo(record)], ALLOW_MACHINE);
		deepStrictEqual(result, { kept: [], allowedRepo: hits.length });
	} },
	{ name: "repo-allow-rule-exemptions-do-not-exempt-registered-terms", run: ({ ps }) => {
		const value = ["fixture", "example.com"].join("@");
		const hits = ps.scanBytes("fixture.txt", new TextEncoder().encode(value), { terms: [value], hashes: new Set([ps.hashTerm(value)]) });
		deepStrictEqual(hits.map(({ rule }) => rule), ["private-term", "private-list"]);
		deepStrictEqual(ps.applyRepoAllow(hits, [], ALLOW_MACHINE), { kept: hits, allowedRepo: 0 });
	} },
	{ name: "repo-allow-keeps-unlocated-findings", run: ({ ps }) => {
		const hits = [{ rule: "private-list", value: TERM, file: "fixture.txt" }];
		deepStrictEqual(ps.applyRepoAllow(hits, [repo(TERM)], ALLOW_MACHINE), { kept: hits, allowedRepo: 0 });
		deepStrictEqual(ps.applyRepoAllow([], [repo(TERM)], ALLOW_MACHINE), { kept: [], allowedRepo: 0 });
	} },
];

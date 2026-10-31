import { expect, test } from "bun:test";
import { parseImportArgs, runImport, type ImportDeps } from "../../src/cli/security-import.ts";

const first = ["zor", "blax"].join("");
const second = ["quux", "mizzle"].join("");
const home = "/synthetic/home";
const env = { HOME: home, ZIGMINI_HOME: `${home}/gateway`, ZGW_PORT: "18660" };
const endpoint = "http://127.0.0.1:18660/api/settings/security-check/baseline";

function fixture(text: string, existing: readonly string[] = []) {
	const reads: string[] = [];
	const calls: { url: string; init: RequestInit }[] = [];
	const markers: unknown[] = [];
	const out: string[] = [];
	const err: string[] = [];
	let revision = 4;
	const deps: ImportDeps = {
		env, now: () => new Date("2026-01-02T03:04:05.000Z"),
		readFile: async (path) => { reads.push(path); return text; },
		writeMarker: (path, marker) => { markers.push({ path, marker }); },
		fetch: async (url, init) => {
			calls.push({ url, init });
			if (init.method === "GET") return Response.json({ revision, terms: existing.map((value) => ({ value })) });
			const body = JSON.parse(String(init.body));
			expect(body.expectedRevision).toBe(revision);
			return Response.json({ revision: ++revision });
		},
		out: (text) => out.push(text), err: (text) => err.push(text),
	};
	return { deps, reads, calls, markers, out, err };
}

test("parses import flags and rejects unknown, missing and repeated arguments", () => {
	// Given/When: the documented arguments and invalid alternatives.
	expect(parseImportArgs(["--from", "list", "--dry-run"])).toEqual({ from: "list", dryRun: true });
	expect(parseImportArgs([])).toEqual({ dryRun: false });
	// Then: invalid input cannot select a write path.
	for (const args of [["--from"], ["--from", "--dry-run"], ["--direct-db"], ["list"], ["--dry-run", "--dry-run"], ["--from", "a", "--from", "b"]]) {
		expect(typeof parseImportArgs(args)).toBe("string");
	}
});

test("reads only the selected list and writes normalized unique terms through HTTP", async () => {
	// Given: comments, blank lines and a case-insensitive duplicate.
	const f = fixture(`# comment\n ${first.toUpperCase()} \n\n${second}\n${first}\n`);
	// When: an explicit file overrides the environment.
	const code = await runImport({ from: `${home}/list`, dryRun: false }, {
		...f.deps, env: { ...env, ZIGMINI_PRIVATE_STRINGS: "unused" },
	});
	// Then: all gateway writes use the protected POST endpoint and current revision.
	expect(code).toBe(0);
	expect(f.reads).toEqual([`${home}/list`]);
	expect(f.calls.map(({ url, init }) => [url, init.method])).toEqual([[endpoint, "GET"], [endpoint, "POST"], [endpoint, "POST"]]);
	expect(f.calls.slice(1).map(({ init }) => JSON.parse(String(init.body)).value)).toEqual([first, second]);
	expect(JSON.parse(f.out.join(""))).toEqual({ read: 3, added: 2, duplicates: 1, rejected: 0 });
	expect(f.markers).toEqual([{ path: `${home}/gateway/secrets/baseline-imported`, marker: {
		importedAt: "2026-01-02T03:04:05.000Z", count: 2, source: "~/list",
	} }]);
	for (const value of [first, second, home]) expect(f.out.join("") + f.err.join("")).not.toContain(value);
});

test("selects environment then default list without reading any other file", async () => {
	// Given: each source selection has its own recording adapter.
	for (const [overrides, expected] of [[{ ZIGMINI_PRIVATE_STRINGS: `${home}/chosen` }, `${home}/chosen`], [{}, `${home}/.zigmini-release/private-strings`]] as const) {
		const f = fixture(first);
		// When: no explicit source is present.
		expect(await runImport({ dryRun: false }, { ...f.deps, env: { ...env, ...overrides } })).toBe(0);
		// Then: exactly one list is read.
		expect(f.reads).toEqual([expected]);
	}
});

test("dry run counts existing duplicates and invalid values without writes or receipt", async () => {
	// Given: existing terms, a new term, a loopback URL and a short term.
	const f = fixture(`${first}\n${second}\nhttp://localhost:18660/\nxy`, [first]);
	// When: previewing the import.
	expect(await runImport({ dryRun: true }, f.deps)).toBe(0);
	// Then: only the read API is used.
	expect(f.calls.map(({ init }) => init.method)).toEqual(["GET"]);
	expect(f.markers).toEqual([]);
	expect(JSON.parse(f.out.join(""))).toEqual({ read: 4, added: 1, duplicates: 1, rejected: 2 });
});

test("gateway down and unreadable lists return two without exposing adapter errors", async () => {
	for (const failure of ["fetch", "readFile"] as const) {
		// Given: private text in an adapter error.
		const f = fixture(first);
		const fail = async (): Promise<never> => { throw new Error(first); };
		// When: either required input cannot be reached.
		expect(await runImport({ dryRun: false }, { ...f.deps, [failure]: fail })).toBe(2);
		// Then: neither a receipt nor private error details escape.
		expect(f.markers).toEqual([]);
		expect(f.err.length).toBe(1);
		expect(f.err.join("") + f.out.join("")).not.toContain(first);
		if (failure === "readFile") expect(f.calls).toEqual([]);
	}
});

test("concurrent conflicts stop without a receipt or retries", async () => {
	// Given: the baseline changes after the read.
	const f = fixture(first);
	const transport = f.deps.fetch;
	const fetch: ImportDeps["fetch"] = (url, init) => init.method === "POST"
		? Promise.resolve(Response.json({ error: "baseline_conflict", revision: 5 }, { status: 409 }))
		: transport(url, init);
	// When: the write conflicts.
	expect(await runImport({ dryRun: false }, { ...f.deps, fetch })).toBe(2);
	// Then: no successful-import marker is written.
	expect(f.markers).toEqual([]);
	expect(f.err.join("")).not.toContain(first);
});

test("server duplicate and invalid responses contribute only to their counts", async () => {
	// Given: the server rejects two values after the initial read.
	const f = fixture(`${first}\n${second}`);
	const transport = f.deps.fetch;
	let posts = 0;
	const fetch: ImportDeps["fetch"] = (url, init) => init.method === "POST"
		? Promise.resolve(Response.json({ error: ++posts === 1 ? "term_duplicate" : "term_invalid", reason: "loopback" }, { status: 400 }))
		: transport(url, init);
	// When: importing against the authoritative API.
	expect(await runImport({ dryRun: false }, { ...f.deps, fetch })).toBe(0);
	// Then: rejected values do not increase the imported count.
	expect(JSON.parse(f.out.join(""))).toEqual({ read: 2, added: 0, duplicates: 1, rejected: 1 });
});

test("malformed responses and failed receipts return two without leaking values", async () => {
	for (const status of ["malformed-read", "malformed-write", "http-error", "receipt-error"] as const) {
		// Given: an invalid boundary response or failed receipt persistence.
		const f = fixture(first);
		const transport = f.deps.fetch;
		const fetch: ImportDeps["fetch"] = (url, init) => {
			if (status === "http-error") return Promise.resolve(new Response(first, { status: 500 }));
			if (status === "malformed-read" || (status === "malformed-write" && init.method === "POST")) return Promise.resolve(Response.json({ revision: -1 }));
			return transport(url, init);
		};
		// When: crossing the failed boundary.
		expect(await runImport({ dryRun: false }, { ...f.deps, fetch,
			writeMarker: status === "receipt-error" ? () => { throw new Error(first); } : f.deps.writeMarker,
		})).toBe(2);
		// Then: output never contains input or server text.
		expect(f.err.join("") + f.out.join("")).not.toContain(first);
	}
});

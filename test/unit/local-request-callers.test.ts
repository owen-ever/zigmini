import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { maintenanceRequest } from "../../src/maintenance.ts";
import { closingServer } from "./local-request.guards.ts";

// Bug 716, the callers: every non-GET request to a local server of ours goes through src/local-request.ts. The scan reads
// all of src/ and host/, so a new call site is covered without being registered anywhere.

const ROOT = join(import.meta.dir, "../..");

test("a maintenance command arrives although the server closes the connection the last request left open", async () => {
	const lease = { version: 1, id: "lease", epoch: "epoch", generation: "generation", binary: "binary", phase: "checking", step: null, failure: null };
	const server = closingServer(JSON.stringify(lease));
	try {
		await (await fetch(server.base)).text();
		expect(await maintenanceRequest(server.base, "token", { id: "lease" })).toEqual(lease as never);
		expect(server.posts).toEqual([2]);
	} finally {
		server.stop();
	}
});

/** The options of a fetch or node:http request. An object with other keys (a signed call, an audit line) is not a request. */
const REQUEST_KEYS = new Set(["method", "headers", "body", "redirect", "signal", "keepalive", "duplex", "credentials", "cache", "referrer",
	"timeout", "decompress", "verbose", "proxy", "unix", "tls", "hostname", "host", "port", "path", "agent"]);
const CLOSER: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
const OPENERS = new Set(Object.keys(CLOSER));
const CLOSERS = new Set(Object.values(CLOSER));

/** The position of the bracket that encloses `at`, or -1. */
function enclosing(text: string, at: number): number {
	let depth = 0;
	for (let i = at - 1; i >= 0; i--) {
		if (CLOSERS.has(text[i]!)) depth++;
		else if (OPENERS.has(text[i]!) && depth-- === 0) return i;
	}
	return -1;
}

/** The top-level parts of the object literal that opens at `open`; null when it does not close. */
function parts(text: string, open: number): string[] | null {
	const found: string[] = [];
	let depth = 0;
	let start = open + 1;
	for (let i = open + 1; i < text.length; i++) {
		const ch = text[i]!;
		if (OPENERS.has(ch)) depth++;
		else if (depth === 0 && (ch === "," || ch === "}")) {
			found.push(text.slice(start, i).trim());
			start = i + 1;
			if (ch === "}") return found.filter((part) => part !== "");
		} else if (CLOSERS.has(ch)) depth--;
	}
	return null;
}

/** The lines of `text` that build a non-GET request outside localRequest. A method that is not a literal counts as non-GET. */
function directRequests(text: string): string[] {
	const found: string[] = [];
	for (const match of text.matchAll(/(?<![.\w$])["']?method["']?(?=\s*[:,}])/g)) {
		const open = enclosing(text, match.index);
		if (open < 0 || text[open] !== "{") continue;
		const fields = parts(text, open);
		const value = fields?.find((part) => /^["']?method["']?\s*(?::|$)/.test(part))?.replace(/^["']?method["']?\s*:?\s*/, "");
		if (fields === null || fields === undefined || value === undefined || /^["'`](?:GET|HEAD)["'`]$/.test(value)) continue;
		const call = enclosing(text, open);
		const callee = call >= 0 && text[call] === "(" ? /([\w$.]+|\))\s*(?:<[^<>()]*>)?$/.exec(text.slice(0, call))?.[1] ?? "" : "";
		if (callee === "localRequest") continue;
		const keys = fields.filter((part) => !part.startsWith("...")).map((part) => /^["']?([\w$]+)["']?\s*(?::|$)/.exec(part)?.[1] ?? "");
		const literal = /^["'`]/.test(value);
		const request = keys.every((key) => REQUEST_KEYS.has(key)) && (literal || keys.length > 1);
		if (!request && !/fetch/i.test(callee)) continue;
		const from = text.lastIndexOf("\n", match.index) + 1;
		const line = text.slice(from, `${text}\n`.indexOf("\n", from)).trim();
		// A comment, or a type that names the allowed methods, sends nothing.
		if (/^(?:\/\/|\/?\*)/.test(line) || /^["'][A-Z]+["']\s*\|\s*["']/.test(value)) continue;
		found.push(line);
	}
	return found;
}

test("the scan sees each way a non-GET request is written and leaves other objects alone", () => {
	for (const bad of [
		'fetch(url, { method: "POST", body: JSON.stringify({ a: 1 }) })',
		'await deps.fetch(`http://127.0.0.1:${port}/x`, {\n\theaders: { a: "b" },\n\tmethod: "PUT",\n})',
		'(input.fetch ?? fetch)(new URL(path, base), { method, redirect: "error" })',
		'send(url, { method: "DELETE" })',
		'const init = { method: "POST", body };',
		'fetch(url, { method: call.method, unheardOfOption: 1 })',
		'request({ hostname: "127.0.0.1", port, method: "POST", path: "/x" })',
	]) expect(directRequests(bad)).toHaveLength(1);
	for (const good of [
		'localRequest(url, { method: "POST", body: "{}" })',
		'localRequest(`http://127.0.0.1:${port}/x`, { method, headers: { a: "b" } }, deps.fetch)',
		'fetch(url, { headers: { a: "b" } })',
		'request({ hostname: "127.0.0.1", port, method: "GET", agent: false })',
		'verify({ method: "POST", route, operation, body, proof })',
		'audit.append({ method: null, ok: true, error })',
		'type Route = { method: "GET" | "POST"; path: string };',
		'\t/** The request { method: "POST" } of the bridge. */',
	]) expect(directRequests(good)).toEqual([]);
});

/** Files that build a non-GET request outside localRequest, with their number and the reason. */
const OUTSIDE: Readonly<Record<string, readonly [number, string]>> = {
	"src/agent/collaboration.ts": [1, "never sent: a Request that only parses a multipart body"],
	"host/omo-bridge/agent-collaboration.ts": [1, "never sent: a Request that only encodes a multipart body"],
};

test("no other file sends a non-GET request without localRequest", async () => {
	const found: Record<string, string[]> = {};
	for (const file of new Bun.Glob("{src,host}/**/*.{ts,js,mjs}").scanSync({ cwd: ROOT })) {
		if (file.includes("node_modules/") || file.includes(".test.")) continue;
		const lines = directRequests(readFileSync(join(ROOT, file), "utf8"));
		if (lines.length !== (OUTSIDE[file]?.[0] ?? 0)) found[file] = lines;
	}
	expect(found).toEqual({});
});

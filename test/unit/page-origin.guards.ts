import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Guards for src/page-origin.ts: which requests come from the gateway's own page, from no page, or from a page of another site. The module is a
// parameter so the mutation run (test/mutation/page-origin.test.ts) can use a mutated copy of src/.

export type Modules = typeof import("../../src/page-origin.ts");
const FILE = "src/page-origin.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: FILE, anchor: "export function fromOtherSite(" },
	{ file: FILE, anchor: "export function pageOrigin(" },
	{ file: FILE, anchor: "function sameAddress(" },
	{ file: FILE, anchor: "export function foreignPage(" },
	{ file: FILE, anchor: "export function ownFramesOnly(" },
];
export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, FILE));

const HOST = "127.0.0.1:8700";
const OWN = `http://${HOST}`;
const OTHER = "https://www.example.com";
const FRONT = "gw.example.net";
const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

function check(m: Modules, foreign: boolean, method: string, headers: Record<string, string>): void {
	const all = { host: HOST, ...headers };
	strictEqual(m.foreignPage(new Request(`${OWN}/api/x`, { method, headers: all })), foreign, `${method} ${JSON.stringify(all)}`);
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a program that names no page passes with every method", run: (m) => {
		for (const method of METHODS) check(m, false, method, {});
		check(m, false, "GET", { connection: "Upgrade", upgrade: "websocket" });
	} },
	{ name: "the gateway's own page passes under each address it is open at", run: (m) => {
		for (const host of [HOST, "localhost:8700", "[::1]:8700", "192.0.2.5:8700", "LOCALHOST:8700"]) for (const method of METHODS) {
			check(m, false, method, { host, origin: `http://${host.toLowerCase()}` });
			check(m, false, method, { host, origin: `http://${host.toLowerCase()}`, "sec-fetch-site": "same-origin" });
		}
		check(m, false, "POST", { "sec-fetch-site": "same-origin" });
		check(m, false, "POST", { referer: `${OWN}/setup?step=2` });
	} },
	{ name: "the own page passes behind a proxy that takes https, with and without a port of its own", run: (m) => {
		for (const [host, origin] of [[FRONT, `https://${FRONT}`], [`${FRONT}:443`, `https://${FRONT}`], [`${FRONT}:8443`, `https://${FRONT}:8443`]] as const) {
			check(m, false, "POST", { host, origin });
			check(m, false, "GET", { host, origin, "x-forwarded-proto": "https" });
			check(m, false, "POST", { host, origin, "x-forwarded-proto": "http" });
			check(m, false, "POST", { host: HOST, origin, "x-forwarded-host": host, "x-forwarded-proto": "https" });
		}
		check(m, false, "POST", { host: FRONT, origin: `http://${FRONT}`, "x-forwarded-proto": "http" });
	} },
	{ name: "a page of another site is refused with every method, also when it is on another port, in a sealed frame or has no readable name", run: (m) => {
		for (const origin of [OTHER, "http://127.0.0.1:3000", "http://127.0.0.1", "http://localhost:8700", "null", "", "not an address", "http://null"]) for (const method of METHODS)
			check(m, true, method, { origin });
		for (const origin of [`https://${FRONT}:8443`, `https://www.${FRONT}`, OWN]) check(m, true, "POST", { host: FRONT, origin });
		check(m, true, "POST", { host: FRONT, origin: OTHER, "x-forwarded-host": FRONT, "x-forwarded-proto": "https" });
		check(m, true, "POST", { host: FRONT, origin: `http://${FRONT}`, "x-forwarded-proto": "https" });
	} },
	{ name: "what the browser says about the site counts too, with or without Origin", run: (m) => {
		for (const site of ["cross-site", "same-site"]) {
			for (const method of METHODS) check(m, true, method, { origin: OWN, "sec-fetch-site": site });
			check(m, true, "POST", { "sec-fetch-site": site });
			check(m, true, "POST", { "sec-fetch-site": site, "sec-fetch-mode": "navigate" });
		}
		check(m, false, "POST", { origin: OWN, "sec-fetch-site": "none" });
		check(m, true, "POST", { origin: OTHER, "sec-fetch-site": "none" });
		for (const referer of [`${OTHER}/page`, "about:client"]) check(m, true, "POST", { referer });
	} },
	{ name: "a link from another site opens the gateway, but that site cannot load anything from it", run: (m) => {
		for (const method of ["GET", "HEAD"]) {
			for (const site of ["cross-site", "same-site"]) {
				check(m, false, method, { "sec-fetch-site": site, "sec-fetch-mode": "navigate", referer: `${OTHER}/page` });
				check(m, false, method, { "sec-fetch-site": site, "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" });
				for (const mode of ["no-cors", "cors", "websocket"]) check(m, true, method, { "sec-fetch-site": site, "sec-fetch-mode": mode });
				for (const dest of ["iframe", "frame", "object", "embed"]) check(m, true, method, { "sec-fetch-site": site, "sec-fetch-mode": "navigate", "sec-fetch-dest": dest });
			}
			for (const site of ["same-origin", "none"]) check(m, false, method, { "sec-fetch-site": site, "sec-fetch-mode": "no-cors" });
			for (const dest of ["iframe", "object", "embed"]) check(m, false, method, { "sec-fetch-site": "same-origin", "sec-fetch-mode": "navigate", "sec-fetch-dest": dest });
			check(m, false, method, { referer: `${OTHER}/page` });
		}
	} },
	{ name: "an answer is shown only inside the gateway's own pages, and a policy it already has stays", run: async (m) => {
		const plain = m.ownFramesOnly(new Response("text", { status: 404, headers: { "x-other": "1" } }));
		deepStrictEqual([plain.status, await plain.text(), plain.headers.get("x-other"), plain.headers.get("content-security-policy"), plain.headers.get("x-frame-options")],
			[404, "text", "1", "frame-ancestors 'self'", "SAMEORIGIN"]);
		const image = m.ownFramesOnly(new Response("image", { headers: { "content-security-policy": "default-src 'none'; sandbox" } }));
		strictEqual(image.headers.get("content-security-policy"), "default-src 'none'; sandbox, frame-ancestors 'self'");
	} },
	{ name: "the readers that narrower rules share: the site and the page's origin", run: (m) => {
		for (const [site, other] of [["same-origin", false], ["none", true], ["same-site", true], ["cross-site", true]] as const) strictEqual(m.fromOtherSite(new Headers({ "sec-fetch-site": site })), other, site);
		strictEqual(m.fromOtherSite(new Headers()), false);
		for (const [headers, origin] of [[{}, null], [{ origin: OWN }, OWN], [{ origin: "null" }, ""], [{ referer: `${OTHER}/a?b=c` }, OTHER], [{ origin: OWN, referer: `${OTHER}/` }, OWN]] as const)
			strictEqual(m.pageOrigin(new Headers(headers)), origin, JSON.stringify(headers));
	} },
];

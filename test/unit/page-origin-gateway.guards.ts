import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ENROLL_PING_PATH } from "../../src/enroll.ts";
import { within } from "../contract/harness.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { proxyIdentity } from "../fixtures/phone-gateway.ts";
import { call, type Gateway, startGateway } from "./setup-page-route.guards.ts";

// Guards for the entry of both listeners in src/main.ts, on a real gateway process without an engine (setup-page-route.guards.ts startGateway): the
// page check runs before every path, so a path nobody has written yet is covered as well. The mutation run starts the same gateway from a mutated src.

/** The gateway takes the certificate of the proxy that a guard sets up in front of a new domain. */
export const load = async (src: string): Promise<Gateway> => startGateway(join(src, "main.ts"), { NODE_TLS_REJECT_UNAUTHORIZED: "0" });
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/main.ts", anchor: "const entry = (trusted: boolean, encrypted = false)" },
	{ file: "src/main.ts", anchor: "...entry(true), websocket", lines: 1 },
	{ file: "src/main.ts", anchor: "...entry(false, identity !== null), websocket", lines: 1 },
	{ file: "src/main.ts", anchor: "const ownQuestion = ", lines: 1 },
	{ file: "src/main.ts", anchor: "const domainCheck = new DomainCheck(", lines: 1 },
];
export const ENTRY_OPERATORS: readonly MutationOperator[] = [
	{ name: "entry-without-check", pattern: /hostGuard\.refusal\(.*?\) \?\? /g, replace: () => "" },
	{ name: "own-question-on-the-web-port", pattern: /trusted \? undefined : ownQuestion/g, replace: () => "ownQuestion" },
	{ name: "own-question-nowhere", pattern: /trusted \? undefined : ownQuestion/g, replace: () => "undefined" },
	{ name: "every-question-is-its-own", pattern: /domainCheck\.takes\(req\)/g, replace: () => "true" },
	{ name: "second-listener-on-the-open-port", pattern: /phones\.isOpen\("plain"\) \? null : /g, replace: () => "" },
	{ name: "answer-for-any-frame", pattern: /ownFramesOnly\(answer\)/g, replace: () => "answer" },
];

const FRONT = "front.example.net";
const OTHER = "https://www.example.com";
const MARK = `mark-${crypto.randomUUID()}`;
const REQUESTS: readonly (readonly [string, string])[] = [
	["POST", "/api/notify"], ["POST", "/api/work-status/dismiss"], ["POST", "/api/upload"], ["PUT", "/api/memo"], ["PUT", "/api/settings/voice"], ["POST", "/api/decisions/x/answer"],
	["DELETE", "/api/devices/0000000000000000"], ["POST", "/api/housekeeping/clean"], ["POST", "/api/access"], ["POST", "/internal/work"], ["GET", "/api/health"], ["GET", "/ws"],
	["POST", "/api/a-path-of-a-later-version"],
];

const phone = (g: Gateway) => ({ authorization: `Bearer ${g.phone}`, "user-agent": "zigmini-android/setup-route-test" });

/** Whether the gateway lets a web socket open for these headers. */
async function opens(port: number, path: string, headers: Record<string, string>): Promise<boolean> {
	const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers } as unknown as string[]);
	const answer = Promise.withResolvers<boolean>();
	socket.addEventListener("open", () => answer.resolve(true));
	socket.addEventListener("error", () => answer.resolve(false));
	try {
		return await within(answer.promise, `web socket ${path}`, 10_000);
	} finally {
		socket.close();
	}
}

export const GUARDS: readonly Guard<Gateway>[] = [
	{ name: "both ports refuse every path to a page of another site, and the log names the path only", run: async (g) => {
		for (const [port, headers] of [[g.webPort, {}], [g.appPort, phone(g)]] as const) {
			for (const origin of [OTHER, `http://127.0.0.1:${g.webPort - 1}`, "null"]) {
				for (const [method, path] of REQUESTS) {
					const reply = await call(g, method, `${path}?q=${MARK}`, { port, headers: { ...headers, origin }, ...(method === "GET" ? {} : { body: JSON.stringify({ title: MARK }) }) });
					deepStrictEqual([reply.status, reply.json], [403, { error: "forbidden_origin" }], `${port === g.webPort ? "web" : "app"} ${method} ${path} from ${origin}`);
				}
				for (const path of ["/ws", "/ws?role=notify"]) strictEqual(await opens(port, path, { ...headers, origin }), false, `${path} from ${origin}`);
			}
		}
		ok(g.log().includes("gateway host guard: refused, sent by a page of another site: POST /api/notify\n"), "the refusal is not in the log");
		ok(!g.log().includes(MARK), "the log shows what the page sent");
	} },
	{ name: "every answer of both ports may be shown only inside the gateway's own pages, and another site's frame gets no page", run: async (g) => {
		const frame = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" };
		for (const [port, headers, paths] of [[g.webPort, {}, ["/", "/setup", "/style.css", "/api/health", "/not-a-page"]], [g.appPort, phone(g), ["/", "/api/device/status"]], [g.appPort, {}, ["/"]]] as const) {
			for (const path of paths) for (const site of ["none", "same-origin", "cross-site"]) {
				const reply = await call(g, "GET", path, { port, headers: { ...headers, ...frame, "sec-fetch-site": site } });
				deepStrictEqual([reply.headers["content-security-policy"], reply.headers["x-frame-options"]], ["frame-ancestors 'self'", "SAMEORIGIN"], `${path} ${site}`);
				strictEqual(reply.status === 403 && (reply.json as { error?: string } | null)?.error === "forbidden_origin", site === "cross-site", `${path} ${site} answered ${reply.status}`);
			}
		}
		const page = await call(g, "GET", "/", { headers: { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" } });
		deepStrictEqual([page.status, page.headers["content-type"]], [200, "text/html;charset=utf-8"]);
	} },
	{ name: "the own page works at each address of the gateway: requests that change something and both web sockets", run: async (g) => {
		for (const [host, origin] of [[`127.0.0.1:${g.webPort}`, `http://127.0.0.1:${g.webPort}`], [`localhost:${g.webPort}`, `http://localhost:${g.webPort}`], [FRONT, `https://${FRONT}`]] as const) {
			const notice = await call(g, "POST", "/api/notify", { host, headers: { origin, "sec-fetch-site": "same-origin" }, body: JSON.stringify({ title: "own page" }) });
			strictEqual(notice.status, 200, `POST from ${origin}`);
			for (const path of ["/ws", "/ws?role=notify"]) strictEqual(await opens(g.webPort, path, { host, origin }), true, `${path} from ${origin}`);
		}
	} },
	{ name: "a request on the web port isn't taken for one of the encrypted app port, whose first use ends the phone's earlier registration", run: async (g) => {
		const kept = async () => ((await call(g, "GET", "/api/devices")).json as { id: string }[]).some(({ id }) => id === g.renewed.earlier);
		strictEqual(await kept(), true, "before the request");
		strictEqual((await call(g, "GET", "/api/device/status", { headers: { authorization: `Bearer ${g.renewed.credential}` } })).status, 200);
		strictEqual(await kept(), true, "after the request");
	} },
	{ name: "programs that name no page work: the command line on the web port, an approved phone on the app port", run: async (g) => {
		strictEqual((await call(g, "POST", "/api/notify", { body: JSON.stringify({ title: "command line" }) })).status, 200);
		strictEqual(await opens(g.webPort, "/ws", {}), true);
		strictEqual((await call(g, "GET", "/api/device/status", { port: g.appPort, headers: phone(g) })).status, 200);
		strictEqual((await call(g, "PUT", "/api/settings/language", { port: g.appPort, headers: phone(g), body: "{}" })).status, 400);
		for (const path of ["/ws", "/ws?role=notify"]) strictEqual(await opens(g.appPort, path, phone(g)), true, path);
	} },
	{ name: "bug 1000: while a new domain is checked, the app port answers the question of this check under the new name, once; it refuses everything else there, and the web port refuses that question too", run: async (g) => {
		const file = join(g.home, "access.json");
		const before = readFileSync(file, "utf8");
		const words: string[] = [];
		const question = (word: string) => `${ENROLL_PING_PATH}?check=${word}`;
		const ask = (method: string, path: string, port: number) => call(g, method, path, { port, host: "new.example.com", headers: phone(g) });
		const refused = async (when: string, ...more: readonly (readonly [string, string, number])[]) => {
			for (const [method, path, port] of [["GET", ENROLL_PING_PATH, g.appPort], ["GET", question("x".repeat(43)), g.appPort], ...more] as const) {
				const reply = await ask(method, path, port);
				deepStrictEqual([reply.status, reply.json], [403, { error: "forbidden_host" }], `${when}: ${port === g.webPort ? "web" : "app"} ${method} ${path}`);
			}
		};
		/** The proxy in front of the domain: it leads the first check to the app port and lets the second one fail. */
		const behind = async (word: string): Promise<Response> => {
			if (words.push(word) === 2) {
				await refused("in the second check", ["GET", question(words[0]!), g.appPort]);
				return new Response(null, { status: 502 });
			}
			await refused("in the check", ["GET", question(word), g.webPort], ["POST", question(word), g.appPort], ["GET", `/api/device/status?check=${word}`, g.appPort]);
			const answer = await ask("GET", question(word), g.appPort);
			await refused("after the answer", ["GET", question(word), g.appPort]);
			return Response.json(answer.json, { status: answer.status });
		};
		let problem: unknown = null;
		const { key, cert } = proxyIdentity(g);
		const proxy = Bun.serve({ hostname: "127.0.0.1", port: 0, tls: { key, cert }, fetch: (req) => behind(new URL(req.url).searchParams.get("check")!).catch((error: unknown) => {
			problem = error;
			return new Response(null, { status: 500 });
		}) });
		try {
			const domain = `https://localhost:${proxy.port}`;
			const choose = () => call(g, "POST", "/api/access", { body: JSON.stringify({ choice: "domain", domain }) });
			const passed = await choose();
			strictEqual(problem, null);
			deepStrictEqual([passed.status, passed.json], [200, { access: { choice: "domain", url: domain }, problem: null }]);
			await refused("after the check", ["GET", question(words[0]!), g.appPort]);
			const failed = await choose();
			strictEqual(problem, null);
			strictEqual(failed.status, 502);
			await refused("after the failed check", ["GET", question(words[1]!), g.appPort]);
			ok(!words.some((word) => g.log().includes(word)), "the log shows the word of a check");
		} finally {
			await proxy.stop(true);
			writeFileSync(file, before);
		}
	} },
];

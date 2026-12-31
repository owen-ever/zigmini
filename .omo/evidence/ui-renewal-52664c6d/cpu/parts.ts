// Work 52664c6d: what measure.ts (Chrome) and safari.ts share: the states of the page, the two servers and the counter of instructions.
import { dlopen, FFIType, ptr } from "bun:ffi";
import { join } from "node:path";

const TYPE = `(() => { const i = document.getElementById("input"); i.value = "Put the check results in a table."; i.focus(); i.dispatchEvent(new Event("input")); })()`;
/**
 * Ultra and Swarm on show. Up to 3.3.2-beta they stand beside a draft; since improvement 924 a press on the send button opens them. The
 * button says so (aria-haspopup) once the page knows the skills; the old page never says it, and there nothing is pressed.
 */
const RING = `(async () => { ${TYPE}; const send = document.getElementById("send"); for (let i = 0; i < 40 && send.getAttribute("aria-haspopup") !== "menu"; i++) await new Promise((ok) => setTimeout(ok, 50)); if (send.getAttribute("aria-haspopup") === "menu") send.click(); })()`;
const COVER = `(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); })()`;
const SCROLL = `(() => { const m = document.getElementById("messages"); const row = [...m.querySelectorAll(".msg")]; for (let i = 0; i < 12; i++) for (const el of row) { const copy = el.cloneNode(true); copy.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id")); m.prepend(copy); } let at = 0, way = 1; const step = () => { at += 9 * way; if (at > m.scrollHeight - m.clientHeight || at < 0) way = -way; m.scrollTop = at; requestAnimationFrame(step); }; step(); })()`;
/** Without the logo: the new one moves by its own clock and not by CSS alone, and that clock stops once the logo is out of the page. The old page has none. */
const HOLD = `document.querySelector(".logo")?.remove()`;
/** Run before the page: it keeps the socket of the page, so that a state can bring news of the gateway. */
export const KEEP_SOCKET = `{ const Plain = WebSocket; window.WebSocket = class extends Plain { constructor(...all) { super(...all); window.__socket = this; } }; }`;
const news = (type: string, data: string) => `window.__socket.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ v: 1, id: "n" + Math.random(), ts: new Date().toISOString(), conv: "main", type: "${type}", data: ${data} }) }));`;
/**
 * The logo while Zig is busy, and nothing else that moves: the skill buttons and the work status drawing are away. These are the states in
 * which work 129dc19a measured the high-spec logo before its layers were split (22.4% at work, 23.2% while works run; dark, 1440x900 at
 * scale 2, a Chrome started in the same way), so the numbers can be compared.
 */
const LOGO_ALONE = `document.querySelectorAll(".send-modes").forEach((el) => el.remove()); document.head.append(Object.assign(document.createElement("style"), { textContent: ".ws-graph { display: none !important; }" }));`;
const AT_WORK = `${news("activity.updated", '{ main: true, works: 0, state: "busy", rev: 3e6 }')} ${news("progress.update", '{ itemId: "p1", kind: "read", status: "inProgress", summary: "x" }')}`;
const WORKS_RUN = `{ const at = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString(); const works = [2, 6, 9].map((minutes, i) => ({ kind: "work", id: "w" + i, conv: "main", title: "Sort the travel photos " + (i + 1), state: "running", updatedAt: at(minutes), reported: 0, model: { provider: "anthropic-subscription", id: "opus-5-5", thinkingLevel: "high", at: at(60) } }));
	${news("work.status", '{ rev: 1_000_001, items: [{ kind: "session", id: "main", conv: "main", title: "main", state: "idle", updatedAt: at(1) }, ...works], slots: [...works, null, null, null], queued: 0 }')} document.getElementById("toggle-status").click(); }`;
/** The work status drawing away and the logo in place: what is left of an idle page tells what the resting Zig in that drawing costs. */
const NO_BOARD = `document.head.append(Object.assign(document.createElement("style"), { textContent: ".ws-graph { display: none !important; }" }))`;
/** `pages`: the only pages that are measured in the state. */
export const STATES: Record<string, { readonly query: string; readonly js?: string; readonly pages?: readonly string[] }> = {
	idle: { query: "work=empty" }, "idle without the logo": { query: "work=empty", js: HOLD }, "idle without the work status": { query: "work=empty", js: NO_BOARD }, covered: { query: "work=empty", js: COVER },
	typing: { query: "work=empty", js: TYPE }, "typing without the logo": { query: "work=empty", js: `${HOLD};${TYPE}` }, "skills on show": { query: "work=empty", js: RING }, "works move": { query: "work=normal" }, scrolling: { query: "work=empty", js: SCROLL },
	"logo at work": { query: "work=empty", js: `${LOGO_ALONE} ${AT_WORK}`, pages: ["new", "new, high-spec"] }, "logo while works run": { query: "work=empty", js: `${LOGO_ALONE} ${WORKS_RUN}`, pages: ["new", "new, high-spec"] },
	"at work without the logo": { query: "work=empty", js: `${LOGO_ALONE} ${HOLD}; ${AT_WORK}`, pages: ["new"] },
};

/** Serves the web page of each copy with the same invented data. */
export async function serve(copies: readonly string[]) {
	return Promise.all(copies.map(async (copy) => {
		const port = await freePort();
		const server = Bun.spawn(["bun", join(copy, "test/preview/pages-server.ts"), String(port)], { env: process.env, stdout: "pipe", stderr: "inherit" });
		await server.stdout.getReader().read();
		return { server, port };
	}));
}
export async function freePort(): Promise<number> {
	const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	const { port } = probe;
	await probe.stop(true);
	return port!;
}

/** The pages that take turns: the one before the renewal, and the new one in each look. "new" is the standard level of the screen effects; only high-spec has the logo with water. */
export const pagesOf = (before: number, after: number) => [
	{ page: "before", port: before, query: "" }, { page: "new", port: after, query: "&theme=dark" }, { page: "new, light", port: after, query: "&theme=light" }, { page: "new, low-spec", port: after, query: "&theme=dark&lite=1" },
	{ page: "new, high-spec", port: after, query: "&theme=dark&high=1" },
];
/** PAIR=1: a change against the code before it, both in the standard and in the low-spec look. PAIR=low-spec: only in that one. */
export const pairOf = (before: number, after: number) => ([["before", before], ["after", after]] as const).flatMap(([name, port]) => [
	{ page: `${name}, standard`, port, query: "&theme=dark" }, { page: `${name}, low-spec`, port, query: "&theme=dark&lite=1" },
]);

// proc_pid_rusage (RUSAGE_INFO_V6): number 31 is the instructions of a process, number 9 its memory footprint.
const system = dlopen("libSystem.B.dylib", { proc_pid_rusage: { args: [FFIType.i32, FFIType.i32, FFIType.ptr], returns: FFIType.i32 } });
export interface Used { readonly seconds: number; readonly instructions: number; readonly bytes: number }
/** What the processes that `own` picks by their pid and command have used up to now. */
export async function used(own: (pid: number, command: string) => boolean): Promise<Used> {
	const text = await new Response(Bun.spawn(["ps", "-axo", "pid=,time=,command="], { env: process.env, stdout: "pipe" }).stdout).text();
	let seconds = 0, instructions = 0, bytes = 0;
	for (const row of text.split("\n")) {
		const [pid, time, ...command] = row.trim().split(/\s+/);
		if (!pid || !own(Number(pid), command.join(" "))) continue;
		const info = new BigUint64Array(80);
		if (system.symbols.proc_pid_rusage(Number(pid), 6, ptr(info)) === 0) { instructions += Number(info[31]); bytes += Number(info[9]); }
		seconds += time!.split(":").reduce((all, part) => all * 60 + Number(part), 0);
	}
	return { seconds, instructions, bytes };
}


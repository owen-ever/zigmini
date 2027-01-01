import { existsSync } from "node:fs";
import { homedir } from "node:os";
import {
	type AsidePermission, type AsideRefusal, type AsideRequest, type AsideTarget, AsideTargetRegistry, checkObservation,
	classifyRef, credentialPath, isProtectedUrl, originOf, parseAsideRequest, permissionFor, snapshotRevision,
} from "../../src/agent/aside-targets.ts";
import { isWindows, platformPath } from "../../src/runtime/platform.ts";
import { envValue } from "../../src/runtime/windows-process.ts";

// 294 C7: host adapter for the zgw_aside tool. It runs the official `aside repl` with argv (no shell) and an
// absolute path (asideBin): ~/.local/bin/aside, or %LOCALAPPDATA%\Aside\CLI\current\aside.exe on Windows, because the
// bridge's PATH (launchd's, or the one it started with) may not contain the CLI's folder. Each script is a fixed
// template plus one JSON literal of values; the model never supplies code, selectors, account or host options.
// The CLI closes the tabs a REPL process opened when that process exits, and closeTab() from another process is a
// silent no-op, so the adapter keeps one persistent stdin-driven `aside repl --account <id>` session (294 item 15 D5).

export const RESULT_PREFIX = "ZGW_ASIDE_RESULT ";
/** Printed by the fixed session wrapper after every script, with the script's sequence number. */
export const END_PREFIX = "ZGW_ASIDE_END ";
const TEXT_LIMIT = 20_000;
const IMAGE_LIMIT = 4_000_000;
/** Per operation; below the CLI's own 120 s REPL call limit. */
export const OP_TIMEOUT_MS = 90_000;
const SHUTDOWN_MS = 10_000;
/** AsideRun code of a script never dispatched: its call was stopped, or a Stop dropped it from the queue (agent isolation todo 20). */
const STOPPED = -2;

export interface AsideRun {
	readonly code: number;
	readonly stdout: string;
}
export type AsideRunner = (bin: string, argv: readonly string[]) => Promise<AsideRun>;

export function asideBin(home: string = homedir(), env: Readonly<Record<string, string | undefined>> = process.env,
	platform: string = process.platform): string {
	const path = platformPath(platform);
	if (!isWindows(platform)) return path.join(home, ".local/bin/aside");
	// Where the official install.ps1 puts the CLI; `current` is its junction to the installed version.
	return path.join(envValue(env, "LOCALAPPDATA") ?? path.join(home, "AppData", "Local"), "Aside", "CLI", "current", "aside.exe");
}

/**
 * The PATH the bridge builds the engine's from (bridge.ts). Improvement 1075: the Windows services keep the PATH that setup saved in
 * config.env, so an `aside` installed after zigmini was unknown to the agents' shell for good, whatever its installer added to the
 * account's PATH. Its folder comes last and need not exist yet: a later installation is found without a restart.
 */
export function asideSearchPath(path: string | undefined, home: string = homedir(), env: Readonly<Record<string, string | undefined>> = process.env,
	platform: string = process.platform): string | undefined {
	if (!isWindows(platform) || path === undefined) return path;
	const rules = platformPath(platform);
	return `${path}${rules.delimiter}${rules.dirname(asideBin(home, env, platform))}`;
}

/** One-shot runner (one process per script). It cannot own tabs; the adapter uses it only when injected as `run`. */
export const spawnAside: AsideRunner = async (bin, argv) => {
	const child = Bun.spawn([bin, ...argv], { stdout: "pipe", stderr: "ignore", stdin: "ignore", windowsHide: true });
	const stdout = await new Response(child.stdout).text();
	return { code: await child.exited, stdout };
};

/** The parts of a long-lived `aside repl` process the session uses. */
export interface AsideProcess {
	readonly stdout: ReadableStream<Uint8Array>;
	readonly exited: Promise<number>;
	write(text: string): void;
	end(): void;
	kill(): void;
}
export type AsideSpawner = (bin: string, argv: readonly string[]) => AsideProcess;

export const spawnAsideProcess: AsideSpawner = (bin, argv) => {
	const child = Bun.spawn([bin, ...argv], { stdin: "pipe", stdout: "pipe", stderr: "ignore", windowsHide: true });
	return {
		stdout: child.stdout, exited: child.exited,
		write: (text) => { child.stdin.write(text); void child.stdin.flush(); },
		end: () => { void child.stdin.end(); },
		kill: () => { child.kill(); },
	};
};

/**
 * The REPL evaluates one input line at a time and keeps top-level bindings, so each script travels as one fixed line
 * that runs its base64 text as a fresh async function body and always prints the end marker with its sequence number.
 */
export function sessionLine(script: string, seq: number): string {
	const code = `try {\n${script}\n} catch (error) { console.log("ZGW_ASIDE_ERROR " + String(error?.message ?? error).slice(0, 300)); } finally { console.log(${JSON.stringify(END_PREFIX)} + ${seq}); }`;
	return `await (new (async function(){}.constructor)(Buffer.from(${JSON.stringify(Buffer.from(code, "utf8").toString("base64"))}, "base64").toString("utf8")))()\n`;
}

const ANSI = /\u001b\[[0-9;]*m/g;

/** One persistent CLI process. Scripts run one at a time; each waits at most `ms` after it is written. */
class AsideSession {
	/** Owned tabs this process opened, by handle: only this process can close them. */
	readonly owned = new Map<string, AsideTarget>();
	readonly exited: Promise<void>;
	closed = false;
	private buffer = "";
	private seq = 0;
	private queue: Promise<unknown> = Promise.resolve();
	private wake: (() => void) | null = null;
	/** Agent isolation todo 18: each user Stop drops the scripts queued before it; a script already written to the CLI runs to its end. */
	private stops = 0;

	constructor(readonly account: string, private readonly proc: AsideProcess) {
		this.exited = proc.exited.then(() => this.markClosed(), () => this.markClosed());
		void this.pump();
	}

	private markClosed(): void {
		this.closed = true;
		this.wake?.();
	}

	private async pump(): Promise<void> {
		const reader = this.proc.stdout.getReader();
		const decoder = new TextDecoder();
		try {
			for (;;) {
				const { value, done } = await reader.read();
				if (done) break;
				this.buffer += decoder.decode(value, { stream: true });
				this.wake?.();
			}
		} catch {
			// A broken stdout pipe ends the session the same way as a closed one: the waiting script fails below.
		}
		// Without stdout the process is unusable; stop it so its exit marks the owned tabs lost.
		this.proc.kill();
		this.markClosed();
	}

	cancelQueued(): void {
		this.stops += 1;
	}

	/** `stopped` is asked once, right before the script is written: a call stopped while it waited is never dispatched (todo 20). */
	run(script: string, ms: number, stopped: () => boolean): Promise<AsideRun> {
		const stops = this.stops;
		const next = this.queue.then(() => stops !== this.stops || stopped() ? { code: STOPPED, stdout: "" } : this.send(script, ms));
		this.queue = next;
		return next;
	}

	private async send(script: string, ms: number): Promise<AsideRun> {
		if (this.closed) return { code: -1, stdout: "" };
		const marker = `${END_PREFIX}${++this.seq}`;
		try {
			this.proc.write(sessionLine(script, this.seq));
		} catch {
			this.proc.kill();
			return { code: -1, stdout: "" };
		}
		let timedOut = false;
		const timer = setTimeout(() => { timedOut = true; this.wake?.(); }, ms);
		try {
			const out: string[] = [];
			for (;;) {
				const newline = this.buffer.indexOf("\n");
				if (newline >= 0) {
					const line = this.buffer.slice(0, newline).replace(ANSI, "").trimEnd();
					this.buffer = this.buffer.slice(newline + 1);
					if (line.endsWith(marker)) return { code: 0, stdout: out.join("\n") };
					const at = line.indexOf(RESULT_PREFIX);
					out.push(at > 0 ? line.slice(at) : line);
					continue;
				}
				if (timedOut || this.closed) {
					// A script that outlives its limit leaves the REPL in an unknown state: end the process.
					this.proc.kill();
					return { code: -1, stdout: "" };
				}
				await new Promise<void>((resolve) => { this.wake = resolve; });
				this.wake = null;
			}
		} finally {
			clearTimeout(timer);
		}
	}

	async shutdown(ms: number): Promise<void> {
		if (!this.closed) {
			try {
				this.proc.end();
			} catch {
				this.proc.kill();
			}
		}
		let timer: ReturnType<typeof setTimeout> | undefined;
		const late = await Promise.race([this.exited.then(() => false), new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(true), ms); })]);
		clearTimeout(timer);
		if (late) this.proc.kill();
	}
}

// Agent isolation todo 20: allowed() is the in-page gate every page access of a bound tab passes first (the tab is still on its bound
// origin and not on a credential page, the same rule as isProtectedUrl). mainDocument() binds each element to where a click on it leads
// (link href and target, form action and target) and the document to its identity (URL and time origin, new on every navigation).
// Attempt 2 (verifier V20-2, measured on the real Aside browser): names and attributes are read namespace-safe (localName, getAttribute,
// xlink:href), so XHTML and SVG links bind; a click on an element inside a link follows that link; the effective target includes
// <base target>; an element that contains a link or a submit control, or whose destination does not resolve, is marked unbound.
const PRELUDE = `
const SEL = 'a[href],button,input:not([type=hidden]):not([type=password]),textarea,select,[role=button],[role=link],[contenteditable=true]';
${credentialPath.toString()}
function allowed(url) {
  let u;
  try { u = new URL(url); } catch { return false; }
  return u.origin === A.origin && !credentialPath(u.pathname + u.hash);
}
async function observe(id) {
  const tab = (await listBrowserTabs()).find((t) => t.targetId === id);
  return tab ? { targetId: tab.targetId, url: String(tab.url) } : { targetId: null, url: "" };
}
async function mainDocument(p, limit) {
  return p.evaluate(({ sel, limit }) => {
    const els = [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length > 0).slice(0, 200);
    const items = els.map((e, i) => ({ ref: "e" + i, tag: e.tagName.toLowerCase(), role: e.getAttribute("role") || "",
      name: (e.getAttribute("aria-label") || e.innerText || e.getAttribute("placeholder") || "").trim().slice(0, 120) }));
    const kind = (e) => String(e.localName || "").toLowerCase();
    const rawHref = (e) => (kind(e) === "a" || kind(e) === "area") ? (e.getAttribute("href") ?? e.getAttributeNS("http://www.w3.org/1999/xlink", "href")) : null;
    const submits = (e) => (kind(e) === "button" && (e.getAttribute("type") || "submit").toLowerCase() === "submit") ||
      (kind(e) === "input" && ["submit", "image"].includes((e.getAttribute("type") || "").toLowerCase()));
    const resolve = (raw) => { try { return new URL(raw, document.baseURI).href; } catch { return null; } };
    const baseTarget = document.querySelector("base[target]")?.getAttribute("target") || "";
    const bind = els.map((e) => {
      let link = e;
      while (link && rawHref(link) === null) link = link.parentElement;
      const href = link ? resolve(rawHref(link)) : "";
      // A label activates its control (label for=, or the control it holds): a click on it goes where that control goes. A submitter's
      // formaction/formtarget/formmethod override its form's action/target/method.
      const control = kind(e) === "label" && e.control ? e.control : e;
      const form = kind(control) !== "a" && control.form ? control.form : null;
      const submitter = form && submits(control) ? control : null;
      const own = (name) => submitter ? submitter.getAttribute(name) : null;
      const action = form ? resolve(own("formaction") ?? form.getAttribute("action") ?? "") : "";
      const method = form ? String(own("formmethod") || form.getAttribute("method") || "get").toLowerCase() : "";
      const inner = [...e.querySelectorAll("*")].some((d) => rawHref(d) !== null || submits(d));
      return [href ?? "", link ? link.getAttribute("target") || baseTarget : "", action ?? "",
        form ? own("formtarget") || form.getAttribute("target") || baseTarget : "", inner || href === null || action === null ? "unbound" : "", method];
    });
    const frames = document.querySelectorAll("iframe,frame").length;
    const text = document.body ? document.body.innerText : "";
    return { title: document.title, text: text.slice(0, limit), textLength: text.length, items, bind,
      identity: { url: String(location.href), timeOrigin: performance.timeOrigin }, frames };
  }, { sel: SEL, limit });
}
async function elementAt(p, i) {
  const at = await p.evaluate(({ sel, i }) => {
    const all = [...document.querySelectorAll(sel)];
    const shown = all.filter((e) => e.getClientRects().length > 0)[i];
    return shown ? all.indexOf(shown) : -1;
  }, { sel: SEL, i });
  return at < 0 ? null : p.locator(SEL).nth(at);
}
function done(out) { console.log(${JSON.stringify(RESULT_PREFIX)} + JSON.stringify(out)); }
`;

const BODY = {
	list_tabs: `
done({ tabs: (await listBrowserTabs()).map((t) => ({ targetId: String(t.targetId), url: String(t.url), title: String(t.title ?? "") })) });`,
	open_owned: `
const before = new Set((await listBrowserTabs()).map((t) => t.targetId));
const p = await openTab(A.url);
const at = String(p.url());
const fresh = (await listBrowserTabs()).filter((t) => !before.has(t.targetId) && String(t.url) === at);
if (fresh.length === 1) { done({ opened: { targetId: fresh[0].targetId, url: String(fresh[0].url) } }); } else {
  await closeTab(p);
  done({ opened: null });
}`,
	read: `
const pre = await observe(A.targetId);
if (pre.targetId === null || !allowed(pre.url)) { done({ pre }); } else {
  const p = await attachBrowserTab(A.targetId);
  const doc = await mainDocument(p, A.limit);
  done({ pre, doc, post: await observe(A.targetId) });
}`,
	screenshot: `
const pre = await observe(A.targetId);
if (pre.targetId === null || !allowed(pre.url)) { done({ pre }); } else {
  const p = await attachBrowserTab(A.targetId);
  const doc = await mainDocument(p, 0);
  const image = doc.frames > 0 ? null : (await p.screenshot({ type: "png" })).toString("base64");
  done({ pre, doc, image, post: await observe(A.targetId) });
}`,
	navigate_owned: `
const pre = await observe(A.targetId);
if (pre.targetId === null || !allowed(pre.url)) { done({ pre }); } else {
  const p = await attachBrowserTab(A.targetId);
  let failed = null;
  try { await p.goto(A.url); } catch (error) { failed = String(error?.message ?? error).slice(0, 200); }
  done({ pre, post: await observe(A.targetId), failed });
}`,
	act: `
const pre = await observe(A.targetId);
if (pre.targetId === null || !allowed(pre.url)) { done({ pre }); } else {
  const p = await attachBrowserTab(A.targetId);
  const doc = await mainDocument(p, 0);
  if (JSON.stringify({ items: doc.items, bind: doc.bind, identity: doc.identity }) !== JSON.stringify(A.expected)) { done({ pre, stale: true }); } else {
    const el = await elementAt(p, A.index);
    if (!el) { done({ pre, stale: true }); } else {
      if (A.text === null) await el.click(); else await el.fill(A.text);
      done({ pre, acted: true, post: await observe(A.targetId) });
    }
  }
}`,
	close_owned: `
const pre = await observe(A.targetId);
if (pre.targetId === null) { done({ pre, closed: true }); } else {
  const p = await attachBrowserTab(A.targetId);
  await closeTab(p);
  done({ pre, closed: (await observe(A.targetId)).targetId === null });
}`,
} as const;

/** The whole script: a JSON literal of values followed by fixed host code. */
export function asideScript(body: keyof typeof BODY, values: Record<string, unknown>): string {
	return `const A = ${JSON.stringify(values)};\n${PRELUDE}${BODY[body]}`;
}

export interface AsideContext {
	readonly agentId: string;
	readonly incarnation: number;
}

export interface AsideDeps {
	readonly registry: AsideTargetRegistry;
	readonly host: string;
	readonly gatewayOrigins: readonly string[];
	/** The account the host confirmed with the CLI right now; null when it cannot tell. */
	readonly confirmedAccount: () => Promise<string | null>;
	readonly authorize: (permission: AsidePermission, target: AsideTarget | null) => boolean;
	/** One process per script (tests and fixtures). Without it the adapter keeps one persistent session. */
	readonly run?: AsideRunner;
	readonly spawn?: AsideSpawner;
	readonly timeoutMs?: number;
	readonly bin?: string;
	readonly exists?: (path: string) => boolean;
}

/** One open tab list_tabs returns: its handle, whether the agent opened it, its title and its address without query or fragment. */
export interface AsideListedTab {
	readonly targetHandle: string;
	readonly kind: AsideTarget["kind"];
	readonly title: string;
	readonly url: string;
}

/** An allowed result: the tab it acted on (every operation but list_tabs, which answers `tabs: AsideListedTab[]`) and its fields. */
export type AsideResult =
	| { readonly ok: true; readonly targetHandle?: string; readonly [key: string]: unknown }
	| { readonly ok: false; readonly refused: AsideRefusal; readonly targetHandle?: string };

interface Item { readonly ref: string; readonly tag: string; readonly role: string; readonly name: string }
interface Seen { readonly targetId: string | null; readonly url: string }
/**
 * Per element: link href, link target, form action, form target (empty when the element has none; targets include <base target>), and
 * "unbound" when where a click on it leads cannot be bound (it contains a link or a submit control, or a destination does not resolve).
 */
type Bind = readonly [string, string, string, string, string, string];
interface Snapshot { readonly revision: string; readonly items: readonly Item[]; readonly bind: readonly Bind[]; readonly identity: unknown }
/** One tool call: its abort signal (the engine aborts it on a user Stop) is checked right before its script is dispatched. */
interface Call { readonly signal?: AbortSignal }

const refuse = (refused: AsideRefusal, targetHandle?: string): AsideResult => (targetHandle ? { ok: false, refused, targetHandle } : { ok: false, refused });
const TITLE_LIMIT = 200;
const SAME_CONTEXT = new Set(["", "_self", "_top", "_parent"]);

/**
 * Agent isolation todo 20: why a click on an element of the last read must not be dispatched. A link or form that leads to a protected
 * page, or that opens another tab or frame (a browsing context no handle tracks), is refused; a javascript: link navigates nowhere.
 */
function clickRefusal(bind: Bind | undefined, gatewayOrigins: readonly string[]): AsideRefusal | null {
	if (!bind) return "stale_ref";
	if (bind[4] !== "") return "target_identity_unclear";
	for (const [destination, context] of [[bind[0], bind[1]], [bind[2], bind[3]]] as const) {
		if (destination === "") continue;
		if (!destination.toLowerCase().startsWith("javascript:") && isProtectedUrl(destination, gatewayOrigins)) return "protected_target";
		if (!SAME_CONTEXT.has(context.toLowerCase())) return "target_identity_unclear";
	}
	return null;
}

export class AsideAdapter {
	private readonly snapshots = new Map<string, Snapshot>();
	private session: AsideSession | null = null;
	/** Owned handles whose session ended: their tab can no longer be closed by this adapter. */
	private readonly lost = new Set<string>();
	private stopped = false;

	constructor(private readonly deps: AsideDeps) {}

	private sessionFor(bin: string, account: string): AsideSession {
		if (this.stopped) throw new Error("aside_adapter_stopped");
		const current = this.session;
		if (current && !current.closed && current.account === account) return current;
		if (current) {
			this.sessionEnded(current);
			void current.shutdown(SHUTDOWN_MS);
		}
		const session = new AsideSession(account, (this.deps.spawn ?? spawnAsideProcess)(bin, ["repl", "--account", account]));
		this.session = session;
		void session.exited.then(() => this.sessionEnded(session));
		return session;
	}

	/** Idempotent: the tabs the ended session owned are marked lost; their next operation answers target_changed. */
	private sessionEnded(session: AsideSession): void {
		if (this.session === session) this.session = null;
		for (const handle of session.owned.keys()) this.lost.add(handle);
		session.owned.clear();
	}

	private async exec(target: AsideTarget | { readonly account: string }, body: keyof typeof BODY, values: Record<string, unknown>, call: Call): Promise<Record<string, unknown> | AsideRefusal> {
		return (await this.execWith(target, body, values, call)).out;
	}

	private async execWith(target: AsideTarget | { readonly account: string }, body: keyof typeof BODY, values: Record<string, unknown>, call: Call): Promise<{ out: Record<string, unknown> | AsideRefusal; session: AsideSession | null }> {
		// verify() of a missing observation always suspends and answers target_changed.
		if ("handle" in target && this.lost.delete(target.handle)) return { out: this.verify(target, undefined) as AsideRefusal, session: null };
		const bin = this.deps.bin ?? asideBin();
		if (!(this.deps.exists ?? existsSync)(bin)) return { out: "aside_cli_unavailable", session: null };
		const script = asideScript(body, values);
		let result: AsideRun;
		let session: AsideSession | null = null;
		try {
			const stopped = () => call.signal?.aborted === true;
			if (this.deps.run) {
				result = stopped() ? { code: STOPPED, stdout: "" } : await this.deps.run(bin, ["repl", "--account", target.account, script]);
			} else {
				session = this.sessionFor(bin, target.account);
				result = await session.run(script, this.deps.timeoutMs ?? OP_TIMEOUT_MS, stopped);
				if (session.closed) this.sessionEnded(session);
			}
		} catch {
			return { out: "aside_failed", session };
		}
		if (result.code === STOPPED) return { out: "stopped", session };
		if (result.code !== 0) return { out: "aside_failed", session };
		const line = result.stdout.split("\n").reverse().find((entry) => entry.startsWith(RESULT_PREFIX));
		if (!line) return { out: "aside_output_invalid", session };
		try {
			const parsed: unknown = JSON.parse(line.slice(RESULT_PREFIX.length));
			return { out: parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : "aside_output_invalid", session };
		} catch {
			return { out: "aside_output_invalid", session };
		}
	}

	private async accountOk(target: AsideTarget): Promise<boolean> {
		return (await this.deps.confirmedAccount()) === target.account;
	}

	/** Applies the identity check to one observation; a moved or replaced tab is suspended and needs a new selection. */
	private verify(target: AsideTarget, seen: unknown): "ok" | AsideRefusal {
		const s = seen as Seen | undefined;
		if (!s || typeof s.targetId !== "string") {
			this.deps.registry.suspend(target);
			this.snapshots.delete(target.handle);
			return "target_changed";
		}
		const observed = checkObservation(target, { targetId: s.targetId, url: s.url, account: target.account });
		// Todo 20: a bound tab that moved to a credential page of its own origin is protected too.
		const check = observed === "ok" && isProtectedUrl(s.url, this.deps.gatewayOrigins) ? "protected_target" : observed;
		if (check !== "ok") {
			this.deps.registry.suspend(target);
			this.snapshots.delete(target.handle);
		}
		return check;
	}

	/** Todo 20: page content is published only while the account the script ran under is still the confirmed one. */
	private async stillConfirmed(target: AsideTarget): Promise<boolean> {
		const confirmed = await this.accountOk(target);
		if (!confirmed) {
			this.deps.registry.suspend(target);
			this.snapshots.delete(target.handle);
		}
		return confirmed;
	}

	/** `signal`: the engine's abort signal of this tool call; once aborted (a user Stop) no script of the call is dispatched. */
	async invoke(ctx: AsideContext, input: unknown, signal?: AbortSignal): Promise<AsideResult> {
		const call: Call = signal ? { signal } : {};
		const request = parseAsideRequest(input);
		if ("refused" in request) return refuse(request.refused);
		if (request.operation === "list_tabs") return this.listTabs(ctx, call);
		if (request.operation === "open_owned") return this.openOwned(ctx, request.url, call);
		const target = this.deps.registry.resolve(request.targetHandle, ctx.agentId, ctx.incarnation);
		if ("refused" in target) return refuse(target.refused, request.targetHandle);
		if (!this.deps.authorize(permissionFor(request.operation), target)) return refuse("permission_denied", target.handle);
		if ((request.operation === "navigate_owned" || request.operation === "close_owned") && target.kind !== "owned") return refuse("borrowed_target", target.handle);
		if (!await this.accountOk(target)) {
			this.deps.registry.suspend(target);
			return refuse("account_changed", target.handle);
		}
		switch (request.operation) {
			case "read": return this.read(target, call);
			case "screenshot": return this.screenshot(target, call);
			case "navigate_owned": return this.navigate(target, request.url, call);
			case "close_owned": return this.close(target, "agent_request", call);
			case "click": case "fill": return this.act(target, request, call);
		}
	}

	/**
	 * The open web tabs the agent may use, each with its handle (owner decision 2026-11-13: the browser permission covers
	 * choosing a tab; no owner picker). A tab already known keeps its handle; protected and non-web tabs are never listed.
	 */
	private async listTabs(ctx: AsideContext, call: Call): Promise<AsideResult> {
		if (!this.deps.authorize("browser.aside.read", null)) return refuse("permission_denied");
		const account = await this.deps.confirmedAccount();
		if (!account) return refuse("target_identity_unclear");
		const out = await this.exec({ account }, "list_tabs", {}, call);
		if (typeof out === "string") return refuse(out);
		if (!Array.isArray(out.tabs)) return refuse("aside_output_invalid");
		const tabs: AsideListedTab[] = [];
		for (const entry of out.tabs as unknown[]) {
			const tab = entry as { targetId?: unknown; url?: unknown; title?: unknown } | null;
			if (!tab || typeof tab.targetId !== "string" || tab.targetId === "" || typeof tab.url !== "string") continue;
			const origin = originOf(tab.url);
			if (origin === null || isProtectedUrl(tab.url, this.deps.gatewayOrigins)) continue;
			const bound = { account, targetId: tab.targetId, agentId: ctx.agentId, incarnation: ctx.incarnation };
			const known = this.deps.registry.find(bound);
			// A known tab that moved to another site keeps no handle: the old one is suspended and the tab gets a new one.
			if (known && known.origin !== origin) this.deps.registry.suspend(known);
			const target = known && known.origin === origin ? known
				: this.deps.registry.designate({ ...bound, host: this.deps.host, url: tab.url, gatewayOrigins: this.deps.gatewayOrigins });
			if ("refused" in target) continue;
			const title = typeof tab.title === "string" ? tab.title.trim() : "";
			tabs.push({ targetHandle: target.handle, kind: target.kind, title: (title || new URL(tab.url).hostname).slice(0, TITLE_LIMIT),
				url: `${origin}${new URL(tab.url).pathname}` });
		}
		return { ok: true, tabs };
	}

	private async openOwned(ctx: AsideContext, url: string, call: Call): Promise<AsideResult> {
		if (isProtectedUrl(url, this.deps.gatewayOrigins)) return refuse("protected_target");
		if (!this.deps.authorize("browser.aside.control", null)) return refuse("permission_denied");
		const account = await this.deps.confirmedAccount();
		if (!account) return refuse("target_identity_unclear");
		// Todo 20: the script binds only the one new tab at the address its own openTab() reached; otherwise it closes that page itself.
		const { out, session } = await this.execWith({ account }, "open_owned", { url }, call);
		if (typeof out === "string") return refuse(out);
		const opened = out.opened as Seen | null | undefined;
		if (!opened || typeof opened.targetId !== "string" || opened.targetId === "") return refuse("target_identity_unclear");
		const target = this.deps.registry.registerOwned({ host: this.deps.host, account, targetId: opened.targetId, url, agentId: ctx.agentId, incarnation: ctx.incarnation });
		if (session?.closed) this.lost.add(target.handle);
		else session?.owned.set(target.handle, target);
		if (isProtectedUrl(opened.url, this.deps.gatewayOrigins)) {
			await this.close(target, "redirected_on_open", {});
			return refuse("protected_target", target.handle);
		}
		if (originOf(opened.url) !== target.origin) {
			await this.close(target, "redirected_on_open", {});
			return refuse("origin_changed", target.handle);
		}
		return { ok: true, targetHandle: target.handle, origin: target.origin, background: "unverified_cli_default" };
	}

	private async read(target: AsideTarget, call: Call): Promise<AsideResult> {
		const out = await this.exec(target, "read", { targetId: target.targetId, origin: target.origin, limit: TEXT_LIMIT }, call);
		if (typeof out === "string") return refuse(out, target.handle);
		for (const seen of [out.pre, out.post]) {
			const check = this.verify(target, seen);
			if (check !== "ok") return refuse(check, target.handle);
		}
		if (!await this.stillConfirmed(target)) return refuse("account_changed", target.handle);
		const doc = out.doc as { title: string; text: string; textLength: number; items: Item[]; bind: Bind[]; identity: unknown; frames: number };
		// Todo 20: the revision is the observation epoch of the element list, where each element leads, and the document identity.
		const revision = snapshotRevision(target.targetId, (out.post as Seen).url,
			[...doc.items.map((item) => JSON.stringify(item)), JSON.stringify(doc.bind), JSON.stringify(doc.identity)]);
		this.snapshots.set(target.handle, { revision, items: doc.items, bind: doc.bind, identity: doc.identity });
		target.snapshotRevision = revision;
		return { ok: true, targetHandle: target.handle, url: (out.post as Seen).url, title: doc.title, text: doc.text, complete: doc.text.length >= doc.textLength,
			range: { start: 0, end: doc.text.length, total: doc.textLength }, excludedFrames: doc.frames, elements: doc.items, snapshotRevision: revision };
	}

	private async screenshot(target: AsideTarget, call: Call): Promise<AsideResult> {
		const out = await this.exec(target, "screenshot", { targetId: target.targetId, origin: target.origin }, call);
		if (typeof out === "string") return refuse(out, target.handle);
		for (const seen of [out.pre, out.post]) {
			const check = this.verify(target, seen);
			if (check !== "ok") return refuse(check, target.handle);
		}
		if (!await this.stillConfirmed(target)) return refuse("account_changed", target.handle);
		const image = typeof out.image === "string" && out.image.length <= IMAGE_LIMIT ? out.image : null;
		return image === null
			? { ok: true, targetHandle: target.handle, view: "view_unavailable", excludedFrames: (out.doc as { frames: number }).frames }
			: { ok: true, targetHandle: target.handle, view: "png_base64", image };
	}

	private async navigate(target: AsideTarget, url: string, call: Call): Promise<AsideResult> {
		if (isProtectedUrl(url, this.deps.gatewayOrigins)) return refuse("protected_target", target.handle);
		const out = await this.exec(target, "navigate_owned", { targetId: target.targetId, origin: target.origin, url }, call);
		if (typeof out === "string") return refuse(out, target.handle);
		const pre = this.verify(target, out.pre);
		if (pre !== "ok") return refuse(pre, target.handle);
		const post = out.post as Seen | undefined;
		this.snapshots.delete(target.handle);
		target.snapshotRevision = null;
		// Attempt 2 (V20-3): a navigation that lands on a protected page (a redirect to /login; goto may time out there) closes the work tab.
		if (post && post.targetId === target.targetId && isProtectedUrl(post.url, this.deps.gatewayOrigins)) {
			this.deps.registry.suspend(target);
			await this.close(target, "navigated_to_protected", {});
			return refuse("protected_target", target.handle);
		}
		if (!post || post.targetId !== target.targetId || originOf(post.url) !== originOf(url)) {
			this.deps.registry.suspend(target);
			return refuse("origin_changed", target.handle);
		}
		target.origin = originOf(url) as string;
		return { ok: true, targetHandle: target.handle, url: post.url };
	}

	private async act(target: AsideTarget, request: Extract<AsideRequest, { operation: "click" | "fill" }>, call: Call): Promise<AsideResult> {
		const kind = classifyRef(request.ref);
		if (kind === "frame") return refuse("excluded_frame", target.handle);
		const text = request.operation === "fill" ? request.text : null;
		const snapshot = this.snapshots.get(target.handle);
		if (kind !== "main" || !snapshot || snapshot.revision !== request.snapshotRevision) return refuse("stale_ref", target.handle);
		const index = snapshot.items.findIndex((item) => item.ref === request.ref);
		if (index < 0) return refuse("stale_ref", target.handle);
		const blocked = text === null ? clickRefusal(snapshot.bind[index], this.deps.gatewayOrigins) : null;
		if (blocked !== null) return refuse(blocked, target.handle);
		this.snapshots.delete(target.handle);
		target.snapshotRevision = null;
		// Todo 20: the script dispatches only when the page still shows these elements, leading to the same places, in the same document.
		const out = await this.exec(target, "act", { targetId: target.targetId, origin: target.origin,
			expected: { items: snapshot.items, bind: snapshot.bind, identity: snapshot.identity }, index, text }, call);
		if (typeof out === "string") return refuse(out, target.handle);
		const pre = this.verify(target, out.pre);
		if (pre !== "ok") return refuse(pre, target.handle);
		if (out.acted !== true) return refuse("stale_ref", target.handle);
		const post = this.verify(target, out.post);
		if (post !== "ok") {
			// Verifier V2-6: a click that lands a work tab on a protected page closes it, as a navigation does (V20-3).
			if (post === "protected_target" && target.kind === "owned") await this.close(target, "clicked_to_protected", {});
			return refuse(post, target.handle);
		}
		return { ok: true, targetHandle: target.handle, acted: request.operation };
	}

	private async close(target: AsideTarget, reason: string, call: Call): Promise<AsideResult> {
		const out = await this.exec(target, "close_owned", { targetId: target.targetId }, call);
		const closed = typeof out !== "string" && out.closed === true;
		this.deps.registry.recordClose(target, reason, closed ? "closed" : "close_failed");
		if (closed) this.session?.owned.delete(target.handle);
		this.snapshots.delete(target.handle);
		return closed ? { ok: true, targetHandle: target.handle, closed: true } : refuse(typeof out === "string" ? out : "aside_failed", target.handle);
	}

	/**
	 * Work end, cancel, revoke, exception, restart or a user Stop (agent isolation todo 18): browser scripts queued and not yet started
	 * are dropped, then every owned tab of the agent is closed, never a borrowed one. One receipt per owned tab: stopped only when the
	 * tab is confirmed gone.
	 */
	async cleanup(agentId: string, reason: string): Promise<{ stopped: { id: string }[]; failed: { id: string; reason: string }[] }> {
		this.session?.cancelQueued();
		const stopped: { id: string }[] = [];
		const failed: { id: string; reason: string }[] = [];
		for (const target of this.deps.registry.ownedActive(agentId)) {
			const closed = await this.close(target, reason, {});
			if (closed.ok) stopped.push({ id: target.handle });
			else failed.push({ id: target.handle, reason: closed.refused });
		}
		for (const target of this.deps.registry.borrowed(agentId)) this.deps.registry.recordClose(target, reason, "kept_borrowed");
		return { stopped, failed };
	}

	/** Adapter end (gateway stop): closes every owned tab the live session opened, then ends the CLI process. */
	async shutdown(reason = "adapter_shutdown"): Promise<void> {
		const session = this.session;
		if (session) {
			for (const target of [...session.owned.values()]) await this.close(target, reason, {});
			await session.shutdown(SHUTDOWN_MS);
		}
		this.stopped = true;
	}
}

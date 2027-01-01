import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as server from "../../src/cli/onboarding-server.ts";
import * as setup from "../../src/cli/setup.ts";
import * as consent from "../../src/consent/consent.ts";
import * as install from "../../src/engine/install.ts";
import * as messages from "../../src/cli/messages.ts";
import * as doctor from "../../src/cli/doctor.ts";
import * as launchd from "../../src/cli/launchd.ts";
import { GUARDS } from "./onboarding-server.guards.ts";
import { MAC_PRELOAD, macToolsDir } from "./mac-platform.ts";

const modules = { server, setup, consent, install, messages, doctor, launchd };
const ROOT = join(import.meta.dir, "../..");

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run(modules), 30_000);

const macTools = macToolsDir();
afterAll(() => rmSync(macTools, { recursive: true, force: true }));

/** Reads the stream until `pattern` matches and returns the match; the rest of the stream keeps being read into `seen`. */
async function untilLine(stream: ReadableStream<Uint8Array>, pattern: RegExp, seen: { text: string }): Promise<RegExpExecArray> {
	const decoder = new TextDecoder();
	const reader = stream.getReader();
	for (;;) {
		const match = pattern.exec(seen.text);
		if (match !== null) {
			void (async () => { for (;;) { const { done, value } = await reader.read(); if (done) return; seen.text += decoder.decode(value, { stream: true }); } })();
			return match;
		}
		const { done, value } = await reader.read();
		if (done) throw new Error(`stream_ended_before:${pattern}`);
		seen.text += decoder.decode(value, { stream: true });
	}
}

// Todo 6 (G4) on the real CLI: Ctrl+C sends SIGINT to the setup process itself, which starts with the default SIGINT disposition (spawned
// here from Bun, not as a background job of a non-interactive shell, which would ignore SIGINT). The engine download is stalled on an
// address that never answers, so the abort has to end it (engine-artifact-install.guards.ts holds the abort of the `bun install` after it).
type SetupProcess = Bun.Subprocess<"ignore", "pipe", "pipe">;
async function stalledSetup(args: readonly string[], run: (setup: { readonly proc: SetupProcess; readonly again: () => SetupProcess; readonly root: string; readonly home: string; readonly requested: Promise<void> }) => Promise<void>): Promise<void> {
	const root = mkdtempSync(join(tmpdir(), "zgw-setup-sigint-"));
	const requested = Promise.withResolvers<void>();
	const address = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => { requested.resolve(); return new Promise<Response>(() => {}); } });
	for (const dir of ["user", "tmp", "agent"]) mkdirSync(join(root, dir));
	const home = join(root, "home");
	const env = {
		PATH: `${macTools}:${process.env.PATH ?? "/usr/bin:/bin"}`, HOME: join(root, "user"), TMPDIR: `${join(root, "tmp")}/`, LANG: "en_US.UTF-8",
		ZIGMINI_HOME: home, ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.qa-wol6.unit", ZGW_PORT: "18961", ZGW_LAN_PORT: "18962", ZGW_OMO_PORT: "18963",
		ZGW_STT_PORT: "18964", ZGW_TTS_PORT: "18965", ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9", ZIGMINI_ENGINE_ARTIFACT: `http://127.0.0.1:${address.port}/engine.tar.gz`, ZGW_HEAVY_SLOTS: "off",
	};
	const windows: SetupProcess[] = [];
	const start = () => {
		const proc = Bun.spawn([process.execPath, "--preload", MAC_PRELOAD, join(ROOT, "src/cli/main.ts"), "setup", ...args, "--accept-license", "--lang", "en",
			"--agent-dir", join(root, "agent")], { env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		windows.push(proc);
		return proc;
	};
	try {
		await run({ proc: start(), again: start, root, home, requested: requested.promise });
	} finally {
		for (const proc of windows) {
			if (proc.exitCode === null) proc.kill("SIGKILL");
			await proc.exited;
		}
		// The setup itself outlives its windows, also those of a failed test.
		for (const name of readdirSync(join(root, "tmp"))) {
			if (!/^zigmini-setup-.*\.json$/.test(name)) continue;
			const { pid, code } = JSON.parse(readFileSync(join(root, "tmp", name), "utf8")) as { pid: number; code?: number };
			if (code === undefined) process.kill(pid, "SIGKILL");
		}
		await address.stop(true);
		rmSync(root, { recursive: true, force: true });
	}
}
const leftovers = (home: string) => readdirSync(join(home, "omo")).filter((name) => name.startsWith(".smoke-") || name.includes("-install-"));
const PAGE_URL = /http:\/\/127\.0\.0\.1:\d+\/start\?token=[0-9a-f]+/;

/** Opens the page of the address and starts the engine install; returns how to ask for the page's state. */
async function startInstall(url: string, requested: Promise<void>): Promise<() => Promise<{ step: string; installing: boolean }>> {
	const exchanged = await fetch(url, { redirect: "manual" });
	const headers = { cookie: exchanged.headers.get("set-cookie")!.split(";")[0]!, "x-zigmini-setup": "1", "content-type": "application/json" };
	const origin = new URL(url).origin;
	const post = (path: string, body: unknown) => fetch(`${origin}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
	expect(((await (await post("/api/setup/language", { lang: "en" })).json()) as { step: string }).step).toBe("install");
	expect((await post("/api/setup/install", {})).status).toBe(202);
	await requested;
	return async () => await (await fetch(`${origin}/api/setup/state`, { headers })).json() as { step: string; installing: boolean };
}

test("improvement 1026: closing the window during the engine download leaves setup running, and setup typed again opens the same page", () => stalledSetup(["--no-open"], async ({ proc, again, root, home, requested }) => {
	const [url] = await untilLine(proc.stdout, PAGE_URL, { text: "" });
	const state = await startInstall(url, requested);
	// What a closed Terminal window sends to its program.
	proc.kill("SIGHUP");
	await proc.exited;
	expect(await state()).toMatchObject({ step: "install", installing: true });
	const second = again();
	const [reopened] = await untilLine(second.stdout, PAGE_URL, { text: "" });
	expect(new URL(reopened).origin).toBe(new URL(url).origin);
	expect(reopened).not.toBe(url);
	second.kill("SIGINT");
	expect(await second.exited).toBe(130);
	expect(leftovers(home)).toEqual([]);
	expect(readdirSync(join(root, "tmp")).filter((name) => name.startsWith("zigmini-setup-"))).toEqual([]);
}), 60_000);

test("SIGINT during a stalled engine download ends setup with 130, removes .smoke-* and *-install-*, and releases the lock", () => stalledSetup(["--no-open"], async ({ proc, root, home, requested }) => {
	const seen = { text: "" };
	const [url] = await untilLine(proc.stdout, PAGE_URL, seen);
	await startInstall(url, requested);
	expect(leftovers(home).some((name) => name.includes("-install-"))).toBe(true);
	proc.kill("SIGINT");
	expect(await proc.exited).toBe(130);
	expect(leftovers(home)).toEqual([]);
	expect(readdirSync(join(root, "tmp")).filter((name) => name.startsWith("zigmini-setup-"))).toEqual([]);
	// The setup writes both of its streams into the one that the window shows.
	expect(seen.text).toContain(messages.message("en", "pageStopped", { steps: messages.message("en", "stepNone") }));
	expect(await fetch(url).then(() => "open", () => "closed")).toBe("closed");
}), 60_000);

test("bug 998: SIGINT during `setup --engine-only` ends it with 130, removes its folder and says that the engine stayed", () => stalledSetup(["--engine-only", "--non-interactive"], async ({ proc, home, requested }) => {
	const out = new Response(proc.stdout).text(), stderr = new Response(proc.stderr).text();
	await requested;
	expect(leftovers(home)).toHaveLength(1);
	proc.kill("SIGINT");
	expect(await proc.exited).toBe(130);
	expect(leftovers(home)).toEqual([]);
	expect(await stderr).toContain(messages.message("en", "engineStopped"));
	await out;
}), 60_000);

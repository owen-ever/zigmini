import { readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, win32 } from "node:path";
import { fileURLToPath } from "node:url";
import { isWindows } from "../runtime/platform.ts";
import { powershellCommand } from "../runtime/windows-process.ts";
import { processStartCommand } from "../supervisor/core.ts";
import type { AccessChoice } from "./access.ts";
import { type Language, message } from "./messages.ts";

/**
 * Improvement 700: the Windows firewall in front of the app port. While it is on, a phone needs one rule, and only an administrator
 * adds it. While it is off, nothing is asked. The user may take any time to answer the prompt: nothing here gives up on it, and
 * nobody waits for it except `zigmini pair`. The open prompt is noted in a file, so a gateway that restarted meanwhile, or another
 * command, finds it and does not open a second one. A Mac has no part in this.
 */
export const FIREWALL_RULE = "zigmini-phone";

const CHECK_MS = 10_000;
/** A note without a process is one that is just being written; older, its writer died. */
const STARTING_MS = 30_000;
const POLL_MS = 1_000;
const WATCH_MS = 2_000;
/** Every minute the gateway looks whether the port may open by now: the user may have turned the firewall off or added the rule. */
const RECHECK_TICKS = 30;

export interface FirewallDeps {
	readonly platform: string;
	readonly systemRoot: string;
	/** The note of the open prompt: "<pid> <start time>" of the process that waits for the answer. */
	readonly askFile: string;
	/** Runs a command to its end; code null when it did not start or ran into the limit. Without a limit it waits for the user. */
	readonly run: (command: readonly string[], timeoutMs?: number) => Promise<{ readonly code: number | null; readonly stdout: string }>;
	/** Starts a command that goes on without this process; its pid, or null when it did not start. */
	readonly open: (command: readonly string[]) => number | null;
	readonly alive: (pid: number) => boolean;
	readonly sleep: (ms: number) => Promise<unknown>;
}

function didNotStart(command: readonly string[], error: unknown): null {
	console.error(`firewall: ${command[0]} did not start: ${error instanceof Error ? error.message : String(error)}`);
	return null;
}

export function systemFirewallDeps(runDir: string, platform: string = process.platform, systemRoot = process.env.SystemRoot ?? "C:\\Windows"): FirewallDeps {
	return {
		platform, systemRoot, askFile: join(runDir, "firewall-ask"),
		run: async (command, timeoutMs) => {
			try {
				const child = Bun.spawn([...command], { stdin: "ignore", stdout: "pipe", stderr: "ignore", windowsHide: true, timeout: timeoutMs });
				const [stdout] = await Promise.all([new Response(child.stdout).text(), child.exited]);
				return { code: child.exitCode, stdout };
			} catch (error) {
				return { code: didNotStart(command, error), stdout: "" };
			}
		},
		open: (command) => {
			try {
				const child = Bun.spawn([...command], { stdin: "ignore", stdout: "ignore", stderr: "ignore", detached: true, windowsHide: true });
				child.unref();
				return child.pid;
			} catch (error) {
				return didNotStart(command, error);
			}
		},
		alive: (pid) => {
			try {
				process.kill(pid, 0);
				return true;
			} catch (error) {
				return (error as NodeJS.ErrnoException).code === "EPERM";
			}
		},
		sleep: Bun.sleep,
	};
}

const netsh = (systemRoot: string) => win32.join(systemRoot, "System32", "netsh.exe");
const DELETE_RULE = `advfirewall firewall delete rule name=${FIREWALL_RULE}`;

/** Full paths only: the administrator's process must not find another netsh through the user's PATH. */
function elevated(systemRoot: string, inner: string): string[] {
	return powershellCommand(`Start-Process -FilePath '${win32.join(systemRoot, "System32", "cmd.exe")}' -ArgumentList '/d /c ${inner}' -Verb RunAs -WindowStyle Hidden -Wait`, systemRoot);
}

/** Deletes an older rule of the name first: netsh would add a second one next to it. */
export function addRuleCommand(port: number, systemRoot: string): string[] {
	return elevated(systemRoot, `${netsh(systemRoot)} ${DELETE_RULE} & ${netsh(systemRoot)} advfirewall firewall add rule name=${FIREWALL_RULE} dir=in action=allow protocol=TCP localport=${port} profile=private,domain`);
}

/**
 * This file as a program: it shows the prompt for the rule and ends with the answer. PowerShell itself cannot be the program that
 * outlives the gateway: such a program gets no console, and without one PowerShell ends at once.
 */
export function askCommand(port: number): string[] {
	return [process.execPath, fileURLToPath(import.meta.url), String(port)];
}

export function removeRuleCommand(systemRoot: string): string[] {
	return elevated(systemRoot, `${netsh(systemRoot)} ${DELETE_RULE}`);
}

/** Whether the rule is there, for uninstall. Needs no administrator. netsh's words follow the display language, so only the exit code counts. */
export async function firewallRuleExists(deps: FirewallDeps): Promise<boolean> {
	if (!isWindows(deps.platform)) return false;
	return (await deps.run([netsh(deps.systemRoot), "advfirewall", "firewall", "show", "rule", `name=${FIREWALL_RULE}`], CHECK_MS)).code === 0;
}

/** For uninstall. Opens the administrator prompt only when the rule is there; true when no rule is left. */
export async function removeFirewallRule(deps: FirewallDeps): Promise<boolean> {
	if (!(await firewallRuleExists(deps))) return true;
	await deps.run(removeRuleCommand(deps.systemRoot));
	return !(await firewallRuleExists(deps));
}

/** Network types are bits: 1 domain, 2 private, 4 public. */
export interface FirewallView {
	/** The types of the networks in use whose firewall is on; 0 while no firewall stands in the way. */
	readonly on: number;
	/** The types and the port of the enabled rule; null without one. */
	readonly rule: { readonly networks: number; readonly port: string } | null;
}

/** Numbers only, so the display language does not matter. INetFwPolicy2 needs no administrator and, unlike the NetSecurity cmdlets, no WMI. */
const READ_FIREWALL = `$p=New-Object -ComObject HNetCfg.FwPolicy2;$on=0;foreach($t in 1,2,4){if(($p.CurrentProfileTypes -band $t) -and $p.FirewallEnabled($t)){$on=$on -bor $t}};$r=$null;try{$r=$p.Rules.Item('${FIREWALL_RULE}')}catch{};if($r -and $r.Enabled){'{0} {1} {2}' -f $on,$r.Profiles,$r.LocalPorts}else{'{0}' -f $on}`;

/** Null on a Mac, and when Windows did not say. */
export async function readFirewall(deps: FirewallDeps): Promise<FirewallView | null> {
	if (!isWindows(deps.platform)) return null;
	const { stdout } = await deps.run(powershellCommand(READ_FIREWALL, deps.systemRoot), CHECK_MS);
	const match = /^(\d+)(?: (\d+) (\S+))?\s*$/.exec(stdout);
	if (match === null) {
		console.error("firewall: Windows did not say whether its firewall is on");
		return null;
	}
	return { on: Number(match[1]), rule: match[2] === undefined ? null : { networks: Number(match[2]), port: match[3]! } };
}

const startOf = async (pid: number, deps: FirewallDeps) => {
	const { code, stdout } = await deps.run(processStartCommand(pid, deps.platform, deps.systemRoot), CHECK_MS);
	return code === 0 ? stdout.trim() : "";
};

function readAsk(file: string): { readonly pid: number; readonly started: string } | "starting" | null {
	try {
		const match = /^(\d+) (.+)$/.exec(readFileSync(file, "utf8"));
		if (match !== null) return { pid: Number(match[1]), started: match[2]! };
		return Date.now() - statSync(file).mtimeMs < STARTING_MS ? "starting" : null;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw error;
	}
}

/** Notes whose start time this process compared: from then on the pid alone says whether the prompt is open. */
const compared = new Set<string>();

/** Whether a prompt is open now. The note of one that ended goes, also after a restart of the PC, where the pid may be another program's. */
export async function askOpen(deps: FirewallDeps): Promise<boolean> {
	if (!isWindows(deps.platform)) return false;
	const ask = readAsk(deps.askFile);
	if (ask === "starting") return true;
	if (ask !== null && deps.alive(ask.pid)) {
		const key = `${ask.pid} ${ask.started}`;
		if (compared.has(key) || await startOf(ask.pid, deps) === ask.started) {
			compared.add(key);
			return true;
		}
	}
	rmSync(deps.askFile, { force: true });
	return false;
}

/** Opens the administrator prompt unless one is open, and does not wait for the answer. */
export async function askApproval(port: number, deps: FirewallDeps): Promise<void> {
	if (await askOpen(deps)) return;
	try {
		writeFileSync(deps.askFile, "", { flag: "wx", mode: 0o600 });
	} catch (error) {
		// Another program opens one at this moment.
		if ((error as NodeJS.ErrnoException).code === "EEXIST") return;
		throw error;
	}
	const pid = deps.open(askCommand(port));
	const started = pid === null ? "" : await startOf(pid, deps);
	// Without a start time it has ended already: Windows refused to show the prompt, as in an SSH session.
	if (started === "") return rmSync(deps.askFile);
	compared.add(`${pid} ${started}`);
	writeFileSync(deps.askFile, `${pid} ${started}`);
}

/**
 * What keeps a phone from the app port: "needed" while an administrator has to allow it, "asking" while the prompt for that is open,
 * "public" while the rule leaves out a network in use. Null when nothing does, on a Mac, and when Windows did not say.
 * Only a phone on the home Wi-Fi (`choice` "lan") comes over that network. Tailscale makes its own network private, and whether a
 * proxy gets through is checked with a request, so for those two a public network is no news.
 */
export type FirewallGate = "needed" | "asking" | "public";

/** Where the last reading found no approval missing. The page and `zigmini pair` read while they wait, so watchAppPort learns of a yes at once. */
const allowed = new WeakSet<FirewallDeps>();

export async function firewallGate(port: number, deps: FirewallDeps, choice: AccessChoice | null = null): Promise<FirewallGate | null> {
	allowed.delete(deps);
	if (await askOpen(deps)) return "asking";
	const view = await readFirewall(deps);
	const inTheWay = view !== null && view.on !== 0;
	if (inTheWay && view.rule?.port !== String(port)) return "needed";
	allowed.add(deps);
	return choice === "lan" && inTheWay && (view.on & ~view.rule!.networks) !== 0 ? "public" : null;
}

/**
 * The app port a starting gateway opens: 0, as if it was never turned on, while an administrator has to allow it first. Listening
 * without the rule would make Windows show a dialog of its own, which adds a rule that blocks this program.
 */
export async function openableAppPort(port: number, deps: FirewallDeps): Promise<number> {
	if (port <= 0) return port;
	const gate = await firewallGate(port, deps);
	return gate === "needed" || gate === "asking" ? 0 : port;
}

/**
 * Runs in a gateway whose app port is off. While the port is `wanted`, the gateway restarts to open it as soon as Windows lets a
 * phone through: after a yes, whoever asked, and within a minute when the user changed the firewall instead.
 */
export async function watchAppPort(wanted: () => boolean, port: number, deps: FirewallDeps, restart: () => Promise<string | null>): Promise<void> {
	let ticks = 0;
	for (;;) {
		await deps.sleep(WATCH_MS);
		if (!wanted()) continue;
		if (await askOpen(deps)) {
			ticks = RECHECK_TICKS;
			continue;
		}
		if (!allowed.has(deps) && ++ticks < RECHECK_TICKS) continue;
		ticks = 0;
		if (await firewallGate(port, deps) === "needed") continue;
		const error = await restart();
		if (error === null) return;
		allowed.delete(deps);
		console.error(`firewall: the gateway could not restart to open the app port: ${error}`);
	}
}

interface Terminal { readonly out: (text: string) => void; readonly err: (text: string) => void }

/** Setup's step: explains and opens the prompt. The running gateway opens the app port after the answer. */
export async function firewallAskStep(port: number, deps: FirewallDeps, lang: Language, io: Terminal): Promise<void> {
	if (await firewallGate(port, deps) !== "needed") return;
	io.out(`${message(lang, "firewallAsk", { port })}\n`);
	await askApproval(port, deps);
}

/** The step of `zigmini pair`: also waits for the answer. False when a phone still cannot connect; the reason was printed. */
export async function firewallStep(port: number, choice: AccessChoice, deps: FirewallDeps, lang: Language, io: Terminal): Promise<boolean> {
	let gate = await firewallGate(port, deps, choice);
	if (gate === "needed" || gate === "asking") {
		io.out(`${message(lang, "firewallAsk", { port })}\n${message(lang, "firewallWaiting")}\n`);
		await askApproval(port, deps);
		while (await askOpen(deps)) await deps.sleep(POLL_MS);
		gate = await firewallGate(port, deps, choice);
		if (gate === null) io.out(`${message(lang, "firewallAdded", { port })}\n`);
	}
	if (gate === null) return true;
	io.err(`${message(lang, gate === "public" ? "firewallPublic" : "firewallSkipped")}\n`);
	return gate === "public";
}

if (import.meta.main) {
	const deps = systemFirewallDeps("");
	void deps.run(addRuleCommand(Number(process.argv[2]), deps.systemRoot));
}

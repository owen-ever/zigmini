import { readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, win32 } from "node:path";
import { fileURLToPath } from "node:url";
import { isWindows } from "../runtime/platform.ts";
import { powershellCommand } from "../runtime/windows-process.ts";
import { processStartCommand } from "../supervisor/core.ts";
import type { AccessChoice } from "./access.ts";
import { type Language, message } from "./messages.ts";

/**
 * Improvement 700: the Windows firewall in front of the phone ports (src/phone-ports.ts). While it is on, a phone needs one rule, and
 * only an administrator adds it. The rule names the ports phones use with the chosen method: the encrypted one for home Wi-Fi, the app
 * port otherwise. While the firewall is off, nothing is asked. The user may take any time to answer the prompt: nothing here gives up
 * on it, and nobody waits for it except `zigmini pair`. The open prompt is noted in a file, so a gateway that restarted meanwhile, or
 * another command, finds it and does not open a second one. A Mac has no part in this.
 *
 * Improvement 820: that rule is for private and domain networks. A second one is there only while the user has turned on the switch for
 * public networks. It opens the encrypted port alone, because there the credential of a phone must not travel in the clear, and only to
 * devices on the same subnet. It is a rule of its own so that this limit leaves the private networks as they were, and it has a name of its
 * own because Windows does not document which of two rules of one name it hands out (INetFwRules.Item).
 *
 * Up to 4.1.0-beta this file was firewall.ts. The update helper of 4.0.1-beta or older loads src/supervisor/commands.ts only after it has
 * replaced the package, and the firewall.ts in its memory is without the names that are new here (bug 970).
 */
const FIREWALL_RULE = "zigmini-phone";
const PUBLIC_RULE = "zigmini-phone-public";
const RULES = [FIREWALL_RULE, PUBLIC_RULE] as const;

const CHECK_MS = 10_000;
/** A note without a process is one that is just being written; older, its writer died. */
const STARTING_MS = 30_000;
const POLL_MS = 1_000;
const WATCH_MS = 2_000;
/** Every minute the gateway looks whether a closed port may open by now: the user may have turned the firewall off or added the rule. */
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
				// Not in the gateway's folder, the zigmini home: Windows removes no folder that a program works in, and the prompt may stay open for long.
				const child = Bun.spawn([...command], { cwd: systemRoot, stdin: "ignore", stdout: "ignore", stderr: "ignore", detached: true, windowsHide: true });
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
/** What netsh needs to delete a rule, also for the user who does it by hand after an uninstall. */
export const deleteRule = (name: string) => `advfirewall firewall delete rule name=${name}`;

/** Full paths only: the administrator's process must not find another netsh through the user's PATH. */
function elevated(systemRoot: string, steps: readonly string[]): string[] {
	const inner = steps.map((step) => `${netsh(systemRoot)} ${step}`).join(" & ");
	return powershellCommand(`Start-Process -FilePath '${win32.join(systemRoot, "System32", "cmd.exe")}' -ArgumentList '/d /c ${inner}' -Verb RunAs -WindowStyle Hidden -Wait`, systemRoot);
}

/**
 * Makes the rules anew: `ports` on private and domain networks and, unless it is null, `publicPort` on public ones. The older rules go
 * first, because netsh would add a second one next to them.
 */
export function addRuleCommand(ports: readonly number[], publicPort: number | null, systemRoot: string): string[] {
	const add = (name: string, open: readonly number[], where: string) => `advfirewall firewall add rule name=${name} dir=in action=allow protocol=TCP localport=${open} ${where}`;
	return elevated(systemRoot, [
		...RULES.map(deleteRule), add(FIREWALL_RULE, ports, "profile=private,domain"),
		...(publicPort === null ? [] : [add(PUBLIC_RULE, [publicPort], "profile=public remoteip=localsubnet")]),
	]);
}

/**
 * This file as a program: it shows the prompt for the rules and ends with the answer. PowerShell itself cannot be the program that
 * outlives the gateway: such a program gets no console, and without one PowerShell ends at once.
 */
export function askCommand(ports: readonly number[], publicPort: number | null): string[] {
	return [process.execPath, fileURLToPath(import.meta.url), String(ports), ...(publicPort === null ? [] : [String(publicPort)])];
}

export function removeRuleCommand(systemRoot: string): string[] {
	return elevated(systemRoot, RULES.map(deleteRule));
}

/** The names of the rules that are there, for uninstall. Needs no administrator. netsh's words follow the display language, so only the exit code counts. */
export async function firewallRules(deps: FirewallDeps): Promise<string[]> {
	if (!isWindows(deps.platform)) return [];
	const there: string[] = [];
	for (const name of RULES) {
		if ((await deps.run([netsh(deps.systemRoot), "advfirewall", "firewall", "show", "rule", `name=${name}`], CHECK_MS)).code === 0) there.push(name);
	}
	return there;
}

/** For uninstall. Opens the administrator prompt only when there is a rule; the names of those that are left. */
export async function removeFirewallRules(deps: FirewallDeps): Promise<string[]> {
	if ((await firewallRules(deps)).length === 0) return [];
	await deps.run(removeRuleCommand(deps.systemRoot));
	return await firewallRules(deps);
}

const PUBLIC = 4;

/** Network types are bits: 1 domain, 2 private, 4 public. */
export interface FirewallView {
	/** The types of the networks in use whose firewall is on; 0 while no firewall stands in the way. */
	readonly on: number;
	/**
	 * Those of them that Windows shows to the user. Docker and WSL bring hidden networks that count as public; no phone comes over them, and
	 * nobody can make them private (bug 844). The same as `on` when Windows does not say.
	 */
	readonly shown: number;
	/** The types and the ports of the enabled rule for the ports of the method; null without one. */
	readonly rule: { readonly networks: number; readonly ports: readonly string[] } | null;
	/** The ports that zigmini's rules open on public networks: that of the second rule, and those of the first when somebody widened it by hand. */
	readonly publicPorts: readonly string[];
}

/**
 * Numbers only, so the display language does not matter. INetFwPolicy2 needs no administrator and, unlike the NetSecurity cmdlets, no WMI.
 * The networks that Windows shows come from its Network List Manager (the CLSID); its categories are 0 public, 1 private, 2 domain.
 */
const READ_FIREWALL = `$p=New-Object -ComObject HNetCfg.FwPolicy2;$on=0;foreach($t in 1,2,4){if(($p.CurrentProfileTypes -band $t) -and $p.FirewallEnabled($t)){$on=$on -bor $t}};$s='';try{$v=0;foreach($n in [Activator]::CreateInstance([Type]::GetTypeFromCLSID('DCB00C01-570F-4A9B-8D69-199FDBA5723B')).GetNetworks(1)){$v=$v -bor (4,2,1)[$n.GetCategory()]};$s='/'+$v}catch{};$o='{0}{1}' -f $on,$s;$r=$null;try{$r=$p.Rules.Item('${FIREWALL_RULE}')}catch{};if($r -and $r.Enabled){$o+=' {0} {1}' -f $r.Profiles,$r.LocalPorts};$r=$null;try{$r=$p.Rules.Item('${PUBLIC_RULE}')}catch{};if($r -and $r.Enabled -and ($r.Profiles -band 4)){$o+=' public '+$r.LocalPorts};$o`;

/** Null on a Mac, and when Windows did not say. */
export async function readFirewall(deps: FirewallDeps): Promise<FirewallView | null> {
	if (!isWindows(deps.platform)) return null;
	const { stdout } = await deps.run(powershellCommand(READ_FIREWALL, deps.systemRoot), CHECK_MS);
	const match = /^(\d+)(?:\/(\d+))?(?: (\d+) (\S+))?(?: public (\S+))?\s*$/.exec(stdout);
	if (match === null) {
		console.error("firewall: Windows did not say whether its firewall is on");
		return null;
	}
	const on = Number(match[1]);
	const rule = match[3] === undefined ? null : { networks: Number(match[3]), ports: match[4]!.split(",") };
	const publicPorts = [...(rule !== null && (rule.networks & PUBLIC) !== 0 ? rule.ports : []), ...(match[5]?.split(",") ?? [])];
	return { on, shown: match[2] === undefined ? on : on & Number(match[2]), rule, publicPorts };
}

/**
 * The port that another approval leaves open on public networks: the user turned that on, so no other button turns it off without a word.
 * It goes with the method, because only home Wi-Fi is encrypted by the gateway itself; there a PC has the encrypted port alone (phonePorts).
 */
export function keptPublicPort(ports: readonly number[], view: FirewallView | null, staysHomeWifi: boolean): number | null {
	return staysHomeWifi && view !== null && view.publicPorts.length > 0 ? ports[0]! : null;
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

/** Waits until the open prompt was answered, however long that takes. */
export async function askAnswered(deps: FirewallDeps): Promise<void> {
	while (await askOpen(deps)) await deps.sleep(POLL_MS);
}

/** Opens the administrator prompt for exactly these ports (addRuleCommand) unless one is open, and does not wait for the answer. */
export async function askApproval(ports: readonly number[], publicPort: number | null, deps: FirewallDeps): Promise<void> {
	if (await askOpen(deps)) return;
	try {
		writeFileSync(deps.askFile, "", { flag: "wx", mode: 0o600 });
	} catch (error) {
		// Another program opens one at this moment.
		if ((error as NodeJS.ErrnoException).code === "EEXIST") return;
		throw error;
	}
	const pid = deps.open(askCommand(ports, publicPort));
	const started = pid === null ? "" : await startOf(pid, deps);
	// Without a start time it has ended already: Windows refused to show the prompt, as in an SSH session.
	if (started === "") return rmSync(deps.askFile);
	compared.add(`${pid} ${started}`);
	writeFileSync(deps.askFile, `${pid} ${started}`);
}

/**
 * What keeps a phone from its ports: "needed" while an administrator has to allow one of them, "asking" while the prompt for that is
 * open, "public" while the rules leave out a network that Windows shows, also next to a private one, because a phone may come over either.
 * Null when nothing does, on a Mac, and when Windows did not say.
 * Only a phone on the home Wi-Fi (`choice` "lan") comes over that network. Tailscale makes its own network private, and whether a
 * proxy gets through is checked with a request, so for those two a public network is no news.
 */
export type FirewallGate = "needed" | "asking" | "public";

export interface FirewallLook {
	readonly gate: FirewallGate | null;
	/** Those of the ports that a phone gets to: no other one may open. */
	readonly allowed: readonly number[];
	/**
	 * Bug 825: the ports that zigmini's rules open although they are none of `ports`, also while the firewall is off. A rule changes only with
	 * an approval, so the port of an earlier method stays in it when nobody was asked or the answer was no. The rule names no program: another
	 * one that listens there is open to the network. A range or a word ("*") was written into the rule by hand and is no port of a method.
	 */
	readonly unused: readonly number[];
}

/** What Windows says now: whether a prompt is open, and the rules; `view` is null as in readFirewall. */
export interface FirewallState {
	readonly asking: boolean;
	readonly view: FirewallView | null;
}

export async function firewallState(deps: FirewallDeps): Promise<FirewallState> {
	const asking = await askOpen(deps);
	return { asking, view: await readFirewall(deps) };
}

export function judgeFirewall(ports: readonly number[], { asking, view }: FirewallState, choice: AccessChoice | null = null): FirewallLook {
	const inTheWay = view !== null && view.on !== 0;
	const allowed = inTheWay ? ports.filter((port) => view.rule?.ports.includes(String(port))) : ports;
	const named = new Set([...(view?.rule?.ports ?? []), ...(view?.publicPorts ?? [])]);
	const unused = [...named].filter((port) => /^\d+$/.test(port)).map(Number).filter((port) => !ports.includes(port));
	if (asking) return { gate: "asking", allowed, unused };
	if (allowed.length < ports.length) return { gate: "needed", allowed, unused };
	if (choice !== "lan" || !inTheWay || view.rule === null) return { gate: null, allowed, unused };
	const open = view.rule.networks | (ports.every((port) => view.publicPorts.includes(String(port))) ? PUBLIC : 0);
	return { gate: (view.shown & ~open) !== 0 ? "public" : null, allowed, unused };
}

export async function lookAtFirewall(ports: readonly number[], deps: FirewallDeps, choice: AccessChoice | null = null): Promise<FirewallLook> {
	return judgeFirewall(ports, await firewallState(deps), choice);
}

/**
 * Runs in a gateway on Windows and opens the ports that are held closed: at once when one is held, right after an answer to the prompt,
 * and every minute, because the user may change the firewall instead. Listening without the rule would make Windows show a dialog of its
 * own, which adds a rule that blocks this program; so a port opens only after a look that lets phones in, and `open` takes that look.
 */
export async function watchPhonePorts(held: () => boolean, open: () => Promise<unknown>, deps: FirewallDeps): Promise<void> {
	let wait = 0;
	for (;;) {
		await deps.sleep(WATCH_MS);
		if (!held() || await askOpen(deps)) {
			wait = 0;
		} else if (wait > 0) {
			wait -= 1;
		} else {
			wait = RECHECK_TICKS;
			await open().catch((error: unknown) => { console.error(`firewall: a phone port could not open: ${error instanceof Error ? error.message : String(error)}`); });
		}
	}
}

interface Terminal { readonly out: (text: string) => void; readonly err: (text: string) => void }

const askText = (ports: readonly number[], publicPort: number | null, lang: Language) =>
	message(lang, "firewallAsk", { port: ports.join(", "), networks: message(lang, publicPort === null ? "firewallNetworks" : "firewallNetworksPublic") });

/** Setup's step: explains and opens the prompt. The running gateway opens the port after the answer. */
export async function firewallAskStep(ports: readonly number[], staysHomeWifi: boolean, deps: FirewallDeps, lang: Language, io: Terminal): Promise<void> {
	const state = await firewallState(deps);
	if (judgeFirewall(ports, state).gate !== "needed") return;
	const publicPort = keptPublicPort(ports, state.view, staysHomeWifi);
	io.out(`${askText(ports, publicPort, lang)}\n`);
	await askApproval(ports, publicPort, deps);
}

/** The step of `zigmini pair`: also waits for the answer. False when a phone still cannot connect; the reason was printed. */
export async function firewallStep(ports: readonly number[], choice: AccessChoice, deps: FirewallDeps, lang: Language, io: Terminal): Promise<boolean> {
	const state = await firewallState(deps);
	let { gate } = judgeFirewall(ports, state, choice);
	if (gate === "needed" || gate === "asking") {
		const publicPort = keptPublicPort(ports, state.view, choice === "lan");
		io.out(`${askText(ports, publicPort, lang)}\n${message(lang, "firewallWaiting")}\n`);
		await askApproval(ports, publicPort, deps);
		await askAnswered(deps);
		({ gate } = await lookAtFirewall(ports, deps, choice));
		if (gate === null) io.out(`${message(lang, "firewallAdded", { port: ports.join(", ") })}\n`);
	}
	if (gate === null) return true;
	io.err(`${message(lang, gate === "public" ? "firewallPublic" : "firewallSkipped", { where: message(lang, "publicSwitchInSettings") })}\n`);
	return gate === "public";
}

if (import.meta.main) {
	const deps = systemFirewallDeps("");
	const [ports, publicPort] = process.argv.slice(2);
	void deps.run(addRuleCommand(ports!.split(",").map(Number), publicPort === undefined ? null : Number(publicPort), deps.systemRoot));
}

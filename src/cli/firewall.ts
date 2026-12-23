import { win32 } from "node:path";
import { isWindows } from "../runtime/platform.ts";
import { type Language, message } from "./messages.ts";

/**
 * Improvement 700: the Windows firewall rule that lets a phone reach the app port. Without it Windows shows its own dialog, and for
 * a standard account every answer there blocks the program. Only an administrator changes the rules, so the callers explain first and
 * ask at the moment the user turns the phone connection on. netsh needs no WMI, which an SSH session is refused. A Mac has no rule.
 */
export const FIREWALL_RULE = "zigmini-phone";

const CHECK_MS = 10_000;
/** Windows itself declines an administrator prompt nobody answers after two minutes. */
const PROMPT_MS = 150_000;

export interface FirewallDeps {
	readonly platform: string;
	readonly systemRoot: string;
	/** Runs a command to its end; code null when it did not start or ran into the limit. */
	readonly run: (command: readonly string[], timeoutMs: number) => Promise<{ readonly code: number | null; readonly stdout: string }>;
}

export function systemFirewallDeps(platform: string = process.platform, systemRoot = process.env.SystemRoot ?? "C:\\Windows"): FirewallDeps {
	return {
		platform, systemRoot,
		run: async (command, timeoutMs) => {
			try {
				const child = Bun.spawn([...command], { stdin: "ignore", stdout: "pipe", stderr: "ignore", windowsHide: true, timeout: timeoutMs });
				const [stdout] = await Promise.all([new Response(child.stdout).text(), child.exited]);
				return { code: child.exitCode, stdout };
			} catch (error) {
				console.error(`firewall: ${command[0]} did not start: ${error instanceof Error ? error.message : String(error)}`);
				return { code: null, stdout: "" };
			}
		},
	};
}

const netsh = (systemRoot: string) => win32.join(systemRoot, "System32", "netsh.exe");
const DELETE_RULE = `advfirewall firewall delete rule name=${FIREWALL_RULE}`;

/** Full paths only: the administrator's process must not find another netsh through the user's PATH. */
function elevated(systemRoot: string, inner: string): string[] {
	return [win32.join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), "-NoProfile", "-NonInteractive", "-Command",
		`Start-Process -FilePath '${win32.join(systemRoot, "System32", "cmd.exe")}' -ArgumentList '/d /c ${inner}' -Verb RunAs -WindowStyle Hidden -Wait`];
}

/** Deletes an older rule of the name first: netsh would add a second one next to it. */
export function addRuleCommand(port: number, systemRoot: string): string[] {
	return elevated(systemRoot, `${netsh(systemRoot)} ${DELETE_RULE} & ${netsh(systemRoot)} advfirewall firewall add rule name=${FIREWALL_RULE} dir=in action=allow protocol=TCP localport=${port} profile=private,domain`);
}

export function removeRuleCommand(systemRoot: string): string[] {
	return elevated(systemRoot, `${netsh(systemRoot)} ${DELETE_RULE}`);
}

/** Whether the rule is there, and for `port` when given. Needs no administrator. netsh's labels follow the display language, so only the exit code and the number count. */
export async function firewallRuleExists(deps: FirewallDeps, port?: number): Promise<boolean> {
	if (!isWindows(deps.platform)) return false;
	const { code, stdout } = await deps.run([netsh(deps.systemRoot), "advfirewall", "firewall", "show", "rule", `name=${FIREWALL_RULE}`], CHECK_MS);
	return code === 0 && (port === undefined || new RegExp(`:\\s*${port}\\s*$`, "m").test(stdout));
}

/** Whether turning the phone connection on needs the administrator prompt. */
export async function firewallMissing(port: number, deps: FirewallDeps): Promise<boolean> {
	return isWindows(deps.platform) && !(await firewallRuleExists(deps, port));
}

/** Opens the administrator prompt; false when the rule is still missing, because the user declined or a policy refused. */
export async function addFirewallRule(port: number, deps: FirewallDeps): Promise<boolean> {
	await deps.run(addRuleCommand(port, deps.systemRoot), PROMPT_MS);
	return await firewallRuleExists(deps, port);
}

/** For uninstall. Opens the administrator prompt only when the rule is there; true when no rule is left. */
export async function removeFirewallRule(deps: FirewallDeps): Promise<boolean> {
	if (!(await firewallRuleExists(deps))) return true;
	await deps.run(removeRuleCommand(deps.systemRoot), PROMPT_MS);
	return !(await firewallRuleExists(deps));
}

/** The terminal's step: the explanation, the prompt, and what it means when the user declined. Never an error of the caller. */
export async function firewallStep(port: number, deps: FirewallDeps, lang: Language, io: { readonly out: (text: string) => void; readonly err: (text: string) => void }): Promise<void> {
	if (!(await firewallMissing(port, deps))) return;
	io.out(`${message(lang, "firewallAsk", { port })}\n`);
	if (await addFirewallRule(port, deps)) io.out(`${message(lang, "firewallAdded", { port })}\n`);
	else io.err(`${message(lang, "firewallSkipped")}\n`);
}

/**
 * Drives the real setup prompts and installers under a PTY without registering launchd.
 * Requires all three isolated roots. The launcher owns their creation and cleanup.
 */
import { isAbsolute, join } from "node:path";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { runSetup, systemSetupDeps } from "../../src/cli/setup.ts";
import { LANGUAGE_QUESTION, message, type Language } from "../../src/cli/messages.ts";

async function wizard(): Promise<number> {
	const home = process.env.ZIGMINI_HOME;
	const bunInstall = process.env.BUN_INSTALL;
	const agent = process.env.ZGW_PTY_AGENT;
	if (!home || !bunInstall || !agent || ![home, bunInstall, agent].every(isAbsolute)) throw new Error("isolated_pty_roots_required");
	if (home === join(process.env.HOME || "", ".zigmini")) throw new Error("pty_must_not_use_default_home");
	const deps = systemSetupDeps("0.0.0-pty");
	process.stdout.write("[PTY fixture: engine and global OMO install into temporary roots; only launchd start is injected.]\n");
	return runSetup({ nonInteractive: false, acceptLicense: true, engineOnly: false, agentDir: agent }, {
		...deps,
		start: async () => 0,
	});
}

async function capture(lang: Language): Promise<void> {
	const root = mkdtempSync(join(tmpdir(), "zgw-wizard-pty-"));
	const env = { ...process.env };
	for (const key of Object.keys(env)) if (/^(?:ZGW_|ZIGMINI_|OMO_|SENPI_)/.test(key)) delete env[key];
	delete env.BUN_INSTALL_GLOBAL_DIR;
	delete env.BUN_INSTALL_BIN;
	Object.assign(env, { HOME: join(root, "user"), ZIGMINI_HOME: join(root, "install"), BUN_INSTALL: join(root, "bun"), ZGW_PTY_AGENT: join(root, "agent"), LANG: "en_US.UTF-8",
		PATH: `${join(root, "bun/bin")}:${process.env.PATH || ""}` });
	mkdirSync(join(root, "user"), { recursive: true });
	mkdirSync(join(root, "bun"), { recursive: true });
	const prompts = [LANGUAGE_QUESTION, message(lang, "loginWait"), message(lang, "notionPrompt"), message(lang, "accessPrompt", { choices: "tailscale/lan/domain" })];
	const answers = [lang === "en" ? "1\n" : "2\n", "s\n", "\n", "\n"];
	let transcript = "";
	let cursor = 0;
	const decoder = new TextDecoder();
	const proc = Bun.spawn([process.execPath, import.meta.path], {
		env,
		terminal: {
			cols: 110, rows: 40,
			data(terminal, data) {
				transcript += decoder.decode(data, { stream: true });
				const prompt = prompts[cursor];
				const answer = answers[cursor];
				if (prompt !== undefined && answer !== undefined && transcript.includes(prompt)) {
					cursor++;
					terminal.write(answer);
				}
			},
		},
	});
	const timeout = setTimeout(() => proc.kill("SIGKILL"), 600_000);
	try {
		const code = await proc.exited;
		if (code !== 0 || cursor !== 4) throw new Error(`pty_failed:${lang}:${code}:prompts=${cursor}`);
		const text = transcript.replaceAll("\r\n", "\n").replaceAll(root, "<temp>").replaceAll(process.env.HOME || "/unused-home", "~");
		if (!text.includes(message(lang, "webQrGuide", { port: 8700 })) || !text.includes(message(lang, "loginWarning")) || text.includes("\x1b[30;107m")) throw new Error(`pty_output_failed:${lang}`);
		console.log(JSON.stringify({ lang, code, prompts: cursor, transcript: text }));
	} finally {
		clearTimeout(timeout);
		if (proc.exitCode === null) { proc.kill("SIGKILL"); await proc.exited; }
		proc.terminal?.close();
		rmSync(root, { recursive: true, force: true });
		if (existsSync(root)) throw new Error("pty_cleanup_failed");
	}
}

if (process.argv.includes("--capture")) {
	await capture("en");
	await capture("ko");
} else {
	process.exit(await wizard());
}

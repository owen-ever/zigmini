import { closeSync, openSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { childEnv } from "../runtime/windows-process.ts";
import type { LoginSettings } from "./account.ts";

/**
 * Improvement 700: the program behind the Run entry of a Windows account (src/supervisor/account.ts installLoginStart). Bun
 * builds it into <home>\bin\zigmini-login.exe without a console window; it starts the command in the settings file next to it
 * and ends. Its output goes to that command's log, because nobody sees a program that starts at sign-in.
 */
export function startAtLogin(program: string, base: Readonly<Record<string, string | undefined>>, platform: string = process.platform): Bun.Subprocess {
	const settings = JSON.parse(readFileSync(join(dirname(program), "zigmini-login.json"), "utf8")) as LoginSettings;
	const log = openSync(settings.log, "a");
	try {
		const started = Bun.spawn([...settings.args], { cwd: settings.cwd, env: childEnv(base, settings.env, platform), stdin: "ignore", stdout: log, stderr: log,
			detached: true, windowsHide: true });
		started.unref();
		return started;
	} finally {
		closeSync(log);
	}
}

if (import.meta.main) startAtLogin(process.execPath, process.env);

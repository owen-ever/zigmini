import { existsSync } from "node:fs";
import { join } from "node:path";
import { readConsent } from "../consent/consent.ts";
import type { InstallKind } from "../runtime/install-kind.ts";
import { HANDOFF_COMMAND } from "../update/strategy.ts";
import { UPDATER_COMMAND } from "./launchd.ts";

/**
 * Bun 1.4 blocks the postinstall of `bun add -g zigmini` and the package ships no install-time script, so the CLI tells
 * the user to run `zigmini setup` until setup has written the consent record and config.env.
 */
export const SETUP_HINT = "아직 설치를 마치지 않았습니다. 먼저 `zigmini setup`을 실행하세요.";
export const UNHINTED_COMMANDS: readonly string[] = [
	"setup", "consent", "migrate", "migrate-run", "--version", "-v", "--help", "-h", UPDATER_COMMAND, HANDOFF_COMMAND,
];

export function setupDone(home: string): boolean {
	return existsSync(join(home, "config.env")) && readConsent(home) !== null;
}

export function setupHint(command: string | undefined, home: string, kind: InstallKind): string | null {
	if (kind === "checkout") return null;
	if (command !== undefined && UNHINTED_COMMANDS.includes(command)) return null;
	return setupDone(home) ? null : SETUP_HINT;
}

import { readVoiceSetting, writeVoiceSetting } from "./voice-setting.ts";
import type { Language } from "./cli/messages.ts";

/**
 * Improvement 250: the output check switch ("결과물 검사", the repository security check), separate from the check of
 * messages to the engine (security-check.ts). On (the default) `zigmini scan` runs and the package agent rules tell
 * sessions to run it before a merge. Off makes `zigmini scan` stop with SCAN_DISABLED_EXIT and removes that rule from
 * new sessions. This repository's test:all security checks use the scan library directly and do not read this switch:
 * the "check before a dev merge" duty is the operator's rule, not a gateway feature.
 */
export const SCAN_DISABLED_EXIT = 4;
const DISABLED_TEXT = {
	en: "Output check is off in the gateway settings; zigmini scan did not run (exit 4). Turn on \"Output check\" to scan.",
	ko: "게이트웨이 설정에서 결과물 검사가 꺼져 있어 zigmini scan을 실행하지 않았습니다(종료 코드 4). 검사하려면 \"결과물 검사\"를 켜세요.",
} as const;

/** The notice when the switch is off, else null; --help still works while it is off. */
export function scanDisabledNotice(file: string, argv: readonly string[], lang: Language): string | null {
	if (argv.includes("--help") || argv.includes("-h") || readVoiceSetting(file)) return null;
	return DISABLED_TEXT[lang];
}
export const REPO_SECURITY_CHECK_PATH = "/api/settings/repo-security-check";

export async function handleRepoSecurityCheckSetting(req: Request, trusted: boolean, file: string, publish: (enabled: boolean) => void): Promise<Response | null> {
	if (req.method === "GET") return Response.json({ enabled: readVoiceSetting(file) });
	if (req.method !== "PUT") return null;
	if (!trusted) return Response.json({ error: "forbidden" }, { status: 403 });
	const body = (await req.json().catch(() => null)) as { enabled?: unknown } | null;
	if (typeof body?.enabled !== "boolean") return Response.json({ error: "enabled_required" }, { status: 400 });
	writeVoiceSetting(file, body.enabled);
	publish(body.enabled);
	return Response.json({ enabled: body.enabled });
}

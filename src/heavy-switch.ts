import { existsSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { FOLDER_IO, whileBusy } from "./runtime/move-folder.ts";
import { REPLACE_RETRY_MS } from "./runtime/replace-file.ts";
import { readVoiceSetting, writeVoiceSetting } from "./voice-setting.ts";

/**
 * Improvement 514 todo 5: the 헤비슬롯 (heavy slot) switch. The one-line `on`/`off` file lives in the slot folder itself
 * (`<runtime home>/heavy-slots/.switch`), not under data/, because heavy commands run from agent sessions that may only
 * use that folder. An install without the folder starts off; an install that already uses the folder and has no switch
 * file starts on. Turning off keeps the folder and writes `off`; turning on creates the folder.
 */
export const HEAVY_SLOTS_PATH = "/api/settings/heavy-slots";

export function heavySwitchFile(slotsDir: string): string {
	return join(slotsDir, ".switch");
}

export function heavySlotsEnabled(slotsDir: string): boolean {
	return existsSync(slotsDir) && readVoiceSetting(heavySwitchFile(slotsDir));
}

/**
 * Improvement 741: the slot folder of an install that never used the slots, for the history of its measured commands. The
 * folder appears in one rename with the switch off in it, because a folder without a switch file counts as on. When another
 * command made it in the meantime, that folder stays.
 */
export function createSwitchedOff(slotsDir: string): void {
	if (existsSync(slotsDir)) return;
	const temp = `${slotsDir}.${process.pid}.tmp`;
	writeVoiceSetting(heavySwitchFile(temp), false);
	try {
		whileBusy(() => {
			if (!existsSync(slotsDir)) renameSync(temp, slotsDir);
		}, FOLDER_IO, process.platform, REPLACE_RETRY_MS);
	} catch (error) {
		if (!existsSync(slotsDir)) throw error;
	} finally {
		rmSync(temp, { recursive: true, force: true });
	}
}

export async function handleHeavySlotsSetting(req: Request, trusted: boolean, slotsDir: string, publish: (enabled: boolean) => void): Promise<Response | null> {
	if (req.method === "GET") return Response.json({ enabled: heavySlotsEnabled(slotsDir) });
	if (req.method !== "PUT") return null;
	if (!trusted) return Response.json({ error: "forbidden" }, { status: 403 });
	const body = (await req.json().catch(() => null)) as { enabled?: unknown } | null;
	if (typeof body?.enabled !== "boolean") return Response.json({ error: "enabled_required" }, { status: 400 });
	writeVoiceSetting(heavySwitchFile(slotsDir), body.enabled);
	publish(body.enabled);
	return Response.json({ enabled: body.enabled });
}

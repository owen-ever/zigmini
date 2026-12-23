import { existsSync } from "node:fs";
import { join } from "node:path";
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

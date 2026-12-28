import { readVoiceSetting, writeVoiceSetting } from "./voice-setting.ts";

/**
 * Usage leak 12 (work 90f218a9): whether the main conversation may set a goal. A main goal makes the engine continue main turns
 * without user input. On (the default, also a missing file) keeps that behavior; off makes the bridge refuse create_goal in new and
 * open main sessions. Work 0f5a41be: off also lets a goal that is still open rest (host/omo-bridge/main-waits.ts), and update_goal
 * stays allowed, because it can only end a goal. Work sessions are not affected. Same one-line file format as the voice and output
 * check switches.
 */
export const MAIN_GOAL_PATH = "/api/settings/main-goal";
export const MAIN_GOAL_TOOLS: readonly string[] = ["create_goal"];

export function mainGoalAllowed(file: string): boolean {
	return readVoiceSetting(file);
}

export async function handleMainGoalSetting(req: Request, trusted: boolean, file: string, publish: (enabled: boolean) => void): Promise<Response | null> {
	if (req.method === "GET") return Response.json({ enabled: readVoiceSetting(file) });
	if (req.method !== "PUT") return null;
	if (!trusted) return Response.json({ error: "forbidden" }, { status: 403 });
	const body = (await req.json().catch(() => null)) as { enabled?: unknown } | null;
	if (typeof body?.enabled !== "boolean") return Response.json({ error: "enabled_required" }, { status: 400 });
	writeVoiceSetting(file, body.enabled);
	publish(body.enabled);
	return Response.json({ enabled: body.enabled });
}

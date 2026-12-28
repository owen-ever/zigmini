import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isLanguage, LANGUAGE_FILE, type Language, saveLanguage } from "./cli/messages.ts";
import { isWindows } from "./runtime/platform.ts";

/**
 * The gateway-wide UI language of the web and the app (English or Korean). It lives in the install home's `language`
 * file, the same file the setup wizard writes. A missing or invalid file means English; the locale is not consulted.
 */

export const UI_LANGUAGE_PATH = "/api/settings/language";
export const UI_LANGUAGE_EVENT = "ui-language.updated";
export const DEFAULT_UI_LANGUAGE: Language = "en";

export function readUiLanguage(home: string): Language {
	const file = join(home, LANGUAGE_FILE);
	let saved: string | null = null;
	try { saved = existsSync(file) ? readFileSync(file, "utf8").trim() : null; } catch { saved = null; }
	return isLanguage(saved) ? saved : DEFAULT_UI_LANGUAGE;
}

/**
 * GET and PUT of UI_LANGUAGE_PATH on both ports (the app port is already behind the device gate). On Windows the GET answer also
 * says so (improvement 700): the page then takes its Windows wording (web/i18n.js), whatever computer the browser runs on.
 */
export async function handleUiLanguage(req: Request, home: string, publish: (language: Language) => void, platform: string = process.platform): Promise<Response | null> {
	const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
	if (req.method === "GET") return json({ language: readUiLanguage(home), ...(isWindows(platform) ? { windows: true } : {}) });
	if (req.method !== "PUT") return null;
	const body = (await req.json().catch(() => null)) as { language?: unknown } | null;
	const language = body?.language;
	if (!isLanguage(language)) return json({ error: "unknown_language" }, 400);
	const before = readUiLanguage(home);
	saveLanguage(home, language);
	if (language !== before) publish(language);
	return json({ language });
}
